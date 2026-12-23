import type { Site } from "./api";

export const MASKED_IP = "•••.•••.•••.•••";
export const DEMO_IP = "203.0.113.10";

export function maskDomain(index: number): string {
  return `site-${index + 1}.example`;
}

export function maskUpstream(upstream: string): string {
  const portMatch = upstream.match(/:(\d+)$/);
  return portMatch ? `${MASKED_IP}:${portMatch[1]}` : MASKED_IP;
}

export function maskChatId(): string {
  return "•••••••••";
}

export function maskCaddyfile(
  raw: string,
  sites: Site[],
  panelDomain: string,
  vpsIp: string
): string {
  let out = raw;

  // Hide manual custom.caddy block completely so arbitrary user rules/secrets never leak
  const customMarker = "# --- custom.caddy ---";
  const markerIdx = out.indexOf(customMarker);
  if (markerIdx !== -1) {
    out = `${out.slice(0, markerIdx)}${customMarker}\n# (hidden in privacy mode)\n`;
  }

  if (panelDomain.trim()) {
    out = out.split(panelDomain.trim()).join("panel.example");
  }
  if (vpsIp.trim()) {
    out = out.split(vpsIp.trim()).join(DEMO_IP);
  }

  sites.forEach((site, idx) => {
    const fakeDomain = maskDomain(idx);
    const fakeUpstream = maskUpstream(site.upstream).replace(MASKED_IP, `198.51.100.${idx + 10}`);
    if (site.custom_directives.trim()) {
      for (const line of site.custom_directives.split("\n")) {
        const trimmed = line.trim();
        if (trimmed) {
          out = out.split(trimmed).join("# (custom directive hidden)");
        }
      }
    }
    if (site.domain) {
      out = out.split(site.domain).join(fakeDomain);
    }
    if (site.upstream) {
      out = out.split(site.upstream).join(fakeUpstream);
    }
  });

  // Catch any remaining IPv4 literals (keep loopback 127.0.0.1)
  out = out.replace(/\b(?:\d{1,3}\.){3}\d{1,3}\b/g, (ip) =>
    ip === "127.0.0.1" ? ip : DEMO_IP
  );

  return out;
}
