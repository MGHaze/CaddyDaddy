<p align="left">
  <img src="assets/icon.svg" width="56" height="56" alt="CaddyDaddy logo">
</p>

# CaddyDaddy

Minimalist, single-binary, mobile-first web panel for **Caddy** reverse proxy.  
Written in Rust with an embedded React UI (~10 MB RAM, no Docker, no Node.js on your server).

[English](#features) · [Русский](#русский) · [Development & CLI](docs/DEVELOPMENT.md)

<p align="center">
  <img src="assets/screenshot-main.png" alt="CaddyDaddy main dashboard" width="100%">
</p>

<details>
<summary>More screenshots (Origin guide &amp; mobile UI)</summary>
<br>
<p align="center">
  <img src="assets/screenshot-guide.png" alt="CaddyDaddy Origin setup guide" width="66%">
  <img src="assets/screenshot-mobile.png" alt="CaddyDaddy mobile UI" width="31%">
</p>
</details>

## Quick Install (Linux VPS)

```bash
curl -fsSL https://raw.githubusercontent.com/MGHaze/CaddyDaddy/main/scripts/install.sh | sudo bash
```

*(Logged in as `root` on minimal Debian without `sudo`? Omit `sudo` and pipe directly to `| bash`.)*

The installer sets up official `caddy` (if missing), downloads the static `caddydaddy` binary, verifies SHA256, and starts the `systemd` service on port `2020`. In the first-run wizard you can bind a domain to the panel itself for automatic HTTPS.

## Features

* **Single binary, no Docker:** runs alongside standard system `caddy` (~10–15 MB RAM). Restarting or updating CaddyDaddy never interrupts proxied sites.
* **Phone-friendly single-screen UI:** add, edit, or pause domains in seconds with live DNS checks, light/dark themes, and **EN / RU** interface.
* **Built for real proxy setups:**
  * Automatic HTTPS via Caddy + optional `www` → root domain redirect.
  * HTTPS IP origins out of the box (preserves `Host` and TLS `SNI`, optional strict origin SSL check).
  * Forwards `X-Real-Ip` and `X-Http-Version` (ready for Anubis and anti-bot proxies) + `zstd`/`gzip` edge compression.
  * Global or per-site **Disable HTTP/3 (QUIC)** toggle.
  * Built-in **Origin Guide** with auto-filled proxy IP snippets for **FASTPANEL**, **Nginx**, **Caddy**, and **UFW**.
* **Monitoring & Telegram alerts:** checks upstream availability, optional page content keywords (with live HTML preview), and SSL expiry; alerts go straight to your own `@BotFather` bot (automatic `/start` pairing, no third-party relay).
* **Fast migration & backups:** one-file JSON export/import (full or selective per-site transfer), restore directly in the first-run wizard, and manual or automatic Telegram backups.
* **Privacy mode:** one toggle blurs domains, IPs, Chat ID, and `Caddyfile` previews (with click-to-reveal) for safe screenshots and streams.
* **1-click updates:** checks GitHub Releases, displays bilingual EN/RU changelogs in the UI, verifies SHA256, and updates itself without touching Caddy.
* **Non-destructive config:** put manual rules in `/etc/caddydaddy/custom.caddy` — CaddyDaddy never overwrites it and validates configs before applying with exact line-number errors.

---

## Русский

**CaddyDaddy** — минималистичная веб-панель для обратного прокси **Caddy** без Docker. Один статический бинарник на Rust (~10 МБ RAM), удобный одноэкранный интерфейс для телефона и ПК (RU / EN, светлая и тёмная темы).

* **Изоляция трафика:** `caddy` работает отдельным сервисом — обновление или рестарт панели не роняет сайты.
* **Готово к бою:** автовыпуск SSL, живая проверка DNS, проброс `Host` / `SNI` / `X-Real-Ip` / `X-Http-Version`, отключение HTTP/3 (QUIC), редирект с `www`, шпаргалка настройки Origin (FASTPANEL, Nginx, Caddy, UFW).
* **Мониторинг и Telegram:** проверка апстримов, содержимого страницы по ключевому слову и срока SSL с алертами в вашего личного бота (`@BotFather` + `/start`).
* **Переезд и бэкапы:** экспорт/импорт в один JSON-файл (весь сервер или выборочные сайты), восстановление при первом запуске и автобэкапы в Telegram.
* **Режим приватности и автообновления:** скрытие IP/доменов для скриншотов и стримов + обновление из панели с ченджлогом на русском.

Установка одной командой — см. [Quick Install](#quick-install-linux-vps) выше.

---

## Documentation & License

* Local development, CLI flags, and release process: [docs/DEVELOPMENT.md](docs/DEVELOPMENT.md)
* License: [MIT](LICENSE)
