import { useState } from "react";
import { AlertTriangle, Check, Copy } from "lucide-react";
import { copyText } from "@/lib/clipboard";
import type { Dict } from "@/lib/i18n";
import { PrivacyValue } from "./PrivacyValue";
import { Sheet } from "./Sheet";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "./ui/tabs";

interface OriginHelperModalProps {
  vpsIp: string;
  privacyMode: boolean;
  t: Dict;
  onClose: () => void;
}

function renderLineWithBlur(
  line: string,
  blurToken?: string,
  privacyMode?: boolean,
  revealTitle?: string
) {
  if (!line) return " ";
  if (!blurToken || !privacyMode || !line.includes(blurToken)) return line;
  const parts = line.split(blurToken);
  return parts.map((part, i) => (
    <span key={i}>
      {part}
      {i < parts.length - 1 && (
        <PrivacyValue
          value={blurToken}
          blurred={privacyMode}
          revealTitle={revealTitle}
          className="text-[13px] leading-5"
        />
      )}
    </span>
  ));
}

function CodeBlock({
  title,
  code,
  blurToken,
  privacyMode,
  t,
}: {
  title: string;
  code: string;
  blurToken?: string;
  privacyMode: boolean;
  t: Dict;
}) {
  const [copied, setCopied] = useState(false);

  const handleCopy = async () => {
    if (await copyText(code)) {
      setCopied(true);
      setTimeout(() => setCopied(false), 1600);
    }
  };

  const lines = code.split("\n");

  return (
    <div className="overflow-hidden rounded-xl border border-border bg-background">
      <div className="flex items-center justify-between gap-3 border-b border-border bg-input py-2 pr-2.5 pl-3.5">
        <span className="truncate text-xs font-medium text-muted-foreground">{title}</span>
        <button
          type="button"
          onClick={handleCopy}
          className="inline-flex shrink-0 cursor-pointer items-center gap-1.5 rounded-md bg-secondary px-2.5 py-[5px] text-xs font-medium whitespace-nowrap text-foreground transition-colors hover:bg-secondary/80"
        >
          {copied ? (
            <>
              <Check className="h-[13px] w-[13px] text-success" />
              <span>{t.copied}</span>
            </>
          ) : (
            <>
              <Copy className="h-[13px] w-[13px] text-muted-foreground" />
              <span>{t.copy}</span>
            </>
          )}
        </button>
      </div>
      <pre className="overflow-x-auto p-3.5 font-mono-code text-[13px] leading-5">
        {lines.map((line, idx) => (
          <div
            key={idx}
            className={line.trim().startsWith("#") ? "text-muted-foreground" : "text-foreground"}
          >
            {renderLineWithBlur(line, blurToken, privacyMode, t.privacyRevealHint)}
          </div>
        ))}
      </pre>
    </div>
  );
}

export function OriginHelperModal({ vpsIp, privacyMode, t, onClose }: OriginHelperModalProps) {
  const ip = vpsIp.trim() || "YOUR_PROXY_IP";
  const blurToken = vpsIp.trim() ? ip : undefined;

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

  return (
    <Sheet title={t.originTitle} subtitle={t.originSubtitle} onClose={onClose}>
      <div className="flex flex-col gap-6">
        {!vpsIp.trim() && (
          <div className="rounded-xl bg-warning/10 px-3.5 py-2.5 text-[13px] text-warning">
            {t.vpsIpMissingNotice}
          </div>
        )}

        {/* Universal migration order above tabs */}
        <div className="flex flex-col gap-2.5">
          <h3 className="text-sm leading-5 font-semibold text-foreground">{t.moveOrderTitle}</h3>
          <ol className="flex flex-col gap-1 text-sm leading-[21px] text-muted-foreground">
            <li className="flex items-start gap-2">
              <span className="w-4 shrink-0 text-muted-foreground/65 tabular">1.</span>
              <span>{t.moveStep1}</span>
            </li>
            <li className="flex items-start gap-2">
              <span className="w-4 shrink-0 text-muted-foreground/65 tabular">2.</span>
              <span>{t.moveStep2}</span>
            </li>
            <li className="flex items-start gap-2">
              <span className="w-4 shrink-0 text-muted-foreground/65 tabular">3.</span>
              <span>
                {t.moveStep3Prefix}{" "}
                <PrivacyValue
                  value={ip}
                  blurred={privacyMode && Boolean(vpsIp.trim())}
                  revealTitle={t.privacyRevealHint}
                  className="text-[13px] text-foreground"
                />
              </span>
            </li>
          </ol>
        </div>

        <Tabs defaultValue="fastpanel" className="flex flex-col gap-4">
          <TabsList>
            <TabsTrigger value="fastpanel">{t.tabFastpanel}</TabsTrigger>
            <TabsTrigger value="nginx">{t.tabNginx}</TabsTrigger>
            <TabsTrigger value="caddy">{t.tabCaddy}</TabsTrigger>
            <TabsTrigger value="ufw">{t.tabUfw}</TabsTrigger>
          </TabsList>

          <TabsContent value="fastpanel" className="flex flex-col gap-4">
            <CodeBlock
              title={t.realIpSnippetTitle}
              code={nginxSnippet}
              blurToken={blurToken}
              privacyMode={privacyMode}
              t={t}
            />

            <ul className="flex flex-col gap-1 pl-1 text-sm leading-[21px] text-muted-foreground">
              <li className="flex items-start gap-2.5">
                <span className="mt-[8.5px] h-[4.5px] w-[4.5px] shrink-0 rounded-full bg-muted-foreground/60" />
                <span>
                  {t.fpFileLabel}{" "}
                  <code className="font-mono-code text-[13px] text-foreground">
                    /etc/nginx/fastpanel2-sites/&lt;user&gt;/&lt;domain&gt;.includes
                  </code>
                </span>
              </li>
              <li className="flex items-start gap-2.5">
                <span className="mt-[8.5px] h-[4.5px] w-[4.5px] shrink-0 rounded-full bg-muted-foreground/60" />
                <span>{t.fpSettingSsl}</span>
              </li>
              <li className="flex items-start gap-2.5">
                <span className="mt-[8.5px] h-[4.5px] w-[4.5px] shrink-0 rounded-full bg-muted-foreground/60" />
                <span>{t.fpSettingGzip}</span>
              </li>
            </ul>
          </TabsContent>

          <TabsContent value="nginx" className="flex flex-col gap-3">
            <p className="text-sm leading-[21px] text-muted-foreground">{t.nginxOriginNote}</p>
            <CodeBlock
              title={t.realIpSnippetTitle}
              code={nginxSnippet}
              blurToken={blurToken}
              privacyMode={privacyMode}
              t={t}
            />
          </TabsContent>

          <TabsContent value="caddy" className="flex flex-col gap-3">
            <p className="text-sm leading-[21px] text-muted-foreground">{t.caddyOriginNote}</p>
            <CodeBlock
              title={t.realIpSnippetTitle}
              code={caddySnippet}
              blurToken={blurToken}
              privacyMode={privacyMode}
              t={t}
            />
          </TabsContent>

          <TabsContent value="ufw" className="flex flex-col gap-4">
            <div className="flex items-start gap-2.5 rounded-xl bg-warning/10 px-3.5 py-3 text-[13px] leading-[19px] text-warning">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
              <span>{t.ufwWarning}</span>
            </div>
            <CodeBlock
              title={t.ufwSnippetTitle}
              code={ufwSnippet}
              blurToken={blurToken}
              privacyMode={privacyMode}
              t={t}
            />
          </TabsContent>
        </Tabs>
      </div>
    </Sheet>
  );
}
