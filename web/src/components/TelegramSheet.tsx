import { useState, type FormEvent } from "react";
import { CheckCircle2, Loader2, Send, Unlink } from "lucide-react";
import { api, type PublicSettings } from "@/lib/api";
import type { Dict } from "@/lib/i18n";
import { PrivacyInput, PrivacyValue } from "./PrivacyValue";
import { Sheet } from "./Sheet";
import { Badge } from "./ui/badge";
import { Button } from "./ui/button";
import { Checkbox } from "./ui/checkbox";
import { PasswordInput } from "./ui/password-input";

interface TelegramSheetProps {
  settings: PublicSettings;
  privacyMode: boolean;
  t: Dict;
  onClose: () => void;
  onChanged: () => void;
}

export function TelegramSheet({
  settings,
  privacyMode,
  t,
  onClose,
  onChanged,
}: TelegramSheetProps) {
  const [token, setToken] = useState("");
  const [chatId, setChatId] = useState(settings.telegram_chat_id);
  const [enabled, setEnabled] = useState(settings.telegram_enabled);
  const [notifyUpdates, setNotifyUpdates] = useState(settings.telegram_notify_updates);
  const [autoBackup, setAutoBackup] = useState(settings.telegram_auto_backup);
  const [manualMode, setManualMode] = useState(false);

  const [pairing, setPairing] = useState(false);
  const [testing, setTesting] = useState(false);
  const [saving, setSaving] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const handlePair = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    setNotice(null);
    setPairing(true);
    try {
      const paired = await api.pairTelegram(token.trim());
      setChatId(paired.chat_id);
      setEnabled(true);
      setToken("");
      setNotice(`@${paired.bot_username} -> Chat ID ${paired.chat_id}`);
      onChanged();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setPairing(false);
    }
  };

  const handleSave = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    setNotice(null);
    setSaving(true);
    try {
      await api.saveTelegram({
        bot_token: token.trim() || undefined,
        chat_id: chatId.trim() || undefined,
        enabled,
        notify_updates: notifyUpdates,
        auto_backup: autoBackup,
      });
      setToken("");
      onChanged();
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setSaving(false);
    }
  };

  const handleTest = async () => {
    setError(null);
    setNotice(null);
    setTesting(true);
    try {
      await api.testTelegram();
      setNotice(t.tgTestSent);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setTesting(false);
    }
  };

  const handleDisconnect = async () => {
    setError(null);
    setSaving(true);
    try {
      await api.disconnectTelegram();
      setChatId("");
      setEnabled(false);
      setManualMode(false);
      onChanged();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setSaving(false);
    }
  };

  const isConnected = settings.telegram_configured;
  const blurChatId = privacyMode && Boolean(chatId);

  return (
    <Sheet title={t.tgTitle} subtitle={t.tgSubtitle} onClose={onClose}>
      <div className="flex flex-col gap-6">
        {!isConnected && !manualMode ? (
          <form onSubmit={handlePair} className="flex flex-col gap-6">
            <div className="flex flex-col gap-2.5">
              <h3 className="text-sm leading-5 font-semibold text-foreground">
                {t.tgStepsTitle}
              </h3>
              <ol className="flex flex-col gap-1 text-sm leading-[21px] text-muted-foreground">
                <li className="flex items-start gap-2">
                  <span className="w-4 shrink-0 text-muted-foreground/65 tabular">1.</span>
                  <span>{t.tgStep1}</span>
                </li>
                <li className="flex items-start gap-2">
                  <span className="w-4 shrink-0 text-muted-foreground/65 tabular">2.</span>
                  <span>{t.tgStep2}</span>
                </li>
                <li className="flex items-start gap-2">
                  <span className="w-4 shrink-0 text-muted-foreground/65 tabular">3.</span>
                  <span>{t.tgStep3}</span>
                </li>
              </ol>
            </div>

            <div className="flex flex-col gap-3.5">
              <div className="flex flex-col gap-1.5">
                <label className="text-sm font-medium text-foreground">{t.tgTokenLabel}</label>
                <PasswordInput
                  required
                  value={token}
                  onChange={(e) => setToken(e.target.value)}
                  placeholder={t.tgTokenPlaceholder}
                  showLabel={t.showPassword}
                  hideLabel={t.hidePassword}
                  className="font-mono-code"
                />
              </div>

              <Button type="submit" size="lg" disabled={pairing} className="w-full">
                {pairing ? (
                  <>
                    <Loader2 className="h-4 w-4 animate-spin" />
                    <span>{t.tgPairing}</span>
                  </>
                ) : (
                  <>
                    <Send className="h-4 w-4" />
                    <span>{t.tgPairBtn}</span>
                  </>
                )}
              </Button>

              <button
                type="button"
                onClick={() => setManualMode(true)}
                className="cursor-pointer pt-0.5 text-center text-sm text-muted-foreground transition-colors hover:text-foreground"
              >
                {t.tgManualToggle}
              </button>
            </div>
          </form>
        ) : (
          <form onSubmit={handleSave} className="flex flex-col gap-6">
            {isConnected && (
              <div className="flex items-center justify-between gap-3 rounded-xl bg-input py-2.5 pr-2.5 pl-3.5">
                <div className="flex min-w-0 items-center gap-2.5">
                  <Badge variant="success" dot>
                    {t.tgConnected}
                  </Badge>
                  {settings.telegram_chat_id && (
                    <PrivacyValue
                      prefix="ID: "
                      value={settings.telegram_chat_id}
                      blurred={privacyMode}
                      revealable
                      revealTitle={t.privacyRevealHint}
                      className="text-[13px] text-muted-foreground"
                    />
                  )}
                </div>
                <Button
                  variant="outline"
                  size="sm"
                  onClick={handleTest}
                  disabled={testing}
                >
                  {testing ? t.loading : t.tgTestBtn}
                </Button>
              </div>
            )}

            <div className="flex flex-col gap-3">
              <label className="flex cursor-pointer items-center gap-3">
                <Checkbox checked={enabled} onCheckedChange={setEnabled} />
                <span className="text-sm font-medium text-foreground">{t.tgEnabledLabel}</span>
              </label>

              <label className="flex cursor-pointer items-center gap-3">
                <Checkbox checked={notifyUpdates} onCheckedChange={setNotifyUpdates} />
                <span className="text-sm font-medium text-foreground">
                  {t.tgNotifyUpdatesLabel}
                </span>
              </label>

              <label className="flex cursor-pointer items-center gap-3">
                <Checkbox checked={autoBackup} onCheckedChange={setAutoBackup} />
                <span className="text-sm font-medium text-foreground">
                  {t.tgAutoBackupLabel}
                </span>
              </label>
            </div>

            <div className="flex flex-col gap-4">
              <div className="flex flex-col gap-1.5">
                <label className="text-sm font-medium text-foreground">{t.tgTokenLabel}</label>
                <PasswordInput
                  value={token}
                  onChange={(e) => setToken(e.target.value)}
                  placeholder={isConnected ? "••••••••••" : t.tgTokenPlaceholder}
                  showLabel={t.showPassword}
                  hideLabel={t.hidePassword}
                  className="font-mono-code"
                />
              </div>

              <div className="flex flex-col gap-1.5">
                <label className="text-sm font-medium text-foreground">{t.tgChatIdLabel}</label>
                <PrivacyInput
                  type="text"
                  value={chatId}
                  blurred={blurChatId}
                  revealTitle={t.privacyRevealHint}
                  hideTitle={t.hidePassword}
                  onChange={(e) => setChatId(e.target.value)}
                  placeholder="123456789"
                  className="font-mono-code"
                />
              </div>
            </div>

            <div className="flex items-center justify-between gap-3 pt-2">
              {isConnected ? (
                <Button
                  variant="destructive-ghost"
                  size="sm"
                  onClick={handleDisconnect}
                  disabled={saving}
                >
                  <Unlink className="h-[15px] w-[15px]" />
                  <span>{t.tgDisconnect}</span>
                </Button>
              ) : (
                <Button variant="ghost" size="sm" onClick={() => setManualMode(false)}>
                  {t.cancel}
                </Button>
              )}

              <Button type="submit" disabled={saving}>
                {saving ? t.saving : t.save}
              </Button>
            </div>
          </form>
        )}

        {notice && (
          <div className="flex items-center gap-2 rounded-xl bg-primary/12 px-3.5 py-2.5 text-[13px] text-success">
            <CheckCircle2 className="h-4 w-4 shrink-0" />
            <PrivacyValue
              value={notice}
              blurred={privacyMode && notice !== t.tgTestSent}
              revealTitle={t.privacyRevealHint}
              className="font-sans"
              valueClassName="whitespace-normal break-words"
            />
          </div>
        )}

        {error && (
          <div className="rounded-xl bg-destructive/12 px-3.5 py-2.5 text-[13px] text-destructive">
            {error}
          </div>
        )}
      </div>
    </Sheet>
  );
}
