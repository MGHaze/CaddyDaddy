use anyhow::{Context, Result};
use rusqlite::Connection;

const MIGRATIONS: &[(i64, &str)] = &[(
    1,
    r#"
    CREATE TABLE IF NOT EXISTS settings (
        key TEXT PRIMARY KEY,
        value TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS sites (
        id TEXT PRIMARY KEY,
        domain TEXT NOT NULL UNIQUE,
        upstream TEXT NOT NULL,
        enabled INTEGER NOT NULL DEFAULT 1,
        upstream_scheme TEXT NOT NULL DEFAULT 'http',
        tls_insecure_skip_verify INTEGER NOT NULL DEFAULT 0,
        pass_host_header TEXT NOT NULL DEFAULT 'preserve',
        disable_http3 INTEGER,
        enable_compression INTEGER NOT NULL DEFAULT 1,
        custom_directives TEXT NOT NULL DEFAULT '',
        extra_json TEXT NOT NULL DEFAULT '{}',
        last_status TEXT NOT NULL DEFAULT 'unknown',
        last_http_code INTEGER,
        last_latency_ms INTEGER,
        consecutive_failures INTEGER NOT NULL DEFAULT 0,
        down_since TEXT,
        ssl_expires_at TEXT,
        ssl_status TEXT NOT NULL DEFAULT 'unknown',
        ssl_alert_sent INTEGER NOT NULL DEFAULT 0,
        last_checked_at TEXT,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS sessions (
        token_hash TEXT PRIMARY KEY,
        created_at TEXT NOT NULL,
        expires_at TEXT NOT NULL
    );

    CREATE INDEX IF NOT EXISTS idx_sessions_expires_at ON sessions(expires_at);
    CREATE INDEX IF NOT EXISTS idx_sites_domain ON sites(domain);
    "#,
), (
    2,
    r#"
    ALTER TABLE sites ADD COLUMN redirect_www INTEGER NOT NULL DEFAULT 1;
    UPDATE sites SET redirect_www = 0
    WHERE domain LIKE 'www.%'
       OR (length(domain) - length(replace(domain, '.', ''))) != 1;
    "#,
), (
    3,
    r#"
    ALTER TABLE sites ADD COLUMN health_check_path TEXT NOT NULL DEFAULT '/';
    ALTER TABLE sites ADD COLUMN health_check_keyword TEXT NOT NULL DEFAULT '';
    "#,
)];

pub fn run(conn: &Connection) -> Result<()> {
    conn.execute_batch(
        r#"
        PRAGMA journal_mode = WAL;
        PRAGMA foreign_keys = ON;
        PRAGMA busy_timeout = 5000;
        CREATE TABLE IF NOT EXISTS schema_migrations (
            version INTEGER PRIMARY KEY,
            applied_at TEXT NOT NULL
        );
        "#,
    )
    .context("failed to initialize sqlite pragmas and schema_migrations")?;

    let current_version: i64 = conn
        .query_row(
            "SELECT COALESCE(MAX(version), 0) FROM schema_migrations",
            [],
            |row| row.get(0),
        )
        .context("failed to read schema_migrations version")?;

    for (version, sql) in MIGRATIONS {
        if *version > current_version {
            conn.execute_batch(sql)
                .with_context(|| format!("failed to execute migration v{version}"))?;
            conn.execute(
                "INSERT INTO schema_migrations (version, applied_at) VALUES (?1, ?2)",
                rusqlite::params![version, chrono::Utc::now().to_rfc3339()],
            )?;
        }
    }

    Ok(())
}
