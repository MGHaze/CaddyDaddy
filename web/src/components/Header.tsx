import { useState } from "react";
import {
  ArrowUpCircle,
  Check,
  Copy,
  EyeOff,
  Globe,
  LogOut,
  Moon,
  MoreHorizontal,
  Send,
  Server,
  Settings,
  Sun,
} from "lucide-react";
import type { SystemStatus, UpdateInfo } from "@/lib/api";
import { copyText } from "@/lib/clipboard";
import type { Dict, Lang } from "@/lib/i18n";
import { cn } from "@/lib/utils";
import { LogoMark } from "./LogoMark";
import { PrivacyValue } from "./PrivacyValue";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "./ui/dropdown-menu";
import { Switch } from "./ui/switch";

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
  const telegramActive = Boolean(
    system?.settings.telegram_configured && system.settings.telegram_enabled
  );
  const hasUpdate = Boolean(updateInfo?.update_available && updateInfo.latest_version);

  return (
    <header className="sticky top-0 z-30 bg-background/95 backdrop-blur">
      <div className="mx-auto flex max-w-3xl items-center justify-between gap-3 px-4 pt-3 pb-2.5 sm:px-5 sm:py-4">
        <div className="flex min-w-0 items-center gap-5">
          <a
            href="/"
            className="group/brand flex shrink-0 items-center gap-[7px] rounded-md select-none outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            <LogoMark />
            <span className="text-[16px] leading-5 font-semibold tracking-[-0.02em] whitespace-nowrap text-foreground sm:text-[17px] sm:leading-[22px]">
              {t.brand}
            </span>
          </a>

          {ip ? (
            <div
              title={system?.caddy.error ?? caddyLabel}
              className="hidden h-8 shrink-0 items-center gap-2 rounded-lg bg-input pr-1 pl-[11px] text-[13px] text-muted-foreground sm:inline-flex"
            >
              <span
                className={cn(
                  "h-[7px] w-[7px] shrink-0 rounded-full",
                  caddyOk ? "bg-success" : "bg-destructive"
                )}
              />
              <PrivacyValue
                value={ip}
                blurred={privacyMode}
                revealTitle={t.privacyRevealHint}
                className="text-[13px] leading-[14px] pt-[1.5px]"
              />
              <button
                type="button"
                onClick={copyIp}
                title={t.copy}
                aria-label={t.copy}
                className="inline-flex h-6 w-6 shrink-0 cursor-pointer items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-secondary hover:text-foreground"
              >
                {copiedIp ? (
                  <Check className="h-[13px] w-[13px] shrink-0 text-success" />
                ) : (
                  <Copy className="h-[13px] w-[13px] shrink-0" />
                )}
              </button>
            </div>
          ) : (
            <span
              title={system?.caddy.error ?? caddyLabel}
              className="hidden h-8 shrink-0 items-center gap-2 rounded-lg bg-input px-2.5 text-[13px] text-muted-foreground sm:inline-flex"
            >
              <span
                className={cn(
                  "h-[7px] w-[7px] shrink-0 rounded-full",
                  caddyOk ? "bg-success" : "bg-destructive"
                )}
              />
              <span>{caddyLabel}</span>
            </span>
          )}
        </div>

        <nav className="flex shrink-0 items-center gap-1">
          <button
            type="button"
            onClick={onOpenOrigin}
            title={t.originTitle}
            className="inline-flex h-8 w-8 shrink-0 cursor-pointer items-center justify-center gap-1.5 rounded-md text-sm font-medium whitespace-nowrap text-muted-foreground transition-colors hover:bg-secondary hover:text-foreground sm:h-[34px] sm:w-auto sm:px-2.5"
          >
            <Server className="h-4 w-4 sm:hidden" />
            <span className="hidden sm:inline">{t.originHelper}</span>
          </button>

          <button
            type="button"
            onClick={onOpenTelegram}
            title={t.telegram}
            className="relative inline-flex h-8 w-8 shrink-0 cursor-pointer items-center justify-center gap-[7px] rounded-md text-sm font-medium whitespace-nowrap text-muted-foreground transition-colors hover:bg-secondary hover:text-foreground sm:h-[34px] sm:w-auto sm:px-2.5"
          >
            {telegramActive && (
              <span className="absolute top-[5px] right-[5px] h-1.5 w-1.5 shrink-0 rounded-full bg-success sm:static" />
            )}
            <Send className="h-4 w-4 sm:hidden" />
            <span className="hidden sm:inline">{t.telegram}</span>
          </button>

          <button
            type="button"
            onClick={onOpenSettings}
            title={t.settings}
            className="inline-flex h-8 w-8 shrink-0 cursor-pointer items-center justify-center rounded-md text-sm font-medium whitespace-nowrap text-muted-foreground transition-colors hover:bg-secondary hover:text-foreground sm:h-[34px] sm:w-auto sm:px-2.5"
          >
            <Settings className="h-4 w-4 sm:hidden" />
            <span className="hidden sm:inline">{t.settings}</span>
          </button>

          <DropdownMenu>
            <DropdownMenuTrigger
              aria-label={t.moreMenuLabel}
              className={cn(
                "relative inline-flex h-8 w-8 shrink-0 cursor-pointer items-center justify-center rounded-md transition-colors outline-none hover:bg-secondary hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring sm:h-[34px] sm:w-[34px]",
                privacyMode ? "bg-secondary text-foreground" : "text-muted-foreground"
              )}
            >
              <MoreHorizontal className="h-4 w-4" />
              {(hasUpdate || privacyMode) && (
                <span className="absolute top-1.5 right-1.5 h-1.5 w-1.5 rounded-full bg-primary" />
              )}
            </DropdownMenuTrigger>

            <DropdownMenuContent align="end">
              <DropdownMenuItem
                closeOnClick={false}
                onClick={onTogglePrivacy}
              >
                <span className="flex items-center gap-2.5">
                  <EyeOff
                    className={cn(
                      "h-4 w-4",
                      privacyMode ? "text-primary" : "text-muted-foreground"
                    )}
                  />
                  <span>{t.privacyLabel}</span>
                </span>
                <span onClick={(e) => e.stopPropagation()} className="flex items-center">
                  <Switch
                    checked={privacyMode}
                    onCheckedChange={onTogglePrivacy}
                    aria-label={t.privacyLabel}
                  />
                </span>
              </DropdownMenuItem>

              <DropdownMenuItem onClick={onToggleTheme}>
                <span className="flex items-center gap-2.5">
                  {dark ? (
                    <Sun className="h-4 w-4 text-muted-foreground" />
                  ) : (
                    <Moon className="h-4 w-4 text-muted-foreground" />
                  )}
                  <span>{dark ? t.lightThemeLabel : t.darkThemeLabel}</span>
                </span>
              </DropdownMenuItem>

              <DropdownMenuItem onClick={onToggleLang}>
                <span className="flex items-center gap-2.5">
                  <Globe className="h-4 w-4 text-muted-foreground" />
                  <span>{t.languageLabel}</span>
                </span>
                <span className="font-mono-code text-xs text-muted-foreground">
                  <span className={lang === "ru" ? "text-foreground" : ""}>RU</span>
                  {" / "}
                  <span className={lang === "en" ? "text-foreground" : ""}>EN</span>
                </span>
              </DropdownMenuItem>

              {hasUpdate && updateInfo?.latest_version && (
                <>
                  <DropdownMenuSeparator />
                  <DropdownMenuItem variant="accent" onClick={onOpenUpdate}>
                    <span className="flex items-center gap-2.5">
                      <ArrowUpCircle className="h-4 w-4" />
                      <span>
                        {t.updateBadge} v{updateInfo.latest_version}
                      </span>
                    </span>
                  </DropdownMenuItem>
                </>
              )}

              <DropdownMenuSeparator />
              <DropdownMenuItem variant="destructive" onClick={onLogout}>
                <span className="flex items-center gap-2.5">
                  <LogOut className="h-4 w-4" />
                  <span>{t.logout}</span>
                </span>
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        </nav>
      </div>

      {/* Mobile compact Caddy status & IP strip (borderless) */}
      <div className="flex items-center justify-between px-4 pt-0.5 pb-2.5 text-[13px] text-muted-foreground sm:hidden">
        <span className="inline-flex items-center gap-1.5">
          <span
            className={cn(
              "h-[7px] w-[7px] shrink-0 rounded-full",
              caddyOk ? "bg-success" : "bg-destructive"
            )}
          />
          <span>{caddyLabel}</span>
        </span>
        {ip && (
          <div className="inline-flex items-center gap-1.5 text-muted-foreground">
            <PrivacyValue
              value={ip}
              blurred={privacyMode}
              revealTitle={t.privacyRevealHint}
              className="text-[13px] leading-[14px] pt-[1.5px]"
            />
            <button
              type="button"
              onClick={copyIp}
              title={t.copy}
              aria-label={t.copy}
              className="inline-flex h-6 w-6 cursor-pointer items-center justify-center rounded-md text-muted-foreground hover:bg-secondary hover:text-foreground"
            >
              {copiedIp ? (
                <Check className="h-[13px] w-[13px] text-success" />
              ) : (
                <Copy className="h-[13px] w-[13px]" />
              )}
            </button>
          </div>
        )}
      </div>
    </header>
  );
}
