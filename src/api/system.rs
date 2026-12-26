use axum::{
    extract::{Query, State},
    http::{header, HeaderMap, HeaderValue},
    response::IntoResponse,
    Json,
};
use serde::{Deserialize, Serialize};

use crate::api::{ApiError, AuthSession};
use crate::auth::{hash_password, verify_password};
use crate::backup::{self, BackupBundle, ImportOptions, ImportSummary};
use crate::caddy::{render::render_all, CaddyStatus};
use crate::config::VERSION;
use crate::monitor::dns::{check_dns, detect_public_ip, DnsCheckResult};
use crate::state::AppState;
use crate::storage::{settings::PublicSettings, sites};

#[derive(Serialize)]
pub struct SystemStatusResponse {
    pub version: &'static str,
    pub github_repo: String,
    pub caddy: CaddyStatus,
    pub settings: PublicSettings,
}

#[derive(Deserialize)]
pub struct UpdateSettingsRequest {
    pub vps_public_ip: Option<String>,
    pub panel_domain: Option<String>,
    pub global_disable_http3: Option<bool>,
    pub monitor_interval_secs: Option<u64>,
    pub failure_threshold: Option<u32>,
    pub telegram_notify_updates: Option<bool>,
    pub current_password: Option<String>,
    pub new_password: Option<String>,
}

#[derive(Deserialize)]
pub struct DnsQuery {
    pub domain: String,
}

#[derive(Deserialize)]
pub struct ImportBackupRequest {
    pub backup: BackupBundle,
    #[serde(default)]
    pub options: ImportOptions,
}

pub async fn status(
    _auth: AuthSession,
    State(state): State<AppState>,
) -> Result<Json<SystemStatusResponse>, ApiError> {
    let settings = state.store.load_settings()?;
    let caddy = state.caddy.status().await;

    Ok(Json(SystemStatusResponse {
        version: VERSION,
        github_repo: state.config.github_repo.clone(),
        caddy,
        settings: PublicSettings::from(&settings),
    }))
}

pub(crate) fn normalize_panel_domain(raw: &str) -> Result<String, ApiError> {
    let clean = raw
        .trim()
        .trim_start_matches("https://")
        .trim_start_matches("http://")
        .trim_end_matches('/')
        .to_lowercase();
    if !clean.is_empty()
        && (clean.contains(char::is_whitespace)
            || clean.contains('/')
            || clean.contains('{')
            || clean.contains('}'))
    {
        return Err(ApiError::bad_request("invalid panel domain"));
    }
    Ok(clean)
}

pub async fn update_settings(
    _auth: AuthSession,
    State(state): State<AppState>,
    Json(req): Json<UpdateSettingsRequest>,
) -> Result<Json<PublicSettings>, ApiError> {
    let new_pw_hash = if let Some(new_pw) = req.new_password.as_deref().filter(|s| !s.is_empty()) {
        if new_pw.len() < 6 {
            return Err(ApiError::bad_request(
                "new password must be at least 6 characters",
            ));
        }
        let cur_pw = req
            .current_password
            .as_deref()
            .ok_or_else(|| ApiError::bad_request("current_password is required"))?;
        let stored_hash = state
            .store
            .get_setting("admin_password_hash")?
            .ok_or_else(|| ApiError::internal("admin password missing"))?;
        if !verify_password(cur_pw, &stored_hash) {
            return Err(ApiError::unauthorized("current password is incorrect"));
        }
        Some(hash_password(new_pw)?)
    } else {
        None
    };

    let mut candidate = state.store.load_settings()?;
    let mut caddy_needs_sync = false;

    let clean_domain = match req.panel_domain {
        Some(domain) => {
            let clean = normalize_panel_domain(&domain)?;
            candidate.panel_domain = clean.clone();
            caddy_needs_sync = true;
            Some(clean)
        }
        None => None,
    };
    if let Some(disable_h3) = req.global_disable_http3 {
        candidate.global_disable_http3 = disable_h3;
        caddy_needs_sync = true;
    }

    // Validate & apply Caddy config BEFORE mutating SQLite so a broken custom.caddy
    // or invalid panel domain never leaves DB and Caddy out of sync.
    if caddy_needs_sync {
        let all_sites = state.store.with_conn(sites::list_sites)?;
        state
            .caddy
            .sync(&all_sites, &candidate)
            .await
            .map_err(|e| ApiError::bad_request(e.to_string()))?;
    }

    if let Some(new_hash) = new_pw_hash {
        state.store.set_setting("admin_password_hash", &new_hash)?;
    }
    if let Some(ip) = req.vps_public_ip {
        state.store.set_setting("vps_public_ip", ip.trim())?;
    }
    if let Some(clean) = clean_domain {
        state.store.set_setting("panel_domain", &clean)?;
    }
    if let Some(disable_h3) = req.global_disable_http3 {
        state.store.set_setting(
            "global_disable_http3",
            if disable_h3 { "true" } else { "false" },
        )?;
    }
    if let Some(interval) = req.monitor_interval_secs {
        let clamped = interval.clamp(15, 3600);
        state
            .store
            .set_setting("monitor_interval_secs", &clamped.to_string())?;
    }
    if let Some(threshold) = req.failure_threshold {
        let clamped = threshold.clamp(1, 10);
        state
            .store
            .set_setting("failure_threshold", &clamped.to_string())?;
    }
    if let Some(notify_updates) = req.telegram_notify_updates {
        state.store.set_setting(
            "telegram_notify_updates",
            if notify_updates { "true" } else { "false" },
        )?;
    }

    let updated = state.store.load_settings()?;
    Ok(Json(PublicSettings::from(&updated)))
}

pub async fn detect_ip(
    _auth: AuthSession,
    State(state): State<AppState>,
) -> Result<Json<serde_json::Value>, ApiError> {
    let ip = detect_public_ip(&state.http_client)
        .await
        .ok_or_else(|| ApiError::internal("could not auto-detect public IP"))?;
    state.store.set_setting("vps_public_ip", &ip)?;
    Ok(Json(serde_json::json!({ "vps_public_ip": ip })))
}

pub async fn sync_caddy(
    _auth: AuthSession,
    State(state): State<AppState>,
) -> Result<Json<serde_json::Value>, ApiError> {
    let settings = state.store.load_settings()?;
    let all_sites = state.store.with_conn(sites::list_sites)?;
    state
        .caddy
        .sync(&all_sites, &settings)
        .await
        .map_err(|e| ApiError::bad_request(e.to_string()))?;
    Ok(Json(serde_json::json!({ "ok": true })))
}

pub async fn preview_caddyfile(
    _auth: AuthSession,
    State(state): State<AppState>,
) -> Result<Json<serde_json::Value>, ApiError> {
    let settings = state.store.load_settings()?;
    let all_sites = state.store.with_conn(sites::list_sites)?;
    let custom = std::fs::read_to_string(state.config.custom_caddy_path()).unwrap_or_default();
    let rendered = render_all(
        &all_sites,
        &settings,
        &state.config.panel_upstream(),
        &state.config.sites_dir().to_string_lossy(),
        &state.config.custom_caddy_path().to_string_lossy(),
        &custom,
    );
    Ok(Json(serde_json::json!({
        "caddyfile": rendered.combined_caddyfile,
        "path": state.config.caddyfile_path().to_string_lossy()
    })))
}

pub async fn dns_check(
    _auth: AuthSession,
    State(state): State<AppState>,
    Query(query): Query<DnsQuery>,
) -> Result<Json<DnsCheckResult>, ApiError> {
    if query.domain.trim().is_empty() {
        return Err(ApiError::bad_request("domain is required"));
    }
    let settings = state.store.load_settings()?;
    let result = check_dns(&state.http_client, &query.domain, &settings.vps_public_ip).await;
    Ok(Json(result))
}

pub async fn export_backup(
    _auth: AuthSession,
    State(state): State<AppState>,
) -> Result<impl IntoResponse, ApiError> {
    let bundle = backup::build_backup(&state.store, &state.config.custom_caddy_path())?;
    let json = serde_json::to_string_pretty(&bundle)
        .map_err(|e| ApiError::internal(e.to_string()))?;
    let filename = backup::backup_filename();
    let mut headers = HeaderMap::new();
    headers.insert(
        header::CONTENT_TYPE,
        HeaderValue::from_static("application/json; charset=utf-8"),
    );
    if let Ok(disp) = HeaderValue::from_str(&format!("attachment; filename=\"{filename}\"")) {
        headers.insert(header::CONTENT_DISPOSITION, disp);
    }
    Ok((headers, format!("{json}\n")))
}

pub async fn import_backup(
    _auth: AuthSession,
    State(state): State<AppState>,
    Json(req): Json<ImportBackupRequest>,
) -> Result<Json<ImportSummary>, ApiError> {
    let summary = backup::apply_import(&state.store, &state.caddy, req.backup, req.options)
        .await
        .map_err(|e| ApiError::bad_request(e.to_string()))?;
    Ok(Json(summary))
}

pub async fn send_backup_telegram(
    _auth: AuthSession,
    State(state): State<AppState>,
) -> Result<Json<serde_json::Value>, ApiError> {
    let sites = backup::send_backup_to_telegram(
        &state.store,
        &state.config,
        &state.notifier,
        Some("manual"),
    )
    .await
    .map_err(|e| ApiError::bad_request(e.to_string()))?;
    Ok(Json(serde_json::json!({ "ok": true, "sites": sites })))
}
