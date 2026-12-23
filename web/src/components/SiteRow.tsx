import { ArrowUpRight, Pencil, RefreshCw, ShieldAlert, ShieldCheck } from "lucide-react";
import type { Site } from "@/lib/api";
import type { Dict } from "@/lib/i18n";
import { cn } from "@/lib/utils";
import { PrivacyValue } from "./PrivacyValue";
import { Switch } from "./ui/switch";

interface SiteRowProps {
  site: Site;
  privacyMode: boolean;
  checking: boolean;
  t: Dict;
  onEdit: (site: Site) => void;
  onToggle: (site: Site) => void;
  onCheck: (site: Site) => void;
}

function sslDaysLeft(iso: string | null): number | null {
  if (!iso) return null;
  const ms = new Date(iso).getTime() - Date.now();
  return Math.floor(ms / (1000 * 60 * 60 * 24));
}

function splitUpstream(upstream: string): { host: string; port: string } {
  const idx = upstream.lastIndexOf(":");
  if (idx > 0 && /^\d+$/.test(upstream.slice(idx + 1))) {
    return { host: upstream.slice(0, idx), port: upstream.slice(idx) };
  }
  return { host: upstream, port: "" };
}

export function SiteRow({
  site,
  privacyMode,
  checking,
  t,
  onEdit,
  onToggle,
  onCheck,
}: SiteRowProps) {
  const days = sslDaysLeft(site.ssl_expires_at);
  const { host, port } = splitUpstream(site.upstream);

  const statusTone = !site.enabled
    ? "muted"
    : site.last_status === "up"
      ? "ok"
      : site.last_status === "down"
        ? "danger"
        : "warn";

  const statusText = !site.enabled
    ? t.statusPaused
    : site.last_status === "up"
      ? site.last_latency_ms != null
        ? `${site.last_latency_ms} ms`
        : t.statusUp
      : site.last_status === "down"
        ? t.statusDown
        : t.statusUnknown;

  return (
    <div
      className={cn(
        "flex items-start justify-between gap-3.5 py-4 transition-opacity sm:items-center sm:py-[18px]",
        !site.enabled && "opacity-60"
      )}
    >
      <div className="flex min-w-0 flex-1 flex-col gap-[7px]">
        <div className="flex min-w-0 items-center gap-[9px]">
          <span
            className={cn(
              "h-2 w-2 shrink-0 rounded-full",
              statusTone === "ok" && "bg-success",
              statusTone === "danger" && "bg-destructive",
              statusTone === "warn" && "bg-warning",
              statusTone === "muted" && "bg-muted-foreground"
            )}
            title={statusText}
          />

          {site.enabled && !privacyMode ? (
            <a
              href={`https://${site.domain}`}
              target="_blank"
              rel="noopener noreferrer"
              title={t.openSite}
              className="group inline-flex min-w-0 items-center gap-1 font-mono-code text-base leading-6 font-medium text-foreground transition-colors hover:text-primary"
            >
              <PrivacyValue value={site.domain} blurred={false} />
              <ArrowUpRight className="h-3.5 w-3.5 shrink-0 text-muted-foreground opacity-70 transition-all group-hover:translate-x-px group-hover:-translate-y-px group-hover:text-primary group-hover:opacity-100" />
            </a>
          ) : (
            <PrivacyValue
              value={site.domain}
              blurred={privacyMode}
              revealable
              revealTitle={t.privacyRevealHint}
              className="text-base leading-6 font-medium text-foreground"
            />
          )}

          <button
            type="button"
            onClick={() => onEdit(site)}
            title={t.edit}
            aria-label={privacyMode ? t.edit : `${t.edit} ${site.domain}`}
            className="inline-flex h-[26px] w-[26px] shrink-0 cursor-pointer items-center justify-center rounded-sm text-muted-foreground transition-colors hover:bg-secondary hover:text-foreground"
          >
            <Pencil className="h-[13px] w-[13px]" />
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-x-3.5 gap-y-1.5 pl-[17px] text-sm leading-5 text-muted-foreground">
          <PrivacyValue
            prefix={`${site.upstream_scheme}://`}
            value={host}
            suffix={port}
            blurred={privacyMode}
            revealable
            revealTitle={t.privacyRevealHint}
            className="text-sm text-muted-foreground"
          />

          <span className="inline-flex items-center gap-1.5">
            <span
              className={cn(
                "tabular font-medium",
                statusTone === "ok" && "text-success",
                statusTone === "danger" && "text-destructive",
                statusTone === "warn" && "text-warning",
                statusTone === "muted" && "font-normal text-muted-foreground"
              )}
            >
              {statusText}
              {site.enabled && site.last_http_code ? ` (${site.last_http_code})` : ""}
            </span>

            {site.enabled && (
              <button
                type="button"
                onClick={() => onCheck(site)}
                disabled={checking}
                title={t.checkNow}
                aria-label={t.checkNow}
                className="inline-flex h-5 w-5 shrink-0 cursor-pointer items-center justify-center rounded-sm text-muted-foreground transition-colors hover:bg-secondary hover:text-foreground disabled:opacity-40"
              >
                <RefreshCw className={cn("h-[13px] w-[13px]", checking && "animate-spin")} />
              </button>
            )}
          </span>

          {site.enabled && (
            <span className="inline-flex items-center gap-[5px] tabular">
              {site.ssl_status === "valid" ? (
                <>
                  <ShieldCheck className="h-3.5 w-3.5 shrink-0 text-success" />
                  <span>
                    {t.sslValid}
                    {days != null ? ` ${days}${t.daysShort}` : ""}
                  </span>
                </>
              ) : site.ssl_status === "expiring" ? (
                <>
                  <ShieldAlert className="h-3.5 w-3.5 shrink-0 text-warning" />
                  <span className="text-warning">
                    {t.sslExpiring} ({days ?? 0}
                    {t.daysShort})
                  </span>
                </>
              ) : site.ssl_status === "expired" || site.ssl_status === "error" ? (
                <>
                  <ShieldAlert className="h-3.5 w-3.5 shrink-0 text-destructive" />
                  <span className="text-destructive">
                    {site.ssl_status === "expired" ? t.sslExpired : t.sslError}
                  </span>
                </>
              ) : (
                <span>{t.sslPending}</span>
              )}
            </span>
          )}
        </div>
      </div>

      <div className="flex shrink-0 items-center pt-0.5 sm:pt-0">
        <Switch
          checked={site.enabled}
          onCheckedChange={() => onToggle(site)}
          aria-label={privacyMode ? t.sitesTitle : site.domain}
        />
      </div>
    </div>
  );
}
