// Thin wrappers around the yt-dlp and ffprobe command-line tools.
import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

// If there is a "bin" folder next to this file (e.g. with yt-dlp.exe, ffmpeg.exe
// and ffprobe.exe on Windows), use the programs in it before anything on PATH.
const BIN_DIR = path.join(path.dirname(fileURLToPath(import.meta.url)), "bin");
if (existsSync(BIN_DIR)) process.env.PATH = BIN_DIR + path.delimiter + process.env.PATH;

const INSTALL_HELP = {
  "yt-dlp": "Install it: Windows `winget install yt-dlp.yt-dlp`, macOS `brew install yt-dlp`, Linux `pipx install yt-dlp`, or put yt-dlp.exe from https://github.com/yt-dlp/yt-dlp/releases/latest into the bin folder.",
  ffmpeg: "Install it: Windows `winget install Gyan.FFmpeg`, macOS `brew install ffmpeg`, Linux `sudo apt install ffmpeg`, or put ffmpeg.exe and ffprobe.exe from https://www.gyan.dev/ffmpeg/builds/ into the bin folder.",
};
INSTALL_HELP.ffprobe = INSTALL_HELP.ffmpeg;

class MissingToolError extends Error {}

const TEN_MINUTES = 10 * 60 * 1000;

// Runs a command with an argument array (no shell, so no injection) and
// resolves with stdout. onLine gets every output line, e.g. for progress.
export function run(args, { cmd = "yt-dlp", onLine, timeout = TEN_MINUTES } = {}) {
  return new Promise((resolve, reject) => {
    const child = spawn(cmd, args, { timeout, killSignal: "SIGKILL" });
    let stdout = "";
    let stderr = "";
    let partial = "";
    child.stdout.on("data", (chunk) => {
      stdout += chunk;
      if (!onLine) return;
      const lines = (partial + chunk).split(/\r?\n/);
      partial = lines.pop();
      lines.forEach(onLine);
    });
    child.stderr.on("data", (chunk) => (stderr += chunk));
    child.on("error", (err) =>
      reject(
        err.code === "ENOENT"
          ? new MissingToolError(`"${cmd}" was not found. ${INSTALL_HELP[cmd] ?? ""} Then open a NEW terminal so PATH is reloaded.`)
          : err,
      ),
    );
    child.on("close", (code, signal) => {
      if (code === 0) return resolve(stdout);
      const reason = signal ? `killed by ${signal} (timeout?)` : `exit code ${code}`;
      reject(new Error(`${cmd} failed (${reason}): ${stderr.trim().split("\n").slice(-3).join(" | ")}`));
    });
  });
}

// Video metadata (title, duration, formats, ...) without downloading anything.
export async function probe(url, extraArgs = []) {
  return JSON.parse(await run([...extraArgs, "-J", "--", url], { timeout: 60_000 }));
}

// width/height/duration of a downloaded file, so Telegram shows the right aspect ratio.
probe.media = async (file) => {
  const json = JSON.parse(
    await run(
      ["-v", "error", "-select_streams", "v:0", "-show_entries", "stream=width,height:format=duration", "-of", "json", file],
      { cmd: "ffprobe", timeout: 30_000 },
    ),
  );
  const s = json.streams?.[0] ?? {};
  return { width: s.width, height: s.height, duration: Math.round(Number(json.format?.duration) || 0) };
};

// Downloads `url` into the empty folder `dir`. quality: 360/480/720/1080 or "mp3".
// onProgress(percent) is called while downloading.
export function download(url, quality, dir, { extraArgs = [], onProgress = () => {} } = {}) {
  const formatArgs =
    quality === "mp3"
      ? ["-f", "ba/b", "-x", "--audio-format", "mp3", "--embed-metadata"]
      : [
          "-f", "bv*+ba/b",
          // prefer the chosen resolution, then H.264 + AAC (plays inline on every Telegram client)
          "-S", `res:${quality},vcodec:h264,acodec:aac`,
          "--merge-output-format", "mp4",
        ];
  const progressTemplate =
    "download:PROGRESS %(progress.downloaded_bytes)s %(progress.total_bytes,progress.total_bytes_estimate)s";
  return run(
    [...extraArgs, ...formatArgs, "-o", path.join(dir, "%(id)s.%(ext)s"), "--newline", "--progress-template", progressTemplate, "--", url],
    {
      onLine: (line) => {
        const m = line.match(/^PROGRESS (\d+) (\d+(?:\.\d+)?)/);
        if (m) onProgress(Math.min(100, Math.floor((Number(m[1]) / Number(m[2])) * 100)));
      },
    },
  );
}

// Fails fast at startup with an install hint if yt-dlp, ffmpeg or ffprobe is missing.
export async function checkTools() {
  const versions = {};
  for (const [cmd, flag] of [["yt-dlp", "--version"], ["ffmpeg", "-version"], ["ffprobe", "-version"]]) {
    const out = await run([flag], { cmd, timeout: 30_000 });
    versions[cmd] = out.split("\n")[0].replace(/^ff\w+ version (\S+).*/, "$1").trim();
  }
  return versions;
}

// Updates the yt-dlp program itself (official standalone builds only).
// Resolves with yt-dlp's last output line, e.g. "yt-dlp is up to date (...)".
export async function updateYtDlp() {
  const out = await run(["-U"], { timeout: 120_000 });
  return out.trim().split("\n").pop();
}
