use std::net::SocketAddr;
use axum::{
    extract::{ConnectInfo, State},
    http::{HeaderMap, StatusCode},
    Json,
};
use axum_extra::extract::{
    cookie::{Cookie, SameSite},
    CookieJar,
};
use serde::{Deserialize, Serialize};

use crate::api::{system::normalize_panel_domain, ApiError};
use crate::auth::{
    generate_session_token, hash_password, hash_token, verify_password, SESSION_COOKIE_NAME,
    SESSION_TTL_DAYS,
};
use crate::backup::{self, BackupBundle, ImportOptions};
use crate::config::VERSION;
use crate::monitor::dns::detect_public_ip;
use crate::state::AppState;
use crate::storage::sites;

#[derive(Serialize)]
pub struct AuthStatusResponse {
    pub setup_completed: bool,
    pub authenticated: bool,
    pub version: &'static str,
    pub detected_ip: Option<String>,
}

#[derive(Deserialize)]
pub struct SetupRequest {
    pub password: String,
    #[serde(default)]
    pub panel_domain: String,
    #[serde(default)]
    pub vps_public_ip: String,
    #[serde(default)]
    pub global_disable_http3: bool,
    #[serde(default)]
    pub backup: Option<BackupBundle>,
    #[serde(default)]
    pub backup_options: Option<ImportOptions>,
}

#[derive(Deserialize)]
pub struct LoginRequest {
    pub password: String,
}

fn build_session_cookie(raw_token: String) -> Cookie<'static> {
    Cookie::build((SESSION_COOKIE_NAME, raw_token))
        .path("/")
        .http_only(true)
        .same_site(SameSite::Lax)
        .max_age(time::Duration::days(SESSION_TTL_DAYS))
        .build()
}

pub async fn status(
    State(state): State<AppState>,
    jar: CookieJar,
) -> Result<Json<AuthStatusResponse>, ApiError> {
    let settings = state.store.load_settings()?;
    let authenticated = if let Some(c) = jar.get(SESSION_COOKIE_NAME) {
        state.store.verify_session(&hash_token(c.value()))?
    } else {
        false
    };

    let detected_ip = if !settings.setup_completed {
        if !settings.vps_public_ip.is_empty() {
            Some(settings.vps_public_ip)
        } else {
            detect_public_ip(&state.http_client).await
        }
    } else {
        None
    };

    Ok(Json(AuthStatusResponse {
        setup_completed: settings.setup_completed,
        authenticated,
        version: VERSION,
        detected_ip,
    }))
}

pub async fn setup(
    State(state): State<AppState>,
    jar: CookieJar,
    Json(req): Json<SetupRequest>,
) -> Result<(CookieJar, Json<serde_json::Value>), ApiError> {
    let settings = state.store.load_settings()?;
    if settings.setup_completed {
        return Err(ApiError::bad_request("setup is already completed"));
    }

    if req.password.len() < 6 {
        return Err(ApiError::bad_request(
            "password must be at least 6 characters",
        ));
    }

    let panel_domain = normalize_panel_domain(&req.panel_domain)?;

    let ip = if !req.vps_public_ip.trim().is_empty() {
        req.vps_public_ip.trim().to_string()
    } else {
        detect_public_ip(&state.http_client)
            .await
            .unwrap_or_default()
    };

    let pw_hash = hash_password(&req.password)?;

    // If restoring from a backup during initial setup, validate & apply the backup first
    // so invalid backups abort cleanly before setup_completed is flipped to true.
    if let Some(mut bundle) = req.backup {
        // Respect any panel_domain / global_disable_http3 adjustments the user made in the wizard
        bundle.settings.panel_domain = panel_domain.clone();
        bundle.settings.global_disable_http3 = req.global_disable_http3;
        let opts = req.backup_options.unwrap_or(ImportOptions {
            mode: "replace".into(),
            selected_domains: None,
            import_settings: true,
            import_custom_caddy: !bundle.custom_caddy.trim().is_empty(),
            import_telegram: bundle.telegram.is_some(),
        });
        backup::apply_import(&state.store, &state.caddy, bundle, opts)
            .await
            .map_err(|e| ApiError::bad_request(e.to_string()))?;

        state.store.set_setting("admin_password_hash", &pw_hash)?;
        state.store.set_setting("vps_public_ip", &ip)?;
        state.store.set_setting("panel_domain", &panel_domain)?;
        state.store.set_setting(
            "global_disable_http3",
            if req.global_disable_http3 {
                "true"
            } else {
                "false"
            },
        )?;
        state.store.set_setting("setup_completed", "true")?;
    } else {
        state.store.set_setting("admin_password_hash", &pw_hash)?;
        state.store.set_setting("vps_public_ip", &ip)?;
        state.store.set_setting("panel_domain", &panel_domain)?;
        state.store.set_setting(
            "global_disable_http3",
            if req.global_disable_http3 {
                "true"
            } else {
                "false"
            },
        )?;
        state.store.set_setting("setup_completed", "true")?;

        // Sync Caddy (best-effort if panel_domain was set; report error if invalid)
        let updated_settings = state.store.load_settings()?;
        let all_sites = state.store.with_conn(sites::list_sites)?;
        if let Err(e) = state.caddy.sync(&all_sites, &updated_settings).await {
            tracing::warn!("initial caddy sync warning: {e}");
        }
    }

    let (raw, hashed) = generate_session_token()?;
    state.store.create_session(&hashed)?;
    let jar = jar.add(build_session_cookie(raw));

    Ok((jar, Json(serde_json::json!({ "ok": true }))))
}

fn extract_client_ip(headers: &HeaderMap, addr: SocketAddr) -> String {
    if let Some(real_ip) = headers
        .get("x-real-ip")
        .and_then(|v| v.to_str().ok())
        .map(str::trim)
        .filter(|s| !s.is_empty())
    {
        return real_ip.to_string();
    }
    if let Some(xff) = headers
        .get("x-forwarded-for")
        .and_then(|v| v.to_str().ok())
        .and_then(|s| s.split(',').next())
        .map(str::trim)
        .filter(|s| !s.is_empty())
    {
        return xff.to_string();
    }
    addr.ip().to_string()
}

pub async fn login(
    State(state): State<AppState>,
    ConnectInfo(addr): ConnectInfo<SocketAddr>,
    headers: HeaderMap,
    jar: CookieJar,
    Json(req): Json<LoginRequest>,
) -> Result<(CookieJar, Json<serde_json::Value>), ApiError> {
    let settings = state.store.load_settings()?;
    if !settings.setup_completed {
        return Err(ApiError::bad_request("complete initial setup first"));
    }

    let client_ip = extract_client_ip(&headers, addr);
    if let Some(remaining_secs) = state.login_limiter.check_blocked(&client_ip) {
        let mins = remaining_secs.div_ceil(60);
        return Err(ApiError::too_many_requests(format!(
            "Too many failed attempts. Try again in {mins} min."
        )));
    }

    let stored_hash = state
        .store
        .get_setting("admin_password_hash")?
        .ok_or_else(|| ApiError::internal("admin password not configured"))?;

    if !verify_password(&req.password, &stored_hash) {
        state.login_limiter.record_failure(&client_ip);
        return Err(ApiError::unauthorized("invalid password"));
    }

    state.login_limiter.clear(&client_ip);
    let (raw, hashed) = generate_session_token()?;
    state.store.create_session(&hashed)?;
    let jar = jar.add(build_session_cookie(raw));

    Ok((jar, Json(serde_json::json!({ "ok": true }))))
}

pub async fn logout(
    State(state): State<AppState>,
    jar: CookieJar,
) -> Result<(CookieJar, StatusCode), ApiError> {
    if let Some(c) = jar.get(SESSION_COOKIE_NAME) {
        let _ = state.store.delete_session(&hash_token(c.value()));
    }
    let jar = jar.remove(Cookie::from(SESSION_COOKIE_NAME));
    Ok((jar, StatusCode::NO_CONTENT))
}
