pub mod auth;
pub mod sites;
pub mod system;
pub mod telegram;
pub mod update;

use axum::{
    extract::{FromRequestParts, Request},
    http::{header, request::Parts, StatusCode},
    response::{IntoResponse, Response},
    routing::{get, patch, post, put},
    Json, Router,
};
use axum_extra::extract::CookieJar;
use rust_embed::Embed;
use serde_json::json;
use tower_http::trace::TraceLayer;

use crate::auth::{hash_token, SESSION_COOKIE_NAME};
use crate::config::VERSION;
use crate::state::AppState;

#[derive(Embed)]
#[folder = "web/dist"]
struct WebAssets;

#[derive(Debug)]
pub struct ApiError {
    pub status: StatusCode,
    pub message: String,
}

impl ApiError {
    pub fn bad_request(msg: impl Into<String>) -> Self {
        Self {
            status: StatusCode::BAD_REQUEST,
            message: msg.into(),
        }
    }

    pub fn unauthorized(msg: impl Into<String>) -> Self {
        Self {
            status: StatusCode::UNAUTHORIZED,
            message: msg.into(),
        }
    }

    pub fn too_many_requests(msg: impl Into<String>) -> Self {
        Self {
            status: StatusCode::TOO_MANY_REQUESTS,
            message: msg.into(),
        }
    }

    pub fn not_found(msg: impl Into<String>) -> Self {
        Self {
            status: StatusCode::NOT_FOUND,
            message: msg.into(),
        }
    }

    pub fn internal(msg: impl Into<String>) -> Self {
        Self {
            status: StatusCode::INTERNAL_SERVER_ERROR,
            message: msg.into(),
        }
    }
}

impl From<anyhow::Error> for ApiError {
    fn from(err: anyhow::Error) -> Self {
        Self::internal(err.to_string())
    }
}

impl IntoResponse for ApiError {
    fn into_response(self) -> Response {
        (self.status, Json(json!({ "error": self.message }))).into_response()
    }
}

pub struct AuthSession;

impl FromRequestParts<AppState> for AuthSession {
    type Rejection = ApiError;

    async fn from_request_parts(
        parts: &mut Parts,
        state: &AppState,
    ) -> Result<Self, Self::Rejection> {
        let jar = CookieJar::from_headers(&parts.headers);
        let Some(cookie) = jar.get(SESSION_COOKIE_NAME) else {
            return Err(ApiError::unauthorized("authentication required"));
        };
        let hashed = hash_token(cookie.value());
        let valid = state
            .store
            .verify_session(&hashed)
            .map_err(|e| ApiError::internal(e.to_string()))?;
        if !valid {
            return Err(ApiError::unauthorized("invalid or expired session"));
        }
        Ok(AuthSession)
    }
}

async fn health() -> impl IntoResponse {
    Json(json!({
        "status": "ok",
        "version": VERSION
    }))
}

async fn serve_spa(req: Request) -> Response {
    let raw_path = req.uri().path().trim_start_matches('/');
    if raw_path.starts_with("api/") {
        return ApiError::not_found("API endpoint not found").into_response();
    }

    let path = if raw_path.is_empty() {
        "index.html"
    } else {
        raw_path
    };

    if let Some(file) = WebAssets::get(path) {
        let mime = mime_guess::from_path(path).first_or_octet_stream();
        return ([(header::CONTENT_TYPE, mime.as_ref())], file.data).into_response();
    }

    // SPA fallback to index.html
    if let Some(index) = WebAssets::get("index.html") {
        return ([(header::CONTENT_TYPE, "text/html; charset=utf-8")], index.data).into_response();
    }

    (StatusCode::NOT_FOUND, "Frontend assets not embedded").into_response()
}

pub fn router(state: AppState) -> Router {
    Router::new()
        .route("/api/health", get(health))
        .route("/api/auth/status", get(auth::status))
        .route("/api/auth/setup", post(auth::setup))
        .route("/api/auth/login", post(auth::login))
        .route("/api/auth/logout", post(auth::logout))
        .route("/api/system/status", get(system::status))
        .route("/api/system/settings", put(system::update_settings))
        .route("/api/system/detect-ip", post(system::detect_ip))
        .route("/api/system/sync", post(system::sync_caddy))
        .route("/api/system/caddyfile", get(system::preview_caddyfile))
        .route("/api/backup/export", get(system::export_backup))
        .route("/api/backup/import", post(system::import_backup))
        .route("/api/backup/telegram", post(system::send_backup_telegram))
        .route("/api/dns-check", get(system::dns_check))
        .route("/api/sites", get(sites::list).post(sites::create))
        .route("/api/sites/fetch-sample", post(sites::fetch_sample))
        .route(
            "/api/sites/{id}",
            put(sites::update).delete(sites::remove),
        )
        .route("/api/sites/{id}/toggle", patch(sites::toggle))
        .route("/api/sites/{id}/check", post(sites::check_now))
        .route("/api/telegram", put(telegram::save).delete(telegram::disconnect))
        .route("/api/telegram/pair", post(telegram::pair))
        .route("/api/telegram/test", post(telegram::test))
        .route("/api/update/check", get(update::check))
        .route("/api/update/apply", post(update::apply))
        .fallback(serve_spa)
        .layer(TraceLayer::new_for_http())
        .with_state(state)
}
