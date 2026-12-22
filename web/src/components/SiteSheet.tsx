import { useEffect, useState, type FormEvent } from "react";
import { AlertCircle, Check, CheckCircle2, ChevronDown, Copy, Loader2, Trash2 } from "lucide-react";
import { api, type DnsCheckResult, type Site, type SiteInput } from "../lib/api";
import { copyText } from "../lib/clipboard";
import type { Dict } from "../lib/i18n";
import { MASKED_IP, maskUpstream } from "../lib/privacy";
import { Sheet } from "./Sheet";

interface SiteSheetProps {
  site: Site | null;
  privacyMode: boolean;
  t: Dict;
  onClose: () => void;
  onSaved: () => void;
}

function cleanStartsWithWww(raw: string): boolean {
  return raw
    .trim()
    .replace(/^https?:\/\//i, "")
    .toLowerCase()
    .startsWith("www.");
}

function isApexDomain(raw: string): boolean {
  const clean = raw
    .trim()
    .replace(/^https?:\/\//i, "")
    .replace(/\/.*$/, "")
    .toLowerCase();
  if (!clean || clean.startsWith("www.")) return false;
  if (/^\d{1,3}(\.\d{1,3}){3}$/.test(clean)) return false;
  return (clean.match(/\./g) ?? []).length === 1;
}

export function SiteSheet({ site, privacyMode, t, onClose, onSaved }: SiteSheetProps) {
  const [domain, setDomain] = useState(site?.domain ?? "");
  const [upstream, setUpstream] = useState(site?.upstream ?? "");
  const [scheme, setScheme] = useState<"http" | "https">(site?.upstream_scheme ?? "https");
  // Default: Cloudflare "Full" mode (strictTls = false -> tls_insecure_skip_verify = true)
  const [strictTls, setStrictTls] = useState(site ? !site.tls_insecure_skip_verify : false);
  const [hostMode, setHostMode] = useState<"preserve" | "upstream">(
    site?.pass_host_header ?? "preserve"
  );
  const [compression, setCompression] = useState(site?.enable_compression ?? true);
  const [redirectWww, setRedirectWww] = useState(site ? site.redirect_www : true);
  const [redirectWwwTouched, setRedirectWwwTouched] = useState(Boolean(site));
  const [http3Mode, setHttp3Mode] = useState<"inherit" | "disable" | "enable">(
    site?.disable_http3 === true ? "disable" : site?.disable_http3 === false ? "enable" : "inherit"
  );
  const [customDirectives, setCustomDirectives] = useState(site?.custom_directives ?? "");
  const [showAdvanced, setShowAdvanced] = useState(
    Boolean(
      site &&
        (!site.tls_insecure_skip_verify ||
          site.pass_host_header === "upstream" ||
          site.disable_http3 !== null ||
          site.custom_directives.trim() !== "")
    )
  );

  const [dns, setDns] = useState<DnsCheckResult | null>(null);
  const [dnsLoading, setDnsLoading] = useState(false);
  const [copiedIp, setCopiedIp] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);

  // Debounced live DNS check
  useEffect(() => {
    const clean = domain
      .trim()
      .replace(/^https?:\/\//i, "")
      .replace(/\/.*$/, "");
    if (!clean || !clean.includes(".") || clean.length < 4) {
      setDns(null);
      return;
    }

    let cancelled = false;
    const timer = setTimeout(async () => {
      setDnsLoading(true);
      try {
        const res = await api.dnsCheck(clean);
        if (!cancelled) setDns(res);
      } catch {
        if (!cancelled) setDns(null);
      } finally {
        if (!cancelled) setDnsLoading(false);
      }
    }, 450);

    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [domain]);

  // Auto-toggle redirectWww for new sites based on whether user typed an apex domain or subdomain
  useEffect(() => {
    if (redirectWwwTouched) return;
    const clean = domain.trim();
    if (!clean) {
      setRedirectWww(true);
    } else if (clean.includes(".")) {
      setRedirectWww(isApexDomain(clean));
    }
  }, [domain, redirectWwwTouched]);

  const handleCopyExpectedIp = async (ip: string) => {
    if (await copyText(ip)) {
      setCopiedIp(true);
      setTimeout(() => setCopiedIp(false), 1600);
    }
  };

  const handleUpstreamChange = (val: string) => {
    if (val.startsWith("https://")) {
      setScheme("https");
      setUpstream(val.slice(8));
    } else if (val.startsWith("http://")) {
      setScheme("http");
      setUpstream(val.slice(7));
    } else {
      setUpstream(val);
    }
  };

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    setSaving(true);
    const payload: SiteInput = {
      domain: domain.trim(),
      upstream: upstream.trim(),
      enabled: site ? site.enabled : true,
      upstream_scheme: scheme,
      tls_insecure_skip_verify: scheme === "https" ? !strictTls : false,
      pass_host_header: hostMode,
      disable_http3:
        http3Mode === "inherit" ? null : http3Mode === "disable" ? true : false,
      enable_compression: compression,
      redirect_www: cleanStartsWithWww(domain) ? false : redirectWww,
      custom_directives: customDirectives,
    };

    try {
      if (site) {
        await api.updateSite(site.id, payload);
      } else {
        await api.createSite(payload);
      }
      onSaved();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async () => {
    if (!site) return;
    setSaving(true);
    setError(null);
    try {
      await api.deleteSite(site.id);
      onSaved();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
      setSaving(false);
    }
  };

  const currentRecords = dns
    ? privacyMode
      ? MASKED_IP
      : [...dns.a_records, ...dns.aaaa_records].join(", ")
    : "";
  const maskExisting = privacyMode && Boolean(site);

  return (
    <Sheet title={site ? t.editSiteTitle : t.addSiteTitle} onClose={onClose}>
      <form onSubmit={submit} className="space-y-4">
        <div>
          <label className="block text-[13px] font-medium text-[var(--text)]">
            {t.domainLabel}
          </label>
          <input
            type="text"
            required
            autoFocus={!site}
            value={maskExisting ? "site.example" : domain}
            readOnly={maskExisting}
            onChange={(e) => setDomain(e.target.value)}
            placeholder={t.domainPlaceholder}
            className="mt-1.5 w-full rounded-xl border border-[var(--border)] bg-[var(--bg)] px-3.5 py-2.5 font-mono-code text-[15px] text-[var(--text)] outline-none focus:border-[var(--accent)]"
          />

          {/* Live DNS indicator */}
          <div className="mt-1.5 min-h-[22px] text-[13px]">
            {dnsLoading ? (
              <span className="inline-flex items-center gap-1.5 text-[var(--text-muted)]">
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
                <span>{t.dnsChecking}</span>
              </span>
            ) : dns ? (
              dns.status === "ok" ? (
                <span className="inline-flex items-center gap-1.5 text-[var(--ok)]">
                  <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />
                  <span>
                    {t.dnsOk} ({privacyMode ? MASKED_IP : dns.expected_ip})
                  </span>
                </span>
              ) : dns.status === "mismatch" || dns.status === "missing" ? (
                <div className="flex flex-wrap items-center gap-1.5 text-[var(--warn)]">
                  <AlertCircle className="h-3.5 w-3.5 shrink-0" />
                  <span>
                    {dns.status === "missing" ? t.dnsMissing : t.dnsFixAction}
                  </span>
                  {dns.expected_ip && (
                    <button
                      type="button"
                      onClick={() => handleCopyExpectedIp(dns.expected_ip)}
                      title={t.copy}
                      className="btn-transition inline-flex items-center gap-1 rounded-md border border-[var(--warn)]/40 bg-[var(--warn)]/10 px-1.5 py-0.5 font-mono-code text-[12px] text-[var(--text)] hover:border-[var(--warn)]"
                    >
                      <span>{privacyMode ? MASKED_IP : dns.expected_ip}</span>
                      {copiedIp ? (
                        <Check className="h-3 w-3 text-[var(--ok)]" />
                      ) : (
                        <Copy className="h-3 w-3 text-[var(--text-muted)]" />
                      )}
                    </button>
                  )}
                  {currentRecords && (
                    <span className="text-[var(--text-muted)]">
                      ({t.dnsCurrentPrefix}: {currentRecords})
                    </span>
                  )}
                </div>
              ) : (
                <span className="text-[var(--text-muted)]">
                  {t.dnsNeedIp}
                  {currentRecords ? ` (${currentRecords})` : ""}
                </span>
              )
            ) : null}
          </div>
        </div>

        <div>
          <label className="block text-[13px] font-medium text-[var(--text)]">
            {t.upstreamLabel}
          </label>
          <div className="mt-1.5 flex gap-2">
            <div className="inline-flex shrink-0 overflow-hidden rounded-xl border border-[var(--border)] bg-[var(--bg)] p-0.5">
              {(["http", "https"] as const).map((proto) => (
                <button
                  key={proto}
                  type="button"
                  onClick={() => setScheme(proto)}
                  className="btn-transition rounded-lg px-2.5 py-1.5 font-mono-code text-[13px] font-medium"
                  style={
                    scheme === proto
                      ? { backgroundColor: "var(--accent)", color: "var(--accent-fg)" }
                      : { color: "var(--text-muted)" }
                  }
                >
                  {proto}
                </button>
              ))}
            </div>
            <input
              type="text"
              required
              value={maskExisting ? maskUpstream(upstream) : upstream}
              readOnly={maskExisting}
              onChange={(e) => handleUpstreamChange(e.target.value)}
              placeholder={t.upstreamPlaceholder}
              className="min-w-0 flex-1 rounded-xl border border-[var(--border)] bg-[var(--bg)] px-3.5 py-2.5 font-mono-code text-[15px] text-[var(--text)] outline-none focus:border-[var(--accent)]"
            />
          </div>
        </div>

        {/* Progressive disclosure: Advanced section */}
        <div className="border-t border-[var(--border)] pt-3">
          <button
            type="button"
            onClick={() => setShowAdvanced((v) => !v)}
            className="flex w-full items-center justify-between py-1 text-[14px] font-medium text-[var(--text-muted)] hover:text-[var(--text)]"
          >
            <span>{t.advancedToggle}</span>
            <ChevronDown
              className={`h-4 w-4 transition-transform duration-150 ${
                showAdvanced ? "rotate-180" : ""
              }`}
            />
          </button>

          {showAdvanced && (
            <div className="mt-3 space-y-4">
              {scheme === "https" && (
                <label className="flex cursor-pointer items-start gap-3">
                  <input
                    type="checkbox"
                    checked={strictTls}
                    onChange={(e) => setStrictTls(e.target.checked)}
                    className="mt-0.5 h-4 w-4 accent-[var(--accent)]"
                  />
                  <div>
                    <div className="text-[14px] font-medium text-[var(--text)]">
                      {t.strictTlsVerify}
                    </div>
                    <div className="text-[13px] text-[var(--text-muted)]">
                      {t.strictTlsVerifyHint}
                    </div>
                  </div>
                </label>
              )}

              <div>
                <label className="block text-[13px] font-medium text-[var(--text)]">
                  {t.hostHeaderLabel}
                </label>
                <div className="mt-1.5 grid grid-cols-2 rounded-xl border border-[var(--border)] bg-[var(--bg)] p-0.5">
                  {(
                    [
                      ["preserve", t.hostPreserve],
                      ["upstream", t.hostUpstream],
                    ] as const
                  ).map(([val, label]) => (
                    <button
                      key={val}
                      type="button"
                      onClick={() => setHostMode(val)}
                      className="btn-transition rounded-lg px-2.5 py-1.5 text-[13px] font-medium"
                      style={
                        hostMode === val
                          ? { backgroundColor: "var(--surface-subtle)", color: "var(--text)" }
                          : { color: "var(--text-muted)" }
                      }
                    >
                      {label}
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <label className="block text-[13px] font-medium text-[var(--text)]">
                  {t.http3SiteLabel}
                </label>
                <div className="mt-1.5 grid grid-cols-3 rounded-xl border border-[var(--border)] bg-[var(--bg)] p-0.5">
                  {(
                    [
                      ["inherit", t.http3Inherit],
                      ["disable", t.http3Disable],
                      ["enable", t.http3Enable],
                    ] as const
                  ).map(([val, label]) => (
                    <button
                      key={val}
                      type="button"
                      onClick={() => setHttp3Mode(val)}
                      className="btn-transition rounded-lg px-2 py-1.5 text-[13px] font-medium"
                      style={
                        http3Mode === val
                          ? { backgroundColor: "var(--surface-subtle)", color: "var(--text)" }
                          : { color: "var(--text-muted)" }
                      }
                    >
                      {label}
                    </button>
                  ))}
                </div>
              </div>

              <label className="flex cursor-pointer items-start gap-3">
                <input
                  type="checkbox"
                  checked={compression}
                  onChange={(e) => setCompression(e.target.checked)}
                  className="mt-0.5 h-4 w-4 accent-[var(--accent)]"
                />
                <div>
                  <div className="text-[14px] font-medium text-[var(--text)]">
                    {t.compressionLabel}
                  </div>
                  <div className="text-[13px] text-[var(--text-muted)]">{t.compressionHint}</div>
                </div>
              </label>

              {!cleanStartsWithWww(domain) && (
                <label className="flex cursor-pointer items-start gap-3">
                  <input
                    type="checkbox"
                    checked={redirectWww}
                    onChange={(e) => {
                      setRedirectWwwTouched(true);
                      setRedirectWww(e.target.checked);
                    }}
                    className="mt-0.5 h-4 w-4 accent-[var(--accent)]"
                  />
                  <div>
                    <div className="text-[14px] font-medium text-[var(--text)]">
                      {t.redirectWwwLabel}
                    </div>
                    <div className="text-[13px] text-[var(--text-muted)]">
                      {t.redirectWwwHint}
                    </div>
                  </div>
                </label>
              )}

              <div>
                <label className="block text-[13px] font-medium text-[var(--text)]">
                  {t.customDirectivesLabel}
                </label>
                <textarea
                  rows={3}
                  value={customDirectives}
                  onChange={(e) => setCustomDirectives(e.target.value)}
                  placeholder={t.customDirectivesPlaceholder}
                  className="mt-1.5 w-full rounded-xl border border-[var(--border)] bg-[var(--bg)] px-3 py-2 font-mono-code text-[13px] text-[var(--text)] outline-none focus:border-[var(--accent)]"
                />
              </div>
            </div>
          )}
        </div>

        {error && (
          <div className="rounded-xl border border-[var(--danger)]/40 bg-[var(--danger)]/10 px-3.5 py-2.5 text-[13px] text-[var(--danger)]">
            {error}
          </div>
        )}

        <div className="flex items-center justify-between gap-3 pt-2">
          {site ? (
            confirmDelete ? (
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={handleDelete}
                  disabled={saving}
                  className="btn-transition rounded-xl bg-[var(--danger)] px-3 py-2 text-[13px] font-semibold text-white"
                >
                  {t.delete}
                </button>
                <button
                  type="button"
                  onClick={() => setConfirmDelete(false)}
                  className="text-[13px] text-[var(--text-muted)] hover:text-[var(--text)]"
                >
                  {t.cancel}
                </button>
              </div>
            ) : (
              <button
                type="button"
                onClick={() => setConfirmDelete(true)}
                className="btn-transition inline-flex items-center gap-1.5 rounded-xl px-2.5 py-2 text-[13px] font-medium text-[var(--danger)] hover:bg-[var(--danger)]/10"
              >
                <Trash2 className="h-4 w-4" />
                <span>{t.delete}</span>
              </button>
            )
          ) : (
            <div />
          )}

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              className="btn-transition rounded-xl px-4 py-2 text-[14px] font-medium text-[var(--text-muted)] hover:bg-[var(--surface-subtle)]"
            >
              {t.cancel}
            </button>
            <button
              type="submit"
              disabled={saving}
              className="btn-transition rounded-xl bg-[var(--accent)] px-5 py-2 text-[14px] font-semibold text-[var(--accent-fg)] hover:bg-[var(--accent-hover)] disabled:opacity-60"
            >
              {saving ? t.saving : t.save}
            </button>
          </div>
        </div>
      </form>
    </Sheet>
  );
}
