import { useState, type FormEvent } from "react";
import { api } from "../lib/api";
import type { Dict, Lang } from "../lib/i18n";

interface SetupWizardProps {
  detectedIp: string | null;
  lang: Lang;
  t: Dict;
  onToggleLang: () => void;
  onComplete: () => void;
}

export function SetupWizard({
  detectedIp,
  lang,
  t,
  onToggleLang,
  onComplete,
}: SetupWizardProps) {
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [vpsIp, setVpsIp] = useState(detectedIp ?? "");
  const [panelDomain, setPanelDomain] = useState("");
  const [disableHttp3, setDisableHttp3] = useState(lang === "ru");
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    if (password.length < 6) {
      setError(t.passwordPlaceholder);
      return;
    }
    if (password !== confirm) {
      setError(t.passwordMismatch);
      return;
    }
    setLoading(true);
    try {
      await api.setup({
        password,
        vps_public_ip: vpsIp.trim(),
        panel_domain: panelDomain.trim(),
        global_disable_http3: disableHttp3,
      });
      onComplete();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="flex min-h-dvh flex-col items-center justify-center px-4 py-8">
      <div className="w-full max-w-md rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-6">
        <div className="flex items-center justify-between">
          <h1 className="text-[22px] font-bold tracking-tight text-[var(--text)]">
            {t.setupTitle}
          </h1>
          <button
            type="button"
            onClick={onToggleLang}
            className="btn-transition rounded-lg px-2 py-1 text-[13px] font-medium text-[var(--text-muted)] hover:bg-[var(--surface-subtle)]"
          >
            {lang === "ru" ? "EN" : "RU"}
          </button>
        </div>
        <p className="mt-1.5 text-[15px] text-[var(--text-muted)]">{t.setupSubtitle}</p>

        <form onSubmit={submit} className="mt-5 space-y-4">
          {/* Visually hidden username so Chrome/Safari/Bitwarden save password cleanly */}
          <input
            type="text"
            name="username"
            autoComplete="username"
            value="admin"
            readOnly
            tabIndex={-1}
            aria-hidden="true"
            className="sr-only"
          />
          <div>
            <label className="block text-[13px] font-medium text-[var(--text)]">
              {t.passwordLabel}
            </label>
            <input
              type="password"
              name="password"
              autoComplete="new-password"
              required
              autoFocus
              minLength={6}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder={t.passwordPlaceholder}
              className="mt-1.5 w-full rounded-xl border border-[var(--border)] bg-[var(--bg)] px-3.5 py-2.5 text-[15px] text-[var(--text)] outline-none focus:border-[var(--accent)]"
            />
          </div>

          <div>
            <label className="block text-[13px] font-medium text-[var(--text)]">
              {t.passwordConfirmLabel}
            </label>
            <input
              type="password"
              name="confirm-password"
              autoComplete="new-password"
              required
              minLength={6}
              value={confirm}
              onChange={(e) => setConfirm(e.target.value)}
              className="mt-1.5 w-full rounded-xl border border-[var(--border)] bg-[var(--bg)] px-3.5 py-2.5 text-[15px] text-[var(--text)] outline-none focus:border-[var(--accent)]"
            />
          </div>

          <div>
            <label className="block text-[13px] font-medium text-[var(--text)]">
              {t.vpsIpLabel}
            </label>
            <input
              type="text"
              value={vpsIp}
              onChange={(e) => setVpsIp(e.target.value)}
              placeholder="203.0.113.10"
              className="mt-1.5 w-full rounded-xl border border-[var(--border)] bg-[var(--bg)] px-3.5 py-2.5 font-mono-code text-[15px] text-[var(--text)] outline-none focus:border-[var(--accent)]"
            />
            <p className="mt-1 text-[13px] text-[var(--text-muted)]">{t.vpsIpHint}</p>
          </div>

          <div>
            <label className="block text-[13px] font-medium text-[var(--text)]">
              {t.panelDomainLabel}
            </label>
            <input
              type="text"
              value={panelDomain}
              onChange={(e) => setPanelDomain(e.target.value)}
              placeholder={t.panelDomainPlaceholder}
              className="mt-1.5 w-full rounded-xl border border-[var(--border)] bg-[var(--bg)] px-3.5 py-2.5 font-mono-code text-[15px] text-[var(--text)] outline-none focus:border-[var(--accent)]"
            />
            <p className="mt-1 text-[13px] text-[var(--text-muted)]">{t.panelDomainHint}</p>
          </div>

          <label className="flex cursor-pointer items-start gap-3 rounded-xl border border-[var(--border)] bg-[var(--surface-subtle)] p-3">
            <input
              type="checkbox"
              checked={disableHttp3}
              onChange={(e) => setDisableHttp3(e.target.checked)}
              className="mt-1 h-4 w-4 accent-[var(--accent)]"
            />
            <div>
              <div className="text-[14px] font-medium text-[var(--text)]">
                {t.disableHttp3Global}
              </div>
              <div className="text-[13px] text-[var(--text-muted)]">{t.disableHttp3Hint}</div>
            </div>
          </label>

          {error && (
            <div className="rounded-xl border border-[var(--danger)]/40 bg-[var(--danger)]/10 px-3.5 py-2.5 text-[13px] text-[var(--danger)]">
              {error}
            </div>
          )}

          <button
            type="submit"
            disabled={loading}
            className="btn-transition w-full rounded-xl bg-[var(--accent)] px-4 py-2.5 text-[15px] font-semibold text-[var(--accent-fg)] hover:bg-[var(--accent-hover)] disabled:opacity-60"
          >
            {loading ? t.saving : t.finishSetup}
          </button>
        </form>
      </div>
    </div>
  );
}
