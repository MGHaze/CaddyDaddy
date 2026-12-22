import { useState } from "react";
import {
  ArrowUpCircle,
  Check,
  Copy,
  Eye,
  EyeOff,
  LogOut,
  Moon,
  Send,
  Server,
  Settings,
  Sun,
} from "lucide-react";
import type { SystemStatus, UpdateInfo } from "../lib/api";
import { copyText } from "../lib/clipboard";
import type { Dict, Lang } from "../lib/i18n";
import { MASKED_IP } from "../lib/privacy";

interface HeaderProps {
  system: SystemStatus | null;
  updateInfo: UpdateInfo | null;
  lang: Lang;
  dark: boolean;
  privacyMode: boolean;
  t: Dict;
  onToggleLang: () => void;
  onToggleTheme: () => void;
  onTogglePrivacy: () => void;
  onOpenOrigin: () => void;
  onOpenTelegram: () => void;
  onOpenSettings: () => void;
  onOpenUpdate: () => void;
  onLogout: () => void;
}

export function Header({
  system,
  updateInfo,
  lang,
  dark,
  privacyMode,
  t,
  onToggleLang,
  onToggleTheme,
  onTogglePrivacy,
  onOpenOrigin,
  onOpenTelegram,
  onOpenSettings,
  onOpenUpdate,
  onLogout,
}: HeaderProps) {
  const [copiedIp, setCopiedIp] = useState(false);

  const ip = system?.settings.vps_public_ip || "";
  const displayIp = privacyMode ? MASKED_IP : ip;
  const copyIp = async () => {
    if (!ip) return;
    if (await copyText(ip)) {
      setCopiedIp(true);
      setTimeout(() => setCopiedIp(false), 1600);
    }
  };

  const caddyOk = system?.caddy.running ?? false;
  const caddyLabel = system?.caddy.mock_mode
    ? t.caddyMock
    : caddyOk
      ? t.caddyRunning
      : t.caddyDown;

  return (
    <header className="sticky top-0 z-30 border-b border-[var(--border)] bg-[var(--surface)]/95 backdrop-blur">
      <div className="mx-auto flex max-w-3xl items-center justify-between gap-2 px-4 py-3">
        <div className="flex min-w-0 items-center gap-3">
          <div className="flex items-center gap-2">
            <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-[var(--accent)] text-[var(--accent-fg)]">
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round">
                <path d="M12 2 4 6v6c0 5.25 3.4 9.74 8 11 4.6-1.26 8-5.75 8-11V6l-8-4Z" />
                <path d="m9 12 2 2 4-4" />
              </svg>
            </span>
            <span className="text-[17px] font-bold tracking-tight text-[var(--text)]">
              {t.brand}
            </span>
          </div>

          {ip && (
            <button
              type="button"
              onClick={copyIp}
              title={t.copy}
              className="btn-transition hidden items-center gap-1.5 rounded-md border border-[var(--border)] bg-[var(--surface-subtle)] px-2 py-0.5 text-[13px] font-mono-code text-[var(--text-muted)] hover:text-[var(--text)] sm:inline-flex"
            >
              <span>{displayIp}</span>
              {copiedIp ? (
                <Check className="h-3.5 w-3.5 text-[var(--ok)]" />
              ) : (
                <Copy className="h-3.5 w-3.5" />
              )}
            </button>
          )}

          <span
            title={system?.caddy.error ?? caddyLabel}
            className="hidden items-center gap-1.5 text-[13px] text-[var(--text-muted)] md:inline-flex"
          >
            <span
              className="h-2 w-2 rounded-full"
              style={{ backgroundColor: caddyOk ? "var(--ok)" : "var(--danger)" }}
            />
            <span>{caddyLabel}</span>
          </span>
        </div>

        <div className="flex items-center gap-1">
          {updateInfo?.update_available && (
            <button
              type="button"
              onClick={onOpenUpdate}
              className="btn-transition inline-flex items-center gap-1.5 rounded-lg bg-[var(--accent)] px-2.5 py-1.5 text-[13px] font-medium text-[var(--accent-fg)] hover:bg-[var(--accent-hover)]"
            >
              <ArrowUpCircle className="h-4 w-4" />
              <span className="hidden sm:inline">v{updateInfo.latest_version}</span>
            </button>
          )}

          <button
            type="button"
            onClick={onTogglePrivacy}
            title={privacyMode ? t.privacyOn : t.privacyOff}
            aria-pressed={privacyMode}
            className="btn-transition rounded-lg p-1.5"
            style={
              privacyMode
                ? { backgroundColor: "var(--surface-subtle)", color: "var(--accent)" }
                : { color: "var(--text-muted)" }
            }
          >
            {privacyMode ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
          </button>

          <button
            type="button"
            onClick={onOpenOrigin}
            title={t.originTitle}
            className="btn-transition inline-flex items-center gap-1.5 rounded-lg px-2 py-1.5 text-[13px] font-medium text-[var(--text-muted)] hover:bg-[var(--surface-subtle)] hover:text-[var(--text)]"
          >
            <Server className="h-4 w-4" />
            <span className="hidden sm:inline">{t.originHelper}</span>
          </button>

          <button
            type="button"
            onClick={onOpenTelegram}
            title={t.telegram}
            className="btn-transition relative inline-flex items-center gap-1.5 rounded-lg px-2 py-1.5 text-[13px] font-medium text-[var(--text-muted)] hover:bg-[var(--surface-subtle)] hover:text-[var(--text)]"
          >
            <Send className="h-4 w-4" />
            {system?.settings.telegram_configured && system.settings.telegram_enabled && (
              <span
                className="absolute right-1.5 top-1.5 h-2 w-2 rounded-full"
                style={{ backgroundColor: "var(--ok)" }}
              />
            )}
          </button>

          <button
            type="button"
            onClick={onOpenSettings}
            title={t.settings}
            className="btn-transition rounded-lg p-1.5 text-[var(--text-muted)] hover:bg-[var(--surface-subtle)] hover:text-[var(--text)]"
          >
            <Settings className="h-4 w-4" />
          </button>

          <button
            type="button"
            onClick={onToggleLang}
            className="btn-transition rounded-lg px-2 py-1 text-[13px] font-medium text-[var(--text-muted)] hover:bg-[var(--surface-subtle)] hover:text-[var(--text)]"
          >
            {lang === "ru" ? "EN" : "RU"}
          </button>

          <button
            type="button"
            onClick={onToggleTheme}
            aria-label="Toggle theme"
            className="btn-transition rounded-lg p-1.5 text-[var(--text-muted)] hover:bg-[var(--surface-subtle)] hover:text-[var(--text)]"
          >
            {dark ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
          </button>

          <button
            type="button"
            onClick={onLogout}
            title={t.logout}
            className="btn-transition rounded-lg p-1.5 text-[var(--text-muted)] hover:bg-[var(--surface-subtle)] hover:text-[var(--danger)]"
          >
            <LogOut className="h-4 w-4" />
          </button>
        </div>
      </div>

      {/* Mobile compact IP & Caddy status strip */}
      <div className="flex items-center justify-between border-t border-[var(--border)] px-4 py-1.5 text-[13px] text-[var(--text-muted)] sm:hidden">
        <span className="inline-flex items-center gap-1.5">
          <span
            className="h-2 w-2 rounded-full"
            style={{ backgroundColor: caddyOk ? "var(--ok)" : "var(--danger)" }}
          />
          <span>{caddyLabel}</span>
        </span>
        {ip && (
          <button
            type="button"
            onClick={copyIp}
            className="inline-flex items-center gap-1 font-mono-code text-[var(--text-muted)]"
          >
            <span>{displayIp}</span>
            {copiedIp ? (
              <Check className="h-3.5 w-3.5 text-[var(--ok)]" />
            ) : (
              <Copy className="h-3.5 w-3.5" />
            )}
          </button>
        )}
      </div>
    </header>
  );
}
