pub mod telegram;

use anyhow::Result;
use crate::storage::settings::AppSettings;

#[derive(Debug, Clone)]
pub enum AlertEvent {
    SiteDown {
        domain: String,
        upstream: String,
        reason: String,
    },
    SiteRecovered {
        domain: String,
        upstream: String,
        downtime: String,
        latency_ms: Option<i64>,
    },
    SslExpiring {
        domain: String,
        days_left: i64,
    },
    UpdateAvailable {
        latest_version: String,
        release_url: String,
    },
}

#[allow(async_fn_in_trait)]
pub trait Notifier: Send + Sync {
    async fn send_event(&self, settings: &AppSettings, event: AlertEvent) -> Result<()>;
}

#[derive(Clone)]
pub struct MultiNotifier {
    pub telegram: telegram::TelegramClient,
}

impl MultiNotifier {
    pub fn new() -> Result<Self> {
        Ok(Self {
            telegram: telegram::TelegramClient::new()?,
        })
    }
}

impl Notifier for MultiNotifier {
    async fn send_event(&self, settings: &AppSettings, event: AlertEvent) -> Result<()> {
        if !settings.telegram_enabled
            || settings.telegram_bot_token.is_empty()
            || settings.telegram_chat_id.is_empty()
        {
            return Ok(());
        }

        let text = format_event_html(&event);
        self.telegram
            .send_message(&settings.telegram_bot_token, &settings.telegram_chat_id, &text)
            .await
    }
}

pub fn format_event_html(event: &AlertEvent) -> String {
    match event {
        AlertEvent::SiteDown {
            domain,
            upstream,
            reason,
        } => format!(
            "🔴 <b>Site DOWN:</b> <code>{}</code>\nUpstream: <code>{}</code>\nReason: {}",
            escape_html(domain),
            escape_html(upstream),
            escape_html(reason)
        ),
        AlertEvent::SiteRecovered {
            domain,
            upstream,
            downtime,
            latency_ms,
        } => {
            let lat = latency_ms
                .map(|ms| format!(" ({ms} ms)"))
                .unwrap_or_default();
            format!(
                "🟢 <b>Site RECOVERED:</b> <code>{}</code>{}\nUpstream: <code>{}</code>\nDowntime: <b>{}</b>",
                escape_html(domain),
                lat,
                escape_html(upstream),
                escape_html(downtime)
            )
        }
        AlertEvent::SslExpiring { domain, days_left } => {
            if *days_left <= 0 {
                format!(
                    "⚠️ <b>SSL EXPIRED:</b> <code>{}</code>\nCheck Caddy logs and DNS settings.",
                    escape_html(domain)
                )
            } else {
                format!(
                    "⚠️ <b>SSL expiring soon:</b> <code>{}</code>\nDays remaining: <b>{}</b>",
                    escape_html(domain),
                    days_left
                )
            }
        }
        AlertEvent::UpdateAvailable {
            latest_version,
            release_url,
        } => format!(
            "🚀 <b>CaddyDaddy {} is available!</b>\n<a href=\"{}\">View changelog &amp; update in panel</a>",
            escape_html(latest_version),
            escape_html(release_url)
        ),
    }
}

fn escape_html(s: &str) -> String {
    s.replace('&', "&amp;")
        .replace('<', "&lt;")
        .replace('>', "&gt;")
}
