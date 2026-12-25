pub mod migrations;
pub mod settings;
pub mod sites;

use std::path::Path;
use std::sync::{Arc, Mutex};
use anyhow::{Context, Result};
use chrono::{Duration, Utc};
use rusqlite::{params, Connection};

use crate::auth::SESSION_TTL_DAYS;

#[derive(Clone)]
pub struct Store {
    conn: Arc<Mutex<Connection>>,
}

impl Store {
    pub fn open(path: &Path) -> Result<Self> {
        if let Some(parent) = path.parent() {
            std::fs::create_dir_all(parent)
                .with_context(|| format!("failed to create data dir {}", parent.display()))?;
        }
        let conn = Connection::open(path)
            .with_context(|| format!("failed to open sqlite db at {}", path.display()))?;
        migrations::run(&conn)?;
        Ok(Self {
            conn: Arc::new(Mutex::new(conn)),
        })
    }

    #[cfg(test)]
    pub fn open_in_memory() -> Result<Self> {
        let conn = Connection::open_in_memory()?;
        migrations::run(&conn)?;
        Ok(Self {
            conn: Arc::new(Mutex::new(conn)),
        })
    }

    pub fn with_conn<T>(&self, f: impl FnOnce(&Connection) -> Result<T>) -> Result<T> {
        let guard = self
            .conn
            .lock()
            .map_err(|_| anyhow::anyhow!("database mutex poisoned"))?;
        f(&guard)
    }

    pub fn load_settings(&self) -> Result<settings::AppSettings> {
        self.with_conn(settings::load_all)
    }

    pub fn get_setting(&self, key: &str) -> Result<Option<String>> {
        self.with_conn(|c| settings::get_raw(c, key))
    }

    pub fn set_setting(&self, key: &str, value: &str) -> Result<()> {
        self.with_conn(|c| settings::set_raw(c, key, value))
    }

    pub fn create_session(&self, token_hash: &str) -> Result<()> {
        let now = Utc::now();
        let expires = now + Duration::days(SESSION_TTL_DAYS);
        self.with_conn(|c| {
            // Prune expired sessions opportunistically
            c.execute(
                "DELETE FROM sessions WHERE expires_at < ?1",
                params![now.to_rfc3339()],
            )?;
            c.execute(
                "INSERT INTO sessions (token_hash, created_at, expires_at) VALUES (?1, ?2, ?3)",
                params![token_hash, now.to_rfc3339(), expires.to_rfc3339()],
            )?;
            Ok(())
        })
    }

    pub fn verify_session(&self, token_hash: &str) -> Result<bool> {
        let now = Utc::now().to_rfc3339();
        self.with_conn(|c| {
            let mut stmt = c.prepare(
                "SELECT 1 FROM sessions WHERE token_hash = ?1 AND expires_at > ?2 LIMIT 1",
            )?;
            Ok(stmt.exists(params![token_hash, now])?)
        })
    }

    pub fn delete_session(&self, token_hash: &str) -> Result<()> {
        self.with_conn(|c| {
            c.execute(
                "DELETE FROM sessions WHERE token_hash = ?1",
                params![token_hash],
            )?;
            Ok(())
        })
    }

    pub fn clear_all_sessions(&self) -> Result<()> {
        self.with_conn(|c| {
            c.execute("DELETE FROM sessions", [])?;
            Ok(())
        })
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use sites::SiteInput;

    #[test]
    fn crud_sites_and_sessions() {
        let store = Store::open_in_memory().unwrap();
        let site = store
            .with_conn(|c| {
                sites::create_site(
                    c,
                    SiteInput {
                        domain: "https://Example.COM/".into(),
                        upstream: "https://1.2.3.4:8443/".into(),
                        enabled: true,
                        upstream_scheme: "http".into(),
                        tls_insecure_skip_verify: true,
                        pass_host_header: "preserve".into(),
                        disable_http3: None,
                        enable_compression: true,
                        redirect_www: None,
                        health_check_path: "/".into(),
                        health_check_keyword: "".into(),
                        custom_directives: "".into(),
                    },
                )
            })
            .unwrap();

        assert_eq!(site.domain, "example.com");
        assert_eq!(site.upstream, "1.2.3.4:8443");
        assert_eq!(site.upstream_scheme, "https");

        store.create_session("abc").unwrap();
        assert!(store.verify_session("abc").unwrap());
        store.delete_session("abc").unwrap();
        assert!(!store.verify_session("abc").unwrap());
    }
}
