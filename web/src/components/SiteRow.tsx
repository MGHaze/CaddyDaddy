import { ExternalLink, Pencil, RefreshCw, ShieldAlert, ShieldCheck } from "lucide-react";
import type { Site } from "../lib/api";
import type { Dict } from "../lib/i18n";
import { maskDomain, maskUpstream } from "../lib/privacy";

interface SiteRowProps {
  site: Site;
  index: number;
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

export function SiteRow({
  site,
  index,
  privacyMode,
  checking,
  t,
  onEdit,
  onToggle,
  onCheck,
}: SiteRowProps) {
  const days = sslDaysLeft(site.ssl_expires_at);
  const displayDomain = privacyMode ? maskDomain(index) : site.domain;
  const displayUpstream = privacyMode ? maskUpstream(site.upstream) : site.upstream;

  const statusColor = !site.enabled
    ? "var(--text-muted)"
    : site.last_status === "up"
      ? "var(--ok)"
      : site.last_status === "down"
        ? "var(--danger)"
        : "var(--warn)";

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
      className={`flex flex-col gap-3 px-4 py-3.5 sm:flex-row sm:items-center sm:justify-between ${
        site.enabled ? "" : "opacity-65"
      }`}
    >
      <div className="min-w-0 flex-1">
        <div className="flex items-center gap-2.5">
          <span
            className="h-2.5 w-2.5 shrink-0 rounded-full"
            style={{ backgroundColor: statusColor }}
            title={statusText}
          />
          {privacyMode ? (
            <span className="truncate font-mono-code text-[15px] font-medium text-[var(--text)]">
              {displayDomain}
            </span>
          ) : (
            <a
              href={`https://${site.domain}`}
              target="_blank"
              rel="noreferrer"
              className="group inline-flex min-w-0 items-center gap-1.5 font-mono-code text-[15px] font-medium text-[var(--text)] hover:text-[var(--accent)]"
            >
              <span className="truncate">{displayDomain}</span>
              <ExternalLink className="h-3.5 w-3.5 shrink-0 opacity-0 transition-opacity group-hover:opacity-75" />
            </a>
          )}
        </div>

        <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 pl-5 text-[13px] text-[var(--text-muted)]">
          <span className="font-mono-code">
            {site.upstream_scheme}://{displayUpstream}
          </span>

          <span className="tabular" style={{ color: statusColor }}>
            {statusText}
            {site.enabled && site.last_http_code ? ` (${site.last_http_code})` : ""}
          </span>

          {site.enabled && (
            <span className="inline-flex items-center gap-1 tabular">
              {site.ssl_status === "valid" ? (
                <>
                  <ShieldCheck className="h-3.5 w-3.5 text-[var(--ok)]" />
                  <span>
                    {t.sslValid}
                    {days != null ? ` ${days}${t.daysShort}` : ""}
                  </span>
                </>
              ) : site.ssl_status === "expiring" || site.ssl_status === "expired" ? (
                <>
                  <ShieldAlert className="h-3.5 w-3.5 text-[var(--danger)]" />
                  <span className="text-[var(--danger)]">
                    {site.ssl_status === "expired"
                      ? t.sslExpired
                      : `${t.sslExpiring} (${days ?? 0}${t.daysShort})`}
                  </span>
                </>
              ) : site.ssl_status === "error" ? (
                <>
                  <ShieldAlert className="h-3.5 w-3.5 text-[var(--warn)]" />
                  <span className="text-[var(--warn)]">{t.sslError}</span>
                </>
              ) : (
                <span>{t.sslPending}</span>
              )}
            </span>
          )}
        </div>
      </div>

      <div className="flex items-center justify-end gap-1.5 pl-5 sm:pl-0">
        <button
          type="button"
          onClick={() => onCheck(site)}
          disabled={checking || !site.enabled}
          title={t.checkNow}
          className="btn-transition rounded-lg p-2 text-[var(--text-muted)] hover:bg-[var(--surface-subtle)] hover:text-[var(--text)] disabled:opacity-40"
        >
          <RefreshCw className={`h-4 w-4 ${checking ? "animate-spin" : ""}`} />
        </button>

        <button
          type="button"
          onClick={() => onEdit(site)}
          title={t.edit}
          className="btn-transition rounded-lg p-2 text-[var(--text-muted)] hover:bg-[var(--surface-subtle)] hover:text-[var(--text)]"
        >
          <Pencil className="h-4 w-4" />
        </button>

        <button
          type="button"
          role="switch"
          aria-checked={site.enabled}
          onClick={() => onToggle(site)}
          className="btn-transition relative ml-1 inline-flex h-6 w-11 shrink-0 cursor-pointer items-center rounded-full p-0.5"
          style={{
            backgroundColor: site.enabled ? "var(--accent)" : "var(--border)",
          }}
        >
          <span
            className="inline-block h-5 w-5 rounded-full bg-white shadow-sm transition-transform duration-150"
            style={{
              transform: site.enabled ? "translateX(20px)" : "translateX(0px)",
            }}
          />
        </button>
      </div>
    </div>
  );
}
