#!/usr/bin/env bash
set -euo pipefail

# CaddyDaddy one-command installer (no Docker, no Node.js)
# Usage:
#   curl -fsSL https://raw.githubusercontent.com/MGHaze/CaddyDaddy/main/scripts/install.sh | sudo bash

GITHUB_REPO="${CADDYDADDY_GITHUB_REPO:-MGHaze/CaddyDaddy}"
INSTALL_BIN="/usr/local/bin/caddydaddy"
DATA_DIR="/var/lib/caddydaddy"
CADDY_DIR="/etc/caddydaddy"
LISTEN_ADDR="${CADDYDADDY_LISTEN:-0.0.0.0:2020}"

log() { printf '\033[1;36m[CaddyDaddy]\033[0m %s\n' "$*"; }
err() { printf '\033[1;31m[CaddyDaddy Error]\033[0m %s\n' "$*" >&2; exit 1; }

if [[ "${EUID:-$(id -u)}" -ne 0 ]]; then
  err "Please run as root (e.g. with sudo)."
fi

ARCH="$(uname -m)"
case "$ARCH" in
  x86_64|amd64) ASSET="caddydaddy-linux-amd64" ;;
  aarch64|arm64) ASSET="caddydaddy-linux-arm64" ;;
  *) err "Unsupported architecture: $ARCH (supported: x86_64, aarch64)" ;;
esac

install_caddy_if_missing() {
  if command -v caddy >/dev/null 2>&1; then
    log "Caddy is already installed: $(caddy version)"
    return
  fi

  log "Installing official Caddy..."
  if command -v apt-get >/dev/null 2>&1; then
    apt-get update -qq
    apt-get install -y -qq debian-keyring debian-archive-keyring apt-transport-https curl gnupg
    curl -1sLf 'https://dl.cloudsmith.io/public/caddy/stable/gpg.key' | gpg --dearmor -o /usr/share/keyrings/caddy-stable-archive-keyring.gpg
    curl -1sLf 'https://dl.cloudsmith.io/public/caddy/stable/debian.deb.txt' > /etc/apt/sources.list.d/caddy-stable.list
    apt-get update -qq
    apt-get install -y -qq caddy
  elif command -v dnf >/dev/null 2>&1; then
    dnf install -y 'dnf-command(copr)'
    dnf copr enable -y @caddy/caddy
    dnf install -y caddy
  else
    err "Unsupported package manager. Please install Caddy manually (https://caddyserver.com/docs/install) and re-run."
  fi
}

configure_caddy_service() {
  mkdir -p "$CADDY_DIR/sites" "$DATA_DIR"
  if [[ ! -f "$CADDY_DIR/custom.caddy" ]]; then
    cat > "$CADDY_DIR/custom.caddy" <<'EOF'
# Add manual Caddyfile directives here. CaddyDaddy will never overwrite this file.
EOF
  fi
  if [[ ! -f "$CADDY_DIR/Caddyfile" ]]; then
    cat > "$CADDY_DIR/Caddyfile" <<EOF
{
    admin 127.0.0.1:2019
}

import $CADDY_DIR/sites/*.caddy
import $CADDY_DIR/custom.caddy
EOF
  fi

  # Point systemd caddy service to CaddyDaddy's managed Caddyfile via drop-in
  mkdir -p /etc/systemd/system/caddy.service.d
  cat > /etc/systemd/system/caddy.service.d/caddydaddy.conf <<EOF
[Service]
ExecStart=
ExecStart=/usr/bin/caddy run --environ --config $CADDY_DIR/Caddyfile
ExecReload=
ExecReload=/usr/bin/caddy reload --config $CADDY_DIR/Caddyfile --force
EOF

  systemctl daemon-reload
  systemctl enable --now caddy
}

download_caddydaddy() {
  log "Fetching latest release from GitHub ($GITHUB_REPO)..."
  RELEASE_JSON="$(curl -fsSL "https://api.github.com/repos/$GITHUB_REPO/releases/latest")" || \
    err "Could not fetch latest release for $GITHUB_REPO. Make sure a GitHub Release exists."

  BIN_URL="$(printf '%s' "$RELEASE_JSON" | grep -oE "https://[^\"]+/$ASSET" | head -n 1 || true)"
  SUM_URL="$(printf '%s' "$RELEASE_JSON" | grep -oE "https://[^\"]+/checksums\.txt" | head -n 1 || true)"

  [[ -n "$BIN_URL" ]] || err "Release asset $ASSET not found in latest release."

  TMP_DIR="$(mktemp -d)"
  trap 'rm -rf "$TMP_DIR"' EXIT

  log "Downloading $ASSET..."
  curl -fsSL "$BIN_URL" -o "$TMP_DIR/$ASSET"

  if [[ -n "$SUM_URL" ]]; then
    log "Verifying SHA256 checksum..."
    curl -fsSL "$SUM_URL" -o "$TMP_DIR/checksums.txt"
    EXPECTED="$(grep "$ASSET" "$TMP_DIR/checksums.txt" | awk '{print $1}' | head -n 1)"
    ACTUAL="$(sha256sum "$TMP_DIR/$ASSET" | awk '{print $1}')"
    [[ "$EXPECTED" == "$ACTUAL" ]] || err "SHA256 mismatch! Expected $EXPECTED, got $ACTUAL"
  fi

  install -m 0755 "$TMP_DIR/$ASSET" "$INSTALL_BIN"
}

install_caddydaddy_service() {
  cat > /etc/systemd/system/caddydaddy.service <<EOF
[Unit]
Description=CaddyDaddy - Minimalist Web Panel for Caddy
After=network-online.target caddy.service
Wants=network-online.target

[Service]
Type=simple
ExecStart=$INSTALL_BIN --data-dir $DATA_DIR --caddy-dir $CADDY_DIR --github-repo $GITHUB_REPO serve --listen $LISTEN_ADDR
Restart=always
RestartSec=2
LimitNOFILE=65536

[Install]
WantedBy=multi-user.target
EOF

  systemctl daemon-reload
  systemctl enable --now caddydaddy
  sleep 1
  if ! systemctl is-active --quiet caddydaddy; then
    journalctl -u caddydaddy -n 20 --no-pager >&2 || true
    err "caddydaddy service failed to start. Check logs above."
  fi
}

install_caddy_if_missing
configure_caddy_service
download_caddydaddy
install_caddydaddy_service

PUBLIC_IP="$(curl -fsS --max-time 4 https://api.ipify.org 2>/dev/null || echo 'YOUR_VPS_IP')"
PORT="${LISTEN_ADDR##*:}"

echo ""
log "Installation complete!"
echo "  Open in browser: http://${PUBLIC_IP}:${PORT}"
echo "  After initial setup, you can bind a panel domain for automatic HTTPS."
echo "  CLI helpers: caddydaddy update | caddydaddy reset-password <new-password>"
