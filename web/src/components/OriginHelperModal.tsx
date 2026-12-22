import { useState } from "react";
import { AlertTriangle, Check, Copy } from "lucide-react";
import { copyText } from "../lib/clipboard";
import type { Dict } from "../lib/i18n";
import { DEMO_IP } from "../lib/privacy";
import { Sheet } from "./Sheet";

interface OriginHelperModalProps {
  vpsIp: string;
  privacyMode: boolean;
  t: Dict;
  onClose: () => void;
}

type Tab = "fastpanel" | "nginx" | "caddy" | "ufw";

function CodeBlock({ title, code, t }: { title: string; code: string; t: Dict }) {
  const [copied, setCopied] = useState(false);

  const handleCopy = async () => {
    if (await copyText(code)) {
      setCopied(true);
      setTimeout(() => setCopied(false), 1600);
    }
  };

  return (
    <div className="overflow-hidden rounded-xl border border-[var(--border)] bg-[var(--bg)]">
      <div className="flex items-center justify-between gap-2 border-b border-[var(--border)] bg-[var(--surface-subtle)] px-3.5 py-2">
        <span className="text-[13px] font-medium text-[var(--text-muted)]">{title}</span>
        <button
          type="button"
          onClick={handleCopy}
          className="btn-transition inline-flex shrink-0 items-center gap-1 rounded-lg border border-[var(--border)] bg-[var(--surface)] px-2.5 py-1 text-[12px] font-medium text-[var(--text)] hover:border-[var(--accent)]"
        >
          {copied ? (
            <>
              <Check className="h-3.5 w-3.5 text-[var(--ok)]" />
              <span>{t.copied}</span>
            </>
          ) : (
            <>
              <Copy className="h-3.5 w-3.5 text-[var(--text-muted)]" />
              <span>{t.copy}</span>
            </>
          )}
        </button>
      </div>
      <pre className="overflow-x-auto p-3.5 font-mono-code text-[13px] leading-relaxed text-[var(--text)]">
        <code>{code}</code>
      </pre>
    </div>
  );
}

export function OriginHelperModal({ vpsIp, privacyMode, t, onClose }: OriginHelperModalProps) {
  const [tab, setTab] = useState<Tab>("fastpanel");
  const ip = privacyMode ? DEMO_IP : vpsIp.trim() || "YOUR_PROXY_IP";

  const nginxSnippet = `# Trust proxy IP
set_real_ip_from ${ip};
real_ip_header X-Forwarded-For;
real_ip_recursive on;`;

  const caddySnippet = `{
    servers {
        trusted_proxies static ${ip}
    }
}`;

  const ufwSnippet = `sudo ufw allow from ${ip} to any port 80 proto tcp
sudo ufw allow from ${ip} to any port 443 proto tcp
sudo ufw delete allow 80/tcp
sudo ufw delete allow 443/tcp
sudo ufw reload`;

  const tabs: Array<[Tab, string]> = [
    ["fastpanel", t.tabFastpanel],
    ["nginx", t.tabNginx],
    ["caddy", t.tabCaddy],
    ["ufw", t.tabUfw],
  ];

  return (
    <Sheet title={t.originTitle} subtitle={t.originSubtitle} onClose={onClose}>
      <div className="space-y-4">
        {!vpsIp.trim() && (
          <div className="rounded-xl border border-[var(--warn)]/40 bg-[var(--warn)]/10 px-3.5 py-2 text-[13px] text-[var(--warn)]">
            {t.vpsIpMissingNotice}
          </div>
        )}

        <div className="grid grid-cols-4 rounded-xl border border-[var(--border)] bg-[var(--bg)] p-0.5">
          {tabs.map(([key, label]) => (
            <button
              key={key}
              type="button"
              onClick={() => setTab(key)}
              className="btn-transition rounded-lg px-2 py-1.5 text-[13px] font-medium"
              style={
                tab === key
                  ? { backgroundColor: "var(--accent)", color: "var(--accent-fg)" }
                  : { color: "var(--text-muted)" }
              }
            >
              {label}
            </button>
          ))}
        </div>

        {tab === "fastpanel" && (
          <div className="space-y-3.5">
            <div className="rounded-xl border border-[var(--border)] bg-[var(--surface-subtle)] p-3.5">
              <div className="text-[13px] font-semibold text-[var(--text)]">
                {t.moveOrderTitle}
              </div>
              <ol className="mt-1.5 list-decimal space-y-1 pl-4 text-[13px] text-[var(--text-muted)]">
                <li>{t.moveStep1}</li>
                <li>{t.moveStep2}</li>
                <li>{t.moveStep3}</li>
              </ol>
            </div>

            <div className="space-y-1 text-[13px] text-[var(--text-muted)]">
              <div className="font-semibold text-[var(--text)]">{t.fpQuickSettingsTitle}</div>
              <div>• {t.fpSettingSsl}</div>
              <div>• {t.fpSettingGzip}</div>
            </div>

            <div className="space-y-1.5">
              <div className="text-[13px] text-[var(--text-muted)]">
                {t.fpIncludesHint}{" "}
                <code className="font-mono-code text-[12px] text-[var(--text)]">
                  /etc/nginx/fastpanel2-sites/&lt;user&gt;/&lt;domain&gt;.includes
                </code>
              </div>
              <CodeBlock title={t.realIpSnippetTitle} code={nginxSnippet} t={t} />
            </div>
          </div>
        )}

        {tab === "nginx" && (
          <div className="space-y-2.5">
            <p className="text-[13px] text-[var(--text-muted)]">{t.nginxOriginNote}</p>
            <CodeBlock title={t.realIpSnippetTitle} code={nginxSnippet} t={t} />
          </div>
        )}

        {tab === "caddy" && (
          <div className="space-y-2.5">
            <p className="text-[13px] text-[var(--text-muted)]">{t.caddyOriginNote}</p>
            <CodeBlock title={t.realIpSnippetTitle} code={caddySnippet} t={t} />
          </div>
        )}

        {tab === "ufw" && (
          <div className="space-y-3">
            <div className="flex items-start gap-2.5 rounded-xl border border-[var(--warn)]/40 bg-[var(--warn)]/10 p-3 text-[13px] text-[var(--warn)]">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
              <span>{t.ufwWarning}</span>
            </div>
            <CodeBlock title={t.ufwSnippetTitle} code={ufwSnippet} t={t} />
          </div>
        )}
      </div>
    </Sheet>
  );
}
