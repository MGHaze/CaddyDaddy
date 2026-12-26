import { useEffect, useRef, useState, type ChangeEvent, type FormEvent } from "react";
import { CheckCircle2, Download, FileCode2, RefreshCw, Send, Upload, X } from "lucide-react";
import { api, type BackupBundle, type Site, type SystemStatus } from "@/lib/api";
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

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [exporting, setExporting] = useState(false);
  const [sendingTg, setSendingTg] = useState(false);
  const [importing, setImporting] = useState(false);
  const [pendingBackup, setPendingBackup] = useState<BackupBundle | null>(null);
  const [selectedDomains, setSelectedDomains] = useState<string[]>([]);
  const [importMode, setImportMode] = useState<"merge" | "replace">("merge");
  const [importSettings, setImportSettings] = useState(false);
  const [importCustom, setImportCustom] = useState(false);
  const [importTelegram, setImportTelegram] = useState(false);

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

  const handleExport = async () => {
    setExporting(true);
    setError(null);
    try {
      const { blob, filename } = await api.exportBackup();
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = filename;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setExporting(false);
    }
  };

  const handleSendTgBackup = async () => {
    setSendingTg(true);
    setError(null);
    setNotice(null);
    try {
      await api.sendBackupTelegram();
      setNotice(t.backupSentTg);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setSendingTg(false);
    }
  };

  const handleBackupFile = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    setError(null);
    setNotice(null);
    try {
      const text = await file.text();
      const parsed = JSON.parse(text) as BackupBundle;
      if (
        !parsed ||
        typeof parsed !== "object" ||
        parsed.schema_version !== 1 ||
        !Array.isArray(parsed.sites)
      ) {
        throw new Error(t.backupInvalidFile);
      }
      setPendingBackup(parsed);
      setSelectedDomains(parsed.sites.map((s) => s.domain.toLowerCase()));
      setImportMode("merge");
      // Safe defaults on an existing server: don't overwrite server settings/Telegram unless checked
      setImportSettings(false);
      setImportCustom(false);
      setImportTelegram(false);
    } catch {
      setError(t.backupInvalidFile);
    }
  };

  const toggleDomainSelection = (domain: string) => {
    const key = domain.toLowerCase();
    setSelectedDomains((prev) =>
      prev.includes(key) ? prev.filter((d) => d !== key) : [...prev, key]
    );
  };

  const handleApplyImport = async () => {
    if (!pendingBackup) return;
    setImporting(true);
    setError(null);
    setNotice(null);
    try {
      const summary = await api.importBackup(pendingBackup, {
        mode: importMode,
        selected_domains: selectedDomains,
        import_settings: importSettings,
        import_custom_caddy: importCustom,
        import_telegram: importTelegram,
      });
      const parts: string[] = [];
      if (summary.added > 0) parts.push(`+${summary.added} ${t.backupAddedShort}`);
      if (summary.updated > 0) parts.push(`${summary.updated} ${t.backupUpdatedShort}`);
      if (summary.removed > 0) parts.push(`-${summary.removed} ${t.backupRemovedShort}`);
      setNotice(
        parts.length > 0 ? `${t.backupDoneSummary}: ${parts.join(", ")}` : t.backupDoneSummary
      );
      setPendingBackup(null);
      onSaved();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setImporting(false);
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
  const existingDomainSet = new Set(sites.map((s) => s.domain.toLowerCase()));
  const telegramReady = system.settings.telegram_configured;
  const hasAnythingSelected =
    selectedDomains.length > 0 || importSettings || importCustom || importTelegram;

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

        <div className="flex flex-col gap-2.5">
          <span className="text-sm font-medium text-foreground">{t.backupSectionTitle}</span>
          <input
            ref={fileInputRef}
            type="file"
            accept=".json,application/json"
            onChange={handleBackupFile}
            className="hidden"
          />
          <div className={cn("grid gap-2.5", telegramReady ? "grid-cols-3" : "grid-cols-2")}>
            <Button
              variant="secondary"
              onClick={handleExport}
              disabled={exporting}
              className="w-full"
            >
              <Download className="h-[15px] w-[15px] text-muted-foreground" />
              <span>{t.backupExportBtn}</span>
            </Button>

            <Button
              variant="secondary"
              onClick={() => fileInputRef.current?.click()}
              className="w-full"
            >
              <Upload className="h-[15px] w-[15px] text-muted-foreground" />
              <span>{t.backupImportBtn}</span>
            </Button>

            {telegramReady && (
              <Button
                variant="secondary"
                onClick={handleSendTgBackup}
                disabled={sendingTg}
                className="w-full"
              >
                <Send className="h-[15px] w-[15px] text-muted-foreground" />
                <span>{t.backupTelegramBtn}</span>
              </Button>
            )}
          </div>

          {pendingBackup && (
            <div className="mt-1 flex flex-col gap-4 rounded-xl bg-input p-4">
              <div className="flex items-center justify-between gap-2">
                <span className="text-sm font-semibold text-foreground">
                  {t.backupPreviewTitle}
                </span>
                <Button
                  variant="ghost"
                  size="icon-sm"
                  onClick={() => setPendingBackup(null)}
                  aria-label={t.cancel}
                >
                  <X className="h-4 w-4" />
                </Button>
              </div>

              {pendingBackup.sites.length > 0 && (
                <div className="flex flex-col gap-2">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[13px] text-muted-foreground tabular">
                      {t.backupSitesLabel} ({selectedDomains.length}/{pendingBackup.sites.length})
                    </span>
                    <button
                      type="button"
                      onClick={() =>
                        setSelectedDomains(
                          selectedDomains.length === pendingBackup.sites.length
                            ? []
                            : pendingBackup.sites.map((s) => s.domain.toLowerCase())
                        )
                      }
                      className="cursor-pointer text-[13px] font-medium text-muted-foreground transition-colors hover:text-foreground"
                    >
                      {selectedDomains.length === pendingBackup.sites.length
                        ? t.backupDeselectAll
                        : t.backupSelectAll}
                    </button>
                  </div>

                  <div className="flex max-h-44 flex-col gap-1.5 overflow-y-auto">
                    {pendingBackup.sites.map((s) => {
                      const key = s.domain.toLowerCase();
                      const checked = selectedDomains.includes(key);
                      const isExisting = existingDomainSet.has(key);
                      return (
                        <label
                          key={key}
                          className="flex cursor-pointer items-center justify-between gap-2.5 rounded-lg bg-background/60 px-3 py-2"
                        >
                          <span className="flex min-w-0 items-center gap-2.5">
                            <Checkbox
                              checked={checked}
                              onCheckedChange={() => toggleDomainSelection(s.domain)}
                            />
                            <PrivacyValue
                              value={s.domain}
                              blurred={privacyMode}
                              revealTitle={t.privacyRevealHint}
                              className="text-sm font-medium text-foreground"
                            />
                          </span>
                          <span
                            className={cn(
                              "shrink-0 rounded-md px-2 py-0.5 text-xs font-medium",
                              isExisting
                                ? "bg-secondary text-muted-foreground"
                                : "bg-primary/15 text-success"
                            )}
                          >
                            {isExisting ? t.backupBadgeUpdate : t.backupBadgeNew}
                          </span>
                        </label>
                      );
                    })}
                  </div>

                  <div className="flex rounded-lg bg-secondary p-1">
                    {(
                      [
                        ["merge", t.backupModeMerge],
                        ["replace", t.backupModeReplace],
                      ] as const
                    ).map(([mode, label]) => (
                      <button
                        key={mode}
                        type="button"
                        onClick={() => setImportMode(mode)}
                        className={cn(
                          "flex-1 cursor-pointer rounded-md px-3 py-[7px] text-sm font-medium transition-colors",
                          importMode === mode
                            ? "bg-background text-foreground shadow-xs"
                            : "text-muted-foreground hover:text-foreground"
                        )}
                      >
                        {label}
                      </button>
                    ))}
                  </div>
                </div>
              )}

              <div className="flex flex-col gap-2.5">
                {pendingBackup.settings && (
                  <label className="flex cursor-pointer items-center gap-2.5">
                    <Checkbox
                      checked={importSettings}
                      onCheckedChange={setImportSettings}
                    />
                    <span className="text-sm text-foreground">{t.backupIncludeSettings}</span>
                  </label>
                )}

                {Boolean(pendingBackup.custom_caddy?.trim()) && (
                  <label className="flex cursor-pointer items-center gap-2.5">
                    <Checkbox checked={importCustom} onCheckedChange={setImportCustom} />
                    <span className="font-mono-code text-sm text-foreground">
                      {t.backupIncludeCustom}
                    </span>
                  </label>
                )}

                {Boolean(pendingBackup.telegram) && (
                  <label className="flex cursor-pointer items-center gap-2.5">
                    <Checkbox
                      checked={importTelegram}
                      onCheckedChange={setImportTelegram}
                    />
                    <span className="text-sm text-foreground">{t.backupIncludeTelegram}</span>
                  </label>
                )}
              </div>

              <div className="flex items-center justify-end gap-2">
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={() => setPendingBackup(null)}
                >
                  {t.cancel}
                </Button>
                <Button
                  size="sm"
                  onClick={handleApplyImport}
                  disabled={importing || !hasAnythingSelected}
                >
                  {importing ? t.backupImporting : t.backupApplyBtn}
                </Button>
              </div>
            </div>
          )}
        </div>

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

        {!pendingBackup && (
          <div className="flex items-center justify-end gap-2.5 pt-2">
            <Button variant="ghost" onClick={onClose}>
              {t.cancel}
            </Button>
            <Button type="submit" disabled={saving}>
              {saving ? t.saving : t.save}
            </Button>
          </div>
        )}
      </form>
    </Sheet>
  );
}
