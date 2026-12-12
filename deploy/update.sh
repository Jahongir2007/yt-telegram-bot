#!/usr/bin/env bash
# Pull the latest code from GitHub and restart the bot.
# Run it from the project folder:  bash deploy/update.sh
set -euo pipefail
cd "$(dirname "$0")/.."
git pull --ff-only
npm ci --omit=dev
sudo systemctl restart yt-bot
echo "✅ Updated to $(git log -1 --format='%h %s')"
