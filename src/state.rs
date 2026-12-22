use std::sync::Arc;
use tokio::sync::RwLock;

use crate::auth::LoginRateLimiter;
use crate::caddy::CaddyManager;
use crate::config::AppConfig;
use crate::notify::MultiNotifier;
use crate::storage::Store;
use crate::updater::CachedUpdate;

#[derive(Clone)]
pub struct AppState {
    pub config: AppConfig,
    pub store: Store,
    pub caddy: CaddyManager,
    pub notifier: MultiNotifier,
    pub http_client: reqwest::Client,
    pub update_cache: Arc<RwLock<Option<CachedUpdate>>>,
    pub login_limiter: LoginRateLimiter,
}
