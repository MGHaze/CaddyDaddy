use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};

use chrono::{DateTime, Utc};
use reqwest::Client;
use rustls::client::danger::{HandshakeSignatureValid, ServerCertVerified, ServerCertVerifier};
use rustls::pki_types::{CertificateDer, ServerName, UnixTime};
use rustls::{ClientConfig, DigitallySignedStruct, Error as TlsError, SignatureScheme};
use tokio::net::TcpStream;
use tokio_rustls::TlsConnector;
use x509_parser::prelude::parse_x509_certificate;

use crate::storage::sites::Site;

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

pub async fn check_upstream(
    client_strict: &Client,
    client_insecure: &Client,
    site: &Site,
) -> UpstreamCheckResult {
    let url = format!("{}://{}/", site.upstream_scheme, site.upstream);
    let client = if site.upstream_scheme == "https" && site.tls_insecure_skip_verify {
        client_insecure
    } else {
        client_strict
    };

    let mut req = client
        .get(&url)
        .header("User-Agent", format!("CaddyDaddy-Monitor/{}", crate::config::VERSION))
        .timeout(Duration::from_secs(10));
    if site.pass_host_header == "preserve" {
        req = req.header("Host", &site.domain);
    }

    let start = Instant::now();
    match req.send().await {
        Ok(resp) => {
            let latency_ms = start.elapsed().as_millis() as i64;
            let code = resp.status().as_u16() as i64;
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
