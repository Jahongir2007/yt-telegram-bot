# YouTube downloader Telegram bot

Send it a YouTube link, then pick 360p/480p/720p/1080p or MP3, and it sends you the file.
Built with Node.js + [grammY](https://grammy.dev); the downloading is done by [yt-dlp](https://github.com/yt-dlp/yt-dlp) and ffmpeg.

## Setup

1. Install Node.js 20.6+.
2. Install **yt-dlp** and **ffmpeg** (the bot needs `yt-dlp`, `ffmpeg` and `ffprobe`):
   - **Windows, option A (winget):** run `winget install yt-dlp.yt-dlp` and `winget install Gyan.FFmpeg`,
     then **close and reopen your terminal** (and VS Code completely, if you use its terminal) so PATH is reloaded.
   - **Windows, option B (no install):** make a `bin` folder next to `bot.js` and put these in it:
     `yt-dlp.exe` from https://github.com/yt-dlp/yt-dlp/releases/latest, and
     `ffmpeg.exe` + `ffprobe.exe` from the `bin` folder of the "release essentials" zip at https://www.gyan.dev/ffmpeg/builds/.
     The bot finds them automatically.
   - macOS: `brew install ffmpeg yt-dlp`
   - Linux: `sudo apt install ffmpeg` and `pipx install yt-dlp`

   Check: `yt-dlp --version` and `ffmpeg -version` should both print a version.
3. Create a bot with [@BotFather](https://t.me/BotFather) (`/newbot`) and copy the token.
4. Copy `.env.example` to `.env` and put the token in `BOT_TOKEN`.
5. `npm install`
6. `npm start` prints the yt-dlp/ffmpeg versions it found, then `Running as @yourbot`.
   If a tool is missing it stops right away and tells you which one.

Update yt-dlp often (`yt-dlp -U`, or `pipx upgrade yt-dlp`): YouTube changes things all the time and old versions stop working.

## Running it 24/7 with Docker

On any Linux server with Docker:

```bash
cp .env.example .env    # put your BOT_TOKEN in it
docker compose up -d --build
docker compose logs -f
```

The image includes Node.js, yt-dlp and ffmpeg, restarts after crashes and reboots, and updates
yt-dlp every day. For a step-by-step guide on a free Oracle Cloud server, including a proxy for
when YouTube blocks the server, see [docs/deploy-oracle-cloud.md](docs/deploy-oracle-cloud.md).

## Files

- `bot.js`: Telegram side: link parsing, quality buttons, queue, upload, file_id cache
- `ytdlp.js`: runs `yt-dlp` / `ffprobe` as child processes (argument arrays, no shell)
- `Dockerfile`, `compose.yaml`: the Docker image and how to run it

## Limits and production notes

- **50 MB upload limit.** The public Bot API only lets bots upload files up to 50 MB.
  To send up to 2 GB, run your own [Bot API server](https://github.com/tdlib/telegram-bot-api)
  (api_id/api_hash from https://my.telegram.org), call `logOut` once on the public API, and set
  `BOT_API_ROOT=http://localhost:8081`.
- **"Sign in to confirm you're not a bot".** YouTube often blocks datacenter IPs. Set `YT_PROXY` to an
  ISP or residential proxy (e.g. [Proxy-Seller ISP](https://proxy-seller.com/isp/)), and/or `YT_COOKIES`
  to a Netscape cookies.txt exported from a *throwaway* Google account.
- **Caches are in memory.** Move `fileIdCache` to Redis or a database so repeat requests stay
  instant after restarts, and so several bot instances can share them.
- Respect copyright and YouTube's Terms of Service.
