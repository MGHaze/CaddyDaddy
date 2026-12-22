import { useState } from "react";
import { Check, Copy } from "lucide-react";
import type { Dict } from "../lib/i18n";
import { Sheet } from "./Sheet";

interface OriginHelperModalProps {
  vpsIp: string;
  t: Dict;
  onClose: () => void;
}

type Tab = "fastpanel" | "nginx" | "caddy" | "ufw";

function CodeBlock({ code, t }: { code: string; t: Dict }) {
  const [copied, setCopied] = useState(false);

  const handleCopy = async () => {
    await navigator.clipboard.writeText(code);
    setCopied(true);
    setTimeout(() => setCopied(false), 1600);
  };

  return (
    <div className="relative rounded-xl border border-[var(--border)] bg-[var(--bg)]">
      <button
        type="button"
        onClick={handleCopy}
        className="btn-transition absolute right-2.5 top-2.5 inline-flex items-center gap-1 rounded-lg border border-[var(--border)] bg-[var(--surface)] px-2.5 py-1 text-[13px] font-medium text-[var(--text-muted)] hover:text-[var(--text)]"
      >
        {copied ? (
          <>
            <Check className="h-3.5 w-3.5 text-[var(--ok)]" />
            <span>{t.copied}</span>
          </>
        ) : (
          <>
            <Copy className="h-3.5 w-3.5" />
            <span>{t.copy}</span>
          </>
        )}
      </button>
      <pre className="overflow-x-auto p-3.5 pr-24 font-mono-code text-[13px] leading-relaxed text-[var(--text)]">
        <code>{code}</code>
      </pre>
    </div>
  );
}

export function OriginHelperModal({ vpsIp, t, onClose }: OriginHelperModalProps) {
  const [tab, setTab] = useState<Tab>("fastpanel");
  const ip = vpsIp.trim() || "YOUR_PROXY_IP";

  const nginxSnippet = `# Доверять IP прокси сервера
set_real_ip_from ${ip};
real_ip_header X-Forwarded-For;
real_ip_recursive on;`;

  const caddySnippet = `{
    servers {
        trusted_proxies static ${ip}
    }
}`;

  const ufwSnippet = `# Allow HTTP/HTTPS only from this proxy VPS
sudo ufw allow from ${ip} to any port 80 proto tcp
sudo ufw allow from ${ip} to any port 443 proto tcp
# Remove public 80/443 rules if present:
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
          <div className="rounded-xl border border-[var(--warn)]/40 bg-[var(--warn)]/10 px-3.5 py-2.5 text-[13px] text-[var(--warn)]">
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
          <div className="space-y-4">
            <div>
              <h3 className="text-[14px] font-semibold text-[var(--text)]">
                {t.fpChecklistTitle}
              </h3>
              <ul className="mt-2 list-disc space-y-2 pl-5 text-[14px] text-[var(--text-muted)]">
                <li>{t.fpItem1}</li>
                <li>{t.fpItem2}</li>
                <li>{t.fpItem3}</li>
                <li>{t.fpItem4}</li>
              </ul>
            </div>
            <div>
              <div className="mb-1.5 text-[13px] font-medium text-[var(--text)]">
                {t.realIpSnippetTitle} (Nginx)
              </div>
              <CodeBlock code={nginxSnippet} t={t} />
            </div>
          </div>
        )}

        {tab === "nginx" && (
          <div>
            <div className="mb-1.5 text-[13px] font-medium text-[var(--text)]">
              {t.realIpSnippetTitle}
            </div>
            <CodeBlock code={nginxSnippet} t={t} />
          </div>
        )}

        {tab === "caddy" && (
          <div>
            <div className="mb-1.5 text-[13px] font-medium text-[var(--text)]">
              {t.realIpSnippetTitle}
            </div>
            <CodeBlock code={caddySnippet} t={t} />
          </div>
        )}

        {tab === "ufw" && (
          <div>
            <div className="mb-1.5 text-[13px] font-medium text-[var(--text)]">
              {t.ufwSnippetTitle}
            </div>
            <CodeBlock code={ufwSnippet} t={t} />
          </div>
        )}
      </div>
    </Sheet>
  );
}
