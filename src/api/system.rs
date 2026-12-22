use axum::{
    extract::{Query, State},
    Json,
};
use serde::{Deserialize, Serialize};

use crate::api::{ApiError, AuthSession};
use crate::auth::{hash_password, verify_password};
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

pub async fn update_settings(
    _auth: AuthSession,
    State(state): State<AppState>,
    Json(req): Json<UpdateSettingsRequest>,
) -> Result<Json<PublicSettings>, ApiError> {
    let mut caddy_needs_sync = false;

    if let Some(new_pw) = req.new_password.as_deref().filter(|s| !s.is_empty()) {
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
        let new_hash = hash_password(new_pw)?;
        state.store.set_setting("admin_password_hash", &new_hash)?;
    }

    if let Some(ip) = req.vps_public_ip {
        state.store.set_setting("vps_public_ip", ip.trim())?;
    }
    if let Some(domain) = req.panel_domain {
        let clean = domain
            .trim()
            .trim_start_matches("https://")
            .trim_start_matches("http://")
            .trim_end_matches('/')
            .to_lowercase();
        state.store.set_setting("panel_domain", &clean)?;
        caddy_needs_sync = true;
    }
    if let Some(disable_h3) = req.global_disable_http3 {
        state.store.set_setting(
            "global_disable_http3",
            if disable_h3 { "true" } else { "false" },
        )?;
        caddy_needs_sync = true;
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
    if caddy_needs_sync {
        let all_sites = state.store.with_conn(sites::list_sites)?;
        state
            .caddy
            .sync(&all_sites, &updated)
            .await
            .map_err(|e| ApiError::bad_request(e.to_string()))?;
    }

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
