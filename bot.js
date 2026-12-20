// YouTube downloader Telegram bot (grammY + yt-dlp + ffmpeg)
// Run: node --env-file=.env bot.js
import { Bot, InlineKeyboard, InputFile } from "grammy";
import { chmod, copyFile, mkdtemp, readdir, rm, stat } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { checkTools, download, probe, updateYtDlp } from "./ytdlp.js";

const { BOT_TOKEN, BOT_API_ROOT, YT_COOKIES, YT_PROXY } = process.env;
if (!BOT_TOKEN) throw new Error("Set BOT_TOKEN in .env");

// The public Bot API lets bots upload up to 50 MB. A self-hosted Bot API server
// (BOT_API_ROOT=http://localhost:8081) raises that to 2000 MB.
const MAX_BYTES = (BOT_API_ROOT ? 2000 : 50) * 1024 * 1024;
// How many downloads run at the same time. Use 1 on a server with 1 GB of RAM.
const MAX_PARALLEL_DOWNLOADS = Math.max(1, Number.parseInt(process.env.MAX_PARALLEL_DOWNLOADS, 10) || 2);
const QUALITIES = [360, 480, 720, 1080];

const bot = new Bot(BOT_TOKEN, BOT_API_ROOT ? { client: { apiRoot: BOT_API_ROOT } } : {});

// yt-dlp writes the cookies file back after every run, and fails if it can't
// (e.g. a read-only Docker volume). So it gets a private, writable copy.
let cookiesCopy;
if (YT_COOKIES) {
  cookiesCopy = path.join(tmpdir(), "yt-bot-cookies.txt");
  await copyFile(YT_COOKIES, cookiesCopy).catch(() => {
    throw new Error(`YT_COOKIES file not found or not readable: ${YT_COOKIES}`);
  });
  await chmod(cookiesCopy, 0o600); // the copy keeps the original's read-only mode otherwise
}

// Extra flags for every yt-dlp call.
const baseArgs = [
  "--no-playlist",
  "--js-runtimes", "node", // yt-dlp needs a JS runtime to solve YouTube's challenges
  ...(cookiesCopy ? ["--cookies", cookiesCopy] : []),
  ...(YT_PROXY ? ["--proxy", YT_PROXY] : []),
];

// Only the 11-character video ID taken from the user's message is passed to
// yt-dlp, never the raw text, so nobody can smuggle in yt-dlp options.
const YT_ID = /(?:youtube\.com\/(?:watch\?(?:.*&)?v=|shorts\/|embed\/|live\/)|youtu\.be\/)([\w-]{11})/;
const videoUrl = (id) => `https://www.youtube.com/watch?v=${id}`;

// ---------- small in-memory caches (use Redis or a DB in production) ----------
const infoCache = new Map(); // videoId -> { title, uploader, duration }
const fileIdCache = new Map(); // "videoId:720" -> Telegram file_id (resend instantly)
function remember(map, key, value, limit = 1000) {
  map.set(key, value);
  if (map.size > limit) map.delete(map.keys().next().value);
}

// ---------- concurrency: N downloads at once, one job per user ----------
let running = 0;
const waiting = [];
const busyUsers = new Set();
async function withSlot(fn) {
  if (running >= MAX_PARALLEL_DOWNLOADS) await new Promise((r) => waiting.push(r));
  else running++;
  try {
    return await fn();
  } finally {
    const next = waiting.shift();
    if (next) next(); // hand our slot straight to the next job
    else running--;
  }
}

// grammY's default polling handles updates one at a time, so long work runs in
// the background and the bot stays responsive for everyone else.
function inBackground(ctx, job) {
  job().catch(async (err) => {
    console.error(err);
    await ctx.reply(friendlyError(err)).catch(() => {});
  });
}

function friendlyError(err) {
  const msg = String(err?.message ?? err);
  if (/confirm you.?re not a bot|Sign in to confirm/i.test(msg))
    return "⚠️ YouTube is blocking this server. The bot owner needs to set up cookies or a proxy.";
  if (/Private video|Video unavailable|members-only/i.test(msg)) return "❌ This video is unavailable.";
  return "❌ Something went wrong. Please try again later.";
}

const pad = (n) => String(n).padStart(2, "0");
const fmtDuration = (s = 0) => {
  const h = Math.floor(s / 3600), m = Math.floor(s / 60) % 60, sec = Math.floor(s % 60);
  return h ? `${h}:${pad(m)}:${pad(sec)}` : `${m}:${pad(sec)}`;
};
const fmtMB = (b) => `${(b / 1024 / 1024).toFixed(b < 10 * 1024 * 1024 ? 1 : 0)} MB`;

// Rough size per quality from yt-dlp's format list (video stream + best audio).
function qualityOptions(info) {
  const formats = info.formats ?? [];
  const audio = formats
    .filter((f) => f.vcodec === "none" && f.acodec !== "none")
    .sort((a, b) => (b.ext === "m4a") - (a.ext === "m4a") || (b.abr ?? 0) - (a.abr ?? 0))[0];
  const audioSize = audio?.filesize ?? audio?.filesize_approx ?? 0;

  return QUALITIES.map((q) => {
    // "res" = the shorter side, so vertical Shorts (1080x1920) count as 1080p.
    const candidates = formats.filter(
      (f) => f.vcodec && f.vcodec !== "none" && f.width && f.height && Math.min(f.width, f.height) === q,
    );
    if (!candidates.length) return null;
    const best = candidates.find((f) => f.vcodec.startsWith("avc1")) ?? candidates[0];
    const size = (best.filesize ?? best.filesize_approx ?? 0) + (best.acodec === "none" ? audioSize : 0);
    return { q, size };
  }).filter(Boolean);
}

// ---------- handlers ----------
bot.command("start", (ctx) =>
  ctx.reply("👋 Send me a YouTube link and I'll send you the video or its audio as MP3."),
);

bot.on("message:text", (ctx) => {
  const id = ctx.message.text.match(YT_ID)?.[1];
  if (!id) return ctx.reply("Please send a YouTube link, e.g. https://youtu.be/dQw4w9WgXcQ");

  inBackground(ctx, async () => {
    await ctx.replyWithChatAction("typing");
    const info = await probe(videoUrl(id), baseArgs);
    if (info.is_live) return ctx.reply("❌ Live streams can't be downloaded.");

    remember(infoCache, id, { title: info.title, uploader: info.uploader, duration: info.duration });

    const kb = new InlineKeyboard();
    const options = qualityOptions(info);
    let hidden = 0;
    for (const { q, size } of options) {
      if (size > MAX_BYTES) { hidden++; continue; }
      kb.text(`🎬 ${q}p${size ? ` · ~${fmtMB(size)}` : ""}`, `dl:${id}:${q}`).row();
    }
    kb.text("🎵 MP3", `dl:${id}:mp3`);

    const caption =
      `🎬 ${info.title}\n👤 ${info.uploader ?? "Unknown"}\n⏱ ${fmtDuration(info.duration)}\n\n` +
      (hidden ? `ℹ️ ${hidden} quality option(s) hidden: over the ${fmtMB(MAX_BYTES)} upload limit.\n` : "") +
      "Choose a format:";

    await ctx
      .replyWithPhoto(`https://i.ytimg.com/vi/${id}/hqdefault.jpg`, { caption, reply_markup: kb })
      .catch(() => ctx.reply(caption, { reply_markup: kb }));
  });
});

bot.callbackQuery(/^dl:([\w-]{11}):(\d+|mp3)$/, async (ctx) => {
  const [, id, quality] = ctx.match;
  const userId = ctx.from.id;
  if (busyUsers.has(userId)) {
    return ctx.answerCallbackQuery({ text: "⏳ Please wait for your current download to finish.", show_alert: true });
  }
  await ctx.answerCallbackQuery();

  const isAudio = quality === "mp3";
  const key = `${id}:${quality}`;
  const meta = infoCache.get(id) ?? {};
  const caption = `${meta.title ?? ""}\n\n🤖 @${ctx.me.username}`.trim();

  // Already uploaded once? Telegram lets us resend by file_id instantly.
  const cached = fileIdCache.get(key);
  if (cached) {
    return isAudio
      ? ctx.replyWithAudio(cached, { caption })
      : ctx.replyWithVideo(cached, { caption, supports_streaming: true });
  }

  busyUsers.add(userId);
  inBackground(ctx, async () => {
    let dir;
    try {
      const status = await ctx.reply(running >= MAX_PARALLEL_DOWNLOADS ? "🕒 In queue…" : "⏳ Starting…");
      const setStatus = (text) => ctx.api.editMessageText(ctx.chat.id, status.message_id, text).catch(() => {});
      dir = await mkdtemp(path.join(tmpdir(), "ytbot-"));

      await withSlot(async () => {
        await setStatus("⬇️ Downloading…");
        let lastEdit = 0;
        await download(videoUrl(id), quality, dir, {
          extraArgs: baseArgs,
          onProgress: (pct) => {
            if (Date.now() - lastEdit < 3000) return; // stay under Telegram's edit rate limit
            lastEdit = Date.now();
            setStatus(`⬇️ Downloading… ${pct}%`);
          },
        });
      });

      const file = path.join(dir, (await readdir(dir))[0]);
      const { size } = await stat(file);
      if (size > MAX_BYTES) {
        return setStatus(`❌ The file is ${fmtMB(size)}; the limit is ${fmtMB(MAX_BYTES)}. Try a lower quality.`);
      }

      await setStatus("📤 Uploading…");
      const action = setInterval(
        () => ctx.replyWithChatAction(isAudio ? "upload_voice" : "upload_video").catch(() => {}),
        4000,
      );
      try {
        const sent = isAudio
          ? await ctx.replyWithAudio(new InputFile(file), {
              caption, title: meta.title, performer: meta.uploader, duration: meta.duration,
            })
          : await ctx.replyWithVideo(new InputFile(file), {
              caption, supports_streaming: true, ...(await probe.media(file)),
            });
        const fileId = (isAudio ? sent.audio : sent.video)?.file_id;
        if (fileId) remember(fileIdCache, key, fileId);
      } finally {
        clearInterval(action);
      }
      await ctx.api.deleteMessage(ctx.chat.id, status.message_id).catch(() => {});
    } finally {
      busyUsers.delete(userId);
      if (dir) await rm(dir, { recursive: true, force: true });
    }
  });
});

// Stale or unknown buttons: stop the loading spinner.
bot.on("callback_query:data", (ctx) => ctx.answerCallbackQuery({ text: "This button has expired." }));

bot.catch((err) => console.error("Bot error:", err));
process.once("SIGINT", () => bot.stop());
process.once("SIGTERM", () => bot.stop());
try {
  const v = await checkTools();
  console.log(`yt-dlp ${v["yt-dlp"]}, ffmpeg ${v.ffmpeg}, ffprobe ${v.ffprobe}`);
} catch (err) {
  console.error(`\n❌ ${err.message}\n`);
  process.exit(1);
}
// YouTube changes often and old yt-dlp versions stop working. The Docker image
// sets YT_DLP_AUTO_UPDATE=1 so yt-dlp updates itself at startup and every day.
if (process.env.YT_DLP_AUTO_UPDATE === "1") {
  const update = () =>
    updateYtDlp()
      .then((msg) => console.log(`yt-dlp update: ${msg}`))
      .catch((err) => console.warn(`yt-dlp update failed: ${err.message}`));
  update();
  setInterval(update, 24 * 60 * 60 * 1000).unref();
}

bot.start({ onStart: (me) => console.log(`Running as @${me.username}`) });
