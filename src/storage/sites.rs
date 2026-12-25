use anyhow::{anyhow, Result};
use chrono::Utc;
use rusqlite::{params, Connection, Row};
use serde::{Deserialize, Serialize};
use uuid::Uuid;

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct Site {
    pub id: String,
    pub domain: String,
    pub upstream: String,
    pub enabled: bool,
    pub upstream_scheme: String,
    pub tls_insecure_skip_verify: bool,
    pub pass_host_header: String,
    pub disable_http3: Option<bool>,
    pub enable_compression: bool,
    pub redirect_www: bool,
    pub health_check_path: String,
    pub health_check_keyword: String,
    pub custom_directives: String,
    pub extra_json: String,
    pub last_status: String,
    pub last_http_code: Option<i64>,
    pub last_latency_ms: Option<i64>,
    pub consecutive_failures: u32,
    pub down_since: Option<String>,
    pub ssl_expires_at: Option<String>,
    pub ssl_status: String,
    pub ssl_alert_sent: bool,
    pub last_checked_at: Option<String>,
    pub created_at: String,
    pub updated_at: String,
}

#[derive(Debug, Clone, Deserialize)]
pub struct SiteInput {
    pub domain: String,
    pub upstream: String,
    #[serde(default = "default_true")]
    pub enabled: bool,
    #[serde(default = "default_http")]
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

fn default_true() -> bool {
    true
}
fn default_http() -> String {
    "http".to_string()
}
fn default_preserve() -> String {
    "preserve".to_string()
}
fn default_root_path() -> String {
    "/".to_string()
}

impl SiteInput {
    pub fn normalize(mut self) -> Result<Self> {
        self.domain = self
            .domain
            .trim()
            .trim_start_matches("https://")
            .trim_start_matches("http://")
            .trim_end_matches('/')
            .to_lowercase();

        if self.domain.is_empty()
            || self.domain.contains(char::is_whitespace)
            || self.domain.contains('/')
            || self.domain.contains('{')
            || self.domain.contains('}')
        {
            return Err(anyhow!("invalid domain name"));
        }

        let mut upstream = self.upstream.trim().trim_end_matches('/').to_string();
        if let Some(rest) = upstream.strip_prefix("https://") {
            self.upstream_scheme = "https".to_string();
            upstream = rest.to_string();
        } else if let Some(rest) = upstream.strip_prefix("http://") {
            self.upstream_scheme = "http".to_string();
            upstream = rest.to_string();
        }
        self.upstream = upstream;

        if self.upstream.is_empty()
            || self.upstream.contains(char::is_whitespace)
            || self.upstream.contains('{')
            || self.upstream.contains('}')
        {
            return Err(anyhow!("invalid upstream address"));
        }

        if self.upstream_scheme != "http" && self.upstream_scheme != "https" {
            return Err(anyhow!("upstream_scheme must be 'http' or 'https'"));
        }

        if self.pass_host_header != "preserve" && self.pass_host_header != "upstream" {
            return Err(anyhow!("pass_host_header must be 'preserve' or 'upstream'"));
        }

        self.health_check_path = normalize_health_check_path(&self.health_check_path)?;
        self.health_check_keyword = self.health_check_keyword.trim().to_string();
        if self.health_check_keyword.chars().count() > 200 {
            return Err(anyhow!("health_check_keyword must be at most 200 characters"));
        }

        self.custom_directives = self.custom_directives.trim().to_string();
        Ok(self)
    }
}

pub fn normalize_health_check_path(raw: &str) -> Result<String> {
    let trimmed = raw.trim();
    if trimmed.is_empty() {
        return Ok("/".to_string());
    }
    if trimmed.contains(char::is_whitespace) || trimmed.chars().any(|c| c.is_control()) {
        return Err(anyhow!("invalid health check path"));
    }
    if trimmed.starts_with('/') {
        Ok(trimmed.to_string())
    } else {
        Ok(format!("/{trimmed}"))
    }
}

pub fn is_apex_domain(domain: &str) -> bool {
    let d = domain.trim().to_lowercase();
    if d.is_empty() || d.starts_with("www.") {
        return false;
    }
    if d.parse::<std::net::IpAddr>().is_ok() {
        return false;
    }
    d.matches('.').count() == 1
}

fn row_to_site(row: &Row<'_>) -> rusqlite::Result<Site> {
    let disable_http3: Option<i64> = row.get(7)?;
    Ok(Site {
        id: row.get(0)?,
        domain: row.get(1)?,
        upstream: row.get(2)?,
        enabled: row.get::<_, i64>(3)? != 0,
        upstream_scheme: row.get(4)?,
        tls_insecure_skip_verify: row.get::<_, i64>(5)? != 0,
        pass_host_header: row.get(6)?,
        disable_http3: disable_http3.map(|v| v != 0),
        enable_compression: row.get::<_, i64>(8)? != 0,
        redirect_www: row.get::<_, i64>(9)? != 0,
        health_check_path: row.get(10)?,
        health_check_keyword: row.get(11)?,
        custom_directives: row.get(12)?,
        extra_json: row.get(13)?,
        last_status: row.get(14)?,
        last_http_code: row.get(15)?,
        last_latency_ms: row.get(16)?,
        consecutive_failures: row.get::<_, i64>(17)? as u32,
        down_since: row.get(18)?,
        ssl_expires_at: row.get(19)?,
        ssl_status: row.get(20)?,
        ssl_alert_sent: row.get::<_, i64>(21)? != 0,
        last_checked_at: row.get(22)?,
        created_at: row.get(23)?,
        updated_at: row.get(24)?,
    })
}

const SELECT_COLS: &str = r#"
    id, domain, upstream, enabled, upstream_scheme, tls_insecure_skip_verify,
    pass_host_header, disable_http3, enable_compression, redirect_www,
    health_check_path, health_check_keyword, custom_directives,
    extra_json, last_status, last_http_code, last_latency_ms, consecutive_failures,
    down_since, ssl_expires_at, ssl_status, ssl_alert_sent, last_checked_at,
    created_at, updated_at
"#;

pub fn list_sites(conn: &Connection) -> Result<Vec<Site>> {
    let sql = format!("SELECT {SELECT_COLS} FROM sites ORDER BY created_at DESC");
    let mut stmt = conn.prepare(&sql)?;
    let rows = stmt.query_map([], row_to_site)?;
    let mut sites = Vec::new();
    for r in rows {
        sites.push(r?);
    }
    Ok(sites)
}

pub fn get_site(conn: &Connection, id: &str) -> Result<Option<Site>> {
    let sql = format!("SELECT {SELECT_COLS} FROM sites WHERE id = ?1");
    let mut stmt = conn.prepare(&sql)?;
    let mut rows = stmt.query(params![id])?;
    if let Some(row) = rows.next()? {
        Ok(Some(row_to_site(row)?))
    } else {
        Ok(None)
    }
}

pub fn create_site(conn: &Connection, input: SiteInput) -> Result<Site> {
    let input = input.normalize()?;
    let redirect_www = if input.domain.starts_with("www.") {
        false
    } else {
        input
            .redirect_www
            .unwrap_or_else(|| is_apex_domain(&input.domain))
    };
    let id = Uuid::new_v4().to_string();
    let now = Utc::now().to_rfc3339();
    conn.execute(
        r#"
        INSERT INTO sites (
            id, domain, upstream, enabled, upstream_scheme, tls_insecure_skip_verify,
            pass_host_header, disable_http3, enable_compression, redirect_www,
            health_check_path, health_check_keyword, custom_directives,
            created_at, updated_at
        ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?14, ?15)
        "#,
        params![
            id,
            input.domain,
            input.upstream,
            i64::from(input.enabled),
            input.upstream_scheme,
            i64::from(input.tls_insecure_skip_verify),
            input.pass_host_header,
            input.disable_http3.map(i64::from),
            i64::from(input.enable_compression),
            i64::from(redirect_www),
            input.health_check_path,
            input.health_check_keyword,
            input.custom_directives,
            now,
            now,
        ],
    )?;
    get_site(conn, &id)?.ok_or_else(|| anyhow!("created site missing"))
}

pub fn update_site(conn: &Connection, id: &str, input: SiteInput) -> Result<Site> {
    let input = input.normalize()?;
    let redirect_www = if input.domain.starts_with("www.") {
        false
    } else {
        input
            .redirect_www
            .unwrap_or_else(|| is_apex_domain(&input.domain))
    };
    let now = Utc::now().to_rfc3339();
    let affected = conn.execute(
        r#"
        UPDATE sites SET
            domain = ?2,
            upstream = ?3,
            enabled = ?4,
            upstream_scheme = ?5,
            tls_insecure_skip_verify = ?6,
            pass_host_header = ?7,
            disable_http3 = ?8,
            enable_compression = ?9,
            redirect_www = ?10,
            health_check_path = ?11,
            health_check_keyword = ?12,
            custom_directives = ?13,
            updated_at = ?14
        WHERE id = ?1
        "#,
        params![
            id,
            input.domain,
            input.upstream,
            i64::from(input.enabled),
            input.upstream_scheme,
            i64::from(input.tls_insecure_skip_verify),
            input.pass_host_header,
            input.disable_http3.map(i64::from),
            i64::from(input.enable_compression),
            i64::from(redirect_www),
            input.health_check_path,
            input.health_check_keyword,
            input.custom_directives,
            now,
        ],
    )?;
    if affected == 0 {
        return Err(anyhow!("site not found"));
    }
    get_site(conn, id)?.ok_or_else(|| anyhow!("site not found"))
}

pub fn set_site_enabled(conn: &Connection, id: &str, enabled: bool) -> Result<Site> {
    let now = Utc::now().to_rfc3339();
    let affected = conn.execute(
        "UPDATE sites SET enabled = ?2, updated_at = ?3 WHERE id = ?1",
        params![id, i64::from(enabled), now],
    )?;
    if affected == 0 {
        return Err(anyhow!("site not found"));
    }
    get_site(conn, id)?.ok_or_else(|| anyhow!("site not found"))
}

pub fn delete_site(conn: &Connection, id: &str) -> Result<bool> {
    let affected = conn.execute("DELETE FROM sites WHERE id = ?1", params![id])?;
    Ok(affected > 0)
}

#[derive(Debug, Clone)]
pub struct SiteMonitorUpdate {
    pub last_status: String,
    pub last_http_code: Option<i64>,
    pub last_latency_ms: Option<i64>,
    pub consecutive_failures: u32,
    pub down_since: Option<String>,
    pub ssl_expires_at: Option<String>,
    pub ssl_status: String,
    pub ssl_alert_sent: bool,
    pub last_checked_at: String,
}

pub fn update_monitor_status(
    conn: &Connection,
    id: &str,
    upd: &SiteMonitorUpdate,
) -> Result<()> {
    conn.execute(
        r#"
        UPDATE sites SET
            last_status = ?2,
            last_http_code = ?3,
            last_latency_ms = ?4,
            consecutive_failures = ?5,
            down_since = ?6,
            ssl_expires_at = ?7,
            ssl_status = ?8,
            ssl_alert_sent = ?9,
            last_checked_at = ?10
        WHERE id = ?1
        "#,
        params![
            id,
            upd.last_status,
            upd.last_http_code,
            upd.last_latency_ms,
            upd.consecutive_failures as i64,
            upd.down_since,
            upd.ssl_expires_at,
            upd.ssl_status,
            i64::from(upd.ssl_alert_sent),
            upd.last_checked_at,
        ],
    )?;
    Ok(())
}
