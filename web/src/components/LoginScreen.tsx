import { useState, type FormEvent } from "react";
import { api } from "@/lib/api";
import type { Dict, Lang } from "@/lib/i18n";
import { LogoMark } from "./LogoMark";
import { Button } from "./ui/button";
import { PasswordInput } from "./ui/password-input";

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
    <div className="flex min-h-dvh flex-col items-center justify-center bg-background px-5 py-10 text-foreground">
      <div className="flex w-full max-w-[380px] flex-col gap-8">
        <div className="flex items-center justify-between">
          <a
            href="/"
            className="group/brand flex items-center gap-[7px] rounded-md select-none outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            <LogoMark />
            <span className="text-[17px] leading-[22px] font-semibold tracking-[-0.02em] text-foreground">
              {t.brand}
            </span>
          </a>
          <button
            type="button"
            onClick={onToggleLang}
            className="cursor-pointer rounded-md px-2 py-1 text-[13px] font-medium text-muted-foreground transition-colors hover:bg-secondary hover:text-foreground"
          >
            {lang === "ru" ? "EN" : "RU"}
          </button>
        </div>

        <div className="flex flex-col gap-5">
          <div className="flex flex-col gap-1">
            <h1 className="text-[18px] leading-6 font-semibold tracking-[-0.02em] text-foreground">
              {t.loginTitle}
            </h1>
            <p className="text-sm leading-5 text-muted-foreground">{t.loginSubtitle}</p>
          </div>

          <form onSubmit={submit} className="flex flex-col gap-3.5">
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
            <PasswordInput
              name="password"
              autoComplete="current-password"
              required
              autoFocus
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder={t.passwordLabel}
              showLabel={t.showPassword}
              hideLabel={t.hidePassword}
            />

            {error && (
              <div className="rounded-xl bg-destructive/12 px-3.5 py-2.5 text-[13px] text-destructive">
                {error}
              </div>
            )}

            <Button type="submit" size="lg" disabled={loading} className="w-full">
              {loading ? t.loading : t.loginButton}
            </Button>
          </form>
        </div>
      </div>
    </div>
  );
}
