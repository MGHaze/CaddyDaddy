use std::collections::{HashMap, HashSet};
use std::path::Path;

use anyhow::{anyhow, Result};
use chrono::Utc;
use serde::{Deserialize, Serialize};
use tracing::warn;

use crate::caddy::CaddyManager;
use crate::config::{AppConfig, VERSION};
use crate::notify::MultiNotifier;
use crate::state::AppState;
use crate::storage::{
    settings::AppSettings,
    sites::{self, is_apex_domain, Site, SiteInput},
    Store,
};

pub const BACKUP_SCHEMA_VERSION: u32 = 1;

const DEFAULT_CUSTOM_CADDY_HEADER: &str =
    "# Add your custom Caddyfile directives here. CaddyDaddy will never overwrite this file.";

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct BackupBundle {
    pub schema_version: u32,
    #[serde(default)]
    pub app_version: String,
    #[serde(default)]
    pub exported_at: String,
    #[serde(default)]
    pub settings: BackupSettings,
    #[serde(default)]
    pub telegram: Option<BackupTelegram>,
    #[serde(default)]
    pub custom_caddy: String,
    #[serde(default)]
    pub sites: Vec<BackupSite>,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
pub struct BackupSettings {
    #[serde(default)]
    pub panel_domain: String,
    #[serde(default)]
    pub global_disable_http3: bool,
    #[serde(default = "default_monitor_interval")]
    pub monitor_interval_secs: u64,
    #[serde(default = "default_failure_threshold")]
    pub failure_threshold: u32,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
pub struct BackupTelegram {
    #[serde(default)]
    pub bot_token: String,
    #[serde(default)]
    pub chat_id: String,
    #[serde(default)]
    pub enabled: bool,
    #[serde(default = "default_true")]
    pub notify_updates: bool,
    #[serde(default)]
    pub auto_backup: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct BackupSite {
    pub domain: String,
    pub upstream: String,
    #[serde(default = "default_true")]
    pub enabled: bool,
    #[serde(default = "default_https")]
    pub upstream_scheme: String,
    #[serde(default = "default_true")]
    pub tls_insecure_skip_verify: bool,
    #[serde(default = "default_preserve")]
    pub pass_host_header: String,
    #[serde(default)]
    pub disable_http3: Option<bool>,
    #[serde(default = "default_true")]
    pub enable_compression: bool,
    #[serde(default)]
    pub redirect_www: Option<bool>,
    #[serde(default = "default_root_path")]
    pub health_check_path: String,
    #[serde(default)]
    pub health_check_keyword: String,
    #[serde(default)]
    pub custom_directives: String,
}

#[derive(Debug, Clone, Deserialize)]
pub struct ImportOptions {
    /// "merge" (default) | "replace"
    #[serde(default = "default_merge")]
    pub mode: String,
    /// When Some, only import sites whose normalized domain is in this list.
    /// When None, import every site in the bundle.
    #[serde(default)]
    pub selected_domains: Option<Vec<String>>,
    #[serde(default)]
    pub import_settings: bool,
    #[serde(default)]
    pub import_custom_caddy: bool,
    #[serde(default)]
    pub import_telegram: bool,
}

impl Default for ImportOptions {
    fn default() -> Self {
        Self {
            mode: "merge".to_string(),
            selected_domains: None,
            import_settings: false,
            import_custom_caddy: false,
            import_telegram: false,
        }
    }
}

#[derive(Debug, Clone, Serialize)]
pub struct ImportSummary {
    pub added: usize,
    pub updated: usize,
    pub removed: usize,
    pub settings_applied: bool,
    pub custom_caddy_applied: bool,
    pub telegram_applied: bool,
}

fn default_true() -> bool {
    true
}
fn default_https() -> String {
    "https".to_string()
}
fn default_preserve() -> String {
    "preserve".to_string()
}
fn default_root_path() -> String {
    "/".to_string()
}
fn default_monitor_interval() -> u64 {
    60
}
fn default_failure_threshold() -> u32 {
    2
}
fn default_merge() -> String {
    "merge".to_string()
}

impl From<&Site> for BackupSite {
    fn from(s: &Site) -> Self {
        Self {
            domain: s.domain.clone(),
            upstream: s.upstream.clone(),
            enabled: s.enabled,
            upstream_scheme: s.upstream_scheme.clone(),
            tls_insecure_skip_verify: s.tls_insecure_skip_verify,
            pass_host_header: s.pass_host_header.clone(),
            disable_http3: s.disable_http3,
            enable_compression: s.enable_compression,
            redirect_www: Some(s.redirect_www),
            health_check_path: s.health_check_path.clone(),
            health_check_keyword: s.health_check_keyword.clone(),
            custom_directives: s.custom_directives.clone(),
        }
    }
}

impl From<BackupSite> for SiteInput {
    fn from(b: BackupSite) -> Self {
        Self {
            domain: b.domain,
            upstream: b.upstream,
            enabled: b.enabled,
            upstream_scheme: b.upstream_scheme,
            tls_insecure_skip_verify: b.tls_insecure_skip_verify,
            pass_host_header: b.pass_host_header,
            disable_http3: b.disable_http3,
            enable_compression: b.enable_compression,
            redirect_www: b.redirect_www,
            health_check_path: b.health_check_path,
            health_check_keyword: b.health_check_keyword,
            custom_directives: b.custom_directives,
        }
    }
}

fn read_meaningful_custom_caddy(path: &Path) -> String {
    let raw = std::fs::read_to_string(path).unwrap_or_default();
    let meaningful = raw
        .lines()
        .any(|l| {
            let t = l.trim();
            !t.is_empty() && t != DEFAULT_CUSTOM_CADDY_HEADER
        });
    if meaningful {
        raw
    } else {
        String::new()
    }
}

/// Builds a portable JSON backup bundle.
/// Intentionally excludes `vps_public_ip`, `admin_password_hash`, sessions, and transient monitor metrics.
pub fn build_backup(store: &Store, custom_caddy_path: &Path) -> Result<BackupBundle> {
    let settings = store.load_settings()?;
    let all_sites = store.with_conn(sites::list_sites)?;
    let custom_caddy = read_meaningful_custom_caddy(custom_caddy_path);

    let telegram = if !settings.telegram_bot_token.is_empty() || !settings.telegram_chat_id.is_empty()
    {
        Some(BackupTelegram {
            bot_token: settings.telegram_bot_token.clone(),
            chat_id: settings.telegram_chat_id.clone(),
            enabled: settings.telegram_enabled,
            notify_updates: settings.telegram_notify_updates,
            auto_backup: settings.telegram_auto_backup,
        })
    } else {
        None
    };

    Ok(BackupBundle {
        schema_version: BACKUP_SCHEMA_VERSION,
        app_version: VERSION.to_string(),
        exported_at: Utc::now().to_rfc3339(),
        settings: BackupSettings {
            panel_domain: settings.panel_domain,
            global_disable_http3: settings.global_disable_http3,
            monitor_interval_secs: settings.monitor_interval_secs,
            failure_threshold: settings.failure_threshold,
        },
        telegram,
        custom_caddy,
        sites: all_sites.iter().map(BackupSite::from).collect(),
    })
}

fn normalize_panel_domain_str(raw: &str) -> Result<String> {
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
        return Err(anyhow!("invalid panel domain in backup"));
    }
    Ok(clean)
}

fn make_candidate_site(input: &SiteInput, existing: Option<&Site>) -> Site {
    let redirect_www = if input.domain.starts_with("www.") {
        false
    } else {
        input
            .redirect_www
            .unwrap_or_else(|| is_apex_domain(&input.domain))
    };
    let mut site = existing.cloned().unwrap_or_else(|| Site {
        id: String::new(),
        domain: input.domain.clone(),
        upstream: input.upstream.clone(),
        enabled: input.enabled,
        upstream_scheme: input.upstream_scheme.clone(),
        tls_insecure_skip_verify: input.tls_insecure_skip_verify,
        pass_host_header: input.pass_host_header.clone(),
        disable_http3: input.disable_http3,
        enable_compression: input.enable_compression,
        redirect_www,
        health_check_path: input.health_check_path.clone(),
        health_check_keyword: input.health_check_keyword.clone(),
        custom_directives: input.custom_directives.clone(),
        extra_json: "{}".into(),
        last_status: "unknown".into(),
        last_http_code: None,
        last_latency_ms: None,
        consecutive_failures: 0,
        down_since: None,
        ssl_expires_at: None,
        ssl_status: "unknown".into(),
        ssl_alert_sent: false,
        last_checked_at: None,
        created_at: String::new(),
        updated_at: String::new(),
    });
    site.domain = input.domain.clone();
    site.upstream = input.upstream.clone();
    site.enabled = input.enabled;
    site.upstream_scheme = input.upstream_scheme.clone();
    site.tls_insecure_skip_verify = input.tls_insecure_skip_verify;
    site.pass_host_header = input.pass_host_header.clone();
    site.disable_http3 = input.disable_http3;
    site.enable_compression = input.enable_compression;
    site.redirect_www = redirect_www;
    site.health_check_path = input.health_check_path.clone();
    site.health_check_keyword = input.health_check_keyword.clone();
    site.custom_directives = input.custom_directives.clone();
    site
}

/// Validates and applies a backup bundle safely:
/// Caddy config (including candidate `custom.caddy`) is validated & loaded BEFORE SQLite is mutated.
pub async fn apply_import(
    store: &Store,
    caddy: &CaddyManager,
    bundle: BackupBundle,
    opts: ImportOptions,
) -> Result<ImportSummary> {
    if bundle.schema_version != BACKUP_SCHEMA_VERSION {
        return Err(anyhow!(
            "unsupported backup schema version: {} (expected {})",
            bundle.schema_version,
            BACKUP_SCHEMA_VERSION
        ));
    }

    let replace_mode = match opts.mode.as_str() {
        "merge" => false,
        "replace" => true,
        other => return Err(anyhow!("invalid import mode '{other}' (expected 'merge' or 'replace')")),
    };

    let selected_filter: Option<HashSet<String>> = opts.selected_domains.map(|list| {
        list.into_iter()
            .map(|d| {
                d.trim()
                    .trim_start_matches("https://")
                    .trim_start_matches("http://")
                    .trim_end_matches('/')
                    .to_lowercase()
            })
            .collect()
    });

    // Normalize & deduplicate selected sites from bundle
    let mut incoming: Vec<SiteInput> = Vec::new();
    let mut seen_domains = HashSet::new();
    for raw_site in bundle.sites {
        let normalized = SiteInput::from(raw_site).normalize()?;
        if let Some(ref allow) = selected_filter {
            if !allow.contains(&normalized.domain) {
                continue;
            }
        }
        if !seen_domains.insert(normalized.domain.clone()) {
            return Err(anyhow!(
                "duplicate domain '{}' in backup",
                normalized.domain
            ));
        }
        incoming.push(normalized);
    }

    let current_settings = store.load_settings()?;
    let current_sites = store.with_conn(sites::list_sites)?;
    let existing_by_domain: HashMap<String, Site> = current_sites
        .iter()
        .map(|s| (s.domain.clone(), s.clone()))
        .collect();

    // Build candidate settings in memory (never overwrite vps_public_ip or admin password)
    let mut candidate_settings: AppSettings = current_settings.clone();
    let mut clean_panel_domain: Option<String> = None;
    if opts.import_settings {
        let pd = normalize_panel_domain_str(&bundle.settings.panel_domain)?;
        candidate_settings.panel_domain = pd.clone();
        candidate_settings.global_disable_http3 = bundle.settings.global_disable_http3;
        candidate_settings.monitor_interval_secs =
            bundle.settings.monitor_interval_secs.clamp(15, 3600);
        candidate_settings.failure_threshold = bundle.settings.failure_threshold.clamp(1, 10);
        clean_panel_domain = Some(pd);
    }

    let telegram_to_apply = if opts.import_telegram {
        bundle.telegram.as_ref().filter(|tg| {
            !tg.bot_token.trim().is_empty() || !tg.chat_id.trim().is_empty()
        })
    } else {
        None
    };

    if let Some(tg) = telegram_to_apply {
        candidate_settings.telegram_bot_token = tg.bot_token.trim().to_string();
        candidate_settings.telegram_chat_id = tg.chat_id.trim().to_string();
        candidate_settings.telegram_enabled = tg.enabled;
        candidate_settings.telegram_notify_updates = tg.notify_updates;
        candidate_settings.telegram_auto_backup = tg.auto_backup;
    }

    // Build candidate site list for Caddy validation
    let mut candidate_sites: Vec<Site> = if replace_mode {
        Vec::new()
    } else {
        current_sites
            .iter()
            .filter(|s| !seen_domains.contains(&s.domain))
            .cloned()
            .collect()
    };

    let mut added = 0usize;
    let mut updated = 0usize;
    for input in &incoming {
        if let Some(existing) = existing_by_domain.get(&input.domain) {
            updated += 1;
            candidate_sites.push(make_candidate_site(input, Some(existing)));
        } else {
            added += 1;
            candidate_sites.push(make_candidate_site(input, None));
        }
    }

    let removed = if replace_mode {
        current_sites
            .iter()
            .filter(|s| !seen_domains.contains(&s.domain))
            .count()
    } else {
        0
    };

    // Validate & apply Caddy config (and custom.caddy if selected) BEFORE mutating SQLite
    let custom_override = if opts.import_custom_caddy {
        Some(bundle.custom_caddy.as_str())
    } else {
        None
    };
    caddy
        .sync_with_custom(&candidate_sites, &candidate_settings, custom_override)
        .await?;

    // Persist sites to SQLite
    store.with_conn(|conn| {
        if replace_mode {
            for s in &current_sites {
                if !seen_domains.contains(&s.domain) {
                    sites::delete_site(conn, &s.id)?;
                }
            }
        }
        for input in incoming {
            if let Some(existing) = existing_by_domain.get(&input.domain) {
                sites::update_site(conn, &existing.id, input)?;
            } else {
                sites::create_site(conn, input)?;
            }
        }
        Ok(())
    })?;

    // Persist settings to SQLite
    if opts.import_settings {
        if let Some(pd) = clean_panel_domain {
            store.set_setting("panel_domain", &pd)?;
        }
        store.set_setting(
            "global_disable_http3",
            if candidate_settings.global_disable_http3 {
                "true"
            } else {
                "false"
            },
        )?;
        store.set_setting(
            "monitor_interval_secs",
            &candidate_settings.monitor_interval_secs.to_string(),
        )?;
        store.set_setting(
            "failure_threshold",
            &candidate_settings.failure_threshold.to_string(),
        )?;
    }

    if let Some(tg) = telegram_to_apply {
        store.set_setting("telegram_bot_token", tg.bot_token.trim())?;
        store.set_setting("telegram_chat_id", tg.chat_id.trim())?;
        store.set_setting("telegram_enabled", if tg.enabled { "true" } else { "false" })?;
        store.set_setting(
            "telegram_notify_updates",
            if tg.notify_updates { "true" } else { "false" },
        )?;
        store.set_setting(
            "telegram_auto_backup",
            if tg.auto_backup { "true" } else { "false" },
        )?;
    }

    Ok(ImportSummary {
        added,
        updated,
        removed,
        settings_applied: opts.import_settings,
        custom_caddy_applied: opts.import_custom_caddy,
        telegram_applied: telegram_to_apply.is_some(),
    })
}

pub fn backup_filename() -> String {
    format!("caddydaddy-backup-{}.json", Utc::now().format("%Y-%m-%d"))
}

pub async fn send_backup_to_telegram(
    store: &Store,
    config: &AppConfig,
    notifier: &MultiNotifier,
    reason: Option<&str>,
) -> Result<usize> {
    let settings = store.load_settings()?;
    if settings.telegram_bot_token.is_empty() || settings.telegram_chat_id.is_empty() {
        return Err(anyhow!("Telegram bot is not configured yet"));
    }

    let bundle = build_backup(store, &config.custom_caddy_path())?;
    let site_count = bundle.sites.len();
    let payload = serde_json::to_vec_pretty(&bundle)?;
    let filename = backup_filename();

    let reason_line = match reason {
        Some(r) if !r.is_empty() => format!("\nTrigger: <code>{r}</code>"),
        _ => String::new(),
    };
    let caption = format!(
        "📦 <b>CaddyDaddy backup</b> (v{VERSION})\nSites: <b>{site_count}</b>{reason_line}"
    );

    notifier
        .telegram
        .send_document(
            &settings.telegram_bot_token,
            &settings.telegram_chat_id,
            &filename,
            &payload,
            &caption,
        )
        .await?;

    Ok(site_count)
}

/// Fire-and-forget Telegram auto-backup triggered after site or config changes when enabled.
pub fn spawn_auto_backup_if_enabled(state: AppState, reason: &'static str) {
    tokio::spawn(async move {
        let Ok(settings) = state.store.load_settings() else {
            return;
        };
        if !settings.telegram_enabled
            || !settings.telegram_auto_backup
            || settings.telegram_bot_token.is_empty()
            || settings.telegram_chat_id.is_empty()
        {
            return;
        }
        if let Err(e) =
            send_backup_to_telegram(&state.store, &state.config, &state.notifier, Some(reason))
                .await
        {
            warn!("auto-backup to Telegram failed: {e}");
        }
    });
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::path::PathBuf;

    fn temp_config(name: &str) -> AppConfig {
        let base = std::env::temp_dir().join(format!(
            "caddydaddy-test-{name}-{}",
            uuid::Uuid::new_v4()
        ));
        AppConfig {
            listen_addr: "127.0.0.1:0".into(),
            data_dir: base.join("data"),
            caddy_dir: base.join("caddy"),
            caddy_admin_url: "http://127.0.0.1:2019".into(),
            mock_caddy: true,
            github_repo: "MGHaze/CaddyDaddy".into(),
            service_name: "caddydaddy".into(),
        }
    }

    #[tokio::test]
    async fn export_and_selective_merge_import_work() {
        let cfg_a = temp_config("export-a");
        let store_a = Store::open_in_memory().unwrap();
        store_a.set_setting("vps_public_ip", "203.0.113.10").unwrap();
        store_a.set_setting("panel_domain", "panel-a.example.com").unwrap();
        store_a.set_setting("global_disable_http3", "true").unwrap();
        store_a.set_setting("telegram_bot_token", "123:secret").unwrap();
        store_a.set_setting("telegram_chat_id", "99999").unwrap();
        store_a.set_setting("telegram_enabled", "true").unwrap();
        store_a.set_setting("telegram_auto_backup", "true").unwrap();

        for (dom, up) in [("one.example.com", "198.51.100.1:443"), ("two.example.com", "198.51.100.2:443")] {
            store_a
                .with_conn(|c| {
                    sites::create_site(
                        c,
                        SiteInput {
                            domain: dom.into(),
                            upstream: up.into(),
                            enabled: true,
                            upstream_scheme: "https".into(),
                            tls_insecure_skip_verify: true,
                            pass_host_header: "preserve".into(),
                            disable_http3: None,
                            enable_compression: true,
                            redirect_www: Some(true),
                            health_check_path: "/".into(),
                            health_check_keyword: "Brand".into(),
                            custom_directives: "".into(),
                        },
                    )
                })
                .unwrap();
        }

        std::fs::create_dir_all(&cfg_a.caddy_dir).unwrap();
        std::fs::write(cfg_a.custom_caddy_path(), "# manual rule\n").unwrap();

        let bundle = build_backup(&store_a, &cfg_a.custom_caddy_path()).unwrap();
        assert_eq!(bundle.schema_version, BACKUP_SCHEMA_VERSION);
        assert_eq!(bundle.sites.len(), 2);
        assert_eq!(bundle.settings.panel_domain, "panel-a.example.com");
        assert!(bundle.telegram.as_ref().unwrap().auto_backup);
        assert!(bundle.custom_caddy.contains("# manual rule"));

        // Import ONLY "two.example.com" into Server B without touching Server B's settings/IP
        let cfg_b = temp_config("import-b");
        let store_b = Store::open_in_memory().unwrap();
        store_b.set_setting("vps_public_ip", "203.0.113.99").unwrap();
        store_b.set_setting("panel_domain", "panel-b.example.com").unwrap();
        let caddy_b = CaddyManager::new(cfg_b.clone()).unwrap();

        let summary = apply_import(
            &store_b,
            &caddy_b,
            bundle.clone(),
            ImportOptions {
                mode: "merge".into(),
                selected_domains: Some(vec!["two.example.com".into()]),
                import_settings: false,
                import_custom_caddy: false,
                import_telegram: false,
            },
        )
        .await
        .unwrap();

        assert_eq!(summary.added, 1);
        assert_eq!(summary.updated, 0);
        assert!(!summary.settings_applied);
        assert!(!summary.telegram_applied);

        let b_sites = store_b.with_conn(sites::list_sites).unwrap();
        assert_eq!(b_sites.len(), 1);
        assert_eq!(b_sites[0].domain, "two.example.com");
        assert_eq!(b_sites[0].health_check_keyword, "Brand");

        let b_settings = store_b.load_settings().unwrap();
        // Server B's IP and panel_domain remain untouched!
        assert_eq!(b_settings.vps_public_ip, "203.0.113.99");
        assert_eq!(b_settings.panel_domain, "panel-b.example.com");

        // Cleanup temp dirs
        let _ = std::fs::remove_dir_all(PathBuf::from(&cfg_a.data_dir).parent().unwrap());
        let _ = std::fs::remove_dir_all(PathBuf::from(&cfg_b.data_dir).parent().unwrap());
    }
}
