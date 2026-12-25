import { useState, type FormEvent } from "react";
import { api } from "@/lib/api";
import type { Dict, Lang } from "@/lib/i18n";
import { LogoMark } from "./LogoMark";
import { Button } from "./ui/button";
import { Checkbox } from "./ui/checkbox";
import { Input } from "./ui/input";
import { PasswordInput } from "./ui/password-input";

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
    <div className="flex min-h-dvh flex-col items-center justify-center bg-background px-5 py-10 text-foreground">
      <div className="flex w-full max-w-[440px] flex-col gap-8">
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
              {t.setupTitle}
            </h1>
            <p className="text-sm leading-5 text-muted-foreground">{t.setupSubtitle}</p>
          </div>

          <form onSubmit={submit} className="flex flex-col gap-4">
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

            <div className="flex flex-col gap-1.5">
              <label className="text-sm font-medium text-foreground">{t.passwordLabel}</label>
              <PasswordInput
                name="password"
                autoComplete="new-password"
                required
                autoFocus
                minLength={6}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder={t.passwordPlaceholder}
                showLabel={t.showPassword}
                hideLabel={t.hidePassword}
              />
            </div>

            <div className="flex flex-col gap-1.5">
              <label className="text-sm font-medium text-foreground">
                {t.passwordConfirmLabel}
              </label>
              <PasswordInput
                name="confirm-password"
                autoComplete="new-password"
                required
                minLength={6}
                value={confirm}
                onChange={(e) => setConfirm(e.target.value)}
                placeholder="••••••••"
                showLabel={t.showPassword}
                hideLabel={t.hidePassword}
              />
            </div>

            <div className="flex flex-col gap-1.5">
              <label className="text-sm font-medium text-foreground">{t.vpsIpLabel}</label>
              <Input
                type="text"
                value={vpsIp}
                onChange={(e) => setVpsIp(e.target.value)}
                placeholder="203.0.113.10"
                className="font-mono-code"
              />
              <p className="text-[13px] text-muted-foreground">{t.vpsIpHint}</p>
            </div>

            <div className="flex flex-col gap-1.5">
              <label className="text-sm font-medium text-foreground">
                {t.setupDomainLabel}
              </label>
              <Input
                type="text"
                value={panelDomain}
                onChange={(e) => setPanelDomain(e.target.value)}
                placeholder={t.panelDomainPlaceholder}
                className="font-mono-code"
              />
              <p className="text-[13px] text-muted-foreground">{t.setupDomainHint}</p>
            </div>

            <label className="flex cursor-pointer items-start gap-3 rounded-xl border border-border bg-input p-3.5">
              <Checkbox
                checked={disableHttp3}
                onCheckedChange={setDisableHttp3}
                className="mt-0.5"
              />
              <div className="flex flex-col gap-0.5">
                <span className="text-sm font-medium text-foreground">
                  {t.disableHttp3Global}
                </span>
                <span className="text-[13px] leading-[19px] text-muted-foreground">
                  {t.disableHttp3Hint}
                </span>
              </div>
            </label>

            {error && (
              <div className="rounded-xl bg-destructive/12 px-3.5 py-2.5 text-[13px] text-destructive">
                {error}
              </div>
            )}

            <Button type="submit" size="lg" disabled={loading} className="w-full">
              {loading ? t.saving : t.finishSetup}
            </Button>
          </form>
        </div>
      </div>
    </div>
  );
}
