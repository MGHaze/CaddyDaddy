use crate::storage::{settings::AppSettings, sites::Site};

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum LineOrigin {
    PanelDomain,
    Site { domain: String },
    SiteCustomDirective { domain: String, line: usize },
    CustomCaddy { line: usize },
}

#[derive(Debug, Clone)]
pub struct RenderedConfig {
    pub main_caddyfile: String,
    pub site_files: Vec<(String, String)>,
    pub combined_caddyfile: String,
    pub line_origins: Vec<Option<LineOrigin>>,
    pub custom_caddy_start_line: Option<usize>,
    pub custom_caddy_lines: usize,
}

impl RenderedConfig {
    /// Resolve a 1-based line number from `combined_caddyfile` back to its logical source.
    pub fn resolve_line(&self, combined_line: usize) -> Option<LineOrigin> {
        if combined_line == 0 {
            return None;
        }
        if let Some(origin) = self.line_origins.get(combined_line - 1).and_then(Clone::clone) {
            return Some(origin);
        }
        // Caddy often reports EOF line `N + 1` for an unclosed block at the end of custom.caddy.
        if let Some(start) = self.custom_caddy_start_line {
            if combined_line >= start && self.custom_caddy_lines > 0 {
                return Some(LineOrigin::CustomCaddy {
                    line: self.custom_caddy_lines,
                });
            }
        }
        None
    }

    /// Rewrite Caddy's raw `Caddyfile:<line>` references into human-readable locations
    /// (`custom.caddy:<line>`, `<domain> (custom directives, line <n>)`, etc.).
    pub fn format_caddy_error(&self, raw: &str) -> String {
        let cleaned = raw
            .trim()
            .strip_prefix("adapting config using caddyfile: ")
            .unwrap_or_else(|| raw.trim());

        let needle = "Caddyfile:";
        let mut out = String::with_capacity(cleaned.len());
        let mut rest = cleaned;

        while let Some(pos) = rest.find(needle) {
            out.push_str(&rest[..pos]);
            let after_needle = &rest[pos + needle.len()..];
            let digit_len = after_needle
                .bytes()
                .take_while(|b| b.is_ascii_digit())
                .count();

            if digit_len == 0 {
                out.push_str(needle);
                rest = after_needle;
                continue;
            }

            let digits = &after_needle[..digit_len];
            let rewritten = digits
                .parse::<usize>()
                .ok()
                .and_then(|line_no| self.resolve_line(line_no).map(|origin| (line_no, origin)))
                .map(|(line_no, origin)| match origin {
                    LineOrigin::CustomCaddy { line } => format!("custom.caddy:{line}"),
                    LineOrigin::SiteCustomDirective { domain, line } => {
                        format!("{domain} (custom directives, line {line})")
                    }
                    LineOrigin::Site { domain } => format!("{domain} (Caddyfile:{line_no})"),
                    LineOrigin::PanelDomain => format!("panel domain (Caddyfile:{line_no})"),
                });

            match rewritten {
                Some(label) => out.push_str(&label),
                None => {
                    out.push_str(needle);
                    out.push_str(digits);
                }
            }

            rest = &after_needle[digit_len..];
        }

        out.push_str(rest);
        out
    }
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

fn render_site_lines(site: &Site, global_disable_http3: bool) -> Vec<(String, LineOrigin)> {
    let site_origin = || LineOrigin::Site {
        domain: site.domain.clone(),
    };
    let mut lines = Vec::new();
    lines.push((format!("{} {{", site.domain), site_origin()));

    if site.enable_compression {
        lines.push(("    encode zstd gzip".to_string(), site_origin()));
    }

    let disable_h3 = site.disable_http3.unwrap_or(global_disable_http3);
    if disable_h3 {
        // Prevent browsers from sticking to cached QUIC / HTTP3 Alt-Svc hints
        lines.push(("    header -Alt-Svc".to_string(), site_origin()));
    }

    let upstream_target = if site.upstream_scheme == "https" {
        format!("https://{}", site.upstream)
    } else {
        format!("http://{}", site.upstream)
    };

    let needs_host_override = site.pass_host_header == "upstream";
    let needs_tls_sni = site.upstream_scheme == "https" && !needs_host_override;
    let needs_tls_insecure = site.upstream_scheme == "https" && site.tls_insecure_skip_verify;

    lines.push((format!("    reverse_proxy {upstream_target} {{"), site_origin()));
    if needs_host_override {
        lines.push((
            "        header_up Host {upstream_hostport}".to_string(),
            site_origin(),
        ));
    } else {
        // Explicit Host preservation is required for Caddy >= 2.11 on https:// upstreams
        lines.push((
            "        header_up Host {http.request.host}".to_string(),
            site_origin(),
        ));
    }
    lines.push((
        "        header_up X-Real-Ip {remote_host}".to_string(),
        site_origin(),
    ));
    lines.push((
        "        header_up X-Http-Version {http.request.proto}".to_string(),
        site_origin(),
    ));
    if needs_tls_sni || needs_tls_insecure {
        lines.push(("        transport http {".to_string(), site_origin()));
        if needs_tls_sni {
            lines.push((
                format!("            tls_server_name {}", site.domain),
                site_origin(),
            ));
        }
        if needs_tls_insecure {
            lines.push(("            tls_insecure_skip_verify".to_string(), site_origin()));
        }
        lines.push(("        }".to_string(), site_origin()));
    }
    lines.push(("    }".to_string(), site_origin()));

    if !site.custom_directives.trim().is_empty() {
        lines.push((String::new(), site_origin()));
        for (idx, raw_line) in site.custom_directives.lines().enumerate() {
            if raw_line.trim().is_empty() {
                continue;
            }
            lines.push((
                format!("    {}", raw_line.trim_end()),
                LineOrigin::SiteCustomDirective {
                    domain: site.domain.clone(),
                    line: idx + 1,
                },
            ));
        }
    }

    lines.push(("}".to_string(), site_origin()));

    if site.redirect_www && !site.domain.starts_with("www.") {
        lines.push((String::new(), site_origin()));
        lines.push((format!("www.{} {{", site.domain), site_origin()));
        if disable_h3 {
            lines.push(("    header -Alt-Svc".to_string(), site_origin()));
        }
        lines.push((
            format!("    redir https://{}{{uri}} permanent", site.domain),
            site_origin(),
        ));
        lines.push(("}".to_string(), site_origin()));
    }

    lines
}

#[cfg(test)]
pub fn render_site_block(site: &Site, global_disable_http3: bool) -> String {
    render_site_lines(site, global_disable_http3)
        .into_iter()
        .map(|(line, _)| line)
        .collect::<Vec<_>>()
        .join("\n")
}

fn push_line(
    combined_lines: &mut Vec<String>,
    line_origins: &mut Vec<Option<LineOrigin>>,
    line: impl Into<String>,
    origin: Option<LineOrigin>,
) {
    combined_lines.push(line.into());
    line_origins.push(origin);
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

    let mut combined_lines = Vec::new();
    let mut line_origins = Vec::new();

    let mut global_lines = vec![
        "# Managed by CaddyDaddy - do not edit directly".to_string(),
        "# Put manual Caddy rules into custom.caddy".to_string(),
        String::new(),
        "{".to_string(),
        "    admin 127.0.0.1:2019".to_string(),
    ];
    if disable_h3_globally {
        global_lines.push("    servers {".to_string());
        global_lines.push("        protocols h1 h2".to_string());
        global_lines.push("    }".to_string());
    }
    global_lines.push("}".to_string());

    for line in &global_lines {
        push_line(&mut combined_lines, &mut line_origins, line.clone(), None);
    }
    let global_block = format!("{}\n", global_lines.join("\n"));

    let panel_block = if !settings.panel_domain.trim().is_empty() {
        let domain = settings.panel_domain.trim();
        let p_lines = [
            format!("{domain} {{"),
            "    encode zstd gzip".to_string(),
            format!("    reverse_proxy {panel_upstream}"),
            "}".to_string(),
        ];
        push_line(&mut combined_lines, &mut line_origins, "", None);
        for line in &p_lines {
            push_line(
                &mut combined_lines,
                &mut line_origins,
                line.clone(),
                Some(LineOrigin::PanelDomain),
            );
        }
        format!("\n{}\n", p_lines.join("\n"))
    } else {
        String::new()
    };

    let mut site_files = Vec::new();
    for site in sites.iter().filter(|s| s.enabled) {
        let filename = format!("{}.caddy", sanitize_filename(&site.domain));
        let rendered_lines = render_site_lines(site, disable_h3_globally);
        push_line(&mut combined_lines, &mut line_origins, "", None);
        let mut block_text = Vec::with_capacity(rendered_lines.len());
        for (line, origin) in rendered_lines {
            block_text.push(line.clone());
            push_line(&mut combined_lines, &mut line_origins, line, Some(origin));
        }
        site_files.push((filename, format!("{}\n", block_text.join("\n"))));
    }

    let main_caddyfile = format!(
        "{global_block}{panel_block}\nimport {sites_dir_display}/*.caddy\nimport {custom_caddy_display}\n"
    );

    let mut custom_caddy_start_line = None;
    let mut custom_caddy_lines = 0;

    if !existing_custom_caddy.trim().is_empty() {
        push_line(&mut combined_lines, &mut line_origins, "", None);
        push_line(
            &mut combined_lines,
            &mut line_origins,
            "# --- custom.caddy ---",
            None,
        );
        custom_caddy_start_line = Some(combined_lines.len() + 1);
        for (idx, line) in existing_custom_caddy.lines().enumerate() {
            custom_caddy_lines = idx + 1;
            push_line(
                &mut combined_lines,
                &mut line_origins,
                line,
                Some(LineOrigin::CustomCaddy { line: idx + 1 }),
            );
        }
    }

    let combined_caddyfile = format!("{}\n", combined_lines.join("\n"));

    RenderedConfig {
        main_caddyfile,
        site_files,
        combined_caddyfile,
        line_origins,
        custom_caddy_start_line,
        custom_caddy_lines,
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
            health_check_path: "/".into(),
            health_check_keyword: "".into(),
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

    #[test]
    fn remaps_custom_caddy_and_site_directive_error_lines() {
        let mut site = sample_site();
        site.custom_directives = "\nbad_site_directive foo\nheader X-Ok 1".into();

        let custom_caddy = "# user rules\n\nbad_custom_directive bar\n";
        let rendered = render_all(
            &[site],
            &AppSettings::default(),
            "127.0.0.1:2020",
            "/etc/caddydaddy/sites",
            "/etc/caddydaddy/custom.caddy",
            custom_caddy,
        );

        let lines: Vec<&str> = rendered.combined_caddyfile.lines().collect();
        let site_bad_line = lines
            .iter()
            .position(|l| l.contains("bad_site_directive"))
            .unwrap()
            + 1;
        let custom_bad_line = lines
            .iter()
            .position(|l| l.contains("bad_custom_directive"))
            .unwrap()
            + 1;

        let formatted_site = rendered.format_caddy_error(&format!(
            "adapting config using caddyfile: Caddyfile:{site_bad_line}: unrecognized directive: bad_site_directive"
        ));
        assert_eq!(
            formatted_site,
            "app.example.com (custom directives, line 2): unrecognized directive: bad_site_directive"
        );

        let formatted_custom = rendered.format_caddy_error(&format!(
            "adapting config using caddyfile: Caddyfile:{custom_bad_line}: unrecognized directive: bad_custom_directive"
        ));
        assert_eq!(
            formatted_custom,
            "custom.caddy:3: unrecognized directive: bad_custom_directive"
        );

        // EOF error past the last line maps to the final line of custom.caddy
        let eof_line = lines.len() + 1;
        let formatted_eof = rendered.format_caddy_error(&format!(
            "adapting config using caddyfile: Caddyfile:{eof_line}: syntax error: unexpected EOF"
        ));
        assert_eq!(
            formatted_eof,
            "custom.caddy:3: syntax error: unexpected EOF"
        );

        // Nested Caddy parser error with leading text still rewrites the embedded line reference
        let formatted_nested = rendered.format_caddy_error(&format!(
            "adapting config using caddyfile: parsing caddyfile tokens for 'handle': Caddyfile:{custom_bad_line} - Error during parsing: wrong argument count"
        ));
        assert_eq!(
            formatted_nested,
            "parsing caddyfile tokens for 'handle': custom.caddy:3 - Error during parsing: wrong argument count"
        );
    }

    #[test]
    fn remaps_panel_domain_and_leading_blank_lines_in_custom_caddy() {
        let settings = AppSettings {
            panel_domain: "panel.example.com".into(),
            ..Default::default()
        };
        let custom_caddy = "\n\nunknown_rule 123\n";
        let rendered = render_all(
            &[],
            &settings,
            "127.0.0.1:2020",
            "/etc/caddydaddy/sites",
            "/etc/caddydaddy/custom.caddy",
            custom_caddy,
        );

        let lines: Vec<&str> = rendered.combined_caddyfile.lines().collect();
        let panel_line = lines
            .iter()
            .position(|l| l.contains("panel.example.com {"))
            .unwrap()
            + 1;
        let custom_line = lines
            .iter()
            .position(|l| l.contains("unknown_rule 123"))
            .unwrap()
            + 1;

        assert_eq!(
            rendered.format_caddy_error(&format!(
                "adapting config using caddyfile: Caddyfile:{panel_line}: bad host"
            )),
            format!("panel domain (Caddyfile:{panel_line}): bad host")
        );
        assert_eq!(
            rendered.format_caddy_error(&format!(
                "adapting config using caddyfile: Caddyfile:{custom_line}: unrecognized directive: unknown_rule"
            )),
            "custom.caddy:3: unrecognized directive: unknown_rule"
        );
    }
}
