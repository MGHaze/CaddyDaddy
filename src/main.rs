mod api;
mod auth;
mod backup;
mod caddy;
mod config;
mod monitor;
mod notify;
mod state;
mod storage;
mod updater;

use std::net::SocketAddr;
use std::path::PathBuf;
use std::sync::Arc;
use std::time::Duration;

use anyhow::{Context, Result};
use clap::{Parser, Subcommand};
use tokio::sync::RwLock;
use tracing::{info, warn};

use crate::caddy::CaddyManager;
use crate::config::{AppConfig, DEFAULT_GITHUB_REPO, VERSION};
use crate::notify::{AlertEvent, MultiNotifier, Notifier};
use crate::state::AppState;
use crate::storage::Store;

#[derive(Parser)]
#[command(
    name = "caddydaddy",
    version = VERSION,
    about = "Minimalist single-binary web panel for Caddy reverse proxy"
)]
struct Cli {
    /// Directory for SQLite database and app state
    #[arg(long, global = true, env = "CADDYDADDY_DATA_DIR", default_value = "/var/lib/caddydaddy")]
    data_dir: PathBuf,

    /// Directory for managed Caddyfile and sites/*.caddy
    #[arg(long, global = true, env = "CADDYDADDY_CADDY_DIR", default_value = "/etc/caddydaddy")]
    caddy_dir: PathBuf,

    /// Caddy Admin API URL
    #[arg(
        long,
        global = true,
        env = "CADDYDADDY_CADDY_ADMIN",
        default_value = "http://127.0.0.1:2019"
    )]
    caddy_admin: String,

    /// GitHub repo (owner/name) used for checking updates and changelog
    #[arg(
        long,
        global = true,
        env = "CADDYDADDY_GITHUB_REPO",
        default_value = DEFAULT_GITHUB_REPO
    )]
    github_repo: String,

    /// Systemd service name (used on self-update)
    #[arg(long, global = true, env = "CADDYDADDY_SERVICE", default_value = "caddydaddy")]
    service_name: String,

    /// Mock Caddy Admin API (writes files locally without talking to Caddy)
    #[arg(long, global = true, env = "CADDYDADDY_MOCK_CADDY", default_value_t = false)]
    mock_caddy: bool,

    #[command(subcommand)]
    command: Option<Commands>,
}

#[derive(Subcommand)]
enum Commands {
    /// Run the CaddyDaddy web server (default)
    Serve {
        /// Address and port to bind the web panel
        #[arg(long, env = "CADDYDADDY_LISTEN", default_value = "0.0.0.0:2020")]
        listen: String,
    },
    /// Check GitHub Releases and self-update the binary
    Update {
        /// Only check for updates without applying
        #[arg(long, default_value_t = false)]
        check: bool,
    },
    /// Reset the admin password from CLI
    ResetPassword {
        /// New password (min 6 characters)
        password: String,
    },
    /// Export sites, settings, custom.caddy, and Telegram config to JSON
    Export {
        /// Optional output file path (prints to stdout if omitted)
        #[arg(short, long)]
        output: Option<PathBuf>,
    },
    /// Import configuration from a CaddyDaddy JSON backup
    Import {
        /// Path to backup JSON file
        file: PathBuf,
        /// Replace existing sites instead of merging by domain
        #[arg(long, default_value_t = false)]
        replace: bool,
        /// Skip importing global settings (panel domain, HTTP/3, monitor)
        #[arg(long, default_value_t = false)]
        no_settings: bool,
        /// Skip importing custom.caddy
        #[arg(long, default_value_t = false)]
        no_custom_caddy: bool,
        /// Skip importing Telegram settings
        #[arg(long, default_value_t = false)]
        no_telegram: bool,
    },
    /// Print version info
    Version,
}

#[tokio::main]
async fn main() -> Result<()> {
    tracing_subscriber::fmt()
        .with_env_filter(
            tracing_subscriber::EnvFilter::try_from_default_env()
                .unwrap_or_else(|_| "caddydaddy=info,tower_http=warn".into()),
        )
        .init();

    let mut cli = Cli::parse();

    match cli.command.take() {
        Some(Commands::Version) => {
            println!("caddydaddy v{VERSION}");
            return Ok(());
        }
        Some(Commands::ResetPassword { password }) => {
            if password.len() < 6 {
                anyhow::bail!("Password must be at least 6 characters");
            }
            let store = Store::open(&cli.data_dir.join("caddydaddy.db"))?;
            let hash = auth::hash_password(&password)?;
            store.set_setting("admin_password_hash", &hash)?;
            store.set_setting("setup_completed", "true")?;
            store.clear_all_sessions()?;
            println!("Admin password updated and existing sessions cleared.");
            return Ok(());
        }
        Some(Commands::Export { output }) => {
            let store = Store::open(&cli.data_dir.join("caddydaddy.db"))?;
            let custom_path = cli.caddy_dir.join("custom.caddy");
            let bundle = backup::build_backup(&store, &custom_path)?;
            let json = serde_json::to_string_pretty(&bundle)?;
            if let Some(path) = output {
                std::fs::write(&path, format!("{json}\n"))
                    .with_context(|| format!("failed to write {}", path.display()))?;
                println!(
                    "Exported {} site(s) to {}",
                    bundle.sites.len(),
                    path.display()
                );
            } else {
                println!("{json}");
            }
            return Ok(());
        }
        Some(Commands::Import {
            file,
            replace,
            no_settings,
            no_custom_caddy,
            no_telegram,
        }) => {
            let raw = std::fs::read_to_string(&file)
                .with_context(|| format!("failed to read {}", file.display()))?;
            let bundle: backup::BackupBundle = serde_json::from_str(&raw)
                .with_context(|| format!("invalid backup JSON in {}", file.display()))?;
            let config = AppConfig {
                listen_addr: "127.0.0.1:2020".into(),
                data_dir: cli.data_dir,
                caddy_dir: cli.caddy_dir,
                caddy_admin_url: cli.caddy_admin,
                mock_caddy: cli.mock_caddy,
                github_repo: cli.github_repo,
                service_name: cli.service_name,
            };
            let store = Store::open(&config.db_path())?;
            let caddy = CaddyManager::new(config)?;
            let summary = backup::apply_import(
                &store,
                &caddy,
                bundle,
                backup::ImportOptions {
                    mode: if replace { "replace" } else { "merge" }.into(),
                    selected_domains: None,
                    import_settings: !no_settings,
                    import_custom_caddy: !no_custom_caddy,
                    import_telegram: !no_telegram,
                },
            )
            .await?;
            println!(
                "Import complete: {} added, {} updated, {} removed (settings={}, custom.caddy={}, telegram={})",
                summary.added,
                summary.updated,
                summary.removed,
                summary.settings_applied,
                summary.custom_caddy_applied,
                summary.telegram_applied
            );
            return Ok(());
        }
        Some(Commands::Update { check }) => {
            println!("Current version: v{VERSION}");
            let info = updater::check_latest_release(&cli.github_repo).await;
            if !info.configured {
                println!(
                    "Update repository is not configured (current: {}). Set CADDYDADDY_GITHUB_REPO=owner/CaddyDaddy.",
                    cli.github_repo
                );
                return Ok(());
            }
            if let Some(err) = &info.error {
                anyhow::bail!("Failed to check updates: {err}");
            }
            if !info.update_available {
                println!(
                    "Already up to date (latest: v{}).",
                    info.latest_version.as_deref().unwrap_or(VERSION)
                );
                return Ok(());
            }
            println!(
                "New version available: v{}",
                info.latest_version.as_deref().unwrap_or("?")
            );
            if let Some(log) = &info.changelog {
                println!("\n--- Changelog ---\n{log}\n-----------------");
            }
            if check {
                return Ok(());
            }
            let new_ver = updater::download_and_replace_self(&info).await?;
            println!("Updated to v{new_ver}. Restarting systemd service if active...");
            let _ = std::process::Command::new("systemctl")
                .args(["restart", &cli.service_name])
                .status();
            return Ok(());
        }
        Some(Commands::Serve { listen }) => {
            run_server(cli, listen).await?;
        }
        None => {
            let listen = std::env::var("CADDYDADDY_LISTEN")
                .unwrap_or_else(|_| "0.0.0.0:2020".to_string());
            run_server(cli, listen).await?;
        }
    }

    Ok(())
}

async fn run_server(cli: Cli, listen_addr: String) -> Result<()> {
    let config = AppConfig {
        listen_addr: listen_addr.clone(),
        data_dir: cli.data_dir,
        caddy_dir: cli.caddy_dir,
        caddy_admin_url: cli.caddy_admin,
        mock_caddy: cli.mock_caddy,
        github_repo: cli.github_repo,
        service_name: cli.service_name,
    };

    let store = Store::open(&config.db_path())?;
    let caddy = CaddyManager::new(config.clone())?;
    let notifier = MultiNotifier::new()?;
    let http_client = reqwest::Client::builder()
        .timeout(Duration::from_secs(10))
        .build()?;

    // Auto-detect public IP once if missing
    if let Ok(settings) = store.load_settings() {
        if settings.vps_public_ip.is_empty() {
            if let Some(ip) = monitor::dns::detect_public_ip(&http_client).await {
                let _ = store.set_setting("vps_public_ip", &ip);
                info!("Detected public VPS IP: {ip}");
            }
        }
    }

    let state = AppState {
        config: config.clone(),
        store,
        caddy,
        notifier,
        http_client,
        update_cache: Arc::new(RwLock::new(None)),
        login_limiter: auth::LoginRateLimiter::default(),
    };

    // Re-sync Caddyfile on startup so binary updates immediately apply improved directives (e.g. SNI)
    if let Ok(settings) = state.store.load_settings() {
        if settings.setup_completed {
            if let Ok(all_sites) = state.store.with_conn(storage::sites::list_sites) {
                match state.caddy.sync(&all_sites, &settings).await {
                    Ok(_) => info!("Synced Caddyfile on startup ({} site(s))", all_sites.len()),
                    Err(e) => warn!("Startup Caddy sync skipped: {e}"),
                }
            }
        }
    }

    // Spawn background monitor & update checker
    monitor::spawn_monitor_loop(state.clone());
    spawn_update_notifier_loop(state.clone());

    let app = api::router(state);
    let listener = tokio::net::TcpListener::bind(&listen_addr)
        .await
        .with_context(|| format!("failed to bind {listen_addr}"))?;

    info!(
        "CaddyDaddy v{VERSION} listening on http://{listen_addr} (mock_caddy={})",
        config.mock_caddy
    );
    axum::serve(
        listener,
        app.into_make_service_with_connect_info::<SocketAddr>(),
    )
    .await?;
    Ok(())
}

fn spawn_update_notifier_loop(state: AppState) {
    tokio::spawn(async move {
        let mut notified_version: Option<String> = None;
        tokio::time::sleep(Duration::from_secs(30)).await;
        loop {
            let info = updater::check_latest_release(&state.config.github_repo).await;
            {
                let mut guard = state.update_cache.write().await;
                *guard = Some(updater::CachedUpdate {
                    info: info.clone(),
                    fetched_at: std::time::Instant::now(),
                });
            }

            if info.update_available {
                if let Some(latest) = info.latest_version.clone() {
                    if notified_version.as_deref() != Some(latest.as_str()) {
                        if let Ok(settings) = state.store.load_settings() {
                            if settings.telegram_notify_updates {
                                let url = info.release_url.clone().unwrap_or_default();
                                let _ = state
                                    .notifier
                                    .send_event(
                                        &settings,
                                        AlertEvent::UpdateAvailable {
                                            latest_version: format!("v{latest}"),
                                            release_url: url,
                                        },
                                    )
                                    .await;
                                notified_version = Some(latest);
                            }
                        }
                    }
                }
            }

            tokio::time::sleep(Duration::from_secs(12 * 3600)).await;
        }
    });
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn cli_accepts_global_flags_before_and_after_subcommand() {
        let before = Cli::try_parse_from([
            "caddydaddy",
            "--data-dir",
            "/tmp/d",
            "serve",
            "--listen",
            "0.0.0.0:2020",
        ])
        .unwrap();
        assert_eq!(before.data_dir, PathBuf::from("/tmp/d"));

        let after = Cli::try_parse_from([
            "caddydaddy",
            "serve",
            "--listen",
            "0.0.0.0:2020",
            "--data-dir",
            "/tmp/d",
            "--caddy-dir",
            "/tmp/c",
            "--github-repo",
            "MGHaze/CaddyDaddy",
        ])
        .unwrap();
        assert_eq!(after.data_dir, PathBuf::from("/tmp/d"));
        assert_eq!(after.caddy_dir, PathBuf::from("/tmp/c"));
    }
}
