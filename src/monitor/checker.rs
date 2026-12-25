use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};

use anyhow::{anyhow, Result};
use chrono::{DateTime, Utc};
use reqwest::Client;
use rustls::client::danger::{HandshakeSignatureValid, ServerCertVerified, ServerCertVerifier};
use rustls::pki_types::{CertificateDer, ServerName, UnixTime};
use rustls::{ClientConfig, DigitallySignedStruct, Error as TlsError, SignatureScheme};
use serde::Serialize;
use tokio::net::TcpStream;
use tokio_rustls::TlsConnector;
use x509_parser::prelude::parse_x509_certificate;

use crate::storage::sites::{normalize_health_check_path, Site};

const MAX_CHECK_BODY_BYTES: usize = 128 * 1024;
const MAX_SAMPLE_PREVIEW_BYTES: usize = 16 * 1024;

#[derive(Debug, Clone, Serialize, PartialEq, Eq)]
pub struct KeywordSuggestion {
    pub source: &'static str, // "title" | "og"
    pub text: String,
}

#[derive(Debug, Clone, Serialize)]
pub struct PageSampleResult {
    pub http_code: u16,
    pub latency_ms: i64,
    pub path: String,
    pub suggestions: Vec<KeywordSuggestion>,
    pub sample: String,
    pub truncated: bool,
}

#[derive(Debug, Clone)]
pub struct UpstreamCheckResult {
    pub is_up: bool,
    pub http_code: Option<i64>,
    pub latency_ms: Option<i64>,
    pub error: Option<String>,
}

#[derive(Debug, Clone)]
pub struct SslCheckResult {
    pub status: String, // "valid" | "expiring" | "expired" | "error"
    pub expires_at: Option<DateTime<Utc>>,
    pub days_left: Option<i64>,
    pub error: Option<String>,
}

async fn read_limited_body(mut resp: reqwest::Response, max_bytes: usize) -> (String, bool) {
    let mut buf = Vec::with_capacity(max_bytes.min(16 * 1024));
    let mut truncated = false;
    while let Ok(Some(chunk)) = resp.chunk().await {
        let remaining = max_bytes.saturating_sub(buf.len());
        if remaining == 0 {
            truncated = true;
            break;
        }
        if chunk.len() > remaining {
            buf.extend_from_slice(&chunk[..remaining]);
            truncated = true;
            break;
        }
        buf.extend_from_slice(&chunk);
    }
    (String::from_utf8_lossy(&buf).into_owned(), truncated)
}

pub async fn check_upstream(
    client_strict: &Client,
    client_insecure: &Client,
    site: &Site,
) -> UpstreamCheckResult {
    let path = normalize_health_check_path(&site.health_check_path).unwrap_or_else(|_| "/".into());
    let url = format!("{}://{}{}", site.upstream_scheme, site.upstream, path);
    let client = if site.upstream_scheme == "https" && site.tls_insecure_skip_verify {
        client_insecure
    } else {
        client_strict
    };

    let keyword = site.health_check_keyword.trim();
    let mut req = client
        .get(&url)
        .header(
            "User-Agent",
            format!("CaddyDaddy-Monitor/{}", crate::config::VERSION),
        )
        .header("Accept-Encoding", "identity")
        .timeout(Duration::from_secs(10));
    if site.pass_host_header == "preserve" {
        req = req.header("Host", &site.domain);
    }

    let start = Instant::now();
    match req.send().await {
        Ok(resp) => {
            let latency_ms = start.elapsed().as_millis() as i64;
            let code = resp.status().as_u16() as i64;

            if !keyword.is_empty() {
                if code >= 400 {
                    return UpstreamCheckResult {
                        is_up: false,
                        http_code: Some(code),
                        latency_ms: Some(latency_ms),
                        error: Some(format!("HTTP {code} on {path}")),
                    };
                }
                let (body, _) = read_limited_body(resp, MAX_CHECK_BODY_BYTES).await;
                let found = contains_ignore_case(&body, keyword);
                return UpstreamCheckResult {
                    is_up: found,
                    http_code: Some(code),
                    latency_ms: Some(latency_ms),
                    error: if found {
                        None
                    } else {
                        Some(format!("keyword not found on {path} (HTTP {code})"))
                    },
                };
            }

            let is_up = code < 500;
            UpstreamCheckResult {
                is_up,
                http_code: Some(code),
                latency_ms: Some(latency_ms),
                error: if is_up {
                    None
                } else {
                    Some(format!("HTTP {code}"))
                },
            }
        }
        Err(err) => UpstreamCheckResult {
            is_up: false,
            http_code: None,
            latency_ms: None,
            error: Some(err.to_string()),
        },
    }
}

pub async fn fetch_page_sample(
    domain: &str,
    upstream: &str,
    upstream_scheme: &str,
    tls_insecure_skip_verify: bool,
    pass_host_header: &str,
    raw_path: &str,
) -> Result<PageSampleResult> {
    let path = normalize_health_check_path(raw_path)?;
    let scheme = if upstream_scheme == "https" {
        "https"
    } else {
        "http"
    };
    let clean_upstream = upstream
        .trim()
        .trim_start_matches("https://")
        .trim_start_matches("http://")
        .trim_end_matches('/');
    if clean_upstream.is_empty() || clean_upstream.contains(char::is_whitespace) {
        return Err(anyhow!("invalid upstream address"));
    }

    let url = format!("{scheme}://{clean_upstream}{path}");
    let client = Client::builder()
        .danger_accept_invalid_certs(scheme == "https" && tls_insecure_skip_verify)
        .redirect(reqwest::redirect::Policy::none())
        .timeout(Duration::from_secs(10))
        .build()?;

    let mut req = client
        .get(&url)
        .header(
            "User-Agent",
            format!("CaddyDaddy-Monitor/{}", crate::config::VERSION),
        )
        .header("Accept-Encoding", "identity");
    let clean_domain = domain
        .trim()
        .trim_start_matches("https://")
        .trim_start_matches("http://")
        .trim_end_matches('/');
    if pass_host_header == "preserve" && !clean_domain.is_empty() {
        req = req.header("Host", clean_domain);
    }

    let start = Instant::now();
    let resp = req.send().await?;
    let latency_ms = start.elapsed().as_millis() as i64;
    let http_code = resp.status().as_u16();

    let (body, read_truncated) = read_limited_body(resp, MAX_CHECK_BODY_BYTES).await;
    let suggestions = extract_keyword_suggestions(&body);
    let (sample, preview_truncated) = truncate_utf8(&body, MAX_SAMPLE_PREVIEW_BYTES);

    Ok(PageSampleResult {
        http_code,
        latency_ms,
        path,
        suggestions,
        sample: sample.to_string(),
        truncated: read_truncated || preview_truncated,
    })
}

pub fn contains_ignore_case(haystack: &str, needle: &str) -> bool {
    if needle.is_empty() {
        return true;
    }
    haystack.to_lowercase().contains(&needle.to_lowercase())
}

fn truncate_utf8(s: &str, max_bytes: usize) -> (&str, bool) {
    if s.len() <= max_bytes {
        return (s, false);
    }
    let mut end = max_bytes;
    while end > 0 && !s.is_char_boundary(end) {
        end -= 1;
    }
    (&s[..end], true)
}

fn collapse_whitespace(s: &str) -> String {
    s.split_whitespace().collect::<Vec<_>>().join(" ")
}

fn strip_html_tags(s: &str) -> String {
    let mut out = String::with_capacity(s.len());
    let mut in_tag = false;
    for ch in s.chars() {
        match ch {
            '<' => in_tag = true,
            '>' => in_tag = false,
            _ if !in_tag => out.push(ch),
            _ => {}
        }
    }
    out
}

fn extract_tag_inner(html: &str, lower: &str, tag: &str) -> Option<String> {
    let open_prefix = format!("<{tag}");
    let close_tag = format!("</{tag}>");
    let mut search_from = 0;

    while let Some(rel_start) = lower[search_from..].find(&open_prefix) {
        let start = search_from + rel_start;
        let after_name = start + open_prefix.len();
        let next_byte = lower.as_bytes().get(after_name).copied();
        let valid_boundary = matches!(next_byte, Some(b'>' | b' ' | b'\t' | b'\r' | b'\n' | b'/'));
        if !valid_boundary {
            search_from = after_name;
            continue;
        }
        let open_end = lower[after_name..].find('>')? + after_name + 1;
        let close_start = lower[open_end..].find(&close_tag)? + open_end;
        let inner = &html[open_end..close_start];
        let text = collapse_whitespace(&strip_html_tags(inner));
        if !text.is_empty() {
            return Some(text);
        }
        search_from = close_start + close_tag.len();
    }
    None
}

fn extract_meta_attr(tag_html: &str, attr_name: &str) -> Option<String> {
    let lower = tag_html.to_ascii_lowercase();
    let needle = format!("{attr_name}=");
    let pos = lower.find(&needle)?;
    let rest = tag_html[pos + needle.len()..].trim_start();
    let quote = rest.chars().next()?;
    if quote == '"' || quote == '\'' {
        let inner = &rest[quote.len_utf8()..];
        let end = inner.find(quote)?;
        Some(collapse_whitespace(&inner[..end]))
    } else {
        let end = rest
            .find(|c: char| c.is_whitespace() || c == '>' || c == '/')
            .unwrap_or(rest.len());
        Some(collapse_whitespace(&rest[..end]))
    }
}

fn extract_og_site_name(html: &str, lower: &str) -> Option<String> {
    let mut pos = 0;
    while let Some(rel) = lower[pos..].find("<meta") {
        let start = pos + rel;
        let end = lower[start..].find('>')? + start + 1;
        let tag = &html[start..end];
        let tag_lower = &lower[start..end];
        if tag_lower.contains("og:site_name") {
            if let Some(content) = extract_meta_attr(tag, "content") {
                if !content.is_empty() {
                    return Some(content);
                }
            }
        }
        pos = end;
    }
    None
}

pub fn extract_keyword_suggestions(html: &str) -> Vec<KeywordSuggestion> {
    let lower = html.to_ascii_lowercase();
    let mut out: Vec<KeywordSuggestion> = Vec::new();

    let mut push_unique = |source: &'static str, candidate: String| {
        let trimmed = candidate.trim();
        if trimmed.len() < 2 || trimmed.chars().count() > 50 {
            return;
        }
        // Only suggest strings that genuinely match our case-insensitive body check
        if !contains_ignore_case(html, trimmed) {
            return;
        }
        if out
            .iter()
            .any(|existing| existing.text.eq_ignore_ascii_case(trimmed))
        {
            return;
        }
        out.push(KeywordSuggestion {
            source,
            text: trimmed.to_string(),
        });
    };

    // Prefer og:site_name and concise brand part of <title> (avoid dynamic <h1> or long SEO titles)
    if let Some(og) = extract_og_site_name(html, &lower) {
        push_unique("og", og);
    }

    if let Some(title) = extract_tag_inner(html, &lower, "title") {
        let mut used_short = false;
        for sep in [" — ", " – ", " | ", " - "] {
            if let Some((head, _)) = title.split_once(sep) {
                let short = head.trim();
                if short.chars().count() >= 2 && short.chars().count() <= 40 {
                    push_unique("title", short.to_string());
                    used_short = true;
                    break;
                }
            }
        }
        if !used_short && title.chars().count() <= 40 {
            push_unique("title", title);
        }
    }

    out.truncate(3);
    out
}

#[derive(Debug)]
struct CertCaptureVerifier {
    leaf_cert: Arc<Mutex<Option<Vec<u8>>>>,
}

impl ServerCertVerifier for CertCaptureVerifier {
    fn verify_server_cert(
        &self,
        end_entity: &CertificateDer<'_>,
        _intermediates: &[CertificateDer<'_>],
        _server_name: &ServerName<'_>,
        _ocsp_response: &[u8],
        _now: UnixTime,
    ) -> Result<ServerCertVerified, TlsError> {
        if let Ok(mut guard) = self.leaf_cert.lock() {
            *guard = Some(end_entity.as_ref().to_vec());
        }
        Ok(ServerCertVerified::assertion())
    }

    fn verify_tls12_signature(
        &self,
        _message: &[u8],
        _cert: &CertificateDer<'_>,
        _dss: &DigitallySignedStruct,
    ) -> Result<HandshakeSignatureValid, TlsError> {
        Ok(HandshakeSignatureValid::assertion())
    }

    fn verify_tls13_signature(
        &self,
        _message: &[u8],
        _cert: &CertificateDer<'_>,
        _dss: &DigitallySignedStruct,
    ) -> Result<HandshakeSignatureValid, TlsError> {
        Ok(HandshakeSignatureValid::assertion())
    }

    #[allow(deprecated)]
    fn supported_verify_schemes(&self) -> Vec<SignatureScheme> {
        rustls::crypto::ring::default_provider()
            .signature_verification_algorithms
            .supported_schemes()
    }
}

pub async fn check_ssl(domain: &str) -> SslCheckResult {
    let server_name = match ServerName::try_from(domain.to_string()) {
        Ok(name) => name,
        Err(e) => {
            return SslCheckResult {
                status: "error".into(),
                expires_at: None,
                days_left: None,
                error: Some(format!("invalid domain: {e}")),
            };
        }
    };

    let leaf_cert = Arc::new(Mutex::new(None));
    let verifier = Arc::new(CertCaptureVerifier {
        leaf_cert: leaf_cert.clone(),
    });

    #[allow(deprecated)]
    let provider = Arc::new(rustls::crypto::ring::default_provider());
    let config = ClientConfig::builder_with_provider(provider)
        .with_safe_default_protocol_versions()
        .expect("rustls default protocol versions")
        .dangerous()
        .with_custom_certificate_verifier(verifier)
        .with_no_client_auth();

    let connector = TlsConnector::from(Arc::new(config));

    // Try local Caddy listener (127.0.0.1:443) first with SNI = domain so we avoid
    // NAT hairpinning issues on VPSes, falling back to external domain:443 if needed.
    let local_res = tokio::time::timeout(Duration::from_secs(4), async {
        let tcp = TcpStream::connect("127.0.0.1:443").await?;
        let _tls = connector.connect(server_name.clone(), tcp).await?;
        Ok::<(), anyhow::Error>(())
    })
    .await;

    let connected = matches!(local_res, Ok(Ok(())));
    if !connected {
        let addr = format!("{domain}:443");
        let ext_res = tokio::time::timeout(Duration::from_secs(6), async {
            let tcp = TcpStream::connect(&addr).await?;
            let _tls = connector.connect(server_name, tcp).await?;
            Ok::<(), anyhow::Error>(())
        })
        .await;

        match ext_res {
            Ok(Ok(())) => {}
            Ok(Err(e)) => {
                return SslCheckResult {
                    status: "error".into(),
                    expires_at: None,
                    days_left: None,
                    error: Some(e.to_string()),
                };
            }
            Err(_) => {
                return SslCheckResult {
                    status: "error".into(),
                    expires_at: None,
                    days_left: None,
                    error: Some("TLS handshake timeout".into()),
                };
            }
        }
    }

    let der = leaf_cert.lock().ok().and_then(|g| g.clone());
    let Some(der_bytes) = der else {
        return SslCheckResult {
            status: "error".into(),
            expires_at: None,
            days_left: None,
            error: Some("no certificate presented".into()),
        };
    };

    match parse_x509_certificate(&der_bytes) {
        Ok((_, cert)) => {
            let not_after_ts = cert.validity().not_after.timestamp();
            let expires_at = DateTime::from_timestamp(not_after_ts, 0);
            let days_left = expires_at.map(|dt| (dt - Utc::now()).num_days());
            let status = match days_left {
                Some(d) if d <= 0 => "expired",
                Some(d) if d <= 14 => "expiring",
                Some(_) => "valid",
                None => "error",
            };
            SslCheckResult {
                status: status.into(),
                expires_at,
                days_left,
                error: None,
            }
        }
        Err(e) => SslCheckResult {
            status: "error".into(),
            expires_at: None,
            days_left: None,
            error: Some(format!("certificate parse error: {e}")),
        },
    }
}

pub fn format_downtime(down_since_rfc3339: &str) -> String {
    let Ok(start) = DateTime::parse_from_rfc3339(down_since_rfc3339) else {
        return "unknown".into();
    };
    let secs = (Utc::now() - start.with_timezone(&Utc)).num_seconds().max(0);
    if secs < 60 {
        format!("{secs}s")
    } else if secs < 3600 {
        format!("{}m {}s", secs / 60, secs % 60)
    } else {
        format!("{}h {}m", secs / 3600, (secs % 3600) / 60)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn extracts_stable_brand_and_og_suggestions_without_dynamic_h1() {
        let html = r#"<!doctype html>
<html lang="ru">
<head>
  <meta charset="utf-8">
  <TITLE>ExampleFlix — смотреть фильмы онлайн 2026</TITLE>
  <meta property="og:site_name" content="ExampleFlix TV">
</head>
<body>
  <h1 class="hero">Новинки этой недели</h1>
</body>
</html>"#;

        let suggestions = extract_keyword_suggestions(html);
        assert_eq!(suggestions.len(), 2);
        assert_eq!(suggestions[0].source, "og");
        assert_eq!(suggestions[0].text, "ExampleFlix TV");
        assert_eq!(suggestions[1].source, "title");
        assert_eq!(suggestions[1].text, "ExampleFlix");

        // Short title without separator is kept as-is, while <h1> is ignored
        let html2 = "<html><head><title>Мой Блог</title></head><body><h1>Статья дня</h1></body></html>";
        let s2 = extract_keyword_suggestions(html2);
        assert_eq!(s2.len(), 1);
        assert_eq!(s2[0].source, "title");
        assert_eq!(s2[0].text, "Мой Блог");
        assert!(contains_ignore_case(html2, "мой блог"));
    }

    #[test]
    fn truncates_utf8_cleanly() {
        let text = "Привет мир";
        let (cut, truncated) = truncate_utf8(text, 7);
        assert!(truncated);
        assert_eq!(cut, "При");
    }
}
