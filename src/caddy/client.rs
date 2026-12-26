use std::collections::HashSet;
use std::path::Path;
use std::sync::Arc;
use anyhow::{anyhow, Context, Result};
use reqwest::Client;
use serde::Serialize;
use tokio::sync::Mutex;

use crate::caddy::render::{render_all, RenderedConfig};
use crate::config::AppConfig;
use crate::storage::{settings::AppSettings, sites::Site};

#[derive(Debug, Clone, Serialize)]
pub struct CaddyStatus {
    pub running: bool,
    pub mock_mode: bool,
    pub admin_url: String,
    pub error: Option<String>,
}

#[derive(Clone)]
pub struct CaddyManager {
    client: Client,
    config: AppConfig,
    sync_lock: Arc<Mutex<()>>,
}

impl CaddyManager {
    pub fn new(config: AppConfig) -> Result<Self> {
        let client = Client::builder()
            .timeout(std::time::Duration::from_secs(10))
            .build()?;
        Ok(Self {
            client,
            config,
            sync_lock: Arc::new(Mutex::new(())),
        })
    }

    pub async fn status(&self) -> CaddyStatus {
        if self.config.mock_caddy {
            return CaddyStatus {
                running: true,
                mock_mode: true,
                admin_url: self.config.caddy_admin_url.clone(),
                error: None,
            };
        }

        let url = format!("{}/config/", self.config.caddy_admin_url.trim_end_matches('/'));
        match self.client.get(&url).send().await {
            Ok(resp) if resp.status().is_success() => CaddyStatus {
                running: true,
                mock_mode: false,
                admin_url: self.config.caddy_admin_url.clone(),
                error: None,
            },
            Ok(resp) => CaddyStatus {
                running: false,
                mock_mode: false,
                admin_url: self.config.caddy_admin_url.clone(),
                error: Some(format!("Caddy Admin API returned HTTP {}", resp.status())),
            },
            Err(err) => CaddyStatus {
                running: false,
                mock_mode: false,
                admin_url: self.config.caddy_admin_url.clone(),
                error: Some(err.to_string()),
            },
        }
    }

    pub async fn sync(&self, sites: &[Site], settings: &AppSettings) -> Result<RenderedConfig> {
        self.sync_with_custom(sites, settings, None).await
    }

    /// Validates and applies Caddy config; when `custom_override` is `Some`, validates with
    /// the candidate `custom.caddy` content BEFORE writing `custom.caddy` or any site files.
    pub async fn sync_with_custom(
        &self,
        sites: &[Site],
        settings: &AppSettings,
        custom_override: Option<&str>,
    ) -> Result<RenderedConfig> {
        let _guard = self.sync_lock.lock().await;
        let sites_dir = self.config.sites_dir();
        let custom_path = self.config.custom_caddy_path();
        std::fs::create_dir_all(&sites_dir)
            .with_context(|| format!("failed to create {}", sites_dir.display()))?;

        if !custom_path.exists() {
            std::fs::write(
                &custom_path,
                "# Add your custom Caddyfile directives here. CaddyDaddy will never overwrite this file.\n",
            )?;
        }

        let existing_custom = match custom_override {
            Some(c) => c.to_string(),
            None => std::fs::read_to_string(&custom_path).unwrap_or_default(),
        };
        let rendered = render_all(
            sites,
            settings,
            &self.config.panel_upstream(),
            &sites_dir.to_string_lossy(),
            &custom_path.to_string_lossy(),
            &existing_custom,
        );

        if !self.config.mock_caddy {
            self.validate_via_api(&rendered).await?;
        }

        // Write files atomically on disk as persistent source of truth
        if let Some(new_custom) = custom_override {
            let content = if new_custom.trim().is_empty() {
                "# Add your custom Caddyfile directives here. CaddyDaddy will never overwrite this file.\n"
                    .to_string()
            } else if new_custom.ends_with('\n') {
                new_custom.to_string()
            } else {
                format!("{new_custom}\n")
            };
            write_atomic(&custom_path, &content)?;
        }
        write_atomic(&self.config.caddyfile_path(), &rendered.main_caddyfile)?;

        let mut active_files = HashSet::new();
        for (filename, content) in &rendered.site_files {
            active_files.insert(filename.clone());
            write_atomic(&sites_dir.join(filename), content)?;
        }

        // Remove stale generated site files
        if let Ok(entries) = std::fs::read_dir(&sites_dir) {
            for entry in entries.flatten() {
                if let Some(name) = entry.file_name().to_str() {
                    if name.ends_with(".caddy") && !active_files.contains(name) {
                        let _ = std::fs::remove_file(entry.path());
                    }
                }
            }
        }

        if !self.config.mock_caddy {
            self.load_via_api(&rendered).await?;
        }

        Ok(rendered)
    }

    async fn validate_via_api(&self, rendered: &RenderedConfig) -> Result<()> {
        let url = format!("{}/adapt", self.config.caddy_admin_url.trim_end_matches('/'));
        let resp = self
            .client
            .post(&url)
            .header("Content-Type", "text/caddyfile")
            .body(rendered.combined_caddyfile.clone())
            .send()
            .await
            .with_context(|| format!("failed to reach Caddy Admin API at {url}"))?;

        if !resp.status().is_success() {
            let body = resp.text().await.unwrap_or_default();
            let msg = rendered.format_caddy_error(&extract_caddy_err(&body));
            return Err(anyhow!("Caddyfile validation failed: {msg}"));
        }
        Ok(())
    }

    async fn load_via_api(&self, rendered: &RenderedConfig) -> Result<()> {
        let url = format!("{}/load", self.config.caddy_admin_url.trim_end_matches('/'));
        let resp = self
            .client
            .post(&url)
            .header("Content-Type", "text/caddyfile")
            .body(rendered.combined_caddyfile.clone())
            .send()
            .await
            .with_context(|| format!("failed to reload Caddy via {url}"))?;

        if !resp.status().is_success() {
            let body = resp.text().await.unwrap_or_default();
            let msg = rendered.format_caddy_error(&extract_caddy_err(&body));
            return Err(anyhow!("Caddy reload failed: {msg}"));
        }
        Ok(())
    }
}

fn extract_caddy_err(body: &str) -> String {
    if let Ok(val) = serde_json::from_str::<serde_json::Value>(body) {
        if let Some(err) = val.get("error").and_then(|v| v.as_str()) {
            return err.to_string();
        }
    }
    body.trim().to_string()
}

fn write_atomic(path: &Path, content: &str) -> Result<()> {
    let tmp = path.with_extension("tmp");
    std::fs::write(&tmp, content)
        .with_context(|| format!("failed to write temp file {}", tmp.display()))?;
    std::fs::rename(&tmp, path)
        .with_context(|| format!("failed to rename {} to {}", tmp.display(), path.display()))?;
    Ok(())
}
