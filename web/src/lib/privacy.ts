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
  if (panelDomain.trim()) {
    out = out.split(panelDomain.trim()).join("panel.example");
  }
  if (vpsIp.trim()) {
    out = out.split(vpsIp.trim()).join(DEMO_IP);
  }
  sites.forEach((site, idx) => {
    const fakeDomain = maskDomain(idx);
    const fakeUpstream = maskUpstream(site.upstream).replace(MASKED_IP, `198.51.100.${idx + 10}`);
    if (site.domain) {
      out = out.split(site.domain).join(fakeDomain);
    }
    if (site.upstream) {
      out = out.split(site.upstream).join(fakeUpstream);
    }
  });
  return out;
}
