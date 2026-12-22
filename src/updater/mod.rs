use std::time::{Duration, Instant};
use anyhow::{anyhow, Context, Result};
use reqwest::Client;
use semver::Version;
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};

use crate::config::VERSION;

#[derive(Debug, Clone, Serialize)]
pub struct UpdateInfo {
    pub current_version: String,
    pub latest_version: Option<String>,
    pub update_available: bool,
    pub configured: bool,
    pub release_url: Option<String>,
    pub published_at: Option<String>,
    pub changelog: Option<String>,
    pub asset_name: Option<String>,
    pub download_url: Option<String>,
    pub checksums_url: Option<String>,
    pub error: Option<String>,
}

#[derive(Deserialize)]
struct GithubRelease {
    tag_name: String,
    html_url: String,
    published_at: Option<String>,
    body: Option<String>,
    assets: Vec<GithubAsset>,
}

#[derive(Deserialize)]
struct GithubAsset {
    name: String,
    browser_download_url: String,
}

pub fn expected_asset_name() -> Option<&'static str> {
    match (std::env::consts::OS, std::env::consts::ARCH) {
        ("linux", "x86_64") => Some("caddydaddy-linux-amd64"),
        ("linux", "aarch64") => Some("caddydaddy-linux-arm64"),
        _ => None,
    }
}

pub fn is_newer(current: &str, latest_tag: &str) -> bool {
    let cur = Version::parse(current.trim_start_matches('v'));
    let lat = Version::parse(latest_tag.trim_start_matches('v'));
    match (cur, lat) {
        (Ok(c), Ok(l)) => l > c,
        _ => false,
    }
}

pub fn parse_checksum_for_asset(checksums_text: &str, asset_name: &str) -> Option<String> {
    for line in checksums_text.lines() {
        let parts: Vec<&str> = line.split_whitespace().collect();
        if parts.len() >= 2 {
            let file = parts[1].trim_start_matches('*');
            if file == asset_name {
                return Some(parts[0].to_lowercase());
            }
        }
    }
    None
}

pub async fn check_latest_release(repo: &str) -> UpdateInfo {
    if repo.is_empty() || repo.starts_with("OWNER/") {
        return UpdateInfo {
            current_version: VERSION.to_string(),
            latest_version: Some(VERSION.to_string()),
            update_available: false,
            configured: false,
            release_url: None,
            published_at: None,
            changelog: None,
            asset_name: expected_asset_name().map(String::from),
            download_url: None,
            checksums_url: None,
            error: None,
        };
    }

    let client = match Client::builder().timeout(Duration::from_secs(12)).build() {
        Ok(c) => c,
        Err(e) => {
            return UpdateInfo {
                current_version: VERSION.to_string(),
                latest_version: None,
                update_available: false,
                configured: true,
                release_url: None,
                published_at: None,
                changelog: None,
                asset_name: expected_asset_name().map(String::from),
                download_url: None,
                checksums_url: None,
                error: Some(e.to_string()),
            };
        }
    };

    let url = format!("https://api.github.com/repos/{repo}/releases/latest");
    let resp = client
        .get(&url)
        .header("User-Agent", format!("CaddyDaddy/{VERSION}"))
        .header("Accept", "application/vnd.github+json")
        .send()
        .await;

    let resp = match resp {
        Ok(r) => r,
        Err(e) => {
            return UpdateInfo {
                current_version: VERSION.to_string(),
                latest_version: None,
                update_available: false,
                configured: true,
                release_url: None,
                published_at: None,
                changelog: None,
                asset_name: expected_asset_name().map(String::from),
                download_url: None,
                checksums_url: None,
                error: Some(e.to_string()),
            };
        }
    };

    if resp.status().as_u16() == 404 {
        return UpdateInfo {
            current_version: VERSION.to_string(),
            latest_version: Some(VERSION.to_string()),
            update_available: false,
            configured: true,
            release_url: Some(format!("https://github.com/{repo}/releases")),
            published_at: None,
            changelog: None,
            asset_name: expected_asset_name().map(String::from),
            download_url: None,
            checksums_url: None,
            error: None,
        };
    }

    if !resp.status().is_success() {
        return UpdateInfo {
            current_version: VERSION.to_string(),
            latest_version: None,
            update_available: false,
            configured: true,
            release_url: None,
            published_at: None,
            changelog: None,
            asset_name: expected_asset_name().map(String::from),
            download_url: None,
            checksums_url: None,
            error: Some(format!("GitHub API HTTP {}", resp.status())),
        };
    }

    let release: GithubRelease = match resp.json().await {
        Ok(r) => r,
        Err(e) => {
            return UpdateInfo {
                current_version: VERSION.to_string(),
                latest_version: None,
                update_available: false,
                configured: true,
                release_url: None,
                published_at: None,
                changelog: None,
                asset_name: expected_asset_name().map(String::from),
                download_url: None,
                checksums_url: None,
                error: Some(e.to_string()),
            };
        }
    };

    let wanted = expected_asset_name();
    let download_url = wanted.and_then(|name| {
        release
            .assets
            .iter()
            .find(|a| a.name == name)
            .map(|a| a.browser_download_url.clone())
    });
    let checksums_url = release
        .assets
        .iter()
        .find(|a| a.name == "checksums.txt")
        .map(|a| a.browser_download_url.clone());

    let latest_clean = release.tag_name.trim_start_matches('v').to_string();
    let available = is_newer(VERSION, &latest_clean);

    UpdateInfo {
        current_version: VERSION.to_string(),
        latest_version: Some(latest_clean),
        update_available: available,
        configured: true,
        release_url: Some(release.html_url),
        published_at: release.published_at,
        changelog: release.body,
        asset_name: wanted.map(String::from),
        download_url,
        checksums_url,
        error: None,
    }
}

pub async fn download_and_replace_self(info: &UpdateInfo) -> Result<String> {
    let download_url = info
        .download_url
        .as_deref()
        .ok_or_else(|| anyhow!("no binary asset found for this platform"))?;
    let asset_name = info
        .asset_name
        .as_deref()
        .ok_or_else(|| anyhow!("unsupported platform for self-update"))?;
    let checksums_url = info
        .checksums_url
        .as_deref()
        .ok_or_else(|| anyhow!("checksums.txt missing in release; refusing unverified update"))?;

    let client = Client::builder()
        .timeout(Duration::from_secs(120))
        .build()?;

    let checksums_text = client
        .get(checksums_url)
        .header("User-Agent", format!("CaddyDaddy/{VERSION}"))
        .send()
        .await?
        .error_for_status()?
        .text()
        .await?;

    let expected_sha = parse_checksum_for_asset(&checksums_text, asset_name)
        .ok_or_else(|| anyhow!("checksum for {asset_name} not found in checksums.txt"))?;

    let bytes = client
        .get(download_url)
        .header("User-Agent", format!("CaddyDaddy/{VERSION}"))
        .send()
        .await?
        .error_for_status()?
        .bytes()
        .await?;

    let mut hasher = Sha256::new();
    hasher.update(&bytes);
    let actual_sha = hex::encode(hasher.finalize());

    if actual_sha != expected_sha {
        return Err(anyhow!(
            "SHA256 mismatch: expected {expected_sha}, got {actual_sha}"
        ));
    }

    let current_exe = std::env::current_exe().context("cannot determine current binary path")?;
    let new_path = current_exe.with_extension("new");
    let bak_path = current_exe.with_extension("bak");

    std::fs::write(&new_path, &bytes)
        .with_context(|| format!("failed to write {}", new_path.display()))?;

    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        std::fs::set_permissions(&new_path, std::fs::Permissions::from_mode(0o755))?;
    }

    // Keep backup of previous binary and atomically swap in the new one
    let _ = std::fs::copy(&current_exe, &bak_path);
    std::fs::rename(&new_path, &current_exe).with_context(|| {
        format!(
            "failed to replace {} (check write permissions)",
            current_exe.display()
        )
    })?;

    Ok(info
        .latest_version
        .clone()
        .unwrap_or_else(|| "latest".into()))
}

pub struct CachedUpdate {
    pub info: UpdateInfo,
    pub fetched_at: Instant,
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn semver_comparison_works() {
        assert!(is_newer("0.1.0", "v0.2.0"));
        assert!(is_newer("0.1.0", "0.1.1"));
        assert!(!is_newer("0.2.0", "v0.2.0"));
        assert!(!is_newer("0.2.0", "v0.1.9"));
    }

    #[test]
    fn checksum_parser_matches_asset() {
        let txt = "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa  caddydaddy-linux-amd64\nbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb *caddydaddy-linux-arm64\n";
        assert_eq!(
            parse_checksum_for_asset(txt, "caddydaddy-linux-amd64").as_deref(),
            Some("aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa")
        );
        assert_eq!(
            parse_checksum_for_asset(txt, "caddydaddy-linux-arm64").as_deref(),
            Some("bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb")
        );
    }
}
