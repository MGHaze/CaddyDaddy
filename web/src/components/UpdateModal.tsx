import { useEffect, useState } from "react";
import { ArrowUpCircle, CheckCircle2, Loader2, RefreshCw } from "lucide-react";
import { api, type UpdateInfo } from "@/lib/api";
import type { Dict } from "@/lib/i18n";
import { Sheet } from "./Sheet";
import { Button } from "./ui/button";

interface UpdateModalProps {
  initialInfo: UpdateInfo | null;
  t: Dict;
  onClose: () => void;
  onUpdatedInfo: (info: UpdateInfo) => void;
}

function parseChangelogLines(raw: string): string[] {
  return raw
    .split("\n")
    .map((line) => line.trim())
    .filter((line) => line.length > 0 && !line.startsWith("#"))
    .map((line) => line.replace(/^[-*•]\s+/, ""));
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

  const changelogItems = info?.changelog ? parseChangelogLines(info.changelog) : [];

  return (
    <Sheet title={t.updateTitle} onClose={onClose}>
      <div className="flex flex-col gap-6">
        {checking ? (
          <div className="flex items-center justify-center gap-2 py-8 text-sm text-muted-foreground">
            <Loader2 className="h-4 w-4 animate-spin" />
            <span>{t.loading}</span>
          </div>
        ) : restarting ? (
          <div className="flex flex-col items-center gap-3 py-8 text-center">
            <Loader2 className="h-6 w-6 animate-spin text-primary" />
            <p className="text-sm text-foreground">{t.restartingMsg}</p>
          </div>
        ) : info ? (
          <>
            <div className="flex items-center justify-between gap-3 rounded-xl bg-input py-3 pr-3 pl-4">
              <div className="flex flex-col gap-[3px]">
                <span className="text-[13px] leading-4 text-muted-foreground">
                  {t.currentVersion}
                </span>
                <span className="font-mono-code text-base leading-5 font-semibold text-foreground">
                  v{info.current_version}
                </span>
              </div>

              <Button variant="secondary" size="sm" onClick={() => check(true)}>
                <RefreshCw className="h-3.5 w-3.5 text-muted-foreground" />
                <span>{t.checkAgainBtn}</span>
              </Button>
            </div>

            {!info.configured ? (
              <p className="text-sm text-muted-foreground">{t.updateNotConfigured}</p>
            ) : info.error ? (
              <div className="rounded-xl bg-destructive/12 px-3.5 py-2.5 text-[13px] text-destructive">
                {info.error}
              </div>
            ) : !info.update_available ? (
              <div className="flex items-center gap-2 text-sm text-success">
                <CheckCircle2 className="h-4 w-4 shrink-0" />
                <span>{t.upToDate}</span>
              </div>
            ) : (
              <>
                {changelogItems.length > 0 && (
                  <div className="flex flex-col gap-2.5">
                    <span className="text-sm leading-5 font-medium text-foreground">
                      {info.latest_version
                        ? `${t.changelogTitleIn} v${info.latest_version}`
                        : t.changelogTitle}
                    </span>
                    <ul className="flex max-h-60 flex-col gap-1 overflow-y-auto rounded-xl bg-input p-4 text-sm leading-[21px] text-foreground">
                      {changelogItems.map((item, idx) => (
                        <li key={idx} className="flex items-start gap-2.5 pl-1">
                          <span className="mt-[8.5px] h-[4.5px] w-[4.5px] shrink-0 rounded-full bg-muted-foreground/70" />
                          <span>{item}</span>
                        </li>
                      ))}
                    </ul>
                  </div>
                )}

                <Button
                  size="lg"
                  onClick={apply}
                  disabled={applying || !info.download_url}
                  className="w-full"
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
                        {t.applyUpdateBtn}
                        {info.latest_version ? ` v${info.latest_version}` : ""}
                      </span>
                    </>
                  )}
                </Button>
              </>
            )}
          </>
        ) : null}

        {error && (
          <div className="rounded-xl bg-destructive/12 px-3.5 py-2.5 text-[13px] text-destructive">
            {error}
          </div>
        )}
      </div>
    </Sheet>
  );
}
