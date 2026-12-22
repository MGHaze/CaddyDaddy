<img src="assets/icon.svg" width="64" height="64" alt="CaddyDaddy logo">

# CaddyDaddy

Minimalist, single-binary, mobile-first web panel for **Caddy** reverse proxy. Built in Rust with an embedded React + Tailwind UI (~10 MB RAM, zero Docker, zero Node.js on your server).

## Why CaddyDaddy

* **No Docker, no bloat:** one static Rust binary alongside standard system `caddy`.
* **Safe by design:** `caddy` runs as an isolated systemd service — restarting or updating CaddyDaddy never drops your websites.
* **Phone-friendly single-screen UI:** add a domain + origin IP in 10 seconds with live DNS verification before Caddy issues HTTPS.
* **Built for real proxy setups:**
  * Global or per-site **Disable HTTP/3 (QUIC)** toggle (plus `header -Alt-Svc`).
  * HTTPS origins with **Skip TLS verify** and **Host header** control.
  * Built-in **Origin Setup Helper** with auto-filled proxy IP snippets for **FASTPANEL**, **Nginx** (`set_real_ip_from`), **Caddy**, and **UFW**.
  * **Telegram alerts** using your own `@BotFather` bot with automatic `/start` Chat ID pairing (upstream down/recovered with downtime duration, SSL expiry warnings).
  * **Built-in updater with changelog:** checks GitHub Releases, displays release notes in the UI, verifies SHA256, and updates itself without touching Caddy.
  * Bilingual interface (**RU / EN**) with light and dark themes.

## Quick Install (Linux VPS)

```bash
curl -fsSL https://raw.githubusercontent.com/MGHaze/CaddyDaddy/main/scripts/install.sh | sudo bash
```

*(Logged in as `root` on minimal Debian without `sudo`? Omit `sudo` and pipe directly to `| bash`.)*

## Local Development

```bash
# 1. Build frontend
cd web && npm install && npm run build && cd ..

# 2. Run CaddyDaddy in mock Caddy mode (no root or live Caddy needed)
cargo run -- --data-dir ./data --caddy-dir ./data/caddy --mock-caddy serve --listen 127.0.0.1:2020
```

Open `http://127.0.0.1:2020` in your browser.

## Releasing a New Version (with Changelog)

Use Conventional Commits (`feat:`, `fix:`, `perf:`, `docs:`), then push a version tag:

```bash
git tag v0.1.0
git push origin v0.1.0
```

GitHub Actions automatically builds static `linux-amd64` and `linux-arm64` binaries, generates `checksums.txt` and release notes via `git-cliff`, and publishes a GitHub Release that users can install right from the panel or via `caddydaddy update`.

## CLI Commands

```bash
caddydaddy serve                  # Run web panel
caddydaddy update [--check]       # Check or apply latest GitHub release
caddydaddy reset-password <pass>  # Reset admin password
caddydaddy version                # Print version
```

## License

MIT
