use axum::{
    extract::{Path, State},
    http::StatusCode,
    Json,
};
use reqwest::Client;
use serde::Deserialize;

use crate::api::{ApiError, AuthSession};
use crate::backup;
use crate::monitor::{
    check_single_site,
    checker::{fetch_page_sample, PageSampleResult},
};
use crate::state::AppState;
use crate::storage::sites::{self, Site, SiteInput};

#[derive(Deserialize)]
pub struct ToggleRequest {
    pub enabled: bool,
}

#[derive(Deserialize)]
pub struct FetchSampleRequest {
    #[serde(default)]
    pub domain: String,
    pub upstream: String,
    #[serde(default = "default_sample_scheme")]
    pub upstream_scheme: String,
    #[serde(default = "default_sample_true")]
    pub tls_insecure_skip_verify: bool,
    #[serde(default = "default_sample_host")]
    pub pass_host_header: String,
    #[serde(default)]
    pub health_check_path: String,
}

fn default_sample_scheme() -> String {
    "http".to_string()
}
fn default_sample_true() -> bool {
    true
}
fn default_sample_host() -> String {
    "preserve".to_string()
}

pub async fn fetch_sample(
    _auth: AuthSession,
    Json(req): Json<FetchSampleRequest>,
) -> Result<Json<PageSampleResult>, ApiError> {
    let result = fetch_page_sample(
        &req.domain,
        &req.upstream,
        &req.upstream_scheme,
        req.tls_insecure_skip_verify,
        &req.pass_host_header,
        &req.health_check_path,
    )
    .await
    .map_err(|e| ApiError::bad_request(e.to_string()))?;
    Ok(Json(result))
}

pub async fn list(
    _auth: AuthSession,
    State(state): State<AppState>,
) -> Result<Json<Vec<Site>>, ApiError> {
    let list = state.store.with_conn(sites::list_sites)?;
    Ok(Json(list))
}

fn spawn_delayed_site_check(state: AppState, site: Site) {
    tokio::spawn(async move {
        // Brief pause so Caddy finishes reloading/cert check first
        tokio::time::sleep(std::time::Duration::from_millis(1200)).await;
        let strict = Client::builder()
            .redirect(reqwest::redirect::Policy::none())
            .timeout(std::time::Duration::from_secs(10))
            .build();
        let insecure = Client::builder()
            .danger_accept_invalid_certs(true)
            .redirect(reqwest::redirect::Policy::none())
            .timeout(std::time::Duration::from_secs(10))
            .build();
        if let (Ok(s), Ok(i)) = (strict, insecure) {
            check_single_site(&state, &s, &i, &site, true).await;
        }
    });
}

pub async fn create(
    _auth: AuthSession,
    State(state): State<AppState>,
    Json(input): Json<SiteInput>,
) -> Result<(StatusCode, Json<Site>), ApiError> {
    let created = state
        .store
        .with_conn(|c| sites::create_site(c, input))
        .map_err(|e| ApiError::bad_request(e.to_string()))?;

    let settings = state.store.load_settings()?;
    let all_sites = state.store.with_conn(sites::list_sites)?;
    if let Err(err) = state.caddy.sync(&all_sites, &settings).await {
        // Roll back DB insert so broken Caddy config never persists
        let _ = state.store.with_conn(|c| sites::delete_site(c, &created.id));
        return Err(ApiError::bad_request(err.to_string()));
    }

    if created.enabled {
        spawn_delayed_site_check(state.clone(), created.clone());
    }
    backup::spawn_auto_backup_if_enabled(state, "site_added");

    Ok((StatusCode::CREATED, Json(created)))
}

pub async fn update(
    _auth: AuthSession,
    State(state): State<AppState>,
    Path(id): Path<String>,
    Json(input): Json<SiteInput>,
) -> Result<Json<Site>, ApiError> {
    let previous = state
        .store
        .with_conn(|c| sites::get_site(c, &id))?
        .ok_or_else(|| ApiError::not_found("site not found"))?;

    let updated = state
        .store
        .with_conn(|c| sites::update_site(c, &id, input))
        .map_err(|e| ApiError::bad_request(e.to_string()))?;

    let settings = state.store.load_settings()?;
    let all_sites = state.store.with_conn(sites::list_sites)?;
    if let Err(err) = state.caddy.sync(&all_sites, &settings).await {
        // Roll back to previous state
        let rollback = SiteInput {
            domain: previous.domain,
            upstream: previous.upstream,
            enabled: previous.enabled,
            upstream_scheme: previous.upstream_scheme,
            tls_insecure_skip_verify: previous.tls_insecure_skip_verify,
            pass_host_header: previous.pass_host_header,
            disable_http3: previous.disable_http3,
            enable_compression: previous.enable_compression,
            redirect_www: Some(previous.redirect_www),
            health_check_path: previous.health_check_path,
            health_check_keyword: previous.health_check_keyword,
            custom_directives: previous.custom_directives,
        };
        let _ = state.store.with_conn(|c| sites::update_site(c, &id, rollback));
        return Err(ApiError::bad_request(err.to_string()));
    }

    if updated.enabled {
        spawn_delayed_site_check(state.clone(), updated.clone());
    }
    backup::spawn_auto_backup_if_enabled(state, "site_updated");

    Ok(Json(updated))
}

pub async fn toggle(
    _auth: AuthSession,
    State(state): State<AppState>,
    Path(id): Path<String>,
    Json(req): Json<ToggleRequest>,
) -> Result<Json<Site>, ApiError> {
    let previous = state
        .store
        .with_conn(|c| sites::get_site(c, &id))?
        .ok_or_else(|| ApiError::not_found("site not found"))?;

    let updated = state
        .store
        .with_conn(|c| sites::set_site_enabled(c, &id, req.enabled))?;

    let settings = state.store.load_settings()?;
    let all_sites = state.store.with_conn(sites::list_sites)?;
    if let Err(err) = state.caddy.sync(&all_sites, &settings).await {
        let _ = state
            .store
            .with_conn(|c| sites::set_site_enabled(c, &id, previous.enabled));
        return Err(ApiError::bad_request(err.to_string()));
    }

    if updated.enabled {
        spawn_delayed_site_check(state.clone(), updated.clone());
    }
    backup::spawn_auto_backup_if_enabled(state, "site_toggled");

    Ok(Json(updated))
}

pub async fn remove(
    _auth: AuthSession,
    State(state): State<AppState>,
    Path(id): Path<String>,
) -> Result<StatusCode, ApiError> {
    let exists = state.store.with_conn(|c| sites::get_site(c, &id))?;
    if exists.is_none() {
        return Err(ApiError::not_found("site not found"));
    }

    // Validate & apply Caddy config without the target site BEFORE deleting from SQLite
    // so a broken custom.caddy or reload failure never leaves DB and Caddy out of sync.
    let settings = state.store.load_settings()?;
    let remaining_sites: Vec<Site> = state
        .store
        .with_conn(sites::list_sites)?
        .into_iter()
        .filter(|s| s.id != id)
        .collect();
    state
        .caddy
        .sync(&remaining_sites, &settings)
        .await
        .map_err(|e| ApiError::bad_request(e.to_string()))?;

    state.store.with_conn(|c| sites::delete_site(c, &id))?;
    backup::spawn_auto_backup_if_enabled(state, "site_deleted");

    Ok(StatusCode::NO_CONTENT)
}

pub async fn check_now(
    _auth: AuthSession,
    State(state): State<AppState>,
    Path(id): Path<String>,
) -> Result<Json<Site>, ApiError> {
    let site = state
        .store
        .with_conn(|c| sites::get_site(c, &id))?
        .ok_or_else(|| ApiError::not_found("site not found"))?;

    let strict = Client::builder()
        .redirect(reqwest::redirect::Policy::none())
        .timeout(std::time::Duration::from_secs(10))
        .build()
        .map_err(|e| ApiError::internal(e.to_string()))?;
    let insecure = Client::builder()
        .danger_accept_invalid_certs(true)
        .redirect(reqwest::redirect::Policy::none())
        .timeout(std::time::Duration::from_secs(10))
        .build()
        .map_err(|e| ApiError::internal(e.to_string()))?;

    check_single_site(&state, &strict, &insecure, &site, true).await;

    let refreshed = state
        .store
        .with_conn(|c| sites::get_site(c, &id))?
        .ok_or_else(|| ApiError::not_found("site not found"))?;
    Ok(Json(refreshed))
}
