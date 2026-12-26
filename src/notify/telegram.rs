use std::time::{Duration, Instant};
use anyhow::{anyhow, Context, Result};
use reqwest::Client;
use serde::{Deserialize, Serialize};

#[derive(Clone)]
pub struct TelegramClient {
    client: Client,
}

#[derive(Debug, Clone, Serialize)]
pub struct BotInfo {
    pub username: String,
    pub first_name: String,
}

#[derive(Debug, Clone, Serialize)]
pub struct PairedChat {
    pub chat_id: String,
    pub username: Option<String>,
    pub first_name: Option<String>,
    pub bot_username: String,
}

#[derive(Deserialize)]
struct TgResponse<T> {
    ok: bool,
    result: Option<T>,
    description: Option<String>,
}

#[derive(Deserialize)]
struct TgUser {
    username: Option<String>,
    first_name: String,
}

#[derive(Deserialize)]
struct TgUpdate {
    update_id: i64,
    message: Option<TgMessage>,
}

#[derive(Deserialize)]
struct TgMessage {
    chat: TgChat,
}

#[derive(Deserialize)]
struct TgChat {
    id: i64,
    username: Option<String>,
    first_name: Option<String>,
}

impl TelegramClient {
    pub fn new() -> Result<Self> {
        let client = Client::builder()
            .timeout(Duration::from_secs(35))
            .build()?;
        Ok(Self { client })
    }

    pub async fn get_me(&self, token: &str) -> Result<BotInfo> {
        let url = format!("https://api.telegram.org/bot{}/getMe", token.trim());
        let resp: TgResponse<TgUser> = self
            .client
            .get(&url)
            .timeout(Duration::from_secs(10))
            .send()
            .await
            .context("failed to reach Telegram API")?
            .json()
            .await
            .context("invalid Telegram API response")?;

        if !resp.ok {
            return Err(anyhow!(
                "{}",
                resp.description
                    .unwrap_or_else(|| "invalid Telegram bot token".into())
            ));
        }

        let user = resp.result.ok_or_else(|| anyhow!("missing bot info"))?;
        Ok(BotInfo {
            username: user.username.unwrap_or_default(),
            first_name: user.first_name,
        })
    }

    pub async fn send_message(&self, token: &str, chat_id: &str, html_text: &str) -> Result<()> {
        let url = format!("https://api.telegram.org/bot{}/sendMessage", token.trim());
        let resp: TgResponse<serde_json::Value> = self
            .client
            .post(&url)
            .timeout(Duration::from_secs(10))
            .json(&serde_json::json!({
                "chat_id": chat_id.trim(),
                "text": html_text,
                "parse_mode": "HTML",
                "disable_web_page_preview": true
            }))
            .send()
            .await
            .context("failed to reach Telegram API")?
            .json()
            .await
            .context("invalid Telegram sendMessage response")?;

        if !resp.ok {
            return Err(anyhow!(
                "{}",
                resp.description
                    .unwrap_or_else(|| "Telegram sendMessage failed".into())
            ));
        }
        Ok(())
    }

    /// Sends a UTF-8 file attachment (e.g., JSON backup) via Telegram Bot API `sendDocument`.
    pub async fn send_document(
        &self,
        token: &str,
        chat_id: &str,
        filename: &str,
        content: &[u8],
        caption_html: &str,
    ) -> Result<()> {
        let boundary = "----CaddyDaddyBoundary9e4b7c21";
        let mut body = Vec::with_capacity(content.len() + 512);

        let push_field = |buf: &mut Vec<u8>, name: &str, value: &str| {
            buf.extend_from_slice(format!("--{boundary}\r\n").as_bytes());
            buf.extend_from_slice(
                format!("Content-Disposition: form-data; name=\"{name}\"\r\n\r\n").as_bytes(),
            );
            buf.extend_from_slice(value.as_bytes());
            buf.extend_from_slice(b"\r\n");
        };

        push_field(&mut body, "chat_id", chat_id.trim());
        push_field(&mut body, "caption", caption_html);
        push_field(&mut body, "parse_mode", "HTML");

        let safe_name: String = filename
            .chars()
            .filter(|c| c.is_ascii_alphanumeric() || matches!(c, '.' | '-' | '_'))
            .collect();
        let safe_name = if safe_name.is_empty() {
            "caddydaddy-backup.json".to_string()
        } else {
            safe_name
        };

        body.extend_from_slice(format!("--{boundary}\r\n").as_bytes());
        body.extend_from_slice(
            format!(
                "Content-Disposition: form-data; name=\"document\"; filename=\"{safe_name}\"\r\n\
                 Content-Type: application/json\r\n\r\n"
            )
            .as_bytes(),
        );
        body.extend_from_slice(content);
        body.extend_from_slice(format!("\r\n--{boundary}--\r\n").as_bytes());

        let url = format!("https://api.telegram.org/bot{}/sendDocument", token.trim());
        let resp: TgResponse<serde_json::Value> = self
            .client
            .post(&url)
            .header(
                "Content-Type",
                format!("multipart/form-data; boundary={boundary}"),
            )
            .timeout(Duration::from_secs(15))
            .body(body)
            .send()
            .await
            .context("failed to reach Telegram API")?
            .json()
            .await
            .context("invalid Telegram sendDocument response")?;

        if !resp.ok {
            return Err(anyhow!(
                "{}",
                resp.description
                    .unwrap_or_else(|| "Telegram sendDocument failed".into())
            ));
        }
        Ok(())
    }

    /// Verifies bot token, drops stale updates, then waits up to `timeout_secs` for the user
    /// to send `/start` (or any message) to their bot and automatically captures their `chat_id`.
    pub async fn pair_chat(&self, token: &str, timeout_secs: u64) -> Result<PairedChat> {
        let token = token.trim();
        let bot = self.get_me(token).await?;

        // Drain existing updates so we only match the fresh /start
        let mut offset: i64 = 0;
        let flush_url = format!("https://api.telegram.org/bot{token}/getUpdates?timeout=0");
        if let Ok(resp) = self
            .client
            .get(&flush_url)
            .timeout(Duration::from_secs(8))
            .send()
            .await
        {
            if let Ok(parsed) = resp.json::<TgResponse<Vec<TgUpdate>>>().await {
                if let Some(updates) = parsed.result {
                    if let Some(last) = updates.last() {
                        offset = last.update_id + 1;
                    }
                }
            }
        }

        let deadline = Instant::now() + Duration::from_secs(timeout_secs);
        while Instant::now() < deadline {
            let remaining = deadline
                .saturating_duration_since(Instant::now())
                .as_secs()
                .clamp(1, 15);
            let url = format!(
                "https://api.telegram.org/bot{token}/getUpdates?offset={offset}&timeout={remaining}"
            );
            let resp = self
                .client
                .get(&url)
                .timeout(Duration::from_secs(remaining + 8))
                .send()
                .await
                .context("failed polling Telegram updates")?;
            let parsed: TgResponse<Vec<TgUpdate>> = resp.json().await?;
            if !parsed.ok {
                return Err(anyhow!(
                    "{}",
                    parsed.description.unwrap_or_else(|| "getUpdates failed".into())
                ));
            }
            if let Some(updates) = parsed.result {
                for upd in updates {
                    offset = upd.update_id + 1;
                    if let Some(msg) = upd.message {
                        let chat_id = msg.chat.id.to_string();
                        let _ = self
                            .send_message(
                                token,
                                &chat_id,
                                "✅ <b>CaddyDaddy connected!</b>\nYou will receive alerts here when an upstream goes down or an SSL certificate needs attention.",
                            )
                            .await;
                        return Ok(PairedChat {
                            chat_id,
                            username: msg.chat.username,
                            first_name: msg.chat.first_name,
                            bot_username: bot.username,
                        });
                    }
                }
            }
        }

        Err(anyhow!(
            "Timed out waiting for /start message in @{}",
            bot.username
        ))
    }
}
