use crate::storage::{settings::AppSettings, sites::Site};

#[derive(Debug, Clone)]
pub struct RenderedConfig {
    pub main_caddyfile: String,
    pub site_files: Vec<(String, String)>,
    pub combined_caddyfile: String,
}

pub fn sanitize_filename(domain: &str) -> String {
    domain
        .chars()
        .map(|c| {
            if c.is_ascii_alphanumeric() || c == '.' || c == '-' || c == '_' {
                c
            } else {
                '_'
            }
        })
        .collect()
}

pub fn render_site_block(site: &Site, global_disable_http3: bool) -> String {
    let mut lines = Vec::new();
    lines.push(format!("{} {{", site.domain));

    if site.enable_compression {
        lines.push("    encode zstd gzip".to_string());
    }

    let disable_h3 = site.disable_http3.unwrap_or(global_disable_http3);
    if disable_h3 {
        // Prevent browsers from sticking to cached QUIC / HTTP3 Alt-Svc hints
        lines.push("    header -Alt-Svc".to_string());
    }

    let upstream_target = if site.upstream_scheme == "https" {
        format!("https://{}", site.upstream)
    } else {
        format!("http://{}", site.upstream)
    };

    let needs_host_override = site.pass_host_header == "upstream";
    let needs_tls_sni = site.upstream_scheme == "https" && !needs_host_override;
    let needs_tls_insecure = site.upstream_scheme == "https" && site.tls_insecure_skip_verify;

    lines.push(format!("    reverse_proxy {upstream_target} {{"));
    if needs_host_override {
        lines.push("        header_up Host {upstream_hostport}".to_string());
    } else {
        // Explicit Host preservation is required for Caddy >= 2.11 on https:// upstreams
        lines.push("        header_up Host {http.request.host}".to_string());
    }
    lines.push("        header_up X-Real-Ip {remote_host}".to_string());
    lines.push("        header_up X-Http-Version {http.request.proto}".to_string());
    if needs_tls_sni || needs_tls_insecure {
        lines.push("        transport http {".to_string());
        if needs_tls_sni {
            lines.push(format!("            tls_server_name {}", site.domain));
        }
        if needs_tls_insecure {
            lines.push("            tls_insecure_skip_verify".to_string());
        }
        lines.push("        }".to_string());
    }
    lines.push("    }".to_string());

    if !site.custom_directives.trim().is_empty() {
        lines.push(String::new());
        for raw_line in site.custom_directives.lines() {
            if raw_line.trim().is_empty() {
                continue;
            }
            lines.push(format!("    {}", raw_line.trim_end()));
        }
    }

    lines.push("}".to_string());

    if site.redirect_www && !site.domain.starts_with("www.") {
        lines.push(String::new());
        lines.push(format!("www.{} {{", site.domain));
        if disable_h3 {
            lines.push("    header -Alt-Svc".to_string());
        }
        lines.push(format!("    redir https://{}{{uri}} permanent", site.domain));
        lines.push("}".to_string());
    }

    lines.join("\n")
}

pub fn render_all(
    sites: &[Site],
    settings: &AppSettings,
    panel_upstream: &str,
    sites_dir_display: &str,
    custom_caddy_display: &str,
    existing_custom_caddy: &str,
) -> RenderedConfig {
    let any_site_disables_h3 = sites
        .iter()
        .any(|s| s.enabled && s.disable_http3 == Some(true));
    let disable_h3_globally = settings.global_disable_http3 || any_site_disables_h3;

    let mut global_block = String::from("# Managed by CaddyDaddy - do not edit directly\n");
    global_block.push_str("# Put manual Caddy rules into custom.caddy\n\n");
    global_block.push_str("{\n");
    global_block.push_str("    admin 127.0.0.1:2019\n");
    if disable_h3_globally {
        global_block.push_str("    servers {\n");
        global_block.push_str("        protocols h1 h2\n");
        global_block.push_str("    }\n");
    }
    global_block.push_str("}\n");

    let panel_block = if !settings.panel_domain.trim().is_empty() {
        format!(
            "\n{} {{\n    encode zstd gzip\n    reverse_proxy {}\n}}\n",
            settings.panel_domain.trim(),
            panel_upstream
        )
    } else {
        String::new()
    };

    let mut site_files = Vec::new();
    let mut combined_sites = String::new();

    for site in sites.iter().filter(|s| s.enabled) {
        let filename = format!("{}.caddy", sanitize_filename(&site.domain));
        let block = render_site_block(site, disable_h3_globally);
        combined_sites.push('\n');
        combined_sites.push_str(&block);
        combined_sites.push('\n');
        site_files.push((filename, format!("{block}\n")));
    }

    let main_caddyfile = format!(
        "{global_block}{panel_block}\nimport {sites_dir_display}/*.caddy\nimport {custom_caddy_display}\n"
    );

    let mut combined_caddyfile = format!("{global_block}{panel_block}{combined_sites}");
    if !existing_custom_caddy.trim().is_empty() {
        combined_caddyfile.push_str("\n# --- custom.caddy ---\n");
        combined_caddyfile.push_str(existing_custom_caddy);
        combined_caddyfile.push('\n');
    }

    RenderedConfig {
        main_caddyfile,
        site_files,
        combined_caddyfile,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn sample_site() -> Site {
        Site {
            id: "1".into(),
            domain: "app.example.com".into(),
            upstream: "10.0.0.5:443".into(),
            enabled: true,
            upstream_scheme: "https".into(),
            tls_insecure_skip_verify: true,
            pass_host_header: "preserve".into(),
            disable_http3: None,
            enable_compression: true,
            redirect_www: true,
            custom_directives: "header X-Proxy CaddyDaddy".into(),
            extra_json: "{}".into(),
            last_status: "unknown".into(),
            last_http_code: None,
            last_latency_ms: None,
            consecutive_failures: 0,
            down_since: None,
            ssl_expires_at: None,
            ssl_status: "unknown".into(),
            ssl_alert_sent: false,
            last_checked_at: None,
            created_at: "".into(),
            updated_at: "".into(),
        }
    }

    #[test]
    fn renders_https_skip_verify_and_custom_directives() {
        let block = render_site_block(&sample_site(), true);
        assert!(block.contains("app.example.com {"));
        assert!(block.contains("encode zstd gzip"));
        assert!(block.contains("header -Alt-Svc"));
        assert!(block.contains("reverse_proxy https://10.0.0.5:443 {"));
        assert!(block.contains("header_up Host {http.request.host}"));
        assert!(block.contains("header_up X-Real-Ip {remote_host}"));
        assert!(block.contains("header_up X-Http-Version {http.request.proto}"));
        assert!(block.contains("tls_server_name app.example.com"));
        assert!(block.contains("tls_insecure_skip_verify"));
        assert!(block.contains("header X-Proxy CaddyDaddy"));
        assert!(block.contains("www.app.example.com {"));
        assert!(block.contains("redir https://app.example.com{uri} permanent"));
    }

    #[test]
    fn renders_global_http3_disable_and_panel_domain() {
        let settings = AppSettings {
            global_disable_http3: true,
            panel_domain: "proxy.example.com".into(),
            ..Default::default()
        };

        let rendered = render_all(
            &[sample_site()],
            &settings,
            "127.0.0.1:2020",
            "/etc/caddydaddy/sites",
            "/etc/caddydaddy/custom.caddy",
            "",
        );

        assert!(rendered.main_caddyfile.contains("protocols h1 h2"));
        assert!(rendered.main_caddyfile.contains("proxy.example.com {"));
        assert!(rendered.combined_caddyfile.contains("app.example.com {"));
        assert_eq!(rendered.site_files.len(), 1);
    }
}
