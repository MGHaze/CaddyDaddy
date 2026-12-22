import { useEffect, useState } from "react";
import { ArrowUpCircle, CheckCircle2, ExternalLink, Loader2, RefreshCw } from "lucide-react";
import { api, type UpdateInfo } from "../lib/api";
import type { Dict } from "../lib/i18n";
import { Sheet } from "./Sheet";

interface UpdateModalProps {
  initialInfo: UpdateInfo | null;
  t: Dict;
  onClose: () => void;
  onUpdatedInfo: (info: UpdateInfo) => void;
}

export function UpdateModal({
  initialInfo,
  t,
  onClose,
  onUpdatedInfo,
}: UpdateModalProps) {
  const [info, setInfo] = useState<UpdateInfo | null>(initialInfo);
  const [checking, setChecking] = useState(!initialInfo);
  const [applying, setApplying] = useState(false);
  const [restarting, setRestarting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const check = async (force: boolean) => {
    setChecking(true);
    setError(null);
    try {
      const res = await api.checkUpdate(force);
      setInfo(res);
      onUpdatedInfo(res);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setChecking(false);
    }
  };

  useEffect(() => {
    if (!initialInfo) {
      check(true);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const apply = async () => {
    setApplying(true);
    setError(null);
    try {
      await api.applyUpdate();
      setRestarting(true);
      // Poll until restarted panel comes back
      const poll = setInterval(async () => {
        try {
          const res = await fetch("/api/health");
          if (res.ok) {
            clearInterval(poll);
            window.location.reload();
          }
        } catch {
          // still restarting
        }
      }, 1500);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
      setApplying(false);
    }
  };

  return (
    <Sheet title={t.updateTitle} onClose={onClose}>
      <div className="space-y-4">
        {checking ? (
          <div className="flex items-center justify-center gap-2 py-8 text-[14px] text-[var(--text-muted)]">
            <Loader2 className="h-4 w-4 animate-spin" />
            <span>{t.loading}</span>
          </div>
        ) : restarting ? (
          <div className="flex flex-col items-center gap-3 py-8 text-center">
            <Loader2 className="h-6 w-6 animate-spin text-[var(--accent)]" />
            <p className="text-[14px] text-[var(--text)]">{t.restartingMsg}</p>
          </div>
        ) : info ? (
          <>
            <div className="flex items-center justify-between rounded-xl border border-[var(--border)] bg-[var(--surface-subtle)] px-4 py-3 text-[14px]">
              <div>
                <div className="text-[13px] text-[var(--text-muted)]">{t.currentVersion}</div>
                <div className="font-mono-code font-semibold text-[var(--text)]">
                  v{info.current_version}
                </div>
              </div>
              {info.update_available && info.latest_version && (
                <div className="text-right">
                  <div className="text-[13px] text-[var(--text-muted)]">{t.latestVersion}</div>
                  <div className="font-mono-code font-semibold text-[var(--accent)]">
                    v{info.latest_version}
                  </div>
                </div>
              )}
            </div>

            {!info.configured ? (
              <p className="text-[14px] text-[var(--text-muted)]">{t.updateNotConfigured}</p>
            ) : info.error ? (
              <div className="rounded-xl border border-[var(--danger)]/40 bg-[var(--danger)]/10 px-3.5 py-2.5 text-[13px] text-[var(--danger)]">
                {info.error}
              </div>
            ) : !info.update_available ? (
              <div className="flex items-center gap-2 text-[14px] text-[var(--ok)]">
                <CheckCircle2 className="h-4 w-4 shrink-0" />
                <span>{t.upToDate}</span>
              </div>
            ) : (
              <>
                {info.changelog && (
                  <div>
                    <div className="mb-1.5 text-[13px] font-medium text-[var(--text)]">
                      {t.changelogTitle}
                    </div>
                    <pre className="max-h-64 overflow-auto whitespace-pre-wrap rounded-xl border border-[var(--border)] bg-[var(--bg)] p-3.5 text-[13px] leading-relaxed text-[var(--text)]">
                      {info.changelog}
                    </pre>
                  </div>
                )}

                <button
                  type="button"
                  onClick={apply}
                  disabled={applying || !info.download_url}
                  className="btn-transition flex w-full items-center justify-center gap-2 rounded-xl bg-[var(--accent)] px-4 py-2.5 text-[15px] font-semibold text-[var(--accent-fg)] hover:bg-[var(--accent-hover)] disabled:opacity-60"
                >
                  {applying ? (
                    <>
                      <Loader2 className="h-4 w-4 animate-spin" />
                      <span>{t.updatingMsg}</span>
                    </>
                  ) : (
                    <>
                      <ArrowUpCircle className="h-4 w-4" />
                      <span>
                        {t.applyUpdateBtn} (v{info.latest_version})
                      </span>
                    </>
                  )}
                </button>
              </>
            )}

            <div className="flex items-center justify-between pt-1">
              <button
                type="button"
                onClick={() => check(true)}
                className="btn-transition inline-flex items-center gap-1.5 rounded-xl px-3 py-1.5 text-[13px] font-medium text-[var(--text-muted)] hover:bg-[var(--surface-subtle)] hover:text-[var(--text)]"
              >
                <RefreshCw className="h-3.5 w-3.5" />
                <span>{t.checkUpdatesBtn}</span>
              </button>

              {info.release_url && (
                <a
                  href={info.release_url}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-1 text-[13px] font-medium text-[var(--accent)] hover:underline"
                >
                  <span>{t.openGithub}</span>
                  <ExternalLink className="h-3.5 w-3.5" />
                </a>
              )}
            </div>
          </>
        ) : null}

        {error && (
          <div className="rounded-xl border border-[var(--danger)]/40 bg-[var(--danger)]/10 px-3.5 py-2.5 text-[13px] text-[var(--danger)]">
            {error}
          </div>
        )}
      </div>
    </Sheet>
  );
}
