use std::net::IpAddr;
use std::time::Duration;
use reqwest::Client;
use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Serialize)]
pub struct DnsCheckResult {
    pub domain: String,
    pub expected_ip: String,
    pub a_records: Vec<String>,
    pub aaaa_records: Vec<String>,
    pub matches: bool,
    pub status: String, // "ok" | "mismatch" | "missing" | "unknown_vps_ip" | "error"
}

#[derive(Deserialize)]
struct DohResponse {
    #[serde(rename = "Answer")]
    answer: Option<Vec<DohAnswer>>,
}

#[derive(Deserialize)]
struct DohAnswer {
    #[serde(rename = "type")]
    record_type: u16,
    data: String,
}

pub async fn detect_public_ip(client: &Client) -> Option<String> {
    let endpoints = [
        "https://api.ipify.org",
        "https://ifconfig.me/ip",
        "https://icanhazip.com",
    ];
    for url in endpoints {
        if let Ok(resp) = client
            .get(url)
            .timeout(Duration::from_secs(4))
            .send()
            .await
        {
            if resp.status().is_success() {
                if let Ok(text) = resp.text().await {
                    let trimmed = text.trim();
                    if trimmed.parse::<IpAddr>().is_ok() {
                        return Some(trimmed.to_string());
                    }
                }
            }
        }
    }
    None
}

async fn query_doh(client: &Client, domain: &str, rr_type: &str, expected_type_num: u16) -> Option<Vec<String>> {
    let providers = [
        format!("https://cloudflare-dns.com/dns-query?name={domain}&type={rr_type}"),
        format!("https://dns.google/resolve?name={domain}&type={rr_type}"),
    ];

    for url in providers {
        let req = client
            .get(&url)
            .header("Accept", "application/dns-json")
            .timeout(Duration::from_secs(4))
            .send()
            .await;

        if let Ok(resp) = req {
            if resp.status().is_success() {
                if let Ok(parsed) = resp.json::<DohResponse>().await {
                    let mut out = Vec::new();
                    if let Some(answers) = parsed.answer {
                        for ans in answers {
                            if ans.record_type == expected_type_num
                                && ans.data.parse::<IpAddr>().is_ok()
                                && !out.contains(&ans.data)
                            {
                                out.push(ans.data);
                            }
                        }
                    }
                    return Some(out);
                }
            }
        }
    }
    None
}

pub async fn check_dns(client: &Client, domain: &str, expected_ip: &str) -> DnsCheckResult {
    let clean_domain = domain
        .trim()
        .trim_start_matches("https://")
        .trim_start_matches("http://")
        .trim_end_matches('/')
        .to_lowercase();

    let (a_doh, aaaa_doh) = tokio::join!(
        query_doh(client, &clean_domain, "A", 1),
        query_doh(client, &clean_domain, "AAAA", 28)
    );

    let (mut a_records, mut aaaa_records) = match (a_doh, aaaa_doh) {
        (Some(a), Some(aaaa)) => (a, aaaa),
        (Some(a), None) => (a, Vec::new()),
        (None, Some(aaaa)) => (Vec::new(), aaaa),
        (None, None) => {
            // Fallback to OS resolver
            let mut a = Vec::new();
            let mut aaaa = Vec::new();
            if let Ok(addrs) = tokio::net::lookup_host(format!("{clean_domain}:80")).await {
                for addr in addrs {
                    match addr.ip() {
                        IpAddr::V4(v4) => {
                            let s = v4.to_string();
                            if !a.contains(&s) {
                                a.push(s);
                            }
                        }
                        IpAddr::V6(v6) => {
                            let s = v6.to_string();
                            if !aaaa.contains(&s) {
                                aaaa.push(s);
                            }
                        }
                    }
                }
            }
            (a, aaaa)
        }
    };

    a_records.sort();
    aaaa_records.sort();

    let expected = expected_ip.trim();
    let (matches, status) = if a_records.is_empty() && aaaa_records.is_empty() {
        (false, "missing".to_string())
    } else if expected.is_empty() {
        (false, "unknown_vps_ip".to_string())
    } else if a_records.iter().any(|ip| ip == expected)
        || aaaa_records.iter().any(|ip| ip == expected)
    {
        (true, "ok".to_string())
    } else {
        (false, "mismatch".to_string())
    };

    DnsCheckResult {
        domain: clean_domain,
        expected_ip: expected.to_string(),
        a_records,
        aaaa_records,
        matches,
        status,
    }
}
