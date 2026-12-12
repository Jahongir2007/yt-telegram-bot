# YouTube downloader Telegram bot

Send it a YouTube link, then pick 360p/480p/720p/1080p or MP3, and it sends you the file.
Built with Node.js + [grammY](https://grammy.dev); the downloading is done by [yt-dlp](https://github.com/yt-dlp/yt-dlp) and ffmpeg.

## Setup

1. Install Node.js 20.6+, ffmpeg and yt-dlp:
   - Ubuntu/Debian: `sudo apt install ffmpeg` and `pipx install yt-dlp` (or download the binary from the yt-dlp releases page)
   - macOS: `brew install ffmpeg yt-dlp`
   - Windows: `winget install yt-dlp.yt-dlp Gyan.FFmpeg`
2. Create a bot with [@BotFather](https://t.me/BotFather) (`/newbot`) and copy the token.
3. `cp .env.example .env` and put the token in `BOT_TOKEN`.
4. `npm install`
5. `npm start`

Update yt-dlp often (`yt-dlp -U`, or `pipx upgrade yt-dlp`): YouTube changes things all the time and old versions stop working.

## Files

- `bot.js`: Telegram side: link parsing, quality buttons, queue, upload, file_id cache
- `ytdlp.js`: runs `yt-dlp` / `ffprobe` as child processes (argument arrays, no shell)

## Limits and production notes

- **50 MB upload limit.** The public Bot API only lets bots upload files up to 50 MB.
  To send up to 2 GB, run your own [Bot API server](https://github.com/tdlib/telegram-bot-api)
  (api_id/api_hash from https://my.telegram.org), call `logOut` once on the public API, and set
  `BOT_API_ROOT=http://localhost:8081`.
- **"Sign in to confirm you're not a bot".** YouTube often blocks datacenter IPs. Set `YT_COOKIES` to a
  Netscape cookies.txt exported from a *throwaway* Google account, and/or `YT_PROXY` to a residential proxy.
- **Caches are in memory.** Move `fileIdCache` to Redis or a database so repeat requests stay
  instant after restarts, and so several bot instances can share them.
- Respect copyright and YouTube's Terms of Service.
