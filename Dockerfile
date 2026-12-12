# YouTube downloader Telegram bot: Node.js + yt-dlp + ffmpeg.
# Works on ARM (Oracle Ampere) and x86.
FROM node:24-slim

# ffmpeg merges video + audio and makes MP3s; curl downloads yt-dlp.
RUN apt-get update \
 && apt-get install -y --no-install-recommends ffmpeg ca-certificates curl \
 && rm -rf /var/lib/apt/lists/*

# yt-dlp's standalone build for this CPU. It lives in a folder owned by the
# "node" user so the bot can update it with `yt-dlp -U` while running.
RUN case "$(dpkg --print-architecture)" in \
      arm64) asset=yt-dlp_linux_aarch64 ;; \
      amd64) asset=yt-dlp_linux ;; \
      *) echo "Unsupported CPU: $(dpkg --print-architecture)" >&2; exit 1 ;; \
    esac \
 && mkdir /opt/yt-dlp \
 && curl -fsSL "https://github.com/yt-dlp/yt-dlp/releases/latest/download/$asset" -o /opt/yt-dlp/yt-dlp \
 && chmod 755 /opt/yt-dlp/yt-dlp \
 && chown -R node:node /opt/yt-dlp \
 && /opt/yt-dlp/yt-dlp --version
ENV PATH=/opt/yt-dlp:$PATH

WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --omit=dev && npm cache clean --force
COPY *.js ./

USER node
# YT_DLP_AUTO_UPDATE: update yt-dlp at startup and every 24 hours.
ENV NODE_ENV=production YT_DLP_AUTO_UPDATE=1
CMD ["node", "bot.js"]
