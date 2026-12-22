pub mod checker;
pub mod dns;

use std::time::{Duration, Instant};
use chrono::{DateTime, Utc};
use reqwest::Client;
use tracing::{info, warn};

use crate::notify::{AlertEvent, Notifier};
use crate::state::AppState;
use crate::storage::sites::{self, Site, SiteMonitorUpdate};

pub fn spawn_monitor_loop(state: AppState) {
    tokio::spawn(async move {
        let client_strict = Client::builder()
            .redirect(reqwest::redirect::Policy::none())
            .timeout(Duration::from_secs(10))
            .build()
            .expect("strict monitor client");

        let client_insecure = Client::builder()
            .danger_accept_invalid_certs(true)
            .redirect(reqwest::redirect::Policy::none())
            .timeout(Duration::from_secs(10))
            .build()
            .expect("insecure monitor client");

        // Initial small delay so server boots cleanly first
        tokio::time::sleep(Duration::from_secs(5)).await;
        let mut last_run = Instant::now() - Duration::from_secs(3600);

        loop {
            let interval_secs = state
                .store
                .load_settings()
                .map(|s| s.monitor_interval_secs)
                .unwrap_or(60);

            if last_run.elapsed() >= Duration::from_secs(interval_secs) {
                last_run = Instant::now();
                run_check_cycle(&state, &client_strict, &client_insecure).await;
            }

            tokio::time::sleep(Duration::from_secs(5)).await;
        }
    });
}

pub async fn check_single_site(
    state: &AppState,
    client_strict: &Client,
    client_insecure: &Client,
    site: &Site,
    force_ssl: bool,
) {
    let settings = match state.store.load_settings() {
        Ok(s) => s,
        Err(e) => {
            warn!("monitor failed to load settings: {e}");
            return;
        }
    };

    let upstream_res = checker::check_upstream(client_strict, client_insecure, site).await;
    let now = Utc::now();

    // Check SSL if forced, unknown/error (so newly issued certs appear promptly), or last check > 6h ago
    let should_check_ssl = force_ssl
        || site.ssl_status == "unknown"
        || site.ssl_status == "error"
        || site
            .last_checked_at
            .as_deref()
            .and_then(|s| DateTime::parse_from_rfc3339(s).ok())
            .map(|dt| (now - dt.with_timezone(&Utc)).num_hours() >= 6)
            .unwrap_or(true);

    let (ssl_status, ssl_expires_at, ssl_days_left) = if should_check_ssl && !state.config.mock_caddy
    {
        let ssl = checker::check_ssl(&site.domain).await;
        if let Some(err) = &ssl.error {
            warn!("SSL check for {} reported: {err}", site.domain);
        }
        (
            ssl.status,
            ssl.expires_at.map(|d| d.to_rfc3339()),
            ssl.days_left,
        )
    } else {
        let days = site
            .ssl_expires_at
            .as_deref()
            .and_then(|s| DateTime::parse_from_rfc3339(s).ok())
            .map(|dt| (dt.with_timezone(&Utc) - now).num_days());
        (site.ssl_status.clone(), site.ssl_expires_at.clone(), days)
    };

    let threshold = settings.failure_threshold.max(1);
    let mut consecutive_failures = site.consecutive_failures;
    let mut down_since = site.down_since.clone();
    let mut new_status = site.last_status.clone();
    let mut alert: Option<AlertEvent> = None;

    if upstream_res.is_up {
        if site.last_status == "down" {
            let duration = down_since
                .as_deref()
                .map(checker::format_downtime)
                .unwrap_or_else(|| "0s".into());
            alert = Some(AlertEvent::SiteRecovered {
                domain: site.domain.clone(),
                upstream: site.upstream.clone(),
                downtime: duration,
                latency_ms: upstream_res.latency_ms,
            });
        }
        consecutive_failures = 0;
        down_since = None;
        new_status = "up".into();
    } else {
        consecutive_failures = consecutive_failures.saturating_add(1);
        if consecutive_failures >= threshold {
            if site.last_status != "down" {
                down_since = Some(now.to_rfc3339());
                alert = Some(AlertEvent::SiteDown {
                    domain: site.domain.clone(),
                    upstream: site.upstream.clone(),
                    reason: upstream_res
                        .error
                        .clone()
                        .unwrap_or_else(|| "unreachable".into()),
                });
            }
            new_status = "down".into();
        }
    }

    let mut ssl_alert_sent = site.ssl_alert_sent;
    let mut ssl_alert: Option<AlertEvent> = None;
    if ssl_status == "expiring" || ssl_status == "expired" {
        if !ssl_alert_sent {
            ssl_alert_sent = true;
            ssl_alert = Some(AlertEvent::SslExpiring {
                domain: site.domain.clone(),
                days_left: ssl_days_left.unwrap_or(0),
            });
        }
    } else if ssl_status == "valid" {
        ssl_alert_sent = false;
    }

    let update = SiteMonitorUpdate {
        last_status: new_status,
        last_http_code: upstream_res.http_code,
        last_latency_ms: upstream_res.latency_ms,
        consecutive_failures,
        down_since,
        ssl_expires_at,
        ssl_status,
        ssl_alert_sent,
        last_checked_at: now.to_rfc3339(),
    };

    if let Err(e) = state
        .store
        .with_conn(|c| sites::update_monitor_status(c, &site.id, &update))
    {
        warn!("failed to persist monitor status for {}: {e}", site.domain);
    }

    if let Some(ev) = alert {
        if let Err(e) = state.notifier.send_event(&settings, ev).await {
            warn!("failed to send alert for {}: {e}", site.domain);
        }
    }
    if let Some(ev) = ssl_alert {
        if let Err(e) = state.notifier.send_event(&settings, ev).await {
            warn!("failed to send SSL alert for {}: {e}", site.domain);
        }
    }
}

async fn run_check_cycle(state: &AppState, client_strict: &Client, client_insecure: &Client) {
    let sites = match state.store.with_conn(sites::list_sites) {
        Ok(list) => list,
        Err(e) => {
            warn!("monitor failed to list sites: {e}");
            return;
        }
    };

    let enabled: Vec<Site> = sites.into_iter().filter(|s| s.enabled).collect();
    if enabled.is_empty() {
        return;
    }

    info!("running monitor check for {} enabled site(s)", enabled.len());
    for site in enabled {
        check_single_site(state, client_strict, client_insecure, &site, false).await;
    }
}
