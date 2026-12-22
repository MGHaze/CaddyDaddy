use std::time::{Duration, Instant};
use axum::{
    extract::{Query, State},
    Json,
};
use serde::Deserialize;

use crate::api::{ApiError, AuthSession};
use crate::state::AppState;
use crate::updater::{check_latest_release, download_and_replace_self, CachedUpdate, UpdateInfo};

#[derive(Deserialize)]
pub struct CheckQuery {
    #[serde(default)]
    pub force: bool,
}

const CACHE_TTL_SECS: u64 = 6 * 3600;

pub async fn check(
    _auth: AuthSession,
    State(state): State<AppState>,
    Query(q): Query<CheckQuery>,
) -> Result<Json<UpdateInfo>, ApiError> {
    if !q.force {
        let guard = state.update_cache.read().await;
        if let Some(cached) = guard.as_ref() {
            if cached.fetched_at.elapsed() < Duration::from_secs(CACHE_TTL_SECS) {
                return Ok(Json(cached.info.clone()));
            }
        }
    }

    let info = check_latest_release(&state.config.github_repo).await;
    {
        let mut guard = state.update_cache.write().await;
        *guard = Some(CachedUpdate {
            info: info.clone(),
            fetched_at: Instant::now(),
        });
    }

    Ok(Json(info))
}

pub async fn apply(
    _auth: AuthSession,
    State(state): State<AppState>,
) -> Result<Json<serde_json::Value>, ApiError> {
    let info = check_latest_release(&state.config.github_repo).await;
    if !info.update_available {
        return Err(ApiError::bad_request("already on the latest version"));
    }

    let new_ver = download_and_replace_self(&info)
        .await
        .map_err(|e| ApiError::internal(e.to_string()))?;

    // Exit cleanly after sending HTTP response so systemd restarts ONLY CaddyDaddy
    // (Caddy itself remains completely untouched).
    let service_name = state.config.service_name.clone();
    tokio::spawn(async move {
        tokio::time::sleep(Duration::from_millis(600)).await;
        tracing::info!("Update applied; restarting {service_name}...");
        std::process::exit(0);
    });

    Ok(Json(serde_json::json!({
        "ok": true,
        "updated_to": new_ver,
        "restarting": true
    })))
}
