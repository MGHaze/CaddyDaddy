import { useCallback, useEffect, useState } from "react";
import { Plus, Search } from "lucide-react";
import { api, type AuthStatus, type Site, type SystemStatus, type UpdateInfo } from "./lib/api";
import { detectLang, getDict, type Lang } from "./lib/i18n";
import { Header } from "./components/Header";
import { LoginScreen } from "./components/LoginScreen";
import { OriginHelperModal } from "./components/OriginHelperModal";
import { SettingsSheet } from "./components/SettingsSheet";
import { SetupWizard } from "./components/SetupWizard";
import { SiteRow } from "./components/SiteRow";
import { SiteSheet } from "./components/SiteSheet";
import { TelegramSheet } from "./components/TelegramSheet";
import { UpdateModal } from "./components/UpdateModal";

type ActiveModal =
  | null
  | { type: "site"; site: Site | null }
  | { type: "origin" }
  | { type: "telegram" }
  | { type: "settings" }
  | { type: "update" };

export default function App() {
  const [lang, setLang] = useState<Lang>(detectLang);
  const [dark, setDark] = useState<boolean>(() => {
    const saved = localStorage.getItem("caddydaddy_theme");
    if (saved === "dark") return true;
    if (saved === "light") return false;
    return window.matchMedia("(prefers-color-scheme: dark)").matches;
  });
  const [privacyMode, setPrivacyMode] = useState<boolean>(
    () => localStorage.getItem("caddydaddy_privacy") === "true"
  );

  const [auth, setAuth] = useState<AuthStatus | null>(null);
  const [workspaceLoaded, setWorkspaceLoaded] = useState(false);
  const [system, setSystem] = useState<SystemStatus | null>(null);
  const [sites, setSites] = useState<Site[]>([]);
  const [updateInfo, setUpdateInfo] = useState<UpdateInfo | null>(null);
  const [query, setQuery] = useState("");
  const [checkingId, setCheckingId] = useState<string | null>(null);
  const [modal, setModal] = useState<ActiveModal>(null);
  const [error, setError] = useState<string | null>(null);

  const t = getDict(lang);

  useEffect(() => {
    document.documentElement.classList.toggle("dark", dark);
    localStorage.setItem("caddydaddy_theme", dark ? "dark" : "light");
  }, [dark]);

  useEffect(() => {
    localStorage.setItem("caddydaddy_privacy", privacyMode ? "true" : "false");
  }, [privacyMode]);

  const toggleLang = () => {
    setLang((prev) => {
      const next: Lang = prev === "ru" ? "en" : "ru";
      localStorage.setItem("caddydaddy_lang", next);
      return next;
    });
  };

  const loadWorkspace = useCallback(async () => {
    try {
      const [sys, list] = await Promise.all([api.systemStatus(), api.listSites()]);
      setSystem(sys);
      setSites(list);
      setWorkspaceLoaded(true);
      setError(null);
      api
        .checkUpdate(false)
        .then(setUpdateInfo)
        .catch(() => {});
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  }, []);

  const loadAuth = useCallback(async () => {
    try {
      const st = await api.authStatus();
      if (st.setup_completed && st.authenticated) {
        await loadWorkspace();
      } else {
        setWorkspaceLoaded(false);
      }
      setAuth(st);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  }, [loadWorkspace]);

  useEffect(() => {
    loadAuth();
  }, [loadAuth]);

  // Periodic background refresh of site statuses while panel is open
  useEffect(() => {
    if (!auth?.authenticated) return;
    const id = setInterval(() => {
      api
        .listSites()
        .then(setSites)
        .catch(() => {});
    }, 15000);
    return () => clearInterval(id);
  }, [auth?.authenticated]);

  const handleToggleSite = async (site: Site) => {
    try {
      const updated = await api.toggleSite(site.id, !site.enabled);
      setSites((prev) => prev.map((s) => (s.id === site.id ? updated : s)));
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  };

  const handleCheckNow = async (site: Site) => {
    setCheckingId(site.id);
    try {
      const updated = await api.checkSiteNow(site.id);
      setSites((prev) => prev.map((s) => (s.id === site.id ? updated : s)));
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setCheckingId(null);
    }
  };

  const handleLogout = async () => {
    await api.logout();
    setWorkspaceLoaded(false);
    setSystem(null);
    setSites([]);
    setModal(null);
    await loadAuth();
  };

  if (!auth || (auth.setup_completed && auth.authenticated && !workspaceLoaded && !error)) {
    return (
      <div className="flex min-h-dvh items-center justify-center text-[15px] text-[var(--text-muted)]">
        {error ?? t.loading}
      </div>
    );
  }

  if (!auth.setup_completed) {
    return (
      <SetupWizard
        detectedIp={auth.detected_ip}
        lang={lang}
        t={t}
        onToggleLang={toggleLang}
        onComplete={loadAuth}
      />
    );
  }

  if (!auth.authenticated) {
    return (
      <LoginScreen
        lang={lang}
        t={t}
        onToggleLang={toggleLang}
        onSuccess={loadAuth}
      />
    );
  }

  const q = query.trim().toLowerCase();
  const filteredSites = q
    ? sites.filter(
        (s) => s.domain.toLowerCase().includes(q) || s.upstream.toLowerCase().includes(q)
      )
    : sites;

  return (
    <div className="min-h-dvh bg-[var(--bg)] text-[var(--text)]">
      <Header
        system={system}
        updateInfo={updateInfo}
        lang={lang}
        dark={dark}
        privacyMode={privacyMode}
        t={t}
        onToggleLang={toggleLang}
        onToggleTheme={() => setDark((d) => !d)}
        onTogglePrivacy={() => setPrivacyMode((p) => !p)}
        onOpenOrigin={() => setModal({ type: "origin" })}
        onOpenTelegram={() => setModal({ type: "telegram" })}
        onOpenSettings={() => setModal({ type: "settings" })}
        onOpenUpdate={() => setModal({ type: "update" })}
        onLogout={handleLogout}
      />

      <main className="mx-auto max-w-3xl px-4 py-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h1 className="text-[22px] font-bold tracking-tight text-[var(--text)]">
            {t.sitesTitle}
            {sites.length > 0 && (
              <span className="ml-2 text-[15px] font-normal tabular text-[var(--text-muted)]">
                {sites.length}
              </span>
            )}
          </h1>

          <button
            type="button"
            onClick={() => setModal({ type: "site", site: null })}
            className="btn-transition inline-flex items-center gap-1.5 rounded-xl bg-[var(--accent)] px-4 py-2 text-[14px] font-semibold text-[var(--accent-fg)] hover:bg-[var(--accent-hover)]"
          >
            <Plus className="h-4 w-4" />
            <span>{t.addSite}</span>
          </button>
        </div>

        {sites.length > 3 && (
          <div className="relative mt-4">
            <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--text-muted)]" />
            <input
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder={t.searchPlaceholder}
              className="w-full rounded-xl border border-[var(--border)] bg-[var(--surface)] py-2 pl-10 pr-3.5 text-[14px] text-[var(--text)] outline-none focus:border-[var(--accent)]"
            />
          </div>
        )}

        {error && (
          <div className="mt-4 rounded-xl border border-[var(--danger)]/40 bg-[var(--danger)]/10 px-4 py-3 text-[13px] text-[var(--danger)]">
            {error}
          </div>
        )}

        <section className="mt-4 overflow-hidden rounded-2xl border border-[var(--border)] bg-[var(--surface)]">
          {filteredSites.length === 0 ? (
            <div className="px-6 py-14 text-center">
              <h2 className="text-[16px] font-semibold text-[var(--text)]">{t.emptyTitle}</h2>
              <p className="mx-auto mt-1.5 max-w-sm text-[14px] text-[var(--text-muted)]">
                {t.emptySubtitle}
              </p>
              <button
                type="button"
                onClick={() => setModal({ type: "site", site: null })}
                className="btn-transition mt-5 inline-flex items-center gap-1.5 rounded-xl bg-[var(--accent)] px-4 py-2 text-[14px] font-semibold text-[var(--accent-fg)] hover:bg-[var(--accent-hover)]"
              >
                <Plus className="h-4 w-4" />
                <span>{t.addSite}</span>
              </button>
            </div>
          ) : (
            <div className="divide-y divide-[var(--border)]">
              {filteredSites.map((site, idx) => (
                <SiteRow
                  key={site.id}
                  site={site}
                  index={idx}
                  privacyMode={privacyMode}
                  checking={checkingId === site.id}
                  t={t}
                  onEdit={(s) => setModal({ type: "site", site: s })}
                  onToggle={handleToggleSite}
                  onCheck={handleCheckNow}
                />
              ))}
            </div>
          )}
        </section>

        <footer className="mt-6 flex items-center justify-between text-[13px] text-[var(--text-muted)]">
          <span>
            {t.brand} v{system?.version ?? auth.version}
          </span>
          <button
            type="button"
            onClick={() => setModal({ type: "update" })}
            className="hover:text-[var(--text)]"
          >
            {t.checkUpdatesBtn}
          </button>
        </footer>
      </main>

      {modal?.type === "site" && (
        <SiteSheet
          site={modal.site}
          privacyMode={privacyMode}
          t={t}
          onClose={() => setModal(null)}
          onSaved={() => {
            setModal(null);
            loadWorkspace();
          }}
        />
      )}

      {modal?.type === "origin" && (
        <OriginHelperModal
          vpsIp={system?.settings.vps_public_ip ?? ""}
          privacyMode={privacyMode}
          t={t}
          onClose={() => setModal(null)}
        />
      )}

      {modal?.type === "telegram" && system && (
        <TelegramSheet
          settings={system.settings}
          privacyMode={privacyMode}
          t={t}
          onClose={() => setModal(null)}
          onChanged={loadWorkspace}
        />
      )}

      {modal?.type === "settings" && system && (
        <SettingsSheet
          system={system}
          sites={sites}
          privacyMode={privacyMode}
          t={t}
          onClose={() => setModal(null)}
          onSaved={loadWorkspace}
          onOpenUpdate={() => setModal({ type: "update" })}
        />
      )}

      {modal?.type === "update" && (
        <UpdateModal
          initialInfo={updateInfo}
          t={t}
          onClose={() => setModal(null)}
          onUpdatedInfo={setUpdateInfo}
        />
      )}
    </div>
  );
}
