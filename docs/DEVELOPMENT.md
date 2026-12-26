# Development & CLI Guide

## Local Development

```bash
# 1. Install and build frontend assets (embedded into the Rust binary via rust-embed)
cd web && npm install && npm run build && cd ..

# 2. Run CaddyDaddy in mock Caddy mode (no root or live Caddy instance needed)
cargo run -- --data-dir ./data --caddy-dir ./data/caddy --mock-caddy serve --listen 127.0.0.1:2020
```

Open `http://127.0.0.1:2020` in your browser.

For live frontend hot-reload during UI development:

```bash
# Terminal 1: Rust API backend
cargo run -- --data-dir ./data --caddy-dir ./data/caddy --mock-caddy serve --listen 127.0.0.1:2020

# Terminal 2: Vite dev server (proxies /api -> 127.0.0.1:2020)
cd web && npm run dev
```

## Running Checks

```bash
cd web && npm run build && cd ..
cargo clippy --all-targets -- -D warnings
cargo test
```

## CLI Commands

```bash
caddydaddy serve                               # Run web panel (default: 0.0.0.0:2020)
caddydaddy export [-o backup.json]             # Export sites, settings, custom.caddy, and Telegram config
caddydaddy import <file> [--replace]           # Import backup JSON (validates Caddy config before applying)
caddydaddy update [--check]                    # Check or apply latest GitHub release (SHA256 verified)
caddydaddy reset-password <pass>               # Reset admin password and clear existing sessions
caddydaddy version                             # Print version
```

### Global Flags & Environment Variables

| Flag | Environment Variable | Default |
| --- | --- | --- |
| `--data-dir` | `CADDYDADDY_DATA_DIR` | `/var/lib/caddydaddy` |
| `--caddy-dir` | `CADDYDADDY_CADDY_DIR` | `/etc/caddydaddy` |
| `--caddy-admin` | `CADDYDADDY_CADDY_ADMIN` | `http://127.0.0.1:2019` |
| `--github-repo` | `CADDYDADDY_GITHUB_REPO` | `MGHaze/CaddyDaddy` |
| `--service-name` | `CADDYDADDY_SERVICE` | `caddydaddy` |
| `--mock-caddy` | `CADDYDADDY_MOCK_CADDY` | `false` |
| `serve --listen` | `CADDYDADDY_LISTEN` | `0.0.0.0:2020` |

## Releasing a New Version

Use [Conventional Commits](https://www.conventionalcommits.org/) (`feat:`, `fix:`, `perf:`, `docs:`), bump versions in `Cargo.toml` and `web/package.json`, then push a tag:

```bash
git tag v0.4.0
git push origin v0.4.0
```

GitHub Actions (`.github/workflows/release.yml`) builds static `linux-amd64` and `linux-arm64` musl binaries, generates `checksums.txt` and release notes via `git-cliff`, and publishes a GitHub Release installable directly from the panel or via `caddydaddy update`.
