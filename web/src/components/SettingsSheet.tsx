import { useState, type FormEvent } from "react";
import { ArrowUpCircle, CheckCircle2, FileCode2, RefreshCw } from "lucide-react";
import { api, type Site, type SystemStatus } from "../lib/api";
import type { Dict } from "../lib/i18n";
import { maskCaddyfile, MASKED_IP } from "../lib/privacy";
import { Sheet } from "./Sheet";

interface SettingsSheetProps {
  system: SystemStatus;
  sites: Site[];
  privacyMode: boolean;
  t: Dict;
  onClose: () => void;
  onSaved: () => void;
  onOpenUpdate: () => void;
}

export function SettingsSheet({
  system,
  sites,
  privacyMode,
  t,
  onClose,
  onSaved,
  onOpenUpdate,
}: SettingsSheetProps) {
  const [vpsIp, setVpsIp] = useState(system.settings.vps_public_ip);
  const [panelDomain, setPanelDomain] = useState(system.settings.panel_domain);
  const [disableHttp3, setDisableHttp3] = useState(system.settings.global_disable_http3);
  const [intervalSecs, setIntervalSecs] = useState(system.settings.monitor_interval_secs);
  const [failureThreshold, setFailureThreshold] = useState(system.settings.failure_threshold);
  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");

  const [caddyfile, setCaddyfile] = useState<string | null>(null);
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

  return (
    <Sheet title={t.settingsTitle} onClose={onClose}>
      <form onSubmit={submit} className="space-y-4">
        <div>
          <label className="block text-[13px] font-medium text-[var(--text)]">
            {t.vpsIpLabel}
          </label>
          <div className="mt-1.5 flex gap-2">
            <input
              type="text"
              value={privacyMode && vpsIp ? MASKED_IP : vpsIp}
              readOnly={privacyMode && Boolean(vpsIp)}
              onChange={(e) => setVpsIp(e.target.value)}
              placeholder="203.0.113.10"
              className="min-w-0 flex-1 rounded-xl border border-[var(--border)] bg-[var(--bg)] px-3.5 py-2 font-mono-code text-[14px] text-[var(--text)] outline-none focus:border-[var(--accent)]"
            />
            <button
              type="button"
              onClick={detectIp}
              disabled={detecting}
              className="btn-transition shrink-0 rounded-xl border border-[var(--border)] px-3 py-2 text-[13px] font-medium text-[var(--text)] hover:bg-[var(--surface-subtle)]"
            >
              {detecting ? t.loading : t.detectIpBtn}
            </button>
          </div>
        </div>

        <div>
          <label className="block text-[13px] font-medium text-[var(--text)]">
            {t.panelDomainLabel}
          </label>
          <input
            type="text"
            value={privacyMode && panelDomain ? "panel.example" : panelDomain}
            readOnly={privacyMode && Boolean(panelDomain)}
            onChange={(e) => setPanelDomain(e.target.value)}
            placeholder={t.panelDomainPlaceholder}
            className="mt-1.5 w-full rounded-xl border border-[var(--border)] bg-[var(--bg)] px-3.5 py-2 font-mono-code text-[14px] text-[var(--text)] outline-none focus:border-[var(--accent)]"
          />
          <p className="mt-1 text-[13px] text-[var(--text-muted)]">{t.panelDomainHint}</p>
        </div>

        <label className="flex cursor-pointer items-start gap-3 rounded-xl border border-[var(--border)] bg-[var(--surface-subtle)] p-3">
          <input
            type="checkbox"
            checked={disableHttp3}
            onChange={(e) => setDisableHttp3(e.target.checked)}
            className="mt-0.5 h-4 w-4 accent-[var(--accent)]"
          />
          <div>
            <div className="text-[14px] font-medium text-[var(--text)]">
              {t.disableHttp3Global}
            </div>
            <div className="text-[13px] text-[var(--text-muted)]">{t.disableHttp3Hint}</div>
          </div>
        </label>

        <div className="grid grid-cols-2 gap-3">
          <div>
            <label className="block text-[13px] font-medium text-[var(--text)]">
              {t.monitorIntervalLabel}
            </label>
            <input
              type="number"
              min={15}
              max={3600}
              value={intervalSecs}
              onChange={(e) => setIntervalSecs(Number(e.target.value))}
              className="mt-1.5 w-full rounded-xl border border-[var(--border)] bg-[var(--bg)] px-3 py-2 tabular text-[14px] text-[var(--text)] outline-none focus:border-[var(--accent)]"
            />
          </div>
          <div>
            <label className="block text-[13px] font-medium text-[var(--text)]">
              {t.failureThresholdLabel}
            </label>
            <input
              type="number"
              min={1}
              max={10}
              value={failureThreshold}
              onChange={(e) => setFailureThreshold(Number(e.target.value))}
              className="mt-1.5 w-full rounded-xl border border-[var(--border)] bg-[var(--bg)] px-3 py-2 tabular text-[14px] text-[var(--text)] outline-none focus:border-[var(--accent)]"
            />
          </div>
        </div>

        <div className="space-y-2 border-t border-[var(--border)] pt-3">
          <div className="text-[13px] font-medium text-[var(--text)]">{t.changePasswordTitle}</div>
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
            <input
              type="password"
              value={currentPassword}
              onChange={(e) => setCurrentPassword(e.target.value)}
              placeholder={t.currentPasswordPlaceholder}
              className="w-full rounded-xl border border-[var(--border)] bg-[var(--bg)] px-3 py-2 text-[14px] text-[var(--text)] outline-none focus:border-[var(--accent)]"
            />
            <input
              type="password"
              value={newPassword}
              onChange={(e) => setNewPassword(e.target.value)}
              placeholder={t.newPasswordPlaceholder}
              className="w-full rounded-xl border border-[var(--border)] bg-[var(--bg)] px-3 py-2 text-[14px] text-[var(--text)] outline-none focus:border-[var(--accent)]"
            />
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 border-t border-[var(--border)] pt-3">
          <button
            type="button"
            onClick={togglePreview}
            className="btn-transition inline-flex items-center gap-1.5 rounded-xl border border-[var(--border)] px-3 py-1.5 text-[13px] font-medium text-[var(--text-muted)] hover:text-[var(--text)]"
          >
            <FileCode2 className="h-4 w-4" />
            <span>{t.caddyfilePreview}</span>
          </button>

          <button
            type="button"
            onClick={syncNow}
            disabled={syncing}
            className="btn-transition inline-flex items-center gap-1.5 rounded-xl border border-[var(--border)] px-3 py-1.5 text-[13px] font-medium text-[var(--text-muted)] hover:text-[var(--text)]"
          >
            <RefreshCw className={`h-4 w-4 ${syncing ? "animate-spin" : ""}`} />
            <span>{t.syncNow}</span>
          </button>

          <button
            type="button"
            onClick={() => {
              onClose();
              onOpenUpdate();
            }}
            className="btn-transition inline-flex items-center gap-1.5 rounded-xl border border-[var(--border)] px-3 py-1.5 text-[13px] font-medium text-[var(--text-muted)] hover:text-[var(--text)]"
          >
            <ArrowUpCircle className="h-4 w-4" />
            <span>
              {t.checkUpdatesBtn} (v{system.version})
            </span>
          </button>
        </div>

        {caddyfile !== null && (
          <pre className="max-h-56 overflow-auto rounded-xl border border-[var(--border)] bg-[var(--bg)] p-3 font-mono-code text-[12px] leading-relaxed text-[var(--text)]">
            <code>
              {privacyMode
                ? maskCaddyfile(
                    caddyfile,
                    sites,
                    system.settings.panel_domain,
                    system.settings.vps_public_ip
                  )
                : caddyfile}
            </code>
          </pre>
        )}

        {notice && (
          <div className="flex items-center gap-2 rounded-xl border border-[var(--ok)]/40 bg-[var(--ok)]/10 px-3.5 py-2 text-[13px] text-[var(--ok)]">
            <CheckCircle2 className="h-4 w-4 shrink-0" />
            <span>{notice}</span>
          </div>
        )}

        {error && (
          <div className="rounded-xl border border-[var(--danger)]/40 bg-[var(--danger)]/10 px-3.5 py-2 text-[13px] text-[var(--danger)]">
            {error}
          </div>
        )}

        <div className="flex justify-end gap-2 pt-1">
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
      </form>
    </Sheet>
  );
}
