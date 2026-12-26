use axum::{extract::State, http::StatusCode, Json};
use serde::Deserialize;

use crate::api::{ApiError, AuthSession};
use crate::notify::telegram::PairedChat;
use crate::state::AppState;
use crate::storage::settings::PublicSettings;

#[derive(Deserialize)]
pub struct PairRequest {
    pub bot_token: String,
}

#[derive(Deserialize)]
pub struct SaveTelegramRequest {
    pub bot_token: Option<String>,
    pub chat_id: Option<String>,
    pub enabled: bool,
    pub notify_updates: Option<bool>,
    pub auto_backup: Option<bool>,
}

pub async fn pair(
    _auth: AuthSession,
    State(state): State<AppState>,
    Json(req): Json<PairRequest>,
) -> Result<Json<PairedChat>, ApiError> {
    let token = req.bot_token.trim();
    if token.is_empty() || !token.contains(':') {
        return Err(ApiError::bad_request("invalid BotFather token format"));
    }

    let paired = state
        .notifier
        .telegram
        .pair_chat(token, 60)
        .await
        .map_err(|e| ApiError::bad_request(e.to_string()))?;

    state.store.set_setting("telegram_bot_token", token)?;
    state
        .store
        .set_setting("telegram_chat_id", &paired.chat_id)?;
    state.store.set_setting("telegram_enabled", "true")?;

    Ok(Json(paired))
}

pub async fn save(
    _auth: AuthSession,
    State(state): State<AppState>,
    Json(req): Json<SaveTelegramRequest>,
) -> Result<Json<PublicSettings>, ApiError> {
    if let Some(tok) = req.bot_token.as_deref().filter(|s| !s.trim().is_empty()) {
        state.store.set_setting("telegram_bot_token", tok.trim())?;
    }
    if let Some(cid) = req.chat_id {
        state.store.set_setting("telegram_chat_id", cid.trim())?;
    }
    state.store.set_setting(
        "telegram_enabled",
        if req.enabled { "true" } else { "false" },
    )?;
    if let Some(nu) = req.notify_updates {
        state.store.set_setting(
            "telegram_notify_updates",
            if nu { "true" } else { "false" },
        )?;
    }
    if let Some(ab) = req.auto_backup {
        state.store.set_setting(
            "telegram_auto_backup",
            if ab { "true" } else { "false" },
        )?;
    }

    let updated = state.store.load_settings()?;
    Ok(Json(PublicSettings::from(&updated)))
}

pub async fn test(
    _auth: AuthSession,
    State(state): State<AppState>,
) -> Result<Json<serde_json::Value>, ApiError> {
    let settings = state.store.load_settings()?;
    if settings.telegram_bot_token.is_empty() || settings.telegram_chat_id.is_empty() {
        return Err(ApiError::bad_request("Telegram bot is not configured yet"));
    }

    state
        .notifier
        .telegram
        .send_message(
            &settings.telegram_bot_token,
            &settings.telegram_chat_id,
            "🔔 <b>CaddyDaddy test notification</b>\nAlerts are working properly!",
        )
        .await
        .map_err(|e| ApiError::bad_request(e.to_string()))?;

    Ok(Json(serde_json::json!({ "ok": true })))
}

pub async fn disconnect(
    _auth: AuthSession,
    State(state): State<AppState>,
) -> Result<StatusCode, ApiError> {
    state.store.set_setting("telegram_bot_token", "")?;
    state.store.set_setting("telegram_chat_id", "")?;
    state.store.set_setting("telegram_enabled", "false")?;
    Ok(StatusCode::NO_CONTENT)
}
