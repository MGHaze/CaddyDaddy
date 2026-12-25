import { useEffect, useState, type ReactNode } from "react";
import { ArrowUpCircle, CheckCircle2, Loader2, RefreshCw } from "lucide-react";
import { api, type UpdateInfo } from "@/lib/api";
import type { Dict, Lang } from "@/lib/i18n";
import { Sheet } from "./Sheet";
import { Button } from "./ui/button";

interface UpdateModalProps {
  initialInfo: UpdateInfo | null;
  lang: Lang;
  t: Dict;
  onClose: () => void;
  onUpdatedInfo: (info: UpdateInfo) => void;
}

interface ChangelogSection {
  heading: string | null;
  items: string[];
}

const RU_HEADING_MAP: Record<string, string> = {
  features: "Новое",
  "bug fixes": "Исправления",
  documentation: "Документация",
  performance: "Производительность",
  refactors: "Улучшения",
  maintenance: "Обслуживание",
};

function extractLangBlock(raw: string, lang: Lang): string {
  const startMarker = `<!-- lang:${lang} -->`;
  const endMarker = `<!-- /lang:${lang} -->`;
  const startIdx = raw.indexOf(startMarker);
  if (startIdx !== -1) {
    const afterStart = startIdx + startMarker.length;
    const endIdx = raw.indexOf(endMarker, afterStart);
    if (endIdx !== -1) {
      return raw.slice(afterStart, endIdx).trim();
    }
    return raw.slice(afterStart).trim();
  }
  return raw;
}

function parseChangelog(raw: string, lang: Lang): ChangelogSection[] {
  const scoped = extractLangBlock(raw, lang);
  const sections: ChangelogSection[] = [];
  let current: ChangelogSection | null = null;

  for (const rawLine of scoped.split("\n")) {
    const line = rawLine.trim();
    if (!line) continue;
    // Skip HTML comments and <details>/<summary> wrappers used in GitHub Releases
    if (
      line.startsWith("<!--") ||
      /^<\/?(details|summary)\b[^>]*>/i.test(line)
    ) {
      continue;
    }
    if (line.startsWith("### ")) {
      const rawHeading = line.slice(4).trim();
      const heading =
        lang === "ru"
          ? (RU_HEADING_MAP[rawHeading.toLowerCase()] ?? rawHeading)
          : rawHeading;
      current = { heading, items: [] };
      sections.push(current);
      continue;
    }
    if (line.startsWith("#")) continue;

    const item = line.replace(/^[-*•]\s+/, "");
    if (!item) continue;
    if (!current) {
      current = { heading: null, items: [] };
      sections.push(current);
    }
    current.items.push(item);
  }

  return sections.filter((s) => s.items.length > 0);
}

const INLINE_MD_RE = /(\*\*[^*]+\*\*|`[^`]+`|\[[^\]]+\]\(https?:\/\/[^)]+\))/g;

function renderInlineMarkdown(text: string): ReactNode[] {
  return text.split(INLINE_MD_RE).map((part, idx) => {
    if (part.startsWith("**") && part.endsWith("**") && part.length > 4) {
      return (
        <strong key={idx} className="font-semibold text-foreground">
          {part.slice(2, -2)}
        </strong>
      );
    }
    if (part.startsWith("`") && part.endsWith("`") && part.length > 2) {
      return (
        <code
          key={idx}
          className="rounded bg-secondary px-1 py-0.5 font-mono-code text-[12px] text-foreground"
        >
          {part.slice(1, -1)}
        </code>
      );
    }
    const linkMatch = part.match(/^\[([^\]]+)\]\((https?:\/\/[^)]+)\)$/);
    if (linkMatch) {
      return (
        <a
          key={idx}
          href={linkMatch[2]}
          target="_blank"
          rel="noopener noreferrer"
          className="text-primary underline underline-offset-2 hover:opacity-80"
        >
          {linkMatch[1]}
        </a>
      );
    }
    return <span key={idx}>{part}</span>;
  });
}

export function UpdateModal({
  initialInfo,
  lang,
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

  const changelogSections = info?.changelog ? parseChangelog(info.changelog, lang) : [];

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
                {changelogSections.length > 0 && (
                  <div className="flex flex-col gap-2.5">
                    <span className="text-sm leading-5 font-medium text-foreground">
                      {info.latest_version
                        ? `${t.changelogTitleIn} v${info.latest_version}`
                        : t.changelogTitle}
                    </span>
                    <div className="flex max-h-60 flex-col gap-3.5 overflow-y-auto rounded-xl bg-input p-4 text-sm leading-[21px] text-foreground">
                      {changelogSections.map((section, sIdx) => (
                        <div key={sIdx} className="flex flex-col gap-1.5">
                          {section.heading && (
                            <div className="text-xs font-semibold tracking-wide text-muted-foreground uppercase">
                              {section.heading}
                            </div>
                          )}
                          <ul className="flex flex-col gap-1">
                            {section.items.map((item, idx) => (
                              <li key={idx} className="flex items-start gap-2.5 pl-1">
                                <span className="mt-[8.5px] h-[4.5px] w-[4.5px] shrink-0 rounded-full bg-muted-foreground/70" />
                                <span className="text-foreground/90">
                                  {renderInlineMarkdown(item)}
                                </span>
                              </li>
                            ))}
                          </ul>
                        </div>
                      ))}
                    </div>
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
