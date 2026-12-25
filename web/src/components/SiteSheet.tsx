import { useEffect, useState, type FormEvent, type ReactNode } from "react";
import {
  AlertCircle,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Copy,
  Loader2,
  RefreshCw,
  Trash2,
} from "lucide-react";
import {
  api,
  type DnsCheckResult,
  type PageSampleResult,
  type Site,
  type SiteInput,
} from "@/lib/api";
import { copyText } from "@/lib/clipboard";
import type { Dict } from "@/lib/i18n";
import { cn } from "@/lib/utils";
import { PrivacyInput, PrivacyTextarea, PrivacyValue } from "./PrivacyValue";
import { Sheet } from "./Sheet";
import { Button } from "./ui/button";
import { Checkbox } from "./ui/checkbox";
import { Input } from "./ui/input";

function highlightKeyword(text: string, keyword: string): ReactNode {
  const kw = keyword.trim();
  if (!kw) return text;
  const lowerText = text.toLowerCase();
  const lowerKw = kw.toLowerCase();
  const parts: ReactNode[] = [];
  let cursor = 0;
  let hits = 0;

  while (cursor < text.length && hits < 25) {
    const idx = lowerText.indexOf(lowerKw, cursor);
    if (idx === -1) break;
    if (idx > cursor) {
      parts.push(<span key={`t-${cursor}`}>{text.slice(cursor, idx)}</span>);
    }
    parts.push(
      <mark
        key={`m-${idx}`}
        className="rounded-xs bg-primary/25 px-0.5 text-success"
      >
        {text.slice(idx, idx + kw.length)}
      </mark>
    );
    cursor = idx + kw.length;
    hits += 1;
  }
  if (cursor < text.length) {
    parts.push(<span key={`t-${cursor}`}>{text.slice(cursor)}</span>);
  }
  return parts.length > 0 ? parts : text;
}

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
  const [enableContentCheck, setEnableContentCheck] = useState(
    Boolean(site && site.health_check_keyword.trim() !== "")
  );
  const [healthCheckPath, setHealthCheckPath] = useState(site?.health_check_path || "/");
  const [healthCheckKeyword, setHealthCheckKeyword] = useState(
    site?.health_check_keyword ?? ""
  );
  const [sample, setSample] = useState<PageSampleResult | null>(null);
  const [sampleLoading, setSampleLoading] = useState(false);
  const [sampleError, setSampleError] = useState<string | null>(null);
  const [showRawHtml, setShowRawHtml] = useState(false);
  const [revealHtml, setRevealHtml] = useState(false);

  const [customDirectives, setCustomDirectives] = useState(site?.custom_directives ?? "");
  const [showAdvanced, setShowAdvanced] = useState(
    Boolean(
      site &&
        (!site.tls_insecure_skip_verify ||
          site.pass_host_header === "upstream" ||
          site.disable_http3 !== null ||
          site.health_check_keyword.trim() !== "" ||
          site.custom_directives.trim() !== "")
    )
  );

  const [dns, setDns] = useState<DnsCheckResult | null>(null);
  const [dnsLoading, setDnsLoading] = useState(Boolean(site?.domain));
  const [copiedIp, setCopiedIp] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);

  // Live DNS check: run immediately on initial load of an existing site (no layout jump),
  // debounce while the user is typing.
  useEffect(() => {
    const clean = domain
      .trim()
      .replace(/^https?:\/\//i, "")
      .replace(/\/.*$/, "");
    if (!clean || !clean.includes(".") || clean.length < 4) {
      setDns(null);
      setDnsLoading(false);
      return;
    }

    let cancelled = false;
    const isInitialExisting = Boolean(site && clean === site.domain);
    const delayMs = isInitialExisting ? 0 : 450;

    if (isInitialExisting) {
      setDnsLoading(true);
    }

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
    }, delayMs);

    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [domain, site]);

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

  useEffect(() => {
    if (!privacyMode) setRevealHtml(false);
  }, [privacyMode]);

  const handleFetchSample = async () => {
    if (!upstream.trim()) return;
    setSampleLoading(true);
    setSampleError(null);
    try {
      const res = await api.fetchSiteSample({
        domain: domain.trim(),
        upstream: upstream.trim(),
        upstream_scheme: scheme,
        tls_insecure_skip_verify: scheme === "https" ? !strictTls : false,
        pass_host_header: hostMode,
        health_check_path: healthCheckPath.trim() || "/",
      });
      setSample(res);
      setHealthCheckPath(res.path);
      if (res.suggestions.length === 0) {
        setShowRawHtml(true);
      }
    } catch (err) {
      setSample(null);
      setSampleError(err instanceof Error ? err.message : String(err));
    } finally {
      setSampleLoading(false);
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
      health_check_path: enableContentCheck ? healthCheckPath.trim() || "/" : "/",
      health_check_keyword: enableContentCheck ? healthCheckKeyword.trim() : "",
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

  const currentRecords = dns ? [...dns.a_records, ...dns.aaaa_records].join(", ") : "";
  const blurExisting = privacyMode && Boolean(site);

  return (
    <Sheet title={site ? t.editSiteTitle : t.addSiteTitle} onClose={onClose}>
      <form onSubmit={submit} className="flex flex-col gap-6">
        <div className="flex flex-col gap-2.5">
          <div className="flex flex-col gap-1.5">
            <label className="text-sm font-medium text-foreground">{t.domainLabel}</label>
            <PrivacyInput
              type="text"
              required
              autoFocus={!site}
              value={domain}
              blurred={blurExisting}
              revealTitle={t.privacyRevealHint}
              hideTitle={t.hidePassword}
              onChange={(e) => setDomain(e.target.value)}
              placeholder={t.domainPlaceholder}
              className="font-mono-code"
            />
          </div>

          {/* Live DNS indicator (always reserved height to prevent modal jump) */}
          <div className="min-h-[22px] text-[13px] leading-[20px]">
            {dnsLoading ? (
              <span className="inline-flex items-center gap-1.5 text-muted-foreground">
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
                <span>{t.dnsChecking}</span>
              </span>
            ) : dns ? (
              dns.status === "ok" ? (
                <span className="inline-flex items-center gap-1.5 text-success">
                  <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />
                  <span>
                    {t.dnsOk} (
                    <PrivacyValue
                      value={dns.expected_ip}
                      blurred={privacyMode}
                      revealTitle={t.privacyRevealHint}
                    />
                    )
                  </span>
                </span>
              ) : dns.status === "mismatch" || dns.status === "missing" ? (
                <div className="flex flex-wrap items-center gap-2 text-warning">
                  <AlertCircle className="h-[15px] w-[15px] shrink-0" />
                  <span>
                    {dns.status === "missing" ? t.dnsMissing : t.dnsFixAction}
                  </span>
                  {dns.expected_ip && (
                    <span className="inline-flex items-center gap-1 rounded-sm border border-warning/35 bg-warning/14 py-[2px] pr-1 pl-2 font-mono-code text-[13px] text-foreground">
                      <PrivacyValue
                        value={dns.expected_ip}
                        blurred={privacyMode}
                        revealTitle={t.privacyRevealHint}
                      />
                      <button
                        type="button"
                        onClick={() => handleCopyExpectedIp(dns.expected_ip)}
                        title={t.copy}
                        aria-label={t.copy}
                        className="inline-flex h-5 w-5 cursor-pointer items-center justify-center rounded-xs text-muted-foreground transition-colors hover:bg-warning/20 hover:text-foreground"
                      >
                        {copiedIp ? (
                          <Check className="h-3 w-3 text-success" />
                        ) : (
                          <Copy className="h-3 w-3" />
                        )}
                      </button>
                    </span>
                  )}
                  {currentRecords && (
                    <span className="text-[13px] text-muted-foreground">
                      ({t.dnsCurrentPrefix}:{" "}
                      <PrivacyValue
                        value={currentRecords}
                        blurred={privacyMode}
                        revealTitle={t.privacyRevealHint}
                      />
                      )
                    </span>
                  )}
                </div>
              ) : (
                <span className="text-[13px] text-muted-foreground">
                  {t.dnsNeedIp}
                  {currentRecords ? (
                    <>
                      {" ("}
                      <PrivacyValue
                        value={currentRecords}
                        blurred={privacyMode}
                        revealTitle={t.privacyRevealHint}
                      />
                      {")"}
                    </>
                  ) : null}
                </span>
              )
            ) : (
              <span className="text-muted-foreground/80">{t.dnsIdleHint}</span>
            )}
          </div>
        </div>

        <div className="flex flex-col gap-1.5">
          <label className="text-sm font-medium text-foreground">{t.upstreamLabel}</label>
          <div className="flex items-center gap-2">
            <div className="inline-flex shrink-0 items-center rounded-lg bg-secondary p-1">
              {(["http", "https"] as const).map((proto) => (
                <button
                  key={proto}
                  type="button"
                  onClick={() => setScheme(proto)}
                  className={cn(
                    "cursor-pointer rounded-md px-3 py-1.5 font-mono-code text-sm font-medium transition-colors",
                    scheme === proto
                      ? "bg-primary text-primary-foreground"
                      : "text-muted-foreground hover:text-foreground"
                  )}
                >
                  {proto}
                </button>
              ))}
            </div>
            <PrivacyInput
              type="text"
              required
              value={upstream}
              blurred={blurExisting}
              revealTitle={t.privacyRevealHint}
              hideTitle={t.hidePassword}
              onChange={(e) => handleUpstreamChange(e.target.value)}
              placeholder={t.upstreamPlaceholder}
              className="font-mono-code"
            />
          </div>
        </div>

        {/* Progressive disclosure: Advanced section */}
        <div className="border-t border-border pt-6">
          <button
            type="button"
            onClick={() => setShowAdvanced((v) => !v)}
            className="flex w-full cursor-pointer items-center justify-between text-sm font-medium text-foreground transition-colors hover:text-foreground/80"
          >
            <span>{t.advancedToggle}</span>
            <ChevronDown
              className={cn(
                "h-4 w-4 text-muted-foreground transition-transform duration-150",
                showAdvanced && "rotate-180"
              )}
            />
          </button>

          {showAdvanced && (
            <div className="mt-5 flex flex-col gap-5">
              {scheme === "https" && (
                <label className="flex cursor-pointer items-start gap-3">
                  <Checkbox
                    checked={strictTls}
                    onCheckedChange={setStrictTls}
                    className="mt-0.5"
                  />
                  <div className="flex flex-col gap-0.5">
                    <span className="text-sm font-medium text-foreground">
                      {t.strictTlsVerify}
                    </span>
                    <span className="text-[13px] leading-[19px] text-muted-foreground">
                      {t.strictTlsVerifyHint}
                    </span>
                  </div>
                </label>
              )}

              <div className="flex flex-col gap-2">
                <label className="text-sm font-medium text-foreground">
                  {t.hostHeaderLabel}
                </label>
                <div className="flex rounded-lg bg-secondary p-1">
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
                      className={cn(
                        "flex-1 cursor-pointer rounded-md px-3 py-[7px] text-sm font-medium transition-colors",
                        hostMode === val
                          ? "bg-background text-foreground shadow-xs"
                          : "text-muted-foreground hover:text-foreground"
                      )}
                    >
                      {label}
                    </button>
                  ))}
                </div>
              </div>

              <div className="flex flex-col gap-2">
                <label className="text-sm font-medium text-foreground">
                  {t.http3SiteLabel}
                </label>
                <div className="flex rounded-lg bg-secondary p-1">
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
                      className={cn(
                        "flex-1 cursor-pointer rounded-md px-3 py-[7px] text-sm font-medium transition-colors",
                        http3Mode === val
                          ? "bg-background text-foreground shadow-xs"
                          : "text-muted-foreground hover:text-foreground"
                      )}
                    >
                      {label}
                    </button>
                  ))}
                </div>
              </div>

              <div className="flex flex-col gap-4">
                <label className="flex cursor-pointer items-start gap-3">
                  <Checkbox
                    checked={compression}
                    onCheckedChange={setCompression}
                    className="mt-0.5"
                  />
                  <div className="flex flex-col gap-0.5">
                    <span className="text-sm font-medium text-foreground">
                      {t.compressionLabel}
                    </span>
                    <span className="text-[13px] leading-[19px] text-muted-foreground">
                      {t.compressionHint}
                    </span>
                  </div>
                </label>

                {!cleanStartsWithWww(domain) && (
                  <label className="flex cursor-pointer items-start gap-3">
                    <Checkbox
                      checked={redirectWww}
                      onCheckedChange={(checked) => {
                        setRedirectWwwTouched(true);
                        setRedirectWww(checked);
                      }}
                      className="mt-0.5"
                    />
                    <div className="flex flex-col gap-0.5">
                      <span className="text-sm font-medium text-foreground">
                        {t.redirectWwwLabel}
                      </span>
                      <span className="text-[13px] leading-[19px] text-muted-foreground">
                        {t.redirectWwwHint}
                      </span>
                    </div>
                  </label>
                )}

                <div className="flex flex-col gap-3">
                  <label className="flex cursor-pointer items-start gap-3">
                    <Checkbox
                      checked={enableContentCheck}
                      onCheckedChange={setEnableContentCheck}
                      className="mt-0.5"
                    />
                    <div className="flex flex-col gap-0.5">
                      <span className="text-sm font-medium text-foreground">
                        {t.contentCheckLabel}
                      </span>
                      <span className="text-[13px] leading-[19px] text-muted-foreground">
                        {t.contentCheckHint}
                      </span>
                    </div>
                  </label>

                  {enableContentCheck && (
                    <div className="flex flex-col gap-3.5 rounded-xl bg-input p-4">
                      <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-[104px_1fr]">
                        <div className="flex flex-col gap-1.5">
                          <label className="text-sm font-medium text-foreground">
                            {t.contentCheckPathLabel}
                          </label>
                          <Input
                            type="text"
                            value={healthCheckPath}
                            onChange={(e) => setHealthCheckPath(e.target.value)}
                            placeholder="/"
                            className="bg-background font-mono-code"
                          />
                        </div>
                        <div className="flex flex-col gap-1.5">
                          <label className="text-sm font-medium text-foreground">
                            {t.contentCheckKeywordLabel}
                          </label>
                          <PrivacyInput
                            type="text"
                            required={enableContentCheck}
                            value={healthCheckKeyword}
                            blurred={blurExisting && Boolean(site?.health_check_keyword)}
                            revealTitle={t.privacyRevealHint}
                            hideTitle={t.hidePassword}
                            onChange={(e) => setHealthCheckKeyword(e.target.value)}
                            placeholder={t.contentCheckKeywordPlaceholder}
                            className="bg-background"
                          />
                        </div>
                      </div>

                      <p className="text-[13px] leading-[19px] text-muted-foreground">
                        {t.contentCheckStableHint}
                      </p>

                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <Button
                          variant="secondary"
                          size="sm"
                          onClick={handleFetchSample}
                          disabled={sampleLoading || !upstream.trim()}
                        >
                          {sampleLoading ? (
                            <>
                              <Loader2 className="h-3.5 w-3.5 animate-spin" />
                              <span>{t.contentCheckFetching}</span>
                            </>
                          ) : (
                            <>
                              <RefreshCw className="h-3.5 w-3.5 text-muted-foreground" />
                              <span>{t.contentCheckFetchBtn}</span>
                            </>
                          )}
                        </Button>

                        {sample && (
                          <span
                            className={cn(
                              "inline-flex items-center gap-1.5 text-[13px] font-medium tabular",
                              sample.http_code < 400 ? "text-success" : "text-destructive"
                            )}
                          >
                            <span
                              className={cn(
                                "h-1.5 w-1.5 rounded-full",
                                sample.http_code < 400 ? "bg-success" : "bg-destructive"
                              )}
                            />
                            HTTP {sample.http_code} · {sample.latency_ms} ms
                          </span>
                        )}
                      </div>

                      {sampleError && (
                        <div className="rounded-lg bg-destructive/12 px-3 py-2 text-[13px] text-destructive">
                          <PrivacyValue
                            value={sampleError}
                            blurred={privacyMode}
                            revealTitle={t.privacyRevealHint}
                            className="font-sans"
                            valueClassName="whitespace-normal break-words"
                          />
                        </div>
                      )}

                      {sample && (
                        <>
                          {sample.suggestions.length > 0 && (
                            <div className="flex flex-col gap-2">
                              <span className="text-[13px] text-muted-foreground">
                                {t.contentCheckSuggestions}
                              </span>
                              <div className="flex flex-wrap gap-1.5">
                                {sample.suggestions.map((s, idx) => {
                                  const active =
                                    healthCheckKeyword.trim().toLowerCase() ===
                                    s.text.toLowerCase();
                                  return (
                                    <button
                                      key={idx}
                                      type="button"
                                      onClick={() => setHealthCheckKeyword(s.text)}
                                      className={cn(
                                        "inline-flex max-w-full cursor-pointer items-center gap-1.5 rounded-md px-2.5 py-1 text-[13px] transition-colors",
                                        active
                                          ? "bg-primary/15 text-success"
                                          : "bg-secondary text-foreground hover:bg-secondary/80"
                                      )}
                                    >
                                      <span className="shrink-0 font-mono-code text-[11px] text-muted-foreground">
                                        {s.source}
                                      </span>
                                      <span
                                        className={cn(
                                          "truncate",
                                          privacyMode && "privacy-blur"
                                        )}
                                      >
                                        {s.text}
                                      </span>
                                    </button>
                                  );
                                })}
                              </div>
                            </div>
                          )}

                          <div className="overflow-hidden rounded-xl border border-border bg-background">
                            <button
                              type="button"
                              onClick={() => setShowRawHtml((v) => !v)}
                              className={cn(
                                "flex w-full cursor-pointer items-center justify-between gap-2 bg-input px-3 py-2 text-[13px] text-muted-foreground transition-colors hover:text-foreground",
                                showRawHtml && "border-b border-border"
                              )}
                            >
                              <span className="inline-flex items-center gap-1 font-medium">
                                {showRawHtml ? (
                                  <ChevronDown className="h-3.5 w-3.5" />
                                ) : (
                                  <ChevronRight className="h-3.5 w-3.5" />
                                )}
                                <span>
                                  {t.contentCheckHtmlLabel}
                                  {sample.truncated
                                    ? ` (${t.contentCheckHtmlTruncated})`
                                    : ""}
                                </span>
                              </span>

                              {healthCheckKeyword.trim() && (
                                <span
                                  className={cn(
                                    "inline-flex shrink-0 items-center gap-1 font-medium",
                                    sample.sample
                                      .toLowerCase()
                                      .includes(healthCheckKeyword.trim().toLowerCase())
                                      ? "text-success"
                                      : "text-warning"
                                  )}
                                >
                                  {sample.sample
                                    .toLowerCase()
                                    .includes(healthCheckKeyword.trim().toLowerCase()) ? (
                                    <>
                                      <Check className="h-3.5 w-3.5" />
                                      <span>{t.contentCheckMatched}</span>
                                    </>
                                  ) : (
                                    <>
                                      <AlertCircle className="h-3.5 w-3.5" />
                                      <span>{t.contentCheckNotMatched}</span>
                                    </>
                                  )}
                                </span>
                              )}
                            </button>

                            {showRawHtml && (
                              <pre
                                onClick={
                                  privacyMode ? () => setRevealHtml((v) => !v) : undefined
                                }
                                title={privacyMode ? t.privacyRevealHint : undefined}
                                className={cn(
                                  "max-h-44 overflow-auto p-3 font-mono-code text-[12px] leading-relaxed text-muted-foreground",
                                  privacyMode && "cursor-pointer",
                                  privacyMode && !revealHtml && "privacy-blur"
                                )}
                              >
                                {sample.sample
                                  ? highlightKeyword(sample.sample, healthCheckKeyword)
                                  : t.contentCheckEmptyHtml}
                              </pre>
                            )}
                          </div>
                        </>
                      )}
                    </div>
                  )}
                </div>
              </div>

              <div className="flex flex-col gap-1.5">
                <label className="text-sm font-medium text-foreground">
                  {t.customDirectivesLabel}
                </label>
                <PrivacyTextarea
                  rows={3}
                  value={customDirectives}
                  blurred={blurExisting && Boolean(customDirectives)}
                  revealTitle={t.privacyRevealHint}
                  hideTitle={t.hidePassword}
                  onChange={(e) => setCustomDirectives(e.target.value)}
                  placeholder={t.customDirectivesPlaceholder}
                  className="font-mono-code text-[13px]"
                />
              </div>
            </div>
          )}
        </div>

        {error && (
          <div className="rounded-xl bg-destructive/12 px-3.5 py-2.5 text-[13px] text-destructive">
            <PrivacyValue
              value={error}
              blurred={privacyMode}
              revealTitle={t.privacyRevealHint}
              className="font-sans"
              valueClassName="whitespace-normal break-words"
            />
          </div>
        )}

        <div className="flex items-center justify-between gap-3 pt-2">
          {site ? (
            confirmDelete ? (
              <div className="flex items-center gap-2">
                <Button
                  variant="destructive-solid"
                  size="sm"
                  onClick={handleDelete}
                  disabled={saving}
                >
                  {t.delete}
                </Button>
                <Button variant="ghost" size="sm" onClick={() => setConfirmDelete(false)}>
                  {t.cancel}
                </Button>
              </div>
            ) : (
              <Button
                variant="destructive-ghost"
                size="sm"
                onClick={() => setConfirmDelete(true)}
              >
                <Trash2 className="h-[15px] w-[15px]" />
                <span>{t.delete}</span>
              </Button>
            )
          ) : (
            <div />
          )}

          <div className="flex items-center gap-2.5">
            <Button variant="ghost" onClick={onClose}>
              {t.cancel}
            </Button>
            <Button type="submit" disabled={saving}>
              {saving ? t.saving : t.save}
            </Button>
          </div>
        </div>
      </form>
    </Sheet>
  );
}
