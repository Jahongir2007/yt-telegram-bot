#!/usr/bin/env bash
# One-time server setup for Ubuntu 22.04 / 24.04 (ARM or x86).
# Run it from the project folder:  bash deploy/setup.sh
# Safe to run again: it only installs or updates what is needed.
set -euo pipefail

APP_DIR="$(cd "$(dirname "$0")/.." && pwd)"
APP_USER="$(id -un)"
cd "$APP_DIR"

echo "==> Installing ffmpeg, git and curl"
sudo apt-get update -q
sudo apt-get install -y -q ffmpeg git curl ca-certificates

echo "==> Installing Node.js 24 (Ubuntu's own Node.js is too old)"
if ! command -v node >/dev/null || [ "$(node -p 'process.versions.node.split(".")[0]')" -lt 20 ]; then
  curl -fsSL https://deb.nodesource.com/setup_24.x | sudo -E bash -
  sudo apt-get install -y -q nodejs
fi
node --version

echo "==> Installing yt-dlp"
case "$(uname -m)" in
  aarch64 | arm64) ASSET=yt-dlp_linux_aarch64 ;; # Oracle Ampere A1
  x86_64) ASSET=yt-dlp_linux ;;
  *) echo "Unsupported CPU: $(uname -m)"; exit 1 ;;
esac
sudo curl -fsSL "https://github.com/yt-dlp/yt-dlp/releases/latest/download/$ASSET" -o /usr/local/bin/yt-dlp
sudo chmod a+rx /usr/local/bin/yt-dlp
yt-dlp --version

echo "==> Installing npm packages"
npm ci --omit=dev

echo "==> Installing the systemd services"
sed -e "s|__APP_DIR__|$APP_DIR|g" \
    -e "s|__APP_USER__|$APP_USER|g" \
    -e "s|__NODE__|$(command -v node)|g" \
    deploy/yt-bot.service | sudo tee /etc/systemd/system/yt-bot.service >/dev/null
sudo cp deploy/yt-dlp-update.service deploy/yt-dlp-update.timer /etc/systemd/system/
sudo systemctl daemon-reload
sudo systemctl enable --now yt-dlp-update.timer
sudo systemctl enable yt-bot # start automatically after every reboot

if [ ! -f .env ]; then
  cp .env.example .env
  chmod 600 .env
fi

if grep -Eq '^BOT_TOKEN=[0-9]+:[A-Za-z0-9_-]{30,}' .env; then
  sudo systemctl restart yt-bot
  echo
  echo "✅ Done. The bot is running. Watch its log with:  journalctl -u yt-bot -f"
else
  echo
  echo "✅ Installed. Two steps left:"
  echo "   1. Put your bot token in .env:   nano $APP_DIR/.env"
  echo "   2. Start the bot:                sudo systemctl restart yt-bot"
  echo "   Then watch the log with:         journalctl -u yt-bot -f"
fi
