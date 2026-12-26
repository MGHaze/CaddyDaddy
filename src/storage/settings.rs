use std::collections::HashMap;
use anyhow::Result;
use rusqlite::{params, Connection};
use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct AppSettings {
    pub setup_completed: bool,
    pub vps_public_ip: String,
    pub panel_domain: String,
    pub global_disable_http3: bool,
    pub telegram_bot_token: String,
    pub telegram_chat_id: String,
    pub telegram_enabled: bool,
    pub telegram_notify_updates: bool,
    pub telegram_auto_backup: bool,
    pub monitor_interval_secs: u64,
    pub failure_threshold: u32,
}

impl Default for AppSettings {
    fn default() -> Self {
        Self {
            setup_completed: false,
            vps_public_ip: String::new(),
            panel_domain: String::new(),
            global_disable_http3: false,
            telegram_bot_token: String::new(),
            telegram_chat_id: String::new(),
            telegram_enabled: false,
            telegram_notify_updates: true,
            telegram_auto_backup: false,
            monitor_interval_secs: 60,
            failure_threshold: 2,
        }
    }
}

#[derive(Debug, Clone, Serialize)]
pub struct PublicSettings {
    pub setup_completed: bool,
    pub vps_public_ip: String,
    pub panel_domain: String,
    pub global_disable_http3: bool,
    pub telegram_configured: bool,
    pub telegram_chat_id: String,
    pub telegram_enabled: bool,
    pub telegram_notify_updates: bool,
    pub telegram_auto_backup: bool,
    pub monitor_interval_secs: u64,
    pub failure_threshold: u32,
}

impl From<&AppSettings> for PublicSettings {
    fn from(s: &AppSettings) -> Self {
        Self {
            setup_completed: s.setup_completed,
            vps_public_ip: s.vps_public_ip.clone(),
            panel_domain: s.panel_domain.clone(),
            global_disable_http3: s.global_disable_http3,
            telegram_configured: !s.telegram_bot_token.is_empty() && !s.telegram_chat_id.is_empty(),
            telegram_chat_id: s.telegram_chat_id.clone(),
            telegram_enabled: s.telegram_enabled,
            telegram_notify_updates: s.telegram_notify_updates,
            telegram_auto_backup: s.telegram_auto_backup,
            monitor_interval_secs: s.monitor_interval_secs,
            failure_threshold: s.failure_threshold,
        }
    }
}

pub fn get_raw(conn: &Connection, key: &str) -> Result<Option<String>> {
    let mut stmt = conn.prepare("SELECT value FROM settings WHERE key = ?1")?;
    let mut rows = stmt.query(params![key])?;
    if let Some(row) = rows.next()? {
        Ok(Some(row.get(0)?))
    } else {
        Ok(None)
    }
}

pub fn set_raw(conn: &Connection, key: &str, value: &str) -> Result<()> {
    conn.execute(
        "INSERT INTO settings (key, value) VALUES (?1, ?2)
         ON CONFLICT(key) DO UPDATE SET value = excluded.value",
        params![key, value],
    )?;
    Ok(())
}

pub fn load_all(conn: &Connection) -> Result<AppSettings> {
    let mut stmt = conn.prepare("SELECT key, value FROM settings")?;
    let rows = stmt.query_map([], |row| {
        Ok((row.get::<_, String>(0)?, row.get::<_, String>(1)?))
    })?;

    let mut map = HashMap::new();
    for r in rows {
        let (k, v) = r?;
        map.insert(k, v);
    }

    let mut s = AppSettings::default();
    if let Some(v) = map.get("setup_completed") {
        s.setup_completed = v == "true";
    }
    if let Some(v) = map.get("vps_public_ip") {
        s.vps_public_ip = v.clone();
    }
    if let Some(v) = map.get("panel_domain") {
        s.panel_domain = v.clone();
    }
    if let Some(v) = map.get("global_disable_http3") {
        s.global_disable_http3 = v == "true";
    }
    if let Some(v) = map.get("telegram_bot_token") {
        s.telegram_bot_token = v.clone();
    }
    if let Some(v) = map.get("telegram_chat_id") {
        s.telegram_chat_id = v.clone();
    }
    if let Some(v) = map.get("telegram_enabled") {
        s.telegram_enabled = v == "true";
    }
    if let Some(v) = map.get("telegram_notify_updates") {
        s.telegram_notify_updates = v == "true";
    }
    if let Some(v) = map.get("telegram_auto_backup") {
        s.telegram_auto_backup = v == "true";
    }
    if let Some(v) = map.get("monitor_interval_secs") {
        if let Ok(parsed) = v.parse::<u64>() {
            s.monitor_interval_secs = parsed.clamp(15, 3600);
        }
    }
    if let Some(v) = map.get("failure_threshold") {
        if let Ok(parsed) = v.parse::<u32>() {
            s.failure_threshold = parsed.clamp(1, 10);
        }
    }

    Ok(s)
}
