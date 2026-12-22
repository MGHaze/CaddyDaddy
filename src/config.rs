use std::path::PathBuf;

pub const DEFAULT_GITHUB_REPO: &str = "MGHaze/CaddyDaddy";
pub const VERSION: &str = env!("CARGO_PKG_VERSION");

#[derive(Debug, Clone)]
pub struct AppConfig {
    pub listen_addr: String,
    pub data_dir: PathBuf,
    pub caddy_dir: PathBuf,
    pub caddy_admin_url: String,
    pub mock_caddy: bool,
    pub github_repo: String,
    pub service_name: String,
}

impl AppConfig {
    pub fn db_path(&self) -> PathBuf {
        self.data_dir.join("caddydaddy.db")
    }

    pub fn caddyfile_path(&self) -> PathBuf {
        self.caddy_dir.join("Caddyfile")
    }

    pub fn sites_dir(&self) -> PathBuf {
        self.caddy_dir.join("sites")
    }

    pub fn custom_caddy_path(&self) -> PathBuf {
        self.caddy_dir.join("custom.caddy")
    }

    pub fn panel_upstream(&self) -> String {
        // Normalize 0.0.0.0:PORT or [::]:PORT to 127.0.0.1:PORT for Caddy reverse_proxy
        if let Some((_, port)) = self.listen_addr.rsplit_once(':') {
            format!("127.0.0.1:{port}")
        } else {
            self.listen_addr.clone()
        }
    }
}
