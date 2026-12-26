export interface AuthStatus {
  setup_completed: boolean;
  authenticated: boolean;
  version: string;
  detected_ip: string | null;
}

export interface CaddyStatus {
  running: boolean;
  mock_mode: boolean;
  admin_url: string;
  error: string | null;
}

export interface PublicSettings {
  setup_completed: boolean;
  vps_public_ip: string;
  panel_domain: string;
  global_disable_http3: boolean;
  telegram_configured: boolean;
  telegram_chat_id: string;
  telegram_enabled: boolean;
  telegram_notify_updates: boolean;
  telegram_auto_backup: boolean;
  monitor_interval_secs: number;
  failure_threshold: number;
}

export interface SystemStatus {
  version: string;
  github_repo: string;
  caddy: CaddyStatus;
  settings: PublicSettings;
}

export interface Site {
  id: string;
  domain: string;
  upstream: string;
  enabled: boolean;
  upstream_scheme: "http" | "https";
  tls_insecure_skip_verify: boolean;
  pass_host_header: "preserve" | "upstream";
  disable_http3: boolean | null;
  enable_compression: boolean;
  redirect_www: boolean;
  health_check_path: string;
  health_check_keyword: string;
  custom_directives: string;
  last_status: "up" | "down" | "unknown";
  last_http_code: number | null;
  last_latency_ms: number | null;
  consecutive_failures: number;
  down_since: string | null;
  ssl_expires_at: string | null;
  ssl_status: "valid" | "expiring" | "expired" | "error" | "unknown";
  last_checked_at: string | null;
  created_at: string;
  updated_at: string;
}

export interface SiteInput {
  domain: string;
  upstream: string;
  enabled: boolean;
  upstream_scheme: "http" | "https";
  tls_insecure_skip_verify: boolean;
  pass_host_header: "preserve" | "upstream";
  disable_http3: boolean | null;
  enable_compression: boolean;
  redirect_www: boolean;
  health_check_path: string;
  health_check_keyword: string;
  custom_directives: string;
}

export interface KeywordSuggestion {
  source: "title" | "og";
  text: string;
}

export interface PageSampleResult {
  http_code: number;
  latency_ms: number;
  path: string;
  suggestions: KeywordSuggestion[];
  sample: string;
  truncated: boolean;
}

export interface BackupSettings {
  panel_domain: string;
  global_disable_http3: boolean;
  monitor_interval_secs: number;
  failure_threshold: number;
}

export interface BackupTelegram {
  bot_token: string;
  chat_id: string;
  enabled: boolean;
  notify_updates: boolean;
  auto_backup: boolean;
}

export interface BackupSite {
  domain: string;
  upstream: string;
  enabled: boolean;
  upstream_scheme: "http" | "https";
  tls_insecure_skip_verify: boolean;
  pass_host_header: "preserve" | "upstream";
  disable_http3: boolean | null;
  enable_compression: boolean;
  redirect_www?: boolean | null;
  health_check_path?: string;
  health_check_keyword?: string;
  custom_directives?: string;
}

export interface BackupBundle {
  schema_version: number;
  app_version?: string;
  exported_at?: string;
  settings?: BackupSettings;
  telegram?: BackupTelegram | null;
  custom_caddy?: string;
  sites: BackupSite[];
}

export interface ImportOptions {
  mode: "merge" | "replace";
  selected_domains?: string[] | null;
  import_settings: boolean;
  import_custom_caddy: boolean;
  import_telegram: boolean;
}

export interface ImportSummary {
  added: number;
  updated: number;
  removed: number;
  settings_applied: boolean;
  custom_caddy_applied: boolean;
  telegram_applied: boolean;
}

export interface DnsCheckResult {
  domain: string;
  expected_ip: string;
  a_records: string[];
  aaaa_records: string[];
  matches: boolean;
  status: "ok" | "mismatch" | "missing" | "unknown_vps_ip" | "error";
}

export interface PairedChat {
  chat_id: string;
  username: string | null;
  first_name: string | null;
  bot_username: string;
}

export interface UpdateInfo {
  current_version: string;
  latest_version: string | null;
  update_available: boolean;
  configured: boolean;
  release_url: string | null;
  published_at: string | null;
  changelog: string | null;
  asset_name: string | null;
  download_url: string | null;
  checksums_url: string | null;
  error: string | null;
}

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(path, {
    credentials: "same-origin",
    headers: {
      "Content-Type": "application/json",
      ...(init?.headers ?? {}),
    },
    ...init,
  });

  if (res.status === 204) {
    return undefined as T;
  }

  const text = await res.text();
  let data: unknown = undefined;
  if (text) {
    try {
      data = JSON.parse(text);
    } catch {
      data = { error: text };
    }
  }

  if (!res.ok) {
    const msg =
      typeof data === "object" && data !== null && "error" in data
        ? String((data as { error: unknown }).error)
        : `HTTP ${res.status}`;
    throw new Error(msg);
  }

  return data as T;
}

export const api = {
  authStatus: () => request<AuthStatus>("/api/auth/status"),
  setup: (body: {
    password: string;
    panel_domain: string;
    vps_public_ip: string;
    global_disable_http3: boolean;
    backup?: BackupBundle;
    backup_options?: ImportOptions;
  }) => request<{ ok: boolean }>("/api/auth/setup", { method: "POST", body: JSON.stringify(body) }),
  login: (password: string) =>
    request<{ ok: boolean }>("/api/auth/login", {
      method: "POST",
      body: JSON.stringify({ password }),
    }),
  logout: () => request<void>("/api/auth/logout", { method: "POST" }),

  systemStatus: () => request<SystemStatus>("/api/system/status"),
  updateSettings: (body: Record<string, unknown>) =>
    request<PublicSettings>("/api/system/settings", {
      method: "PUT",
      body: JSON.stringify(body),
    }),
  detectIp: () => request<{ vps_public_ip: string }>("/api/system/detect-ip", { method: "POST" }),
  syncCaddy: () => request<{ ok: boolean }>("/api/system/sync", { method: "POST" }),
  previewCaddyfile: () => request<{ caddyfile: string; path: string }>("/api/system/caddyfile"),
  exportBackup: async (): Promise<{ blob: Blob; filename: string }> => {
    const res = await fetch("/api/backup/export", { credentials: "same-origin" });
    if (!res.ok) {
      const text = await res.text();
      throw new Error(text || `HTTP ${res.status}`);
    }
    const disp = res.headers.get("Content-Disposition") ?? "";
    const match = disp.match(/filename="([^"]+)"/);
    const filename = match?.[1] || "caddydaddy-backup.json";
    return { blob: await res.blob(), filename };
  },
  importBackup: (backup: BackupBundle, options: ImportOptions) =>
    request<ImportSummary>("/api/backup/import", {
      method: "POST",
      body: JSON.stringify({ backup, options }),
    }),
  sendBackupTelegram: () =>
    request<{ ok: boolean; sites: number }>("/api/backup/telegram", { method: "POST" }),
  dnsCheck: (domain: string) =>
    request<DnsCheckResult>(`/api/dns-check?domain=${encodeURIComponent(domain)}`),

  listSites: () => request<Site[]>("/api/sites"),
  createSite: (input: SiteInput) =>
    request<Site>("/api/sites", { method: "POST", body: JSON.stringify(input) }),
  updateSite: (id: string, input: SiteInput) =>
    request<Site>(`/api/sites/${id}`, { method: "PUT", body: JSON.stringify(input) }),
  toggleSite: (id: string, enabled: boolean) =>
    request<Site>(`/api/sites/${id}/toggle`, {
      method: "PATCH",
      body: JSON.stringify({ enabled }),
    }),
  deleteSite: (id: string) => request<void>(`/api/sites/${id}`, { method: "DELETE" }),
  checkSiteNow: (id: string) => request<Site>(`/api/sites/${id}/check`, { method: "POST" }),
  fetchSiteSample: (body: {
    domain: string;
    upstream: string;
    upstream_scheme: "http" | "https";
    tls_insecure_skip_verify: boolean;
    pass_host_header: "preserve" | "upstream";
    health_check_path: string;
  }) =>
    request<PageSampleResult>("/api/sites/fetch-sample", {
      method: "POST",
      body: JSON.stringify(body),
    }),

  pairTelegram: (bot_token: string) =>
    request<PairedChat>("/api/telegram/pair", {
      method: "POST",
      body: JSON.stringify({ bot_token }),
    }),
  saveTelegram: (body: {
    bot_token?: string;
    chat_id?: string;
    enabled: boolean;
    notify_updates?: boolean;
    auto_backup?: boolean;
  }) => request<PublicSettings>("/api/telegram", { method: "PUT", body: JSON.stringify(body) }),
  testTelegram: () => request<{ ok: boolean }>("/api/telegram/test", { method: "POST" }),
  disconnectTelegram: () => request<void>("/api/telegram", { method: "DELETE" }),

  checkUpdate: (force = false) =>
    request<UpdateInfo>(`/api/update/check${force ? "?force=true" : ""}`),
  applyUpdate: () =>
    request<{ ok: boolean; updated_to: string; restarting: boolean }>("/api/update/apply", {
      method: "POST",
    }),
};
