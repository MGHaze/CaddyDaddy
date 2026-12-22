import { useState, type FormEvent } from "react";
import { api } from "../lib/api";
import type { Dict, Lang } from "../lib/i18n";

interface LoginScreenProps {
  lang: Lang;
  t: Dict;
  onToggleLang: () => void;
  onSuccess: () => void;
}

export function LoginScreen({ lang, t, onToggleLang, onSuccess }: LoginScreenProps) {
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    setLoading(true);
    try {
      await api.login(password);
      onSuccess();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="flex min-h-dvh flex-col items-center justify-center px-4 py-8">
      <div className="w-full max-w-sm rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-6">
        <div className="flex items-center justify-between">
          <h1 className="text-[22px] font-bold tracking-tight text-[var(--text)]">
            {t.loginTitle}
          </h1>
          <button
            type="button"
            onClick={onToggleLang}
            className="btn-transition rounded-lg px-2 py-1 text-[13px] font-medium text-[var(--text-muted)] hover:bg-[var(--surface-subtle)]"
          >
            {lang === "ru" ? "EN" : "RU"}
          </button>
        </div>
        <p className="mt-1.5 text-[15px] text-[var(--text-muted)]">{t.loginSubtitle}</p>

        <form onSubmit={submit} className="mt-5 space-y-4">
          {/* Visually hidden username so Chrome/Safari/Bitwarden autofill works without visible login field */}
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
          <input
            type="password"
            name="password"
            autoComplete="current-password"
            required
            autoFocus
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            placeholder={t.passwordLabel}
            className="w-full rounded-xl border border-[var(--border)] bg-[var(--bg)] px-3.5 py-2.5 text-[15px] text-[var(--text)] outline-none focus:border-[var(--accent)]"
          />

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
            {loading ? t.loading : t.loginButton}
          </button>
        </form>
      </div>
    </div>
  );
}
