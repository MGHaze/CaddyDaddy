import { useState, type FormEvent } from "react";
import { CheckCircle2, Loader2, Send, Unlink } from "lucide-react";
import { api, type PublicSettings } from "../lib/api";
import type { Dict } from "../lib/i18n";
import { maskChatId } from "../lib/privacy";
import { Sheet } from "./Sheet";

interface TelegramSheetProps {
  settings: PublicSettings;
  privacyMode: boolean;
  t: Dict;
  onClose: () => void;
  onChanged: () => void;
}

export function TelegramSheet({ settings, privacyMode, t, onClose, onChanged }: TelegramSheetProps) {
  const [token, setToken] = useState("");
  const [chatId, setChatId] = useState(settings.telegram_chat_id);
  const [enabled, setEnabled] = useState(settings.telegram_enabled);
  const [notifyUpdates, setNotifyUpdates] = useState(settings.telegram_notify_updates);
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
      onChanged();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setSaving(false);
    }
  };

  return (
    <Sheet title={t.tgTitle} subtitle={t.tgSubtitle} onClose={onClose}>
      <div className="space-y-4">
        <div className="flex items-center justify-between rounded-xl border border-[var(--border)] bg-[var(--surface-subtle)] px-3.5 py-2.5 text-[14px]">
          <span className="inline-flex items-center gap-2 font-medium text-[var(--text)]">
            <span
              className="h-2.5 w-2.5 rounded-full"
              style={{
                backgroundColor: settings.telegram_configured ? "var(--ok)" : "var(--text-muted)",
              }}
            />
            <span>{settings.telegram_configured ? t.tgConnected : t.tgNotConnected}</span>
          </span>
          {settings.telegram_chat_id && (
            <span className="font-mono-code text-[13px] text-[var(--text-muted)]">
              ID: {privacyMode ? maskChatId() : settings.telegram_chat_id}
            </span>
          )}
        </div>

        {!settings.telegram_configured && !manualMode ? (
          <form onSubmit={handlePair} className="space-y-4">
            <div>
              <h3 className="text-[14px] font-semibold text-[var(--text)]">{t.tgStepsTitle}</h3>
              <ol className="mt-2 list-decimal space-y-1.5 pl-5 text-[14px] text-[var(--text-muted)]">
                <li>{t.tgStep1}</li>
                <li>{t.tgStep2}</li>
                <li>{t.tgStep3}</li>
              </ol>
            </div>

            <div>
              <label className="block text-[13px] font-medium text-[var(--text)]">
                {t.tgTokenLabel}
              </label>
              <input
                type="password"
                required
                value={token}
                onChange={(e) => setToken(e.target.value)}
                placeholder={t.tgTokenPlaceholder}
                className="mt-1.5 w-full rounded-xl border border-[var(--border)] bg-[var(--bg)] px-3.5 py-2.5 font-mono-code text-[14px] text-[var(--text)] outline-none focus:border-[var(--accent)]"
              />
            </div>

            <button
              type="submit"
              disabled={pairing}
              className="btn-transition flex w-full items-center justify-center gap-2 rounded-xl bg-[var(--accent)] px-4 py-2.5 text-[15px] font-semibold text-[var(--accent-fg)] hover:bg-[var(--accent-hover)] disabled:opacity-70"
            >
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
            </button>

            <button
              type="button"
              onClick={() => setManualMode(true)}
              className="block w-full text-center text-[13px] text-[var(--text-muted)] hover:text-[var(--text)]"
            >
              {t.tgManualToggle}
            </button>
          </form>
        ) : (
          <form onSubmit={handleSave} className="space-y-4">
            <div>
              <label className="block text-[13px] font-medium text-[var(--text)]">
                {t.tgTokenLabel}
              </label>
              <input
                type="password"
                value={token}
                onChange={(e) => setToken(e.target.value)}
                placeholder={settings.telegram_configured ? "••••••••••" : t.tgTokenPlaceholder}
                className="mt-1.5 w-full rounded-xl border border-[var(--border)] bg-[var(--bg)] px-3.5 py-2.5 font-mono-code text-[14px] text-[var(--text)] outline-none focus:border-[var(--accent)]"
              />
            </div>

            <div>
              <label className="block text-[13px] font-medium text-[var(--text)]">
                {t.tgChatIdLabel}
              </label>
              <input
                type="text"
                value={privacyMode && chatId ? maskChatId() : chatId}
                readOnly={privacyMode && Boolean(chatId)}
                onChange={(e) => setChatId(e.target.value)}
                placeholder="123456789"
                className="mt-1.5 w-full rounded-xl border border-[var(--border)] bg-[var(--bg)] px-3.5 py-2.5 font-mono-code text-[14px] text-[var(--text)] outline-none focus:border-[var(--accent)]"
              />
            </div>

            <label className="flex cursor-pointer items-center gap-3">
              <input
                type="checkbox"
                checked={enabled}
                onChange={(e) => setEnabled(e.target.checked)}
                className="h-4 w-4 accent-[var(--accent)]"
              />
              <span className="text-[14px] font-medium text-[var(--text)]">
                {t.tgEnabledLabel}
              </span>
            </label>

            <label className="flex cursor-pointer items-center gap-3">
              <input
                type="checkbox"
                checked={notifyUpdates}
                onChange={(e) => setNotifyUpdates(e.target.checked)}
                className="h-4 w-4 accent-[var(--accent)]"
              />
              <span className="text-[14px] font-medium text-[var(--text)]">
                {t.tgNotifyUpdatesLabel}
              </span>
            </label>

            <div className="flex flex-wrap items-center justify-between gap-2 pt-2">
              <div className="flex items-center gap-2">
                {settings.telegram_configured && (
                  <>
                    <button
                      type="button"
                      onClick={handleTest}
                      disabled={testing}
                      className="btn-transition rounded-xl border border-[var(--border)] px-3 py-2 text-[13px] font-medium text-[var(--text)] hover:bg-[var(--surface-subtle)]"
                    >
                      {testing ? t.loading : t.tgTestBtn}
                    </button>
                    <button
                      type="button"
                      onClick={handleDisconnect}
                      disabled={saving}
                      title={t.tgDisconnect}
                      className="btn-transition inline-flex items-center gap-1 rounded-xl px-2.5 py-2 text-[13px] font-medium text-[var(--danger)] hover:bg-[var(--danger)]/10"
                    >
                      <Unlink className="h-4 w-4" />
                    </button>
                  </>
                )}
              </div>

              <button
                type="submit"
                disabled={saving}
                className="btn-transition rounded-xl bg-[var(--accent)] px-5 py-2 text-[14px] font-semibold text-[var(--accent-fg)] hover:bg-[var(--accent-hover)] disabled:opacity-60"
              >
                {saving ? t.saving : t.save}
              </button>
            </div>
          </form>
        )}

        {notice && (
          <div className="flex items-center gap-2 rounded-xl border border-[var(--ok)]/40 bg-[var(--ok)]/10 px-3.5 py-2.5 text-[13px] text-[var(--ok)]">
            <CheckCircle2 className="h-4 w-4 shrink-0" />
            <span>{notice}</span>
          </div>
        )}

        {error && (
          <div className="rounded-xl border border-[var(--danger)]/40 bg-[var(--danger)]/10 px-3.5 py-2.5 text-[13px] text-[var(--danger)]">
            {error}
          </div>
        )}
      </div>
    </Sheet>
  );
}
