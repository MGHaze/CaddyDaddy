import { useEffect, useState, type FormEvent } from "react";
import { CheckCircle2, FileCode2, RefreshCw } from "lucide-react";
import { api, type Site, type SystemStatus } from "@/lib/api";
import type { Dict } from "@/lib/i18n";
import { maskCaddyfile } from "@/lib/privacy";
import { cn } from "@/lib/utils";
import { PrivacyInput, PrivacyValue } from "./PrivacyValue";
import { Sheet } from "./Sheet";
import { Button } from "./ui/button";
import { Checkbox } from "./ui/checkbox";
import { Input } from "./ui/input";
import { PasswordInput } from "./ui/password-input";

const PRIVACY_CADDY_TOKEN_RE =
  /((?:www\.)?(?:site-\d+|panel)\.example|\b(?:\d{1,3}\.){3}\d{1,3}\b)/g;

function renderBlurredCaddyfile(masked: string) {
  return masked.split("\n").map((line, lineIdx) => (
    <div key={lineIdx}>
      {line
        ? line.split(PRIVACY_CADDY_TOKEN_RE).map((part, i) => {
            const isMaskedToken =
              i % 2 === 1 && part !== "127.0.0.1";
            return isMaskedToken ? (
              <span key={i} className="privacy-blur">
                {part}
              </span>
            ) : (
              <span key={i}>{part}</span>
            );
          })
        : " "}
    </div>
  ));
}

interface SettingsSheetProps {
  system: SystemStatus;
  sites: Site[];
  privacyMode: boolean;
  t: Dict;
  onClose: () => void;
  onSaved: () => void;
}

export function SettingsSheet({
  system,
  sites,
  privacyMode,
  t,
  onClose,
  onSaved,
}: SettingsSheetProps) {
  const [vpsIp, setVpsIp] = useState(system.settings.vps_public_ip);
  const [panelDomain, setPanelDomain] = useState(system.settings.panel_domain);
  const [disableHttp3, setDisableHttp3] = useState(system.settings.global_disable_http3);
  const [intervalSecs, setIntervalSecs] = useState(system.settings.monitor_interval_secs);
  const [failureThreshold, setFailureThreshold] = useState(system.settings.failure_threshold);
  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");

  const [caddyfile, setCaddyfile] = useState<string | null>(null);
  const [revealCaddyfile, setRevealCaddyfile] = useState(false);

  useEffect(() => {
    if (!privacyMode) setRevealCaddyfile(false);
  }, [privacyMode]);
  const [detecting, setDetecting] = useState(false);
  const [syncing, setSyncing] = useState(false);
  const [saving, setSaving] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const detectIp = async () => {
    setDetecting(true);
    setError(null);
    try {
      const res = await api.detectIp();
      setVpsIp(res.vps_public_ip);
      onSaved();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setDetecting(false);
    }
  };

  const togglePreview = async () => {
    if (caddyfile !== null) {
      setCaddyfile(null);
      return;
    }
    try {
      const res = await api.previewCaddyfile();
      setCaddyfile(res.caddyfile);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  };

  const syncNow = async () => {
    setSyncing(true);
    setError(null);
    setNotice(null);
    try {
      await api.syncCaddy();
      setNotice(t.syncedOk);
      onSaved();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setSyncing(false);
    }
  };

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setError(null);
    setNotice(null);
    try {
      await api.updateSettings({
        vps_public_ip: vpsIp.trim(),
        panel_domain: panelDomain.trim(),
        global_disable_http3: disableHttp3,
        monitor_interval_secs: Number(intervalSecs),
        failure_threshold: Number(failureThreshold),
        current_password: newPassword ? currentPassword : undefined,
        new_password: newPassword || undefined,
      });
      onSaved();
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setSaving(false);
    }
  };

  const blurIp = privacyMode && Boolean(vpsIp);
  const blurDomain = privacyMode && Boolean(panelDomain);

  return (
    <Sheet title={t.settingsTitle} subtitle={t.settingsSubtitle} onClose={onClose}>
      <form onSubmit={submit} className="flex flex-col gap-6">
        <div className="flex flex-col gap-1.5">
          <label className="text-sm font-medium text-foreground">{t.vpsIpLabel}</label>
          <div className="flex items-center gap-2">
            <PrivacyInput
              type="text"
              value={vpsIp}
              blurred={blurIp}
              revealTitle={t.privacyRevealHint}
              hideTitle={t.hidePassword}
              onChange={(e) => setVpsIp(e.target.value)}
              placeholder="203.0.113.10"
              className="font-mono-code"
            />
            <Button
              variant="secondary"
              onClick={detectIp}
              disabled={detecting}
              className="h-10"
            >
              {detecting ? t.loading : t.detectIpBtn}
            </Button>
          </div>
        </div>

        <div className="flex flex-col gap-1.5">
          <label className="text-sm font-medium text-foreground">{t.panelDomainLabel}</label>
          <PrivacyInput
            type="text"
            value={panelDomain}
            blurred={blurDomain}
            revealTitle={t.privacyRevealHint}
            hideTitle={t.hidePassword}
            onChange={(e) => setPanelDomain(e.target.value)}
            placeholder={t.panelDomainPlaceholder}
            className="font-mono-code"
          />
          <p className="text-[13px] text-muted-foreground">{t.panelDomainHint}</p>
        </div>

        <label className="flex cursor-pointer items-start gap-3 rounded-xl border border-border bg-input p-3.5">
          <Checkbox
            checked={disableHttp3}
            onCheckedChange={setDisableHttp3}
            className="mt-0.5"
          />
          <div className="flex flex-col gap-0.5">
            <span className="text-sm font-medium text-foreground">{t.disableHttp3Global}</span>
            <span className="text-[13px] leading-[19px] text-muted-foreground">
              {t.disableHttp3Hint}
            </span>
          </div>
        </label>

        <div className="grid grid-cols-2 gap-3.5">
          <div className="flex flex-col gap-1.5">
            <label className="text-sm font-medium text-foreground">
              {t.monitorIntervalLabel}
            </label>
            <Input
              type="number"
              min={15}
              max={3600}
              value={intervalSecs}
              onChange={(e) => setIntervalSecs(Number(e.target.value))}
              className="font-mono-code tabular"
            />
          </div>
          <div className="flex flex-col gap-1.5">
            <label className="text-sm font-medium text-foreground">
              {t.failureThresholdLabel}
            </label>
            <Input
              type="number"
              min={1}
              max={10}
              value={failureThreshold}
              onChange={(e) => setFailureThreshold(Number(e.target.value))}
              className="font-mono-code tabular"
            />
          </div>
        </div>

        <div className="flex flex-col gap-2.5">
          <span className="text-sm font-medium text-foreground">{t.changePasswordTitle}</span>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <PasswordInput
              value={currentPassword}
              onChange={(e) => setCurrentPassword(e.target.value)}
              placeholder={t.currentPasswordPlaceholder}
              showLabel={t.showPassword}
              hideLabel={t.hidePassword}
            />
            <PasswordInput
              value={newPassword}
              onChange={(e) => setNewPassword(e.target.value)}
              placeholder={t.newPasswordPlaceholder}
              showLabel={t.showPassword}
              hideLabel={t.hidePassword}
            />
          </div>
        </div>

        <div className="flex flex-col gap-2.5">
          <span className="text-sm font-medium text-foreground">{t.caddyfileSectionTitle}</span>
          <div className="grid grid-cols-2 gap-3">
            <Button variant="secondary" onClick={togglePreview} className="w-full">
              <FileCode2 className="h-[15px] w-[15px] text-muted-foreground" />
              <span>{caddyfile !== null ? t.caddyfileHide : t.caddyfileOpen}</span>
            </Button>

            <Button
              variant="secondary"
              onClick={syncNow}
              disabled={syncing}
              className="w-full"
            >
              <RefreshCw
                className={cn("h-[15px] w-[15px] text-muted-foreground", syncing && "animate-spin")}
              />
              <span>{t.syncNow}</span>
            </Button>
          </div>
        </div>

        {caddyfile !== null && (
          <pre
            onClick={privacyMode ? () => setRevealCaddyfile((v) => !v) : undefined}
            title={privacyMode ? t.privacyRevealHint : undefined}
            className={cn(
              "max-h-56 overflow-auto rounded-xl border border-border bg-background p-3.5 font-mono-code text-[12px] leading-relaxed text-foreground",
              privacyMode && "cursor-pointer"
            )}
          >
            <code>
              {privacyMode && !revealCaddyfile
                ? renderBlurredCaddyfile(
                    maskCaddyfile(
                      caddyfile,
                      sites,
                      system.settings.panel_domain,
                      system.settings.vps_public_ip
                    )
                  )
                : caddyfile}
            </code>
          </pre>
        )}

        {notice && (
          <div className="flex items-center gap-2 rounded-xl bg-primary/12 px-3.5 py-2.5 text-[13px] text-success">
            <CheckCircle2 className="h-4 w-4 shrink-0" />
            <span>{notice}</span>
          </div>
        )}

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

        <div className="flex items-center justify-end gap-2.5 pt-2">
          <Button variant="ghost" onClick={onClose}>
            {t.cancel}
          </Button>
          <Button type="submit" disabled={saving}>
            {saving ? t.saving : t.save}
          </Button>
        </div>
      </form>
    </Sheet>
  );
}
