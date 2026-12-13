import path from "path";
import os from "os";
import crypto from "crypto";
import http from "http";
import { exec, execFile, spawn } from "child_process";
import fs from "fs";
import { createRequire } from "module";
import url from "url";
import net from "net";

const require = createRequire(import.meta.url);
const __filename = url.fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

function resolveAsarUnpacked(binPath) {
  if (!binPath) return binPath;
  return binPath.replace(/app\.asar([\\/])/i, "app.asar.unpacked$1");
}

let defaultFfprobePath = "ffprobe";
let defaultFfmpegPath = "ffmpeg";
try {
  defaultFfprobePath = resolveAsarUnpacked(require("@ffprobe-installer/ffprobe").path) || "ffprobe";
} catch {}
try {
  defaultFfmpegPath = resolveAsarUnpacked(require("@ffmpeg-installer/ffmpeg").path) || "ffmpeg";
} catch {}

const ffprobe = { path: defaultFfprobePath };
const ffmpegInstaller = { path: defaultFfmpegPath };

function resolveBundledMediaBinaries(resourcesPath) {
  const roots = [resourcesPath, process.resourcesPath].filter(Boolean);
  for (const r of roots) {
    const bundledFfmpeg = path.join(r, "ffmpeg", "ffmpeg.exe");
    const bundledFfprobe = path.join(r, "ffmpeg", "ffprobe.exe");
    if (fs.existsSync(bundledFfmpeg)) ffmpegInstaller.path = bundledFfmpeg;
    if (fs.existsSync(bundledFfprobe)) ffprobe.path = bundledFfprobe;
  }
}
resolveBundledMediaBinaries(process.resourcesPath);

let activeServerOrigin = "http://127.0.0.1:3000";
const activeCleanupCallbacks = new Set();

export function cleanupCloudStreamProcesses() {
  for (const fn of activeCleanupCallbacks) {
    try { fn(); } catch {}
  }
}

export function registerCloudStreamMiddlewares(middlewares, options = {}) {
  if (options.origin) activeServerOrigin = options.origin;
  if (options.resourcesPath) resolveBundledMediaBinaries(options.resourcesPath);
  const server = {
    middlewares: {
      use(route, handler) {
        if (typeof route === "string" && typeof handler === "function") {
          middlewares.use(route, handler);
        }
      },
    },
  };

function isPortOpen(port, host = "127.0.0.1", timeoutMs = 350) {
  return new Promise((resolve) => {
    const sock = new net.Socket();
    sock.setTimeout(timeoutMs);
    sock.on("connect", () => {
      sock.destroy();
      resolve(true);
    });
    sock.on("error", () => {
      sock.destroy();
      resolve(false);
    });
    sock.on("timeout", () => {
      sock.destroy();
      resolve(false);
    });
    sock.connect(port, host);
  });
}

const isElectron = process.env.ELECTRON === "true";

let rcloneIdMap = {};
function loadRcloneIdMap() {
  const mapPath = path.join(os.tmpdir(), "kinnema_rclone_id_map.json");
  if (fs.existsSync(mapPath)) {
    try {
      rcloneIdMap = JSON.parse(fs.readFileSync(mapPath, "utf8"));
    } catch {}
  }
}
loadRcloneIdMap();

function getRcloneBinary() {
  const candidates = [
    ...(process.resourcesPath ? [path.join(process.resourcesPath, "rclone", "rclone.exe")] : []),
    path.resolve(process.cwd(), "rclone", "rclone.exe"),
    path.resolve(process.cwd(), "..", "rclone", "rclone.exe"),
    "E:\\Cloud streaming Player\\rclone\\rclone.exe",
    "E:\\Cloud streaming Player\\CloudPlayX-0.7.0-win-x64\\tools\\rclone\\rclone.exe",
    path.join(process.env.LOCALAPPDATA || "", "Programs", "rclone", "rclone.exe"),
    "rclone"
  ];
  for (const c of candidates) {
    if (fs.existsSync(c)) return c;
  }
  return "rclone";
}

let idMapRefreshPromise = null;
function refreshRcloneIdMap() {
  if (idMapRefreshPromise) return idMapRefreshPromise;
  idMapRefreshPromise = new Promise((resolve) => {
    const bin = getRcloneBinary();
    execFile(bin, ["lsjson", "-R", "gdrive:", "--max-depth", "6"], { maxBuffer: 30 * 1024 * 1024, timeout: 45000 }, (err, stdout) => {
      if (!err && stdout) {
        try {
          const jsonStart = stdout.indexOf("[");
          if (jsonStart !== -1) {
            const items = JSON.parse(stdout.slice(jsonStart));
            items.forEach((i) => {
              if (i.ID && i.Path) rcloneIdMap[i.ID] = i.Path;
            });
            const mapPath = path.join(os.tmpdir(), "kinnema_rclone_id_map.json");
            fs.writeFileSync(mapPath, JSON.stringify(rcloneIdMap, null, 2), "utf8");
          }
        } catch {}
      }
      idMapRefreshPromise = null;
      resolve(rcloneIdMap);
    });
  });
  return idMapRefreshPromise;
}

async function resolveDirectVideoUrl(rawUrl) {
  if (!rawUrl) return "";

  let processed = rawUrl;
  if (processed.startsWith("http://127.0.0.1:8080") || processed.startsWith("http://localhost:8080")) {
    let pathname = decodeURIComponent(url.parse(processed).pathname || "").replace(/^\/+/, "");
    if (pathname) {
      for (const [id, fullPath] of Object.entries(rcloneIdMap)) {
        if (fullPath === pathname || fullPath.endsWith("/" + pathname) || pathname.endsWith(path.basename(fullPath))) {
          const relPath = fullPath.split("/").map(encodeURIComponent).join("/");
          return `http://127.0.0.1:8080/${relPath}`;
        }
      }
    }
    return processed;
  }

  const gdriveMatch =
    processed.match(/\/drive\/v3\/files\/([a-zA-Z0-9_-]+)/) ||
    processed.match(/\/(?:file\/)?d\/([a-zA-Z0-9_-]+)/) ||
    processed.match(/[?&]id=([a-zA-Z0-9_-]+)/);

  if (gdriveMatch && gdriveMatch[1] && rcloneIdMap[gdriveMatch[1]]) {
    const relPath = rcloneIdMap[gdriveMatch[1]].split("/").map(encodeURIComponent).join("/");
    return `http://127.0.0.1:8080/${relPath}`;
  }

  // Rewrite local dev proxy URLs to full HTTPS
  if (processed.startsWith("/google-proxy")) {
    processed = "https://www.googleapis.com" + processed.replace(/^\/google-proxy/, "");
  } else if (processed.startsWith("/")) {
    processed = activeServerOrigin + processed;
  }

  // Strip dead/expired Google Cloud API keys (AIza...)
  if (processed.includes("key=AIza")) {
    processed = processed.replace(/([?&])key=AIza[^&]+(&|$)/, "$1").replace(/[?&]$/, "");
  }

  // Preserve authenticated API stream URLs (only when actual OAuth access_token is present)
  if (processed.includes("access_token")) {
    return processed;
  }

  if (gdriveMatch && gdriveMatch[1]) {
    const fileId = gdriveMatch[1];
    const exportUrl = `https://drive.google.com/uc?export=download&id=${fileId}&confirm=t`;
    try {
      const res = await fetch(exportUrl, {
        headers: {
          "User-Agent":
            "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36",
        },
        redirect: "follow",
      });
      if (res.ok && res.url) {
        return res.url;
      }
    } catch (err) {
      // fallback
    }
    return `https://drive.usercontent.google.com/download?id=${fileId}&export=download&confirm=t`;
  }
  return processed;
}

      const getRcloneConfigPath = () => {
        return path.join(process.env.APPDATA || os.homedir(), "rclone", "rclone.conf");
      };

      let cachedRcloneToken = "";
      let cachedRcloneExpiry = 0;
      let isRefreshingRcloneToken = false;

      const getActiveRcloneToken = async () => {
        try {
          if (cachedRcloneToken && Date.now() < cachedRcloneExpiry - 120000) {
            return cachedRcloneToken;
          }
          const configPath = getRcloneConfigPath();
          if (!fs.existsSync(configPath)) return "";
          let conf = fs.readFileSync(configPath, "utf8");
          if (!conf.includes("[gdrive]") || !conf.includes("type = drive")) return "";

          let tokenMatch = conf.match(/token\s*=\s*(\{.*?\})/);
          let tokenObj = tokenMatch ? JSON.parse(tokenMatch[1]) : null;

          const expiryMs = tokenObj?.expiry ? new Date(tokenObj.expiry).getTime() : 0;
          const isHardExpired = expiryMs > 0 && (expiryMs - Date.now() < 30000);
          const isNearExpiry = expiryMs > 0 && (expiryMs - Date.now() < 180000);

          if (isHardExpired && tokenObj?.refresh_token) {
            // Token is expired: await quick Rclone token refresh (~800ms) so FFmpeg never gets 401 Unauthorized
            const bin = getRcloneBinary();
            await new Promise((resolve) => {
              execFile(bin, ["about", "gdrive:"], { timeout: 10000 }, () => resolve());
            });
            conf = fs.readFileSync(configPath, "utf8");
            tokenMatch = conf.match(/token\s*=\s*(\{.*?\})/);
            tokenObj = tokenMatch ? JSON.parse(tokenMatch[1]) : tokenObj;
          } else if (isNearExpiry && tokenObj?.refresh_token && !isRefreshingRcloneToken) {
            isRefreshingRcloneToken = true;
            const bin = getRcloneBinary();
            execFile(bin, ["about", "gdrive:"], { timeout: 15000 }, () => {
              isRefreshingRcloneToken = false;
            });
          }
          if (tokenObj?.access_token) {
            cachedRcloneToken = tokenObj.access_token;
            cachedRcloneExpiry = tokenObj.expiry ? new Date(tokenObj.expiry).getTime() : Date.now() + 3000000;
            return cachedRcloneToken;
          }
          return "";
        } catch (e) {
          return "";
        }
      };

      // Fast small test before token stream with 5-minute in-memory verification cache
      const tokenTestCache = new Map();

      async function testGoogleTokenSmallTest(fileId, token) {
        if (!token || !fileId) return false;
        const cacheKey = `${token.slice(-15)}_${fileId}`;
        const cached = tokenTestCache.get(cacheKey);
        if (cached && Date.now() - cached.timestamp < 300000) {
          return cached.valid;
        }

        try {
          const controller = new AbortController();
          const timer = setTimeout(() => controller.abort(), 5000); // 5s verification test
          const res = await fetch(`https://www.googleapis.com/drive/v3/files/${fileId}?fields=id`, {
            headers: { Authorization: `Bearer ${token}` },
            signal: controller.signal,
          });
          clearTimeout(timer);
          const valid = res.ok;
          tokenTestCache.set(cacheKey, { valid, timestamp: Date.now() });
          return valid;
        } catch {
          tokenTestCache.set(cacheKey, { valid: false, timestamp: Date.now() });
          return false;
        }
      }

      async function resolveStreamProbeTarget(rawVideoUrl, queryObj) {
        let streamUrl = await resolveDirectVideoUrl(rawVideoUrl);
        if (streamUrl.startsWith("/")) {
          streamUrl = activeServerOrigin + streamUrl;
        }

        let authToken = queryObj.token ? decodeURIComponent(queryObj.token) : "";
        const tokenMatch = rawVideoUrl.match(/[?&]access_token=([^&]+)/);
        if (tokenMatch) {
          authToken = decodeURIComponent(tokenMatch[1]);
        }
        if (!authToken) {
          authToken = await getActiveRcloneToken();
        }

        const gdriveMatch =
          rawVideoUrl.match(/\/drive\/v3\/files\/([a-zA-Z0-9_-]+)/) ||
          rawVideoUrl.match(/\/(?:file\/)?d\/([a-zA-Z0-9_-]+)/) ||
          rawVideoUrl.match(/[?&]id=([a-zA-Z0-9_-]+)/);

        let probeTargetUrl = streamUrl
          .replace(/([?&])access_token=[^&]+(&|$)/, "$1")
          .replace(/[?&]$/, "");

        const rcloneAlive = await getFastRcloneAlive();
        const probeFileId = (queryObj.fileId || "").toString().trim() || (gdriveMatch && gdriveMatch[1]) || "";

        if (Object.keys(rcloneIdMap).length === 0) {
          loadRcloneIdMap();
          if (rcloneAlive && Object.keys(rcloneIdMap).length === 0) {
            await Promise.race([refreshRcloneIdMap(), new Promise((r) => setTimeout(r, 5000))]);
          }
        }

        if (rcloneAlive && probeFileId && rcloneIdMap[probeFileId]) {
          const relPath = rcloneIdMap[probeFileId].split("/").map(encodeURIComponent).join("/");
          probeTargetUrl = `http://127.0.0.1:8080/${relPath}`;
        }

        if (rawVideoUrl.startsWith("blomp://") || rawVideoUrl.includes("/api/blomp-range-proxy")) {
          const parsedQuery = rawVideoUrl.includes("/api/blomp-range-proxy") ? url.parse(rawVideoUrl, true).query : {};
          const rawBlompPath = rawVideoUrl.startsWith("blomp://")
            ? rawVideoUrl.slice("blomp://".length)
            : (parsedQuery.path || "").toString();
          const { email: blompAccountEmail, objPath: blompObjPath } = parseBlompTarget(rawBlompPath, (parsedQuery.account || "").toString());
          const blompPort = await ensureBlompRcloneHttpServer(blompAccountEmail);
          let rcloneBlompAlive = false;
          if (blompPort) {
            for (let i = 0; i < 16; i++) {
              if (await isPortOpen(blompPort)) {
                rcloneBlompAlive = true;
                break;
              }
              await new Promise((r) => setTimeout(r, 250));
            }
          }
          if (rcloneBlompAlive) {
            const safeBlompPath = blompObjPath.split("/").map(encodeURIComponent).join("/");
            probeTargetUrl = `http://127.0.0.1:${blompPort}/${safeBlompPath}`;
          } else {
            const acctParam = blompAccountEmail ? `&account=${encodeURIComponent(blompAccountEmail)}` : "";
            probeTargetUrl = `${activeServerOrigin}/api/blomp-range-proxy?path=${encodeURIComponent(blompObjPath)}${acctParam}`;
          }
          authToken = "";
        } else if (rawVideoUrl.startsWith("onedrive://")) {
          const odPath = rawVideoUrl.slice("onedrive://".length).replace(/^\/+/, "");
          ensureOnedriveRcloneHttpServer();
          for (let i = 0; i < 16; i++) {
            if (await isPortOpen(8082)) break;
            await new Promise((r) => setTimeout(r, 250));
          }
          const safeOdPath = odPath.split("/").map(encodeURIComponent).join("/");
          probeTargetUrl = `http://127.0.0.1:8082/${safeOdPath}`;
          authToken = "";
        } else if (rawVideoUrl.startsWith("terabox://")) {
          const tbPath = rawVideoUrl.slice("terabox://".length);
          const tbCfg = loadSavedTeraboxConfig();
          const cleanTbPath = tbPath.startsWith("/") ? tbPath : `/${tbPath}`;
          if (tbCfg?.mode === "cookie" && tbCfg?.cookie) {
            probeTargetUrl = `${activeServerOrigin}/api/terabox-hls?path=${encodeURIComponent(cleanTbPath)}`;
          } else {
            probeTargetUrl = `${activeServerOrigin}/api/terabox-range-proxy?path=${encodeURIComponent(cleanTbPath)}`;
          }
          authToken = "";
        } else if (probeTargetUrl.includes("127.0.0.1:8080") || probeTargetUrl.includes("localhost:8080")) {
          let headOk = false;
          try {
            const hRes = await fetch(probeTargetUrl, { method: "HEAD" });
            headOk = hRes.ok;
          } catch {}
          if (!headOk && probeFileId) {
            if (!rcloneIdMap[probeFileId] && rcloneAlive) {
              await Promise.race([refreshRcloneIdMap(), new Promise((r) => setTimeout(r, 4000))]);
              if (rcloneIdMap[probeFileId]) {
                const relPath = rcloneIdMap[probeFileId].split("/").map(encodeURIComponent).join("/");
                const retryUrl = `http://127.0.0.1:8080/${relPath}`;
                try {
                  const rRes = await fetch(retryUrl, { method: "HEAD" });
                  if (rRes.ok) {
                    probeTargetUrl = retryUrl;
                    headOk = true;
                  }
                } catch {}
              }
            }
            if (!headOk && authToken) {
              probeTargetUrl = `https://www.googleapis.com/drive/v3/files/${probeFileId}?alt=media&supportsAllDrives=true`;
            }
          }
        } else if (probeFileId) {
          if (rcloneAlive && !rcloneIdMap[probeFileId]) {
            await Promise.race([refreshRcloneIdMap(), new Promise((r) => setTimeout(r, 4000))]);
          }
          if (rcloneAlive && rcloneIdMap[probeFileId]) {
            const relPath = rcloneIdMap[probeFileId].split("/").map(encodeURIComponent).join("/");
            probeTargetUrl = `http://127.0.0.1:8080/${relPath}`;
          } else if (authToken) {
            probeTargetUrl = `https://www.googleapis.com/drive/v3/files/${probeFileId}?alt=media&supportsAllDrives=true`;
          } else {
            probeTargetUrl = `https://drive.usercontent.google.com/download?id=${probeFileId}&export=download&confirm=t`;
          }
        }

        return { streamUrl, probeTargetUrl, authToken };
      }

      const subtitleTrackCache = new Map();

      server.middlewares.use("/api/subtitle-track", async (req, res) => {
        const parsed = url.parse(req.url, true);
        const rawVideoUrl = parsed.query.url;
        const subIndex = Math.max(0, parseInt((parsed.query.sub || "0").toString(), 10) || 0);
        const startSec = Math.max(0, Math.floor(parseFloat((parsed.query.start || parsed.query.t || "0").toString()) || 0));
        const durSec = Math.min(300, Math.max(30, parseInt((parsed.query.dur || "60").toString(), 10) || 60));

        if (!rawVideoUrl) {
          res.statusCode = 400;
          return res.end("WEBVTT\n\n");
        }

        const cacheKey = `${rawVideoUrl}_s${subIndex}_start${startSec}_dur${durSec}`;
        if (subtitleTrackCache.has(cacheKey)) {
          res.setHeader("Content-Type", "text/vtt; charset=utf-8");
          res.setHeader("Access-Control-Allow-Origin", "*");
          return res.end(subtitleTrackCache.get(cacheKey));
        }

        try {
          const { probeTargetUrl, authToken } = await resolveStreamProbeTarget(rawVideoUrl, parsed.query);
          const args = [
            "-user_agent",
            "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36",
          ];
          if (authToken && probeTargetUrl.includes("googleapis.com/drive/v3/files")) {
            args.push("-headers", `Authorization: Bearer ${authToken}\r\n`);
          }
          if (startSec > 0) {
            args.push("-ss", startSec.toString());
          }
          args.push(
            "-i",
            probeTargetUrl,
            "-t",
            durSec.toString(),
            "-vn",
            "-an",
            "-map",
            `0:s:${subIndex}`,
            "-c:s",
            "webvtt",
            "-f",
            "webvtt",
            "pipe:1"
          );

          const subProc = spawn(ffmpegInstaller.path, args, {
            stdio: ["ignore", "pipe", "ignore"],
            windowsHide: true,
          });
          let vttOut = "";
          subProc.stdout.on("data", (chunk) => {
            vttOut += chunk.toString("utf8");
          });
          const softKillTimer = setTimeout(() => {
            try { subProc.kill("SIGKILL"); } catch {}
          }, 20000);
          subProc.on("close", () => {
            clearTimeout(softKillTimer);
            res.setHeader("Content-Type", "text/vtt; charset=utf-8");
            res.setHeader("Access-Control-Allow-Origin", "*");
            if (vttOut && vttOut.includes("-->")) {
              subtitleTrackCache.set(cacheKey, vttOut);
              return res.end(vttOut);
            }
            return res.end("WEBVTT\n\n");
          });
          subProc.on("error", () => {
            clearTimeout(softKillTimer);
            if (!res.headersSent) {
              res.setHeader("Content-Type", "text/vtt; charset=utf-8");
              res.end("WEBVTT\n\n");
            }
          });
        } catch {
          res.setHeader("Content-Type", "text/vtt; charset=utf-8");
          return res.end("WEBVTT\n\n");
        }
      });

      server.middlewares.use("/api/probe-video", async (req, res) => {
        const parsed = url.parse(req.url, true);
        const rawVideoUrl = parsed.query.url;

        if (!rawVideoUrl) {
          res.statusCode = 400;
          res.setHeader("Content-Type", "application/json");
          return res.end(JSON.stringify({ error: "Missing video url parameter" }));
        }

        const { streamUrl, probeTargetUrl, authToken } = await resolveStreamProbeTarget(rawVideoUrl, parsed.query);

        const args = [
          "-user_agent",
          "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36",
        ];

        if (authToken && probeTargetUrl.includes("googleapis.com/drive/v3/files")) {
          args.push("-headers", `Authorization: Bearer ${authToken}\r\n`);
        }

        args.push(
          "-v",
          "error",
          "-show_entries",
          "stream=index,codec_name,codec_type,width,height,r_frame_rate,bit_rate,pix_fmt,color_space,channels,channel_layout:stream_tags=language,title",
          "-show_entries",
          "format=duration,size,bit_rate,format_name",
          "-of",
          "json",
          probeTargetUrl
        );

        const runFfprobe = (attempt) => {
          execFile(ffprobe.path, args, { timeout: 30000 }, (error, stdout) => {
            if (error) {
              if (attempt < 1) {
                setTimeout(() => runFfprobe(attempt + 1), 1500);
                return;
              }
              res.setHeader("Content-Type", "application/json");
              res.statusCode = 500;
              return res.end(JSON.stringify({ error: error.message }));
            }
            res.setHeader("Content-Type", "application/json");
            try {
              const data = JSON.parse(stdout);
            const videoStream = (data.streams || []).find((s) => s.codec_type === "video") || {};
            const audioStreams = (data.streams || []).filter((s) => s.codec_type === "audio");
            const audioStream = audioStreams[0] || {};
            const format = data.format || {};

            const audioTracks = audioStreams.map((s, idx) => {
              const lang = s.tags?.language || s.tags?.LANGUAGE || "";
              const title = s.tags?.title || s.tags?.TITLE || "";
              let label = title || "";
              if (!label && lang) {
                const langMap = {
                  hin: "Hindi",
                  eng: "English",
                  jpn: "Japanese",
                  tam: "Tamil",
                  tel: "Telugu",
                  kor: "Korean",
                  spa: "Spanish",
                  fre: "French",
                  ger: "German",
                  ita: "Italian",
                  rus: "Russian",
                };
                label = langMap[lang.toLowerCase()] || lang.toUpperCase();
              }
              if (!label) {
                label = `Audio Track ${idx + 1}`;
              }
              const ch = s.channels === 6 ? "5.1 Surround" : s.channels === 8 ? "7.1 Surround" : s.channels ? `${s.channels}ch` : "Stereo";
              return {
                index: s.index,
                audioIndex: idx,
                codec: s.codec_name ? s.codec_name.toUpperCase() : "AAC",
                language: lang || "und",
                title: `${label} (${s.codec_name ? s.codec_name.toUpperCase() : "AAC"}, ${ch})`,
                channels: ch,
              };
            });

            const subtitleStreams = (data.streams || []).filter((s) => s.codec_type === "subtitle");
            const subtitleTracks = subtitleStreams.map((s, idx) => {
              const lang = s.tags?.language || s.tags?.LANGUAGE || "";
              const title = s.tags?.title || s.tags?.TITLE || "";
              const langMap = {
                hin: "Hindi",
                eng: "English",
                jpn: "Japanese",
                tam: "Tamil",
                tel: "Telugu",
                kor: "Korean",
                spa: "Spanish",
                fre: "French",
                ger: "German",
                ita: "Italian",
                rus: "Russian",
              };
              const baseLabel = title || (lang ? langMap[lang.toLowerCase()] || lang.toUpperCase() : `Subtitle ${idx + 1}`);
              const codec = (s.codec_name || "srt").toUpperCase();
              const isTextBased = /^(subrip|srt|ass|ssa|webvtt|mov_text|text)$/i.test(s.codec_name || "");
              return {
                index: s.index,
                subtitleIndex: idx,
                codec,
                language: lang || "und",
                title: `${baseLabel} (${codec})`,
                isTextBased,
              };
            });

            const width = videoStream.width || 0;
            const height = videoStream.height || 0;
            let resolution = "1080p FHD";
            if (width >= 3800 || height >= 2100) resolution = "4K UHD HDR";
            else if (width >= 1900 || height >= 1050) resolution = "1080p FHD";
            else if (width >= 1200 || height >= 700) resolution = "720p HD";
            else if (width > 0) resolution = "SD";

            let fps = videoStream.r_frame_rate || "30.00 fps";
            if (fps.includes("/")) {
              const [num, den] = fps.split("/").map(Number);
              if (den) fps = (num / den).toFixed(2) + " fps";
            }

            let bitrate = videoStream.bit_rate
              ? (parseInt(videoStream.bit_rate) / 1000000).toFixed(2) + " Mbps"
              : format.bit_rate
              ? (parseInt(format.bit_rate) / 1000000).toFixed(2) + " Mbps"
              : "Dynamic";

            let runtime = undefined;
            let durationSeconds = undefined;
            if (format.duration) {
              durationSeconds = parseFloat(format.duration);
              const mins = Math.floor(parseFloat(format.duration) / 60);
              const secs = Math.floor(parseFloat(format.duration) % 60);
              runtime = `${mins}m ${secs}s`;
            }

            let fileSize = format.size
              ? (parseInt(format.size) / (1024 * 1024)).toFixed(1) + " MB"
              : undefined;

            res.statusCode = 200;
            res.end(
              JSON.stringify({
                resolution,
                width,
                height,
                codec: videoStream.codec_name?.toUpperCase() || "H.264",
                pixFmt: videoStream.pix_fmt,
                fps,
                bitrate,
                colorSpace: videoStream.color_space,
                audioCodec: audioStream.codec_name?.toUpperCase() || "AAC",
                channels: audioStream.channels ? `${audioStream.channels}ch` : "Stereo 2ch",
                runtime,
                durationSeconds,
                fileSize,
                streamUrl: streamUrl,
                audioTracks,
                subtitleTracks,
              })
            );
          } catch (e) {
            console.error("Probe processing error:", e);
            res.statusCode = 500;
            res.end(JSON.stringify({ error: e.message || "Parse error" }));
          }
          });
        };
        runFfprobe(0);
      });

      async function resolveCloudVlcUrl(rawVideoUrl) {
        let streamUrl = await resolveDirectVideoUrl(rawVideoUrl);
        if (streamUrl.startsWith("/")) {
          streamUrl = activeServerOrigin + streamUrl;
        }

        if (rawVideoUrl.startsWith("blomp://")) {
          const { email: blompAccountEmail, objPath: blompPath } = parseBlompTarget(rawVideoUrl.slice("blomp://".length));
          const encodedBlompPath = blompPath.split("/").map(encodeURIComponent).join("/");
          const blompPort = await ensureBlompRcloneHttpServer(blompAccountEmail);
          let blompRcloneAlive = false;
          if (blompPort) {
            for (let i = 0; i < 16; i++) {
              if (await isPortOpen(blompPort)) {
                blompRcloneAlive = true;
                break;
              }
              await new Promise((r) => setTimeout(r, 250));
            }
          }
          const acctParam = blompAccountEmail ? `&account=${encodeURIComponent(blompAccountEmail)}` : "";
          streamUrl = blompRcloneAlive
            ? `http://127.0.0.1:${blompPort}/${encodedBlompPath}`
            : `${activeServerOrigin}/api/blomp-range-proxy?path=${encodeURIComponent(blompPath)}${acctParam}`;
        } else if (rawVideoUrl.startsWith("onedrive://")) {
          const odPath = rawVideoUrl.slice("onedrive://".length).replace(/^\/+/, "");
          ensureOnedriveRcloneHttpServer();
          for (let i = 0; i < 16; i++) {
            if (await isPortOpen(8082)) break;
            await new Promise((r) => setTimeout(r, 250));
          }
          streamUrl = `http://127.0.0.1:8082/${odPath.split("/").map(encodeURIComponent).join("/")}`;
        } else if (rawVideoUrl.startsWith("terabox://")) {
          const tbPath = rawVideoUrl.slice("terabox://".length);
          const tbCfg = loadSavedTeraboxConfig();
          const cleanTbPath = tbPath.startsWith("/") ? tbPath : `/${tbPath}`;
          if (tbCfg?.mode === "cookie" && tbCfg?.cookie) {
            streamUrl = `${activeServerOrigin}/api/terabox-hls?path=${encodeURIComponent(cleanTbPath)}`;
          } else {
            streamUrl = `${activeServerOrigin}/api/terabox-range-proxy?path=${encodeURIComponent(cleanTbPath)}`;
          }
        } else if (rawVideoUrl.startsWith("webdav://")) {
          streamUrl = "http://" + rawVideoUrl.slice("webdav://".length);
        }

        const gdriveMatch =
          rawVideoUrl.match(/\/drive\/v3\/files\/([a-zA-Z0-9_-]+)/) ||
          rawVideoUrl.match(/\/(?:file\/)?d\/([a-zA-Z0-9_-]+)/) ||
          rawVideoUrl.match(/[?&]id=([a-zA-Z0-9_-]+)/);

        if (gdriveMatch && gdriveMatch[1]) {
          const fileId = gdriveMatch[1];
          ensureRcloneHttpServer();
          for (let i = 0; i < 16; i++) {
            if (await isPortOpen(8080)) break;
            await new Promise((r) => setTimeout(r, 250));
          }
          const rcloneAlive = await isPortOpen(8080);
          if (rcloneAlive && Object.keys(rcloneIdMap).length === 0) {
            loadRcloneIdMap();
          }
          if (rcloneAlive && !rcloneIdMap[fileId]) {
            await Promise.race([refreshRcloneIdMap(), new Promise((r) => setTimeout(r, 4000))]);
          }
          if (rcloneAlive && rcloneIdMap[fileId]) {
            const relPath = rcloneIdMap[fileId].split("/").map(encodeURIComponent).join("/");
            streamUrl = `http://127.0.0.1:8080/${relPath}`;
          }
        }

        return streamUrl;
      }

      function getLanIpAddress() {
        try {
          const nets = os.networkInterfaces();
          let fallback = "";
          for (const [name, addrs] of Object.entries(nets)) {
            if (!Array.isArray(addrs)) continue;
            const isVirtual = /vethernet|wsl|virtualbox|vmware|hyper-v|docker|loopback|tailscale|zerotier/i.test(name);
            for (const netInfo of addrs) {
              if (netInfo.family === "IPv4" && !netInfo.internal && !netInfo.address.startsWith("169.254.")) {
                if (!isVirtual && (/^(192\.168\.|10\.|172\.(1[6-9]|2\d|3[01])\.)/.test(netInfo.address))) {
                  return netInfo.address;
                }
                if (!fallback) fallback = netInfo.address;
              }
            }
          }
          return fallback;
        } catch {
          return "";
        }
      }

      function toLanAccessibleUrl(streamUrl) {
        if (!streamUrl || typeof streamUrl !== "string") return streamUrl;
        const lanIp = getLanIpAddress();
        if (!lanIp) return streamUrl;
        let serverPort = "3000";
        try {
          const addr = server.httpServer && typeof server.httpServer.address === "function" ? server.httpServer.address() : null;
          if (addr && typeof addr === "object" && addr.port) {
            serverPort = String(addr.port);
          } else if (activeServerOrigin) {
            serverPort = new URL(activeServerOrigin).port || "3000";
          }
        } catch {}
        const localServerPrefix1 = `http://127.0.0.1:${serverPort}`;
        const localServerPrefix2 = `http://localhost:${serverPort}`;
        if (streamUrl.startsWith(localServerPrefix1) || streamUrl.startsWith(localServerPrefix2)) {
          return streamUrl.replace(/^http:\/\/(127\.0\.0\.1|localhost):(\d+)/i, `http://${lanIp}:$2`);
        }
        if (/^http:\/\/(127\.0\.0\.1|localhost):\d+/i.test(streamUrl)) {
          return `http://${lanIp}:${serverPort}/api/lan-stream?target=${encodeURIComponent(streamUrl)}`;
        }
        return streamUrl;
      }

      server.middlewares.use("/api/lan-stream", (req, res) => {
        const parsed = url.parse(req.url, true);
        const target = (parsed.query.target || "").toString().trim();
        if (!/^http:\/\/(127\.0\.0\.1|localhost):\d+\//i.test(target)) {
          res.statusCode = 400;
          return res.end("Invalid LAN stream target");
        }
        let targetUrl;
        try {
          targetUrl = new URL(target);
        } catch {
          res.statusCode = 400;
          return res.end("Malformed target URL");
        }

        const headers = {};
        if (req.headers.range) headers.Range = req.headers.range;
        const proxyReq = http.request(
          {
            hostname: "127.0.0.1",
            port: Number(targetUrl.port),
            path: targetUrl.pathname + targetUrl.search,
            method: req.method === "HEAD" ? "HEAD" : "GET",
            headers,
          },
          (upRes) => {
            const outHeaders = {
              "Accept-Ranges": upRes.headers["accept-ranges"] || "bytes",
              "Content-Type": upRes.headers["content-type"] || "application/octet-stream",
              "Access-Control-Allow-Origin": "*",
            };
            if (upRes.headers["content-length"]) outHeaders["Content-Length"] = upRes.headers["content-length"];
            if (upRes.headers["content-range"]) outHeaders["Content-Range"] = upRes.headers["content-range"];
            if (upRes.headers["content-disposition"]) outHeaders["Content-Disposition"] = upRes.headers["content-disposition"];
            res.writeHead(upRes.statusCode || 200, outHeaders);
            if (req.method === "HEAD") {
              res.end();
              upRes.resume();
              return;
            }
            upRes.pipe(res);
          }
        );
        proxyReq.on("error", () => {
          if (!res.headersSent) res.statusCode = 502;
          try { res.end("LAN stream upstream unavailable"); } catch {}
        });
        req.on("close", () => {
          try { proxyReq.destroy(); } catch {}
        });
        proxyReq.end();
      });

      server.middlewares.use("/api/resolve-stream-url", async (req, res) => {
        res.setHeader("Content-Type", "application/json");
        const parsed = url.parse(req.url, true);
        const rawVideoUrl = parsed.query.url;
        if (!rawVideoUrl) {
          res.statusCode = 400;
          return res.end(JSON.stringify({ error: "Missing video url parameter" }));
        }
        let streamUrl = await resolveCloudVlcUrl(rawVideoUrl);
        if (parsed.query.lan === "1" || parsed.query.lan === "true") {
          streamUrl = toLanAccessibleUrl(streamUrl);
        }
        return res.end(JSON.stringify({ streamUrl, lanIp: getLanIpAddress() }));
      });

      server.middlewares.use("/api/launch-vlc", async (req, res) => {
        const parsed = url.parse(req.url, true);
        const rawVideoUrl = parsed.query.url;
        if (!rawVideoUrl) {
          res.statusCode = 400;
          res.setHeader("Content-Type", "application/json");
          return res.end(JSON.stringify({ error: "Missing video url parameter" }));
        }

        const streamUrl = await resolveCloudVlcUrl(rawVideoUrl);

        const vlcCandidates = [
          ...(process.resourcesPath ? [path.join(process.resourcesPath, "vlc", "vlc.exe")] : []),
          path.resolve(__dirname, "..", "..", "vlc", "vlc.exe"),
          "C:\\Program Files\\VideoLAN\\VLC\\vlc.exe",
          "C:\\Program Files (x86)\\VideoLAN\\VLC\\vlc.exe",
          "vlc",
        ];
        const vlcPath = vlcCandidates.find((p) => fs.existsSync(p)) || "vlc";

        const vlcProc = spawn(
          vlcPath,
          [
            "--avcodec-hw=any",
            "--network-caching=3000",
            "--file-caching=2000",
            "--no-video-title-show",
            streamUrl,
          ],
          { stdio: "ignore", detached: true }
        );
        vlcProc.on("error", (err) => {
          console.warn("VLC spawn notice:", err.message);
        });
        vlcProc.unref();

        res.setHeader("Content-Type", "application/json");
        return res.end(JSON.stringify({ success: true, launched: true, vlcPath, streamUrl }));
      });

      let rcloneHttpProc = null;
      const ensureRcloneHttpServer = () => {
        try {
          const configPath = getRcloneConfigPath();
          if (!fs.existsSync(configPath)) return;
          const conf = fs.readFileSync(configPath, "utf8");
          if (!conf.includes("[gdrive]")) return;

          const bin = getRcloneBinary();
          if (!rcloneHttpProc || rcloneHttpProc.killed || rcloneHttpProc.exitCode !== null) {
            rcloneHttpProc = spawn(bin, [
              "serve", "http", "gdrive:",
              "--addr", "127.0.0.1:8080",
              "--vfs-cache-mode", "off",
              "--vfs-read-chunk-size", "1M",
              "--vfs-read-chunk-size-limit", "32M",
              "--vfs-read-ahead", "8M",
              "--buffer-size", "8M",
              "--transfers", "4",
              "--checkers", "4",
              "--low-level-retries", "10"
            ], { stdio: "ignore", detached: true });
            rcloneHttpProc.on("exit", () => { rcloneHttpProc = null; });
            rcloneHttpProc.unref();
            console.log("[Rclone Stream Engine] High-Speed HTTP 4K Server running on 127.0.0.1:8080");
            if (Object.keys(rcloneIdMap).length === 0) {
              refreshRcloneIdMap();
            }
          }
        } catch (e) {
          console.warn("[Rclone Stream Engine] notice:", e.message);
        }
      };

      // Auto-start Rclone HTTP Server
      ensureRcloneHttpServer();
      ensureOnedriveRcloneHttpServer();
      setTimeout(() => {
        if (onedriveRcloneHttpProc) {
          fetch("http://127.0.0.1:8082/").catch(() => {});
        }
      }, 1500);

      server.middlewares.use("/api/rclone/verify-client", async (req, res) => {
        res.setHeader("Content-Type", "application/json");
        if (req.method !== "POST") {
          res.statusCode = 405;
          return res.end(JSON.stringify({ valid: false, error: "Method not allowed" }));
        }
        try {
          const body = await readJsonBody(req);
          const clientId = (body.clientId || "").toString().trim();
          const clientSecret = (body.clientSecret || "").toString().trim();
          if (!clientId.includes(".apps.googleusercontent.com") || clientSecret.length < 8) {
            res.statusCode = 400;
            return res.end(JSON.stringify({ valid: false, error: "Invalid format: Client ID must end with .apps.googleusercontent.com and Client Secret must be at least 8 characters." }));
          }
          // Verify against Google OAuth2 token endpoint
          const form = new URLSearchParams({
            client_id: clientId,
            client_secret: clientSecret,
            grant_type: "refresh_token",
            refresh_token: "1//00_verify_client_check",
          });
          const gRes = await fetch("https://oauth2.googleapis.com/token", {
            method: "POST",
            headers: { "Content-Type": "application/x-www-form-urlencoded" },
            body: form.toString(),
          });
          const gJson = await gRes.json().catch(() => ({}));
          if (gJson?.error === "invalid_client") {
            res.statusCode = 400;
            return res.end(JSON.stringify({ valid: false, error: "Incorrect Client ID or Client Secret (rejected by Google OAuth)." }));
          }
          // Save into rclone.conf [gdrive] section
          const configPath = getRcloneConfigPath();
          if (fs.existsSync(configPath)) {
            let conf = fs.readFileSync(configPath, "utf8");
            if (/^client_id[ \t]*=.*$/m.test(conf)) {
              conf = conf.replace(/^client_id[ \t]*=.*$/m, `client_id = ${clientId}`);
            } else {
              conf = conf.replace(/(\[gdrive\][^\[]*)/, `$1client_id = ${clientId}\n`);
            }
            if (/^client_secret[ \t]*=.*$/m.test(conf)) {
              conf = conf.replace(/^client_secret[ \t]*=.*$/m, `client_secret = ${clientSecret}`);
            } else {
              conf = conf.replace(/(\[gdrive\][^\[]*)/, `$1client_secret = ${clientSecret}\n`);
            }
            fs.writeFileSync(configPath, conf, "utf8");
            if (rcloneHttpProc) {
              try { rcloneHttpProc.kill("SIGKILL"); } catch {}
              rcloneHttpProc = null;
              ensureRcloneHttpServer();
            }
          }
          return res.end(JSON.stringify({ valid: true, message: "Client ID & Client Secret verified and connected!" }));
        } catch (e) {
          res.statusCode = 500;
          return res.end(JSON.stringify({ valid: false, error: e?.message || "Verification failed" }));
        }
      });

      server.middlewares.use("/api/rclone/status", async (req, res) => {
        res.setHeader("Content-Type", "application/json");
        try {
          ensureRcloneHttpServer();
      ensureOnedriveRcloneHttpServer();
      setTimeout(() => {
        if (onedriveRcloneHttpProc) {
          fetch("http://127.0.0.1:8082/").catch(() => {});
        }
      }, 1500);
          const configPath = getRcloneConfigPath();
          if (fs.existsSync(configPath)) {
            const token = await getActiveRcloneToken();
            const conf = fs.readFileSync(configPath, "utf8");
            let tokenObj = null;
            const tokenMatch = conf.match(/token\s*=\s*(\{.*?\})/);
            if (tokenMatch) {
              try { tokenObj = JSON.parse(tokenMatch[1]); } catch {}
            }

            if (conf.includes("[gdrive]") && conf.includes("type = drive")) {
              const hasValidToken = Boolean(tokenObj?.refresh_token || tokenObj?.access_token);
              const clientIdMatch = conf.match(/^client_id[ \t]*=[ \t]*([^\r\n]+)$/m);
              const clientSecretMatch = conf.match(/^client_secret[ \t]*=[ \t]*([^\r\n]+)$/m);
              const clientIdVal = clientIdMatch ? clientIdMatch[1].trim() : "";
              const clientSecretVal = clientSecretMatch ? clientSecretMatch[1].trim() : "";
              const hasValidCustomClient =
                clientIdVal.includes(".apps.googleusercontent.com") &&
                clientSecretVal.length >= 8;
              if (!hasValidToken) {
                return res.end(JSON.stringify({ configured: false, hasRefreshToken: false, hasCustomClient: hasValidCustomClient, clientId: hasValidCustomClient ? clientIdVal : "" }));
              }
              return res.end(JSON.stringify({
                configured: true,
                hasRefreshToken: Boolean(tokenObj?.refresh_token),
                hasCustomClient: hasValidCustomClient,
                clientId: hasValidCustomClient ? clientIdVal : "",
                accessToken: token || tokenObj?.access_token || "",
                expiry: tokenObj?.expiry || "",
                streamingUrl: "http://127.0.0.1:8080",
              }));
            }
          }
          return res.end(JSON.stringify({ configured: false }));
        } catch (e) {
          return res.end(JSON.stringify({ configured: false, error: e.message }));
        }
      });

      server.middlewares.use("/api/rclone/scan", (req, res) => {
        res.setHeader("Content-Type", "application/json");
        ensureRcloneHttpServer();
      ensureOnedriveRcloneHttpServer();
      setTimeout(() => {
        if (onedriveRcloneHttpProc) {
          fetch("http://127.0.0.1:8082/").catch(() => {});
        }
      }, 1500);

        const parsed = url.parse(req.url, true);
        const folderInput = (parsed.query.folderId || parsed.query.path || "").toString().trim();

        let folderId = "";
        const urlMatch = folderInput.match(/\/folders\/([a-zA-Z0-9_-]+)/);
        if (urlMatch) {
          folderId = urlMatch[1];
        } else if (/^[a-zA-Z0-9_-]{25,}$/.test(folderInput)) {
          folderId = folderInput;
        }

        const bin = getRcloneBinary();
        const isRecursive = parsed.query.recursive === "1";
        const args = ["lsjson"];
        if (isRecursive) {
          args.push("-R", "--max-depth", "4");
        }

        if (folderId) {
          args.push("gdrive:", "--drive-root-folder-id", folderId);
        } else if (folderInput && !folderInput.startsWith("http")) {
          args.push(`gdrive:${folderInput}`);
        } else {
          args.push("gdrive:");
        }

        execFile(bin, args, { maxBuffer: 10 * 1024 * 1024, timeout: 35000 }, (err, stdout) => {
          if (err) {
            console.warn("[Rclone Scan Error]:", err.message);
            return res.end(JSON.stringify({ error: err.message, items: [] }));
          }
          try {
            const jsonStart = stdout.indexOf("[");
            if (jsonStart === -1) return res.end(JSON.stringify({ items: [], ok: true }));
            const items = JSON.parse(stdout.slice(jsonStart));
            items.forEach((i) => {
              if (i.ID && rcloneIdMap[i.ID]) {
                i.Path = rcloneIdMap[i.ID];
              } else if (folderInput && !folderInput.startsWith("http") && i.Path && !i.Path.startsWith(folderInput)) {
                i.Path = `${folderInput.replace(/\/+$/, "")}/${i.Path.replace(/^\/+/, "")}`;
              }
            });
            return res.end(JSON.stringify({ items, ok: true }));
          } catch (e) {
            return res.end(JSON.stringify({ error: e.message, items: [] }));
          }
        });
      });

      let activeLoginProc = null;
      server.middlewares.use("/api/rclone/login", async (req, res) => {
        res.setHeader("Content-Type", "application/json");
        const bin = getRcloneBinary();
        const parsed = url.parse(req.url, true);
        const clientId = (parsed.query.clientId || "")
          .toString()
          .replace(/^(client_id|client_secret)\s*=\s*/i, "")
          .trim();
        const clientSecret = (parsed.query.clientSecret || "")
          .toString()
          .replace(/^(client_id|client_secret)\s*=\s*/i, "")
          .trim();

        try {
          if (activeLoginProc && !activeLoginProc.killed) {
            try { activeLoginProc.kill("SIGKILL"); } catch {}
            activeLoginProc = null;
          }
          if (rcloneHttpProc) {
            try { rcloneHttpProc.kill("SIGKILL"); } catch {}
            rcloneHttpProc = null;
          }
          cachedRcloneToken = "";
          cachedRcloneExpiry = 0;

          // Free port 53682 if a previous rclone authorize process is still lingering
          await new Promise((r) => {
            execFile(
              "powershell",
              [
                "-NoProfile",
                "-Command",
                "Get-NetTCPConnection -LocalPort 53682 -ErrorAction SilentlyContinue | ForEach-Object { Stop-Process -Id $_.OwningProcess -Force -ErrorAction SilentlyContinue }",
              ],
              { timeout: 3000, windowsHide: true },
              () => r()
            );
          });

          // Remove any previous/incomplete [gdrive] entry so Rclone always launches a fresh Google account sign-in
          await new Promise((resolve) => {
            execFile(bin, ["config", "delete", "gdrive"], { timeout: 5000 }, () => resolve());
          });

          const authArgs = ["authorize", "drive"];
          if (clientId && clientSecret) {
            authArgs.push(clientId, clientSecret);
          }
          authArgs.push("--auth-no-open-browser");

          const proc = spawn(bin, authArgs, {
            stdio: ["ignore", "pipe", "pipe"],
            detached: true,
            windowsHide: true,
          });
          activeLoginProc = proc;
          proc.unref();

          let resolved = false;
          let authUrl = "";
          let combinedOut = "";
          let configSaved = false;
          const finish = (errMsg) => {
            if (resolved) return;
            resolved = true;
            return res.end(JSON.stringify({ launched: !errMsg, authUrl: authUrl || undefined, error: errMsg || undefined }));
          };

          const trySaveDriveToken = async (text) => {
            if (configSaved) return;
            combinedOut += text;
            const tokMatch = combinedOut.match(/\{\s*"access_token"\s*:[\s\S]*?\}/);
            if (tokMatch && tokMatch[0]) {
              try {
                JSON.parse(tokMatch[0]);
              } catch {
                return;
              }
              configSaved = true;
              const createArgs = ["config", "create", "gdrive", "drive", "scope=drive", `token=${tokMatch[0]}`];
              if (clientId && clientSecret) {
                createArgs.push(`client_id=${clientId}`, `client_secret=${clientSecret}`);
              }
              await new Promise((resolve) => {
                execFile(bin, createArgs, { timeout: 15000, windowsHide: true }, () => resolve());
              });
            }
          };

          const onOutput = (chunk) => {
            const text = chunk.toString();
            const match = text.match(/https?:\/\/127\.0\.0\.1:\d+\/auth\?state=[^\s\r\n]+/);
            if (match && match[0]) {
              authUrl = match[0];
              finish();
            }
            trySaveDriveToken(text).catch(() => {});
          };

          proc.stdout?.on("data", onOutput);
          proc.stderr?.on("data", onOutput);
          proc.on("error", (err) => {
            console.warn("Rclone login spawn error:", err);
            finish(err.message);
          });
          proc.on("exit", () => {
            if (activeLoginProc === proc) activeLoginProc = null;
            finish();
          });

          setTimeout(() => finish(), 4000);
        } catch (err) {
          console.warn("Rclone login error:", err);
          return res.end(JSON.stringify({ launched: false, error: err.message }));
        }
      });

      server.middlewares.use("/api/rclone/start-webdav", (req, res) => {
        ensureRcloneHttpServer();
      ensureOnedriveRcloneHttpServer();
      setTimeout(() => {
        if (onedriveRcloneHttpProc) {
          fetch("http://127.0.0.1:8082/").catch(() => {});
        }
      }, 1500);
        res.setHeader("Content-Type", "application/json");
        return res.end(JSON.stringify({ running: true, url: "http://127.0.0.1:8080" }));
      });

      server.middlewares.use("/api/rclone/disconnect", async (req, res) => {
        res.setHeader("Content-Type", "application/json");
        try {
          if (rcloneHttpProc) {
            try { rcloneHttpProc.kill("SIGKILL"); } catch {}
            rcloneHttpProc = null;
          }
          exec("taskkill /F /IM rclone.exe /IM ffmpeg.exe", () => {});

          for (const [k, s] of activeTranscodeSessions.entries()) {
            try { s.destroy(); } catch {}
          }
          activeTranscodeSessions.clear();

          rcloneIdMap = {};

          const configPath = getRcloneConfigPath();
          if (fs.existsSync(configPath)) {
            try { fs.unlinkSync(configPath); } catch {}
          }
          const vfsDir = path.join(process.env.LOCALAPPDATA || "", "rclone", "vfs");
          if (fs.existsSync(vfsDir)) {
            try { fs.rmSync(vfsDir, { recursive: true, force: true }); } catch {}
          }
          const vfsMetaDir = path.join(process.env.LOCALAPPDATA || "", "rclone", "vfsMeta");
          if (fs.existsSync(vfsMetaDir)) {
            try { fs.rmSync(vfsMetaDir, { recursive: true, force: true }); } catch {}
          }
          const cacheDir = path.join(os.tmpdir(), "kinnema_video_cache");
          if (fs.existsSync(cacheDir)) {
            try { fs.rmSync(cacheDir, { recursive: true, force: true }); } catch {}
          }
          const mapPath = path.join(os.tmpdir(), "kinnema_rclone_id_map.json");
          if (fs.existsSync(mapPath)) {
            try { fs.unlinkSync(mapPath); } catch {}
          }
          if (fs.existsSync(MOVIES_METADATA_PATH)) {
            try { fs.unlinkSync(MOVIES_METADATA_PATH); } catch {}
          }
          if (fs.existsSync(TMDB_CONFIG_PATH)) {
            try { fs.unlinkSync(TMDB_CONFIG_PATH); } catch {}
          }
          if (fs.existsSync(BLOMP_CONFIG_PATH)) {
            try { fs.unlinkSync(BLOMP_CONFIG_PATH); } catch {}
          }

          console.log("[Rclone Stream Engine] Fully disconnected, terminated daemon, and purged all mount data.");
          return res.end(JSON.stringify({ success: true, disconnected: true }));
        } catch (e) {
          console.warn("[Rclone Disconnect error]:", e.message);
          return res.end(JSON.stringify({ success: false, error: e.message }));
        }
      });

      server.middlewares.use("/api/transcode-stop", (req, res) => {
        for (const [k, job] of remuxJobs.entries()) {
          if (job?.status === "running" && job?.proc) {
            try { job.proc.kill("SIGKILL"); } catch {}
            remuxJobs.delete(k);
          }
        }
        res.setHeader("Content-Type", "application/json");
        let killedCount = 0;
        for (const [k, s] of activeTranscodeSessions.entries()) {
          try {
            s.destroy();
            killedCount++;
          } catch {}
        }
        activeTranscodeSessions.clear();
        console.log(`[Kinnema Transcode] /api/transcode-stop invoked: Terminated ${killedCount} session(s)`);
        return res.end(JSON.stringify({ success: true, killedCount }));
      });

      server.middlewares.use("/api/gdrive/delete-stream-copy", async (req, res) => {
        res.setHeader("Content-Type", "application/json");
        const parsed = url.parse(req.url, true);
        const fileId = (parsed.query.id || parsed.query.fileId || "").toString().trim();
        const fileName = (parsed.query.name || "").toString().trim();

        if (!fileId) {
          res.statusCode = 400;
          return res.end(JSON.stringify({ error: "Missing fileId parameter" }));
        }

        // STRICT SECURITY GUARD: Never delete original user files!
        if (fileName && !fileName.includes("[Stream Copy]")) {
          res.statusCode = 403;
          return res.end(JSON.stringify({ error: "Safety blocked: Only [Stream Copy] files may be deleted." }));
        }

        try {
          let token = await getActiveRcloneToken();
          if (!token && parsed.query.token) {
            token = decodeURIComponent(parsed.query.token);
          }

          if (token) {
            // First verify file name from Google Drive API if fileName wasn't supplied
            if (!fileName) {
              const metaRes = await fetch(`https://www.googleapis.com/drive/v3/files/${fileId}?fields=name`, {
                headers: { Authorization: `Bearer ${token}` }
              });
              if (metaRes.ok) {
                const meta = await metaRes.json();
                if (!meta.name || !meta.name.includes("[Stream Copy]")) {
                  res.statusCode = 403;
                  return res.end(JSON.stringify({ error: `Safety blocked: "${meta.name}" is an original file and cannot be deleted.` }));
                }
              }
            }

            const delRes = await fetch(`https://www.googleapis.com/drive/v3/files/${fileId}?supportsAllDrives=true`, {
              method: "DELETE",
              headers: { Authorization: `Bearer ${token}` }
            });

            if (delRes.status === 204 || delRes.ok || delRes.status === 404) {
              if (rcloneIdMap[fileId]) {
                delete rcloneIdMap[fileId];
                try {
                  const mapPath = path.join(os.tmpdir(), "kinnema_rclone_id_map.json");
                  fs.writeFileSync(mapPath, JSON.stringify(rcloneIdMap, null, 2), "utf8");
                } catch {}
              }
              return res.end(JSON.stringify({ success: true, deleted: true, fileId }));
            } else {
              const errData = await delRes.json().catch(() => ({}));
              res.statusCode = delRes.status;
              return res.end(JSON.stringify({ error: errData.error?.message || "Google Drive delete failed" }));
            }
          }

          return res.end(JSON.stringify({ success: true, fileId }));
        } catch (e) {
          res.statusCode = 500;
          return res.end(JSON.stringify({ error: e.message }));
        }
      });

      const REMUX_CACHE_DIR = path.join(os.tmpdir(), "cloudstreamx_remux_cache");
      const remuxJobs = new Map();

      server.middlewares.use("/api/precache-remux", async (req, res) => {
        res.setHeader("Content-Type", "application/json");
        try {
          const parsed = url.parse(req.url || "/", true);
          const rawUrl = (parsed.query.url || "").toString();
          const isHevc = parsed.query.hevc === "1";
          if (!rawUrl) {
            res.statusCode = 400;
            return res.end(JSON.stringify({ error: "Missing url" }));
          }
          if (!fs.existsSync(REMUX_CACHE_DIR)) {
            fs.mkdirSync(REMUX_CACHE_DIR, { recursive: true });
          }
          const key = crypto.createHash("md5").update(rawUrl + (isHevc ? ":h264" : ":copy")).digest("hex");
          const outPath = path.join(REMUX_CACHE_DIR, `${key}.mp4`);
          const tmpPath = path.join(REMUX_CACHE_DIR, `${key}.part.mp4`);

          const reqOrigin = req.headers.host ? `http://${req.headers.host}` : activeServerOrigin;
          if (fs.existsSync(outPath) && fs.statSync(outPath).size > 1024) {
            return res.end(JSON.stringify({
              status: "ready",
              key,
              streamUrl: `${reqOrigin}/api/precache-stream?key=${key}`,
            }));
          }

          const existing = remuxJobs.get(key);
          if (existing && existing.status === "running") {
            return res.end(JSON.stringify({ status: "running", key }));
          }

          let inputUrl = await resolveCloudVlcUrl(rawUrl);
          if (!inputUrl || inputUrl.startsWith("onedrive://") || inputUrl.startsWith("blomp://")) {
            return res.end(JSON.stringify({ status: "unsupported", key }));
          }

          const ffmpegBin = ffmpegInstaller.path;
          let videoArgs = ["-c:v", "copy"];
          if (isHevc) {
            const hw = await detectHostHardware();
            if (hw?.probedEncoders?.nvenc) {
              videoArgs = ["-c:v", "h264_nvenc", "-preset", "p3", "-rc", "vbr", "-cq", "23", "-pix_fmt", "yuv420p"];
            } else if (hw?.probedEncoders?.qsv) {
              videoArgs = ["-c:v", "h264_qsv", "-preset", "veryfast", "-global_quality", "23", "-pix_fmt", "nv12"];
            } else if (hw?.probedEncoders?.amf) {
              videoArgs = ["-c:v", "h264_amf", "-usage", "transcoding", "-quality", "speed", "-pix_fmt", "yuv420p"];
            } else {
              videoArgs = ["-c:v", "libx264", "-preset", "superfast", "-tune", "zerolatency", "-crf", "23", "-pix_fmt", "yuv420p"];
            }
          }
          const args = [
            "-y",
            "-threads", "2",
            "-analyzeduration", "1000000",
            "-probesize", "1048576",
            "-i", inputUrl,
            "-map", "0:v:0",
            "-map", "0:a:0?",
            ...videoArgs,
            "-c:a", "aac",
            "-b:a", "256k",
            "-movflags", "+faststart",
            tmpPath,
          ];
          const proc = spawn(ffmpegBin, args, { stdio: "ignore", windowsHide: true });
          if (proc.pid) {
            try { os.setPriority(proc.pid, os.constants.priority.PRIORITY_BELOW_NORMAL); } catch {}
          }
          remuxJobs.set(key, { status: "running", outPath, proc });
          proc.on("exit", (code) => {
            if (code === 0 && fs.existsSync(tmpPath) && fs.statSync(tmpPath).size > 1024) {
              try { fs.renameSync(tmpPath, outPath); } catch {}
              remuxJobs.set(key, { status: "ready", outPath, proc: null });
            } else {
              try { if (fs.existsSync(tmpPath)) fs.unlinkSync(tmpPath); } catch {}
              remuxJobs.set(key, { status: "error", outPath, proc: null });
            }
          });
          return res.end(JSON.stringify({ status: "running", key }));
        } catch (e) {
          res.statusCode = 500;
          return res.end(JSON.stringify({ error: e?.message || "Precache error" }));
        }
      });

      server.middlewares.use("/api/precache-stream", (req, res) => {
        try {
          const parsed = url.parse(req.url || "/", true);
          const key = (parsed.query.key || "").toString().replace(/[^a-f0-9]/gi, "");
          const filePath = path.join(REMUX_CACHE_DIR, `${key}.mp4`);
          if (!key || !fs.existsSync(filePath)) {
            res.statusCode = 404;
            return res.end("Not found");
          }
          const stat = fs.statSync(filePath);
          const total = stat.size;
          const range = req.headers.range;
          if (range) {
            const m = String(range).match(/^bytes=(\d+)-(\d*)$/);
            const start = m ? Number(m[1]) : 0;
            const end = m && m[2] !== "" ? Math.min(Number(m[2]), total - 1) : total - 1;
            if (start >= total) {
              res.writeHead(416, { "Content-Range": `bytes */${total}` });
              return res.end();
            }
            res.writeHead(206, {
              "Access-Control-Allow-Origin": "*",
              "Accept-Ranges": "bytes",
              "Content-Range": `bytes ${start}-${end}/${total}`,
              "Content-Length": end - start + 1,
              "Content-Type": "video/mp4",
            });
            if (req.method === "HEAD") return res.end();
            fs.createReadStream(filePath, { start, end }).pipe(res);
          } else {
            res.writeHead(200, {
              "Access-Control-Allow-Origin": "*",
              "Accept-Ranges": "bytes",
              "Content-Length": total,
              "Content-Type": "video/mp4",
            });
            if (req.method === "HEAD") return res.end();
            fs.createReadStream(filePath).pipe(res);
          }
        } catch (e) {
          res.statusCode = 500;
          res.end(e?.message || "Stream error");
        }
      });

      server.middlewares.use("/api/purge-cache", async (req, res) => {
        try {
          for (const dir of [path.join(os.tmpdir(), "kinnema_video_cache"), REMUX_CACHE_DIR]) {
            if (fs.existsSync(dir)) {
              const files = fs.readdirSync(dir);
              for (const f of files) {
                try { fs.unlinkSync(path.join(dir, f)); } catch {}
              }
            }
          }
          if (fs.existsSync(MOVIES_METADATA_PATH)) {
            try { fs.unlinkSync(MOVIES_METADATA_PATH); } catch {}
          }
          if (fs.existsSync(BLOMP_CONFIG_PATH)) {
            try { fs.unlinkSync(BLOMP_CONFIG_PATH); } catch {}
          }
          // Remove OAuth login tokens from rclone.conf while preserving client_id & client_secret
          try {
            const rcPath = getRcloneConfigPath();
            if (fs.existsSync(rcPath)) {
              const raw = fs.readFileSync(rcPath, "utf8");
              const cleaned = raw.replace(/^token\s*=.*$/gm, "");
              fs.writeFileSync(rcPath, cleaned, "utf8");
            }
          } catch {}
          res.setHeader("Content-Type", "application/json");
          return res.end(JSON.stringify({ success: true, purged: true }));
        } catch (e) {
          res.statusCode = 500;
          return res.end(JSON.stringify({ error: e.message }));
        }
      });

      // Separate in-app metadata folder for Drive movie metadata & TMDB credentials
      const CLOUD_METADATA_DIR = options.dataDir ? path.join(options.dataDir, "cloud_metadata") : path.resolve(__dirname, "..", "..", "cloud_metadata");
      const TMDB_CONFIG_PATH = path.join(CLOUD_METADATA_DIR, "tmdb_config.json");
      const MOVIES_METADATA_PATH = path.join(CLOUD_METADATA_DIR, "movies_metadata.json");
      const BLOMP_CONFIG_PATH = path.join(CLOUD_METADATA_DIR, "blomp_config.json");

      function ensureCloudMetadataDir() {
        if (!fs.existsSync(CLOUD_METADATA_DIR)) {
          try { fs.mkdirSync(CLOUD_METADATA_DIR, { recursive: true }); } catch {}
        }
      }

      function readJsonBody(req) {
        return new Promise((resolve) => {
          let body = "";
          req.on("data", (c) => {
            body += c;
            if (body.length > 2 * 1024 * 1024) body = body.slice(0, 2 * 1024 * 1024);
          });
          req.on("end", () => {
            try { resolve(body ? JSON.parse(body) : {}); } catch { resolve({}); }
          });
          req.on("error", () => resolve({}));
        });
      }

      const DEFAULT_TMDB_API_KEY = process.env.TMDB_API_KEY || "";
      const DEFAULT_TMDB_ACCESS_TOKEN = process.env.TMDB_ACCESS_TOKEN || "";

      function getSavedTmdbConfig() {
        try {
          if (fs.existsSync(TMDB_CONFIG_PATH)) {
            return JSON.parse(fs.readFileSync(TMDB_CONFIG_PATH, "utf8"));
          }
        } catch {}
        return {};
      }

      function getActiveTmdbCredentials(req) {
        const saved = getSavedTmdbConfig();
        const hdrKey = (req?.headers?.["x-tmdb-key"] || "").toString().trim();
        const hdrToken = (req?.headers?.["x-tmdb-token"] || "").toString().trim();
        return {
          apiKey: hdrKey || (saved.apiKey || "").trim() || DEFAULT_TMDB_API_KEY,
          accessToken: hdrToken || (saved.accessToken || "").trim() || DEFAULT_TMDB_ACCESS_TOKEN,
        };
      }

      server.middlewares.use("/api/tmdb/config", async (req, res) => {
        res.setHeader("Content-Type", "application/json");
        if (req.method === "POST") {
          const body = await readJsonBody(req);
          const apiKey = (body.apiKey || "").toString().trim();
          const accessToken = (body.accessToken || "").toString().trim();
          ensureCloudMetadataDir();
          try {
            if (!apiKey && !accessToken) {
              if (fs.existsSync(TMDB_CONFIG_PATH)) fs.unlinkSync(TMDB_CONFIG_PATH);
              return res.end(JSON.stringify({ ok: true, hasCustomTmdb: false, removed: true }));
            }
            // Verify credentials against TMDB /3/configuration before saving/hiding
            try {
              const verifyPath = apiKey
                ? `/3/configuration?api_key=${encodeURIComponent(apiKey)}`
                : `/3/configuration`;
              await tmdbApiFetch(verifyPath, accessToken, 1);
            } catch (ve) {
              res.statusCode = 401;
              return res.end(JSON.stringify({ error: "Invalid TMDB API Key or Access Token. Please check and try again.", verified: false }));
            }
            fs.writeFileSync(TMDB_CONFIG_PATH, JSON.stringify({ apiKey, accessToken, updatedAt: new Date().toISOString() }, null, 2), "utf8");
            return res.end(JSON.stringify({ ok: true, hasCustomTmdb: true, verified: true }));
          } catch (e) {
            res.statusCode = 500;
            return res.end(JSON.stringify({ error: e.message }));
          }
        }
        const saved = getSavedTmdbConfig();
        return res.end(JSON.stringify({
          apiKey: saved.apiKey || "",
          accessToken: saved.accessToken || "",
          hasCustomTmdb: Boolean(saved.apiKey || saved.accessToken),
        }));
      });

      server.middlewares.use("/api/cloud-metadata/sync", async (req, res) => {
        res.setHeader("Content-Type", "application/json");
        if (req.method !== "POST" && req.method !== "GET") {
          res.statusCode = 405;
          return res.end(JSON.stringify({ error: "Method not allowed" }));
        }
        const body = await readJsonBody(req);
        const movies = Array.isArray(body.movies) ? body.movies : [];
        const scannedRoot = body.scannedRoot || null;
        ensureCloudMetadataDir();
        try {
          if (movies.length === 0) {
            // Prune stale metadata when Drive has no movies
            if (fs.existsSync(MOVIES_METADATA_PATH)) {
              try { fs.unlinkSync(MOVIES_METADATA_PATH); } catch {}
            }
          } else {
            fs.writeFileSync(
              MOVIES_METADATA_PATH,
              JSON.stringify({ movies, scannedRoot, updatedAt: new Date().toISOString() }, null, 2),
              "utf8"
            );
          }
          return res.end(JSON.stringify({ ok: true, count: movies.length, metadataDir: CLOUD_METADATA_DIR }));
        } catch (e) {
          res.statusCode = 500;
          return res.end(JSON.stringify({ error: e.message }));
        }
      });

      server.middlewares.use("/api/cloud-metadata", async (req, res) => {
        res.setHeader("Content-Type", "application/json");
        try {
          if (fs.existsSync(MOVIES_METADATA_PATH)) {
            const data = JSON.parse(fs.readFileSync(MOVIES_METADATA_PATH, "utf8"));
            return res.end(JSON.stringify({
              movies: Array.isArray(data.movies) ? data.movies : [],
              scannedRoot: data.scannedRoot || null,
              updatedAt: data.updatedAt || null,
              metadataDir: CLOUD_METADATA_DIR,
            }));
          }
        } catch {}
        return res.end(JSON.stringify({ movies: [], scannedRoot: null, updatedAt: null, metadataDir: CLOUD_METADATA_DIR }));
      });

      async function tmdbApiFetch(apiPath, accessToken, retries = 3) {
        const headers = {
          Accept: "application/json",
          "User-Agent": "CloudStreamX-Cinema/1.0",
        };
        if (accessToken) {
          headers.Authorization = `Bearer ${accessToken}`;
        }
        let lastErr = null;
        for (let attempt = 0; attempt <= retries; attempt++) {
          const ctrl = new AbortController();
          const timer = setTimeout(() => ctrl.abort(), 10000);
          try {
            const res = await fetch(`https://api.themoviedb.org${apiPath}`, {
              headers,
              signal: ctrl.signal,
            });
            clearTimeout(timer);
            if (res.ok) {
              return await res.json();
            }
            if (res.status === 429 && attempt < retries) {
              await new Promise((r) => setTimeout(r, 1500));
              continue;
            }
            throw new Error(`TMDB error ${res.status}`);
          } catch (err) {
            clearTimeout(timer);
            lastErr = err;
            if (attempt < retries) {
              await new Promise((r) => setTimeout(r, 400));
            }
          }
        }
        throw lastErr || new Error("TMDB fetch failed");
      }

      server.middlewares.use("/api/tmdb/search", async (req, res) => {
        res.setHeader("Content-Type", "application/json");
        const parsed = url.parse(req.url, true);
        const query = parsed.query.query || parsed.query.q || "";
        const year = parsed.query.year;
        const preferredType = (parsed.query.type || "").toString().toLowerCase();
        if (!query.trim()) return res.end(JSON.stringify({ results: [] }));
        try {
          const { apiKey, accessToken } = getActiveTmdbCredentials(req);
          const params = new URLSearchParams({ query: query.trim(), include_adult: "false" });
          if (apiKey) params.set("api_key", apiKey);
          if (year) {
            params.set(preferredType === "tv" ? "first_air_date_year" : "year", year.toString());
          }
          const primaryEndpoint = preferredType === "tv" ? "/3/search/tv" : "/3/search/multi";
          let data = await tmdbApiFetch(`${primaryEndpoint}?${params.toString()}`, accessToken);
          if (preferredType === "tv" && Array.isArray(data?.results)) {
            data.results = data.results.map((r) => ({ ...r, media_type: "tv" }));
          }
          if (preferredType === "tv" && (!data?.results || data.results.length === 0)) {
            const multiParams = new URLSearchParams({ query: query.trim(), include_adult: "false" });
            if (apiKey) multiParams.set("api_key", apiKey);
            if (year) multiParams.set("first_air_date_year", year.toString());
            data = await tmdbApiFetch(`/3/search/multi?${multiParams.toString()}`, accessToken);
          }
          return res.end(JSON.stringify(data));
        } catch (e) {
          return res.end(JSON.stringify({ results: [], error: e.message }));
        }
      });

      server.middlewares.use("/api/tmdb/details", async (req, res) => {
        res.setHeader("Content-Type", "application/json");
        const parsed = url.parse(req.url, true);
        const id = parsed.query.id;
        const type = parsed.query.type || "movie";
        if (!id) return res.end(JSON.stringify({ error: "Missing id" }));
        try {
          const { apiKey, accessToken } = getActiveTmdbCredentials(req);
          const append = type === "movie" ? "release_dates,credits" : "content_ratings,credits";
          const keyParam = apiKey ? `&api_key=${encodeURIComponent(apiKey)}` : "";
          const data = await tmdbApiFetch(`/3/${type}/${id}?append_to_response=${append}${keyParam}`, accessToken);
          return res.end(JSON.stringify(data));
        } catch (e) {
          return res.end(JSON.stringify({ error: e.message }));
        }
      });

      const tmdbSeasonCache = new Map();
      server.middlewares.use("/api/tmdb/season", async (req, res) => {
        res.setHeader("Content-Type", "application/json");
        const parsed = url.parse(req.url, true);
        const id = parsed.query.id;
        const season = parsed.query.season || "1";
        if (!id) return res.end(JSON.stringify({ episodes: [] }));
        const cacheKey = `${id}_s${season}`;
        if (tmdbSeasonCache.has(cacheKey)) {
          return res.end(JSON.stringify(tmdbSeasonCache.get(cacheKey)));
        }
        try {
          const { apiKey, accessToken } = getActiveTmdbCredentials(req);
          const keyParam = apiKey ? `?api_key=${encodeURIComponent(apiKey)}` : "";
          const data = await tmdbApiFetch(`/3/tv/${id}/season/${season}${keyParam}`, accessToken);
          const episodes = Array.isArray(data?.episodes)
            ? data.episodes.map((ep) => ({
                episode_number: ep.episode_number,
                name: ep.name || "",
                overview: ep.overview || "",
                runtime: ep.runtime || undefined,
                still_path: ep.still_path || null,
              }))
            : [];
          const payload = { episodes };
          tmdbSeasonCache.set(cacheKey, payload);
          return res.end(JSON.stringify(payload));
        } catch (e) {
          return res.end(JSON.stringify({ episodes: [], error: e.message }));
        }
      });

      let cachedRcloneAlive = null;
      let lastRcloneCheck = 0;
      async function getFastRcloneAlive() {
        if (cachedRcloneAlive !== null && Date.now() - lastRcloneCheck < 15000) {
          return cachedRcloneAlive;
        }
        cachedRcloneAlive = await isPortOpen(8080);
        lastRcloneCheck = Date.now();
        return cachedRcloneAlive;
      }

      let hwEncoderType = null;
      let cachedHardwareProfile = null;

      async function probeFfmpegEncoder(encoderName) {
        return new Promise((resolve) => {
          execFile(
            ffmpegInstaller.path,
            ["-f", "lavfi", "-i", "testsrc=duration=1:size=320x240:rate=10", "-c:v", encoderName, "-f", "null", "-"],
            { timeout: 6000, windowsHide: true },
            (err) => resolve(!err)
          );
        });
      }

      async function detectHostHardware() {
        if (cachedHardwareProfile) return cachedHardwareProfile;
        let gpuNames = [];
        if (process.platform === "win32") {
          try {
            const out = await new Promise((resolve) => {
              execFile(
                "powershell",
                ["-NoProfile", "-Command", "Get-CimInstance Win32_VideoController | Select-Object -ExpandProperty Name"],
                { timeout: 4000, windowsHide: true },
                (err, stdout) => resolve(err ? "" : (stdout || ""))
              );
            });
            gpuNames = out
              .split(/\r?\n/)
              .map((s) => s.trim())
              .filter((s) => s && !/basic display|virtual|remote/i.test(s));
          } catch {}
        }

        let hasNvenc = false;
        let hasQsv = false;
        let hasAmf = false;
        if (process.platform === "win32") {
          [hasNvenc, hasQsv, hasAmf] = await Promise.all([
            probeFfmpegEncoder("h264_nvenc"),
            probeFfmpegEncoder("h264_qsv"),
            probeFfmpegEncoder("h264_amf"),
          ]);
        }

        const supportedEngines = ["auto"];
        const gpuText = gpuNames.join(" ").toLowerCase();
        if (hasNvenc || /nvidia|geforce|rtx|gtx|quadro/.test(gpuText)) supportedEngines.push("nvdec");
        if (hasQsv || /intel|uhd|iris|arc/.test(gpuText)) supportedEngines.push("qsv");
        if (hasAmf || /amd|radeon|ryzen|vega/.test(gpuText)) supportedEngines.push("amf");
        if (process.platform === "win32") supportedEngines.push("d3d11va");
        if (process.platform === "darwin") supportedEngines.push("videotoolbox");
        supportedEngines.push("cpu");

        if (hasNvenc) hwEncoderType = "h264_nvenc";
        else if (hasQsv) hwEncoderType = "h264_qsv";
        else if (hasAmf) hwEncoderType = "h264_amf";

        cachedHardwareProfile = {
          gpuName: gpuNames[0] || "",
          gpus: gpuNames,
          cpuCores: os.cpus()?.length || 8,
          systemMemoryGB: Math.max(1, Math.round(os.totalmem() / (1024 * 1024 * 1024))),
          platform: process.platform,
          supportedEngines,
          probedEncoders: { nvenc: hasNvenc, qsv: hasQsv, amf: hasAmf },
        };
        return cachedHardwareProfile;
      }

      // Pre-warm GPU hardware detection at server boot so first playback starts immediately
      setTimeout(() => { detectHostHardware().catch(() => {}); }, 500);

      server.middlewares.use("/api/hardware/detect", async (req, res) => {
        res.setHeader("Content-Type", "application/json");
        const parsed = url.parse(req.url, true);
        if (parsed.query.refresh === "1") {
          cachedHardwareProfile = null;
        }
        const info = await detectHostHardware();
        return res.end(JSON.stringify(info));
      });

      async function getHwEncoder(requestedHw = "auto") {
        if (requestedHw === "cpu") return "libx264";
        if (requestedHw !== "auto") {
          const hw = await detectHostHardware();
          if (requestedHw === "nvdec" && hw?.probedEncoders?.nvenc) return "h264_nvenc";
          if (requestedHw === "qsv" && hw?.probedEncoders?.qsv) return "h264_qsv";
          if (requestedHw === "amf" && hw?.probedEncoders?.amf) return "h264_amf";
        }
        if (hwEncoderType !== null) return hwEncoderType;
        const hw = await detectHostHardware();
        if (hwEncoderType !== null) return hwEncoderType;
        if (hw?.probedEncoders?.nvenc) {
          hwEncoderType = "h264_nvenc";
          console.log("[Kinnema Transcode] Activated NVIDIA NVENC GPU Hardware Acceleration!");
          return "h264_nvenc";
        }
        if (hw?.probedEncoders?.qsv) {
          hwEncoderType = "h264_qsv";
          console.log("[Kinnema Transcode] Activated Intel QuickSync (QSV) Hardware Acceleration!");
          return "h264_qsv";
        }
        if (hw?.probedEncoders?.amf) {
          hwEncoderType = "h264_amf";
          console.log("[Kinnema Transcode] Activated AMD AMF GPU Hardware Acceleration!");
          return "h264_amf";
        }
        hwEncoderType = "libx264";
        return "libx264";
      }

      const activeTranscodeSessions = new Map();

      async function getOrCreateTranscodeSession({
        cacheKey,
        cleanStreamUrl,
        seekSec,
        authToken,
        cacheDir,
        quality = "auto",
        audioTrack = 0,
        requestedHw = "auto",
        isDirectCopy = false,
        playerId = "default",
        fallbackRcloneUrl = "",
      }) {
        const sessionKey = `${cacheKey}_s${seekSec}_q${quality}_a${audioTrack}_hw${requestedHw}_cp${isDirectCopy ? 1 : 0}`;
        let session = activeTranscodeSessions.get(sessionKey);

        if (session && !session.isKilled) {
          session.lastAccess = Date.now();
          return session;
        }

        // Clean up previous sessions for this same video if a different seek was requested
        for (const [k, s] of activeTranscodeSessions.entries()) {
          if (k.startsWith(cacheKey) && k !== sessionKey) {
            s.destroy();
            activeTranscodeSessions.delete(k);
          }
        }

        // Auto-maintain disk space: keep total video cache under 800MB and preserve at least 3GB free disk space
        try {
          if (fs.existsSync(cacheDir)) {
            let maxCacheBytes = 800 * 1024 * 1024;
            try {
              const statfs = fs.statfsSync(cacheDir);
              const freeBytes = statfs.bfree * statfs.bsize;
              if (freeBytes < 3 * 1024 * 1024 * 1024) {
                maxCacheBytes = 200 * 1024 * 1024;
              }
            } catch {}

            const fileList = [];
            let totalBytes = 0;
            const files = fs.readdirSync(cacheDir);
            for (const f of files) {
              const fp = path.join(cacheDir, f);
              try {
                const stat = fs.statSync(fp);
                if (stat.isFile()) {
                  totalBytes += stat.size;
                  fileList.push({ path: fp, size: stat.size, mtime: stat.mtimeMs });
                  if (f.endsWith(".part") && Date.now() - stat.mtimeMs > 180000) {
                    try { fs.unlinkSync(fp); } catch {}
                  }
                }
              } catch {}
            }

            if (totalBytes > maxCacheBytes) {
              fileList.sort((a, b) => a.mtime - b.mtime);
              for (const item of fileList) {
                let isActive = false;
                for (const s of activeTranscodeSessions.values()) {
                  if (s.partFilePath === item.path) isActive = true;
                }
                if (!isActive) {
                  try {
                    fs.unlinkSync(item.path);
                    totalBytes -= item.size;
                    if (totalBytes <= maxCacheBytes / 2) break;
                  } catch {}
                }
              }
            }
          }
        } catch {}

        const shouldWriteToDisk = seekSec === 0;
        const safeSessionKey = sessionKey.replace(/[<>:"/\\|?*]/g, "_");
        const safeCacheKey = cacheKey.replace(/[<>:"/\\|?*]/g, "_");
        const partFilePath = path.join(cacheDir, `${safeSessionKey}_${Date.now()}.part`);
        const finalFilePath = path.join(cacheDir, `${safeCacheKey}.mp4`);
        const completeMarkerPath = path.join(cacheDir, `${safeCacheKey}.complete`);

        const diskWriteStream = shouldWriteToDisk
          ? fs.createWriteStream(partFilePath, { flags: "w" })
          : null;
        if (diskWriteStream) {
          diskWriteStream.on("error", (err) => console.warn("[Kinnema Cache Write Notice]:", err.message));
        }

        // Check if full video is already cached on disk
        let inputSource = cleanStreamUrl;
        const isLocalCachedInput = fs.existsSync(finalFilePath) && fs.existsSync(completeMarkerPath);
        if (isLocalCachedInput) {
          inputSource = finalFilePath;
          console.log(`[Kinnema Transcode] Using complete local cache on disk for seek=${seekSec}s: ${finalFilePath}`);
        } else if (
          inputSource.includes("127.0.0.1:8080") ||
          inputSource.includes("localhost:8080") ||
          inputSource.includes("127.0.0.1:8082")
        ) {
          // Always ensure URI path components are properly encoded (no raw spaces)
          try {
            const u = url.parse(inputSource);
            const rawP = decodeURIComponent(u.pathname || "");
            const safeP = rawP.split("/").map((seg) => encodeURIComponent(seg)).join("/");
            const port = inputSource.includes("8082") ? "8082" : "8080";
            inputSource = `http://127.0.0.1:${port}${safeP}${u.search || ""}`;
          } catch {}
        }

        const args = [];

        // Protocol options for remote HTTP/HTTPS inputs only
        let ffmpegInputSource = inputSource;
        let isLocalRangeProxy = false;
        if (!isLocalCachedInput && inputSource.includes("googleapis.com/drive/v3/files/")) {
          const proxyIdMatch = inputSource.match(/\/files\/([a-zA-Z0-9_-]+)/);
          if (proxyIdMatch && proxyIdMatch[1]) {
            const addr = server.httpServer && typeof server.httpServer.address === "function" ? server.httpServer.address() : null;
            const port = (addr && typeof addr === "object" && addr.port) ? addr.port : 3000;
            ffmpegInputSource = `http://127.0.0.1:${port}/api/drive-range-proxy?fileId=${encodeURIComponent(proxyIdMatch[1])}`;
            isLocalRangeProxy = true;
          }
        }

        if (!isLocalCachedInput && ffmpegInputSource.includes("/api/terabox-hls")) {
          args.push("-protocol_whitelist", "file,http,https,tcp,tls,crypto", "-allowed_extensions", "ALL");
        } else if (!isLocalCachedInput && (ffmpegInputSource.startsWith("http://") || ffmpegInputSource.startsWith("https://"))) {
          const isSeekableHttp = Boolean(
            isLocalRangeProxy ||
            ffmpegInputSource.includes("127.0.0.1:8080") ||
            ffmpegInputSource.includes("127.0.0.1:8081") ||
            ffmpegInputSource.includes("/api/blomp-range-proxy") ||
            (seekSec > 0 && (ffmpegInputSource.includes("127.0.0.1:8082") || ffmpegInputSource.includes("googleapis.com/drive/v3/files")))
          );
          args.push(
            "-user_agent",
            "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36",
            "-reconnect",
            "1",
            "-reconnect_delay_max",
            "5"
          );
          if (isSeekableHttp) {
            // Local Range Proxy / Rclone (always) and Drive API v3 (when seeking) support HTTP Range byte-seeking
            args.push("-seekable", "1");
          } else {
            // Avoid opening multiple parallel Range requests on initial remote play (prevents Drive 403 quota)
            args.push("-reconnect_streamed", "1", "-seekable", "0");
          }
          if (
            authToken &&
            !isLocalRangeProxy &&
            !ffmpegInputSource.includes("127.0.0.1:8080") &&
            !ffmpegInputSource.includes("127.0.0.1:8081") &&
            !ffmpegInputSource.includes("127.0.0.1:8082")
          ) {
            args.push("-headers", `Authorization: Bearer ${authToken}\r\n`);
          }
        }

        const encoder = isDirectCopy ? null : await getHwEncoder(requestedHw);
        const useHwDecode =
          !isDirectCopy &&
          process.platform === "win32" &&
          requestedHw !== "cpu" &&
          (encoder === "h264_amf" ||
            encoder === "h264_nvenc" ||
            encoder === "h264_qsv" ||
            requestedHw === "d3d11va" ||
            requestedHw === "nvdec");
        if (useHwDecode) {
          if (requestedHw === "nvdec" || encoder === "h264_nvenc") {
            // Force NVIDIA CUDA hardware decoding so dual-GPU systems do not fall back to the integrated GPU
            args.push("-hwaccel", "cuda");
          } else if (encoder === "h264_amf") {
            // Pin D3D11VA decode to adapter 0 (AMD Radeon) so decode+encode stay on the same GPU
            args.push("-hwaccel", "d3d11va", "-hwaccel_device", "0");
          } else {
            args.push("-hwaccel", "d3d11va");
          }
        }

        args.push(
          "-analyzeduration",
          "500000",
          "-probesize",
          "524288",
          "-fflags",
          "+genpts+discardcorrupt"
        );

        if (seekSec > 0) {
          args.push("-ss", seekSec.toString());
        }

        args.push("-i", ffmpegInputSource);

        args.push(
          "-threads",
          "2",
          "-map",
          "0:v:0",
          "-map",
          `0:a:${audioTrack}?`
        );

        let scaleFilter = "";
        let videoBitrate = "4M";
        let maxRate = "5M";
        let bufSize = "2M";

        if (quality === "360p") {
          scaleFilter = "scale=-2:360";
          videoBitrate = "700k";
          maxRate = "1M";
          bufSize = "1M";
        } else if (quality === "480p") {
          scaleFilter = "scale=-2:480";
          videoBitrate = "1200k";
          maxRate = "1.5M";
          bufSize = "1.5M";
        } else if (quality === "720p") {
          scaleFilter = "scale=-2:720";
          videoBitrate = "2500k";
          maxRate = "3M";
          bufSize = "3M";
        } else if (quality === "1080p") {
          scaleFilter = "";
          videoBitrate = "5500k";
          maxRate = "8000k";
          bufSize = "6M";
        } else {
          // Auto: Crisp 5 Mbps (up to 7.5 Mbps peak) for Drive, 3-5 Mbps for Blomp/throttled clouds
          scaleFilter = "";
          const isBlompStream = cleanStreamUrl.includes("/api/blomp-range-proxy") || /^http:\/\/127\.0\.0\.1:8[1-6]\d{2}\//.test(cleanStreamUrl) || cleanStreamUrl.startsWith("blomp://");
          const isThrottledCloud = cleanStreamUrl.includes("127.0.0.1:8082") || cleanStreamUrl.startsWith("onedrive://") || cleanStreamUrl.startsWith("terabox://") || cleanStreamUrl.includes(":5244/");
          videoBitrate = isThrottledCloud ? "2500k" : isBlompStream ? "3500k" : "5000k";
          maxRate = isThrottledCloud ? "3800k" : isBlompStream ? "5000k" : "7500k";
          bufSize = isThrottledCloud ? "4M" : "6M";
        }

        if (scaleFilter && !isDirectCopy) {
          args.push("-vf", scaleFilter);
        }

        if (isDirectCopy) {
          // Direct Remuxing: Copy video track bit-for-bit (0% CPU, 0ms transcode latency)
          args.push(
            "-c:v",
            "copy",
            "-avoid_negative_ts",
            "make_zero",
            "-c:a",
            "aac",
            "-b:a",
            "192k",
            "-ac",
            "2"
          );
        } else {
          if ((requestedHw === "nvdec" || requestedHw === "auto") && encoder === "h264_nvenc") {
            args.push(
              "-c:v",
              "h264_nvenc",
              "-pix_fmt",
              "yuv420p",
              "-preset",
              "p4",
              "-tune",
              "hq",
              "-rc",
              "vbr",
              "-cq",
              "20",
              "-b:v",
              videoBitrate,
              "-maxrate",
              maxRate,
              "-bufsize",
              bufSize,
              "-bf",
              "2",
              "-g",
              "48"
            );
          } else if ((requestedHw === "qsv" || requestedHw === "auto") && encoder === "h264_qsv") {
            args.push(
              "-c:v",
              "h264_qsv",
              "-pix_fmt",
              "nv12",
              "-preset",
              "veryfast",
              "-global_quality",
              "22",
              "-b:v",
              videoBitrate,
              "-maxrate",
              maxRate,
              "-bufsize",
              bufSize,
              "-bf",
              "2",
              "-g",
              "48"
            );
          } else if ((requestedHw === "amf" || requestedHw === "auto") && encoder === "h264_amf") {
            args.push(
              "-c:v",
              "h264_amf",
              "-pix_fmt",
              "yuv420p",
              "-usage",
              "transcoding",
              "-quality",
              "balanced",
              "-rc",
              "vbr_peak",
              "-b:v",
              videoBitrate,
              "-maxrate",
              maxRate,
              "-bufsize",
              bufSize,
              "-bf",
              "2",
              "-g",
              "48",
              "-header_spacing",
              "48",
              "-pix_fmt",
              "yuv420p"
            );
          } else {
            args.push(
              "-c:v",
              "libx264",
              "-preset",
              "superfast",
              "-tune",
              "zerolatency",
              "-threads",
              "0",
              "-crf",
              "22",
              "-maxrate",
              maxRate,
              "-bufsize",
              bufSize,
              "-g",
              "48",
              "-pix_fmt",
              "yuv420p"
            );
          }

          args.push(
            "-g",
            "48",
            "-keyint_min",
            "48",
            "-sc_threshold",
            "0",
            "-avoid_negative_ts",
            "make_zero",
            "-af",
            seekSec > 0 ? "aresample=async=1" : "aresample=async=1:first_pts=0",
            "-c:a",
            "aac",
            "-b:a",
            "192k",
            "-ac",
            "2"
          );
        }

        args.push(
          "-max_muxing_queue_size",
          "9999",
          "-movflags",
          "frag_keyframe+empty_moov+default_base_moof",
          "-flush_packets",
          "1",
          "-f",
          "mp4",
          "pipe:1"
        );

        const ffmpegProc = spawn(ffmpegInstaller.path, args, {
          stdio: ["ignore", "pipe", "pipe"],
          windowsHide: true,
        });

        // 1MB stdout highWaterMark + TCP backpressure pacing keeps CPU/GPU cool once browser buffer is full
        if (ffmpegProc.stdout) ffmpegProc.stdout.highWaterMark = 1024 * 1024;

        session = {
          key: sessionKey,
          playerId,
          cacheKey,
          partFilePath,
          finalFilePath,
          seekSec,
          ffmpegProc,
          diskWriteStream,
          bytesWritten: 0,
          isComplete: false,
          isKilled: false,
          startedAt: Date.now(),
          lastAccess: Date.now(),
          clients: new Set(),
          pausedClients: new Set(),
          listeners: new Set(),
          writeWithBackpressure(res, chunk) {
            if (this.isKilled || res.writableEnded || res.destroyed) return;
            // Buffer up to 120 MB (~300s of 1080p stream) in RAM when paused before throttling FFmpeg
            const MAX_PAUSE_BUFFER_BYTES = 120 * 1024 * 1024;
            if (!res._backlog) {
              res._backlog = [];
              res._backlogBytes = 0;
              res._drainBound = false;
            }

            if (res._backlog.length > 0) {
              res._backlog.push(chunk);
              res._backlogBytes += chunk.length;
            } else {
              const ok = res.write(chunk);
              if (!ok) {
                if (!this.pausedClients.has(res)) {
                  this.pausedClients.add(res);
                }
              }
            }

            if (this.pausedClients.has(res) || res._backlog.length > 0) {
              if (!res._drainBound) {
                res._drainBound = true;
                const flushAndResume = () => {
                  while (res._backlog && res._backlog.length > 0 && !res.writableEnded && !res.destroyed) {
                    const nextChunk = res._backlog[0];
                    const canWrite = res.write(nextChunk);
                    res._backlog.shift();
                    res._backlogBytes -= nextChunk.length;
                    if (!canWrite) {
                      if (res._backlogBytes < MAX_PAUSE_BUFFER_BYTES && !this.isKilled) {
                        try { this.ffmpegProc?.stdout?.resume(); } catch {}
                      }
                      return;
                    }
                  }
                  res._drainBound = false;
                  res.removeListener("drain", flushAndResume);
                  res.removeListener("close", onClosed);
                  this.pausedClients.delete(res);
                  if (this.pausedClients.size === 0 && !this.isKilled) {
                    try { this.ffmpegProc?.stdout?.resume(); } catch {}
                  }
                };
                const onClosed = () => {
                  res._drainBound = false;
                  res._backlog = [];
                  res._backlogBytes = 0;
                  res.removeListener("drain", flushAndResume);
                  res.removeListener("close", onClosed);
                  this.pausedClients.delete(res);
                  if (this.pausedClients.size === 0 && !this.isKilled) {
                    try { this.ffmpegProc?.stdout?.resume(); } catch {}
                  }
                };
                res.on("drain", flushAndResume);
                res.once("close", onClosed);
              }
              if (res._backlogBytes >= MAX_PAUSE_BUFFER_BYTES) {
                try { this.ffmpegProc?.stdout?.pause(); } catch {}
              }
            }
          },
          destroy() {
            if (this.isKilled) return;
            this.isKilled = true;
            this.pausedClients.clear();
            if (this.diskWriteStream) {
              try { this.diskWriteStream.end(); } catch {}
            }
            try {
              try { this.ffmpegProc.kill("SIGKILL"); } catch {}
              if (process.platform === "win32" && this.ffmpegProc.pid) {
                exec(`taskkill /pid ${this.ffmpegProc.pid} /T /F`, () => {});
              }
            } catch {}
            activeTranscodeSessions.delete(sessionKey);
            // Immediately unlink partial temporary file if not marked complete
            if (!this.isComplete && fs.existsSync(this.partFilePath)) {
              try { fs.unlinkSync(this.partFilePath); } catch {}
            }
          }
        };

        let errLog = "";
        const attachFfmpegEvents = (proc) => {
          if (proc.stdout) proc.stdout.highWaterMark = 4 * 1024 * 1024;

          proc.stdout.on("data", (chunk) => {
            if (session.isKilled) return;
            session.bytesWritten += chunk.length;
            session.lastAccess = Date.now();
            if (session.diskWriteStream) {
              try {
                session.diskWriteStream.write(chunk);
              } catch {}
            }

            for (const listener of session.listeners) {
              try {
                listener(chunk);
              } catch {}
            }
          });

          proc.stderr.on("data", (chunk) => {
            errLog += chunk.toString();
            if (errLog.length > 2000) errLog = errLog.slice(-2000);
          });

          proc.on("close", (code) => {
            // Fallback from D3D11VA hardware decode to CPU decode if an exotic stream rejects hwaccel
            if (
              code !== 0 &&
              !session.isKilled &&
              session.bytesWritten === 0 &&
              !session.usedHwFallback &&
              args.includes("d3d11va") &&
              !/401|Unauthorized|403|Forbidden/i.test(errLog)
            ) {
              session.usedHwFallback = true;
              const swArgs = [];
              for (let i = 0; i < args.length; i++) {
                if (
                  (args[i] === "-hwaccel" && (args[i + 1] === "d3d11va" || args[i + 1] === "cuda")) ||
                  (args[i] === "-hwaccel_device" && args[i + 1])
                ) {
                  i++;
                  continue;
                }
                swArgs.push(args[i]);
              }
              errLog = "";
              const swProc = spawn(ffmpegInstaller.path, swArgs, {
                stdio: ["ignore", "pipe", "pipe"],
                windowsHide: true,
              });
              if (swProc.pid) {
                try { os.setPriority(swProc.pid, os.constants.priority.PRIORITY_BELOW_NORMAL); } catch {}
              }
              session.ffmpegProc = swProc;
              attachFfmpegEvents(swProc);
              return;
            }

            // Auto-failover from Drive API v3 (401 expired token or 403 quota burst) to local Rclone HTTP server
            if (
              code !== 0 &&
              !session.isKilled &&
              session.bytesWritten === 0 &&
              fallbackRcloneUrl &&
              !session.usedFallback &&
              /401|Unauthorized|403|Forbidden|Invalid data/i.test(errLog)
            ) {
              session.usedFallback = true;
              if (/401|Unauthorized/i.test(errLog)) {
                cachedRcloneToken = "";
                cachedRcloneExpiry = 0;
              } else {
                driveApiCooldownUntil = Date.now() + 15 * 1000;
              }
              resolvedUrlCache.clear();
              console.log(`[Kinnema Transcode] Drive API v3 error — failing over seamlessly to Rclone: ${fallbackRcloneUrl}`);
              const fbArgs = [];
              let skipNext = false;
              for (let i = 0; i < args.length; i++) {
                if (skipNext) {
                  skipNext = false;
                  continue;
                }
                if (args[i] === "-headers") {
                  skipNext = true;
                  continue;
                }
                if (args[i] === "-seekable") {
                  fbArgs.push("-seekable", "1");
                  skipNext = true;
                  continue;
                }
                if (args[i] === ffmpegInputSource) {
                  fbArgs.push(fallbackRcloneUrl);
                  continue;
                }
                fbArgs.push(args[i]);
              }
              errLog = "";
              const fbProc = spawn(ffmpegInstaller.path, fbArgs, {
                stdio: ["ignore", "pipe", "pipe"],
                windowsHide: true,
              });
              session.ffmpegProc = fbProc;
              attachFfmpegEvents(fbProc);
              return;
            }

            if (session.diskWriteStream) {
              try { session.diskWriteStream.end(); } catch {}
            }
            if (code === 0 && !session.isKilled) {
              session.isComplete = true;
              for (const client of session.clients) {
                try {
                  if (!client.writableEnded) client.end();
                } catch {}
              }
              const hadIoError = /I\/O error|End of file|403 Forbidden|404 Not Found/i.test(errLog);
              if (seekSec === 0 && !hadIoError && session.bytesWritten > 5 * 1024 * 1024) {
                setTimeout(() => {
                  try {
                    if (fs.existsSync(partFilePath)) {
                      fs.renameSync(partFilePath, finalFilePath);
                      fs.writeFileSync(path.join(cacheDir, `${cacheKey}.complete`), "1", "utf8");
                      console.log(`[Kinnema Cache] Full video transcode completed and saved: ${finalFilePath}`);
                    }
                  } catch {}
                }, 500);
              }
            } else if (code !== 0 && code !== null) {
              console.warn(`[Kinnema Transcode] FFmpeg exited (${code}). Snippet: ${errLog.slice(-300)}`);
              session.destroy();
              for (const client of session.clients) {
                try {
                  if (!client.headersSent) {
                    client.writeHead(502, { "Content-Type": "application/json" });
                    client.end(JSON.stringify({ error: "FFmpeg error", code, details: errLog.slice(-300) }));
                  } else if (!client.writableEnded) {
                    client.destroy();
                  }
                } catch {}
              }
            }
          });
        };

        attachFfmpegEvents(ffmpegProc);

        // Per-Player Preemption: terminate previous FFmpeg sessions for THIS player tab or same video
        // (avoids cross-tab ping-pong kills when multiple browser tabs are open)
        for (const [k, s] of activeTranscodeSessions.entries()) {
          if (k !== sessionKey && (s.playerId === playerId || k.startsWith(cacheKey))) {
            console.log(`[Kinnema Transcode] Preempting previous transcode session: ${k}`);
            try { s.destroy(); } catch {}
          }
        }

        activeTranscodeSessions.set(sessionKey, session);

        // Periodically check idle timeout: if no clients connected for 2 seconds, destroy session immediately
        const idleChecker = setInterval(() => {
          if (session.isKilled) {
            clearInterval(idleChecker);
            return;
          }
          if (session.clients.size === 0 && Date.now() - session.lastAccess > 2000) {
            console.log(`[Kinnema Transcode] Stopping idle session ${sessionKey}`);
            session.destroy();
            clearInterval(idleChecker);
          }
        }, 1000);

        return session;
      }

      const resolvedUrlCache = new Map();
      let driveApiCooldownUntil = 0;

      // In-memory LRU head+tail Range cache (1 MB head + 1 MB tail per file, max 6 files = ~12 MB RAM)
      // Eliminates 8+ sequential HTTPS round-trips for MKV header/Cues on remote seeks (~9.4s -> ~1.5s)
      const HEAD_CACHE_BYTES = 1024 * 1024;
      const TAIL_CACHE_BYTES = 1024 * 1024;
      const driveRangeCache = new Map();

      function getDriveRangeEntry(fileId) {
        let entry = driveRangeCache.get(fileId);
        if (!entry) {
          if (driveRangeCache.size >= 6) {
            let oldestKey = null;
            let oldestTime = Infinity;
            for (const [k, v] of driveRangeCache.entries()) {
              if (v.lastAccess < oldestTime) {
                oldestTime = v.lastAccess;
                oldestKey = k;
              }
            }
            if (oldestKey) driveRangeCache.delete(oldestKey);
          }
          entry = {
            totalSize: 0,
            headBuf: null,
            headPromise: null,
            tailStart: 0,
            tailBuf: null,
            tailPromise: null,
            lastAccess: Date.now(),
          };
          driveRangeCache.set(fileId, entry);
        }
        entry.lastAccess = Date.now();
        return entry;
      }

      async function fetchDriveRangeBytes(fileId, token, start, end) {
        const driveUrl = `https://www.googleapis.com/drive/v3/files/${fileId}?alt=media&supportsAllDrives=true`;
        const upRes = await fetch(driveUrl, {
          headers: {
            Authorization: `Bearer ${token}`,
            Range: `bytes=${start}-${end}`,
            "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36",
          },
        });
        if (!upRes.ok && upRes.status !== 206) {
          const err = new Error(`Drive HTTP ${upRes.status}`);
          err.status = upRes.status;
          throw err;
        }
        const cr = upRes.headers.get("content-range") || "";
        const m = cr.match(/bytes\s+\d+-\d+\/(\d+)/i);
        const totalSize = m ? parseInt(m[1], 10) : parseInt(upRes.headers.get("content-length") || "0", 10);
        const buf = Buffer.from(await upRes.arrayBuffer());
        return { buf, totalSize };
      }

      function ensureTailCache(entry, fileId, token) {
        if (entry.tailBuf || entry.totalSize <= HEAD_CACHE_BYTES) return entry.tailPromise;
        if (!entry.tailPromise) {
          const tailStart = Math.max(HEAD_CACHE_BYTES, entry.totalSize - TAIL_CACHE_BYTES);
          const tailEnd = entry.totalSize - 1;
          entry.tailPromise = fetchDriveRangeBytes(fileId, token, tailStart, tailEnd)
            .then(({ buf }) => {
              entry.tailStart = tailStart;
              entry.tailBuf = buf;
            })
            .catch(() => {})
            .finally(() => {
              entry.tailPromise = null;
            });
        }
        return entry.tailPromise;
      }

      async function ensureHeadCache(entry, fileId, token) {
        if (entry.headBuf) return;
        if (!entry.headPromise) {
          entry.headPromise = fetchDriveRangeBytes(fileId, token, 0, HEAD_CACHE_BYTES - 1)
            .then(({ buf, totalSize }) => {
              entry.headBuf = buf;
              if (totalSize > 0) entry.totalSize = totalSize;
              // Immediately warm the MKV Cues/tail in background
              ensureTailCache(entry, fileId, token);
            })
            .finally(() => {
              entry.headPromise = null;
            });
        }
        await entry.headPromise;
      }

      server.middlewares.use("/api/drive-range-proxy", async (req, res) => {
        const parsed = url.parse(req.url, true);
        const fileId = (parsed.query.fileId || "").toString().trim();
        if (!fileId) {
          res.statusCode = 400;
          return res.end("Missing fileId");
        }

        let resClosed = false;
        let abortCtrl = null;
        const onClose = () => {
          resClosed = true;
          if (abortCtrl) {
            try { abortCtrl.abort(); } catch {}
          }
        };
        req.on("close", onClose);
        res.on("close", onClose);

        try {
          const token = (await getActiveRcloneToken()) || (parsed.query.token ? decodeURIComponent(parsed.query.token) : "");
          if (!token) {
            res.statusCode = 401;
            return res.end("Unauthorized");
          }

          const entry = getDriveRangeEntry(fileId);
          await ensureHeadCache(entry, fileId, token);
          if (resClosed) return;

          const totalSize = entry.totalSize || entry.headBuf.length;
          const rangeHeader = req.headers.range;
          let start = 0;
          let end = totalSize - 1;
          let isRangeReq = false;

          if (rangeHeader) {
            const m = rangeHeader.match(/bytes=(\d+)-(\d*)/);
            if (m) {
              isRangeReq = true;
              start = parseInt(m[1], 10);
              end = m[2] ? Math.min(parseInt(m[2], 10), totalSize - 1) : totalSize - 1;
            }
          }

          if (start >= totalSize || start > end) {
            res.writeHead(416, { "Content-Range": `bytes */${totalSize}` });
            return res.end();
          }

          const commonHeaders = {
            "Accept-Ranges": "bytes",
            "Content-Type": "application/octet-stream",
            "Content-Length": String(end - start + 1),
          };
          if (isRangeReq) {
            commonHeaders["Content-Range"] = `bytes ${start}-${end}/${totalSize}`;
          }

          if (req.method === "HEAD") {
            res.writeHead(isRangeReq ? 206 : 200, commonHeaders);
            return res.end();
          }

          // 1. Tail cache hit (MKV Cues / Tags at end of file -> 0ms RAM hit!)
          if (entry.totalSize > HEAD_CACHE_BYTES && start >= Math.max(HEAD_CACHE_BYTES, entry.totalSize - TAIL_CACHE_BYTES)) {
            if (!entry.tailBuf) {
              await ensureTailCache(entry, fileId, token);
              if (resClosed) return;
            }
            if (entry.tailBuf && start >= entry.tailStart && end < entry.tailStart + entry.tailBuf.length) {
              res.writeHead(isRangeReq ? 206 : 200, commonHeaders);
              return res.end(entry.tailBuf.subarray(start - entry.tailStart, end - entry.tailStart + 1));
            }
          }

          // 2. Head cache hit (MKV EBML Header / Tracks -> 0ms RAM hit!)
          if (entry.headBuf && start < entry.headBuf.length) {
            res.writeHead(isRangeReq ? 206 : 200, commonHeaders);
            const headEnd = Math.min(end, entry.headBuf.length - 1);
            const slice = entry.headBuf.subarray(start, headEnd + 1);
            await new Promise((resolve) => res.write(slice, resolve));
            if (headEnd >= end) {
              if (!resClosed) res.end();
              return;
            }
            // Wait briefly: FFmpeg closes the socket right after reading MKV header bytes before seeking to Cues
            await new Promise((resolve) => setTimeout(resolve, 25));
            if (resClosed) return;
            start = headEnd + 1;
          } else {
            res.writeHead(isRangeReq ? 206 : 200, commonHeaders);
          }

          // 3. Stream remaining/target range directly from Google Drive with AbortController
          abortCtrl = new AbortController();
          const driveUrl = `https://www.googleapis.com/drive/v3/files/${fileId}?alt=media&supportsAllDrives=true`;
          const upRes = await fetch(driveUrl, {
            signal: abortCtrl.signal,
            headers: {
              Authorization: `Bearer ${token}`,
              Range: `bytes=${start}-${end}`,
              "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36",
            },
          });

          if (!upRes.ok && upRes.status !== 206) {
            if (!res.headersSent) res.statusCode = upRes.status;
            return res.end();
          }

          const reader = upRes.body?.getReader();
          if (!reader) return res.end();
          while (!resClosed) {
            const { done, value } = await reader.read();
            if (done || resClosed) break;
            if (!res.write(value)) {
              await new Promise((resolve) => res.once("drain", resolve));
            }
          }
          if (!resClosed) res.end();
        } catch (err) {
          if (err?.name !== "AbortError" && !resClosed) {
            if (!res.headersSent) {
              res.statusCode = err?.status || 502;
              res.end(err?.message || "Range proxy error");
            } else {
              try { res.destroy(); } catch {}
            }
          }
        }
      });

      // Blomp Cloud Storage (Rclone OpenStack Swift on 127.0.0.1:8081 + Direct Swift REST API)
      const blompSessionMap = new Map();
      const blompRcloneServers = new Map();

      function getBlompRemoteName(email) {
        const clean = (email || "").trim().toLowerCase();
        if (!clean) return "blomp";
        const hash = crypto.createHash("md5").update(clean).digest("hex").slice(0, 8);
        return `blomp_${hash}`;
      }

      function loadAllBlompConfigs() {
        try {
          if (fs.existsSync(BLOMP_CONFIG_PATH)) {
            const raw = JSON.parse(fs.readFileSync(BLOMP_CONFIG_PATH, "utf8"));
            if (raw && raw.accounts && typeof raw.accounts === "object") {
              return {
                activeEmail: raw.activeEmail || Object.values(raw.accounts)[0]?.email || "",
                accounts: raw.accounts,
              };
            }
            // Migrate legacy single-account format seamlessly
            if (raw && raw.email && raw.password) {
              const key = raw.email.trim().toLowerCase();
              return {
                activeEmail: raw.email,
                accounts: { [key]: raw },
              };
            }
          }
        } catch {}
        return { activeEmail: "", accounts: {} };
      }

      function saveAllBlompConfigs(store) {
        ensureCloudMetadataDir();
        fs.writeFileSync(BLOMP_CONFIG_PATH, JSON.stringify(store, null, 2), "utf8");
      }

      function loadSavedBlompConfig(targetEmail = "") {
        const store = loadAllBlompConfigs();
        const key = (targetEmail || store.activeEmail || "").trim().toLowerCase();
        if (key && store.accounts[key]) return store.accounts[key];
        const first = Object.values(store.accounts)[0];
        return first || null;
      }

      function parseBlompTarget(rawPathOrUri, explicitAccount = "") {
        const cleaned = (rawPathOrUri || "").toString().replace(/^blomp:\/\//i, "").replace(/^\/+/, "");
        if (explicitAccount) {
          return { email: explicitAccount.trim(), objPath: cleaned };
        }
        const slashIdx = cleaned.indexOf("/");
        if (slashIdx > 0) {
          let firstSeg = cleaned.slice(0, slashIdx);
          try { firstSeg = decodeURIComponent(firstSeg); } catch {}
          if (firstSeg.includes("@")) {
            const store = loadAllBlompConfigs();
            const matched = store.accounts[firstSeg.trim().toLowerCase()];
            if (matched?.email) {
              return { email: matched.email, objPath: cleaned.slice(slashIdx + 1) };
            }
            // Even if account wasn't in store yet, preserve the email prefix
            return { email: firstSeg.trim(), objPath: cleaned.slice(slashIdx + 1) };
          }
        }
        return { email: "", objPath: cleaned };
      }

      async function ensureBlompRcloneHttpServer(emailOverride) {
        try {
          const cfg = (emailOverride && blompSessionMap.get(emailOverride.toLowerCase())) || loadSavedBlompConfig(emailOverride);
          const email = emailOverride || cfg?.email;
          if (!email) return 0;
          const key = email.trim().toLowerCase();
          const existing = blompRcloneServers.get(key);
          if (existing?.proc && !existing.proc.killed && existing.proc.exitCode === null) {
            return existing.port;
          }

          const configPath = getRcloneConfigPath();
          let conf = fs.existsSync(configPath) ? fs.readFileSync(configPath, "utf8") : "";
          const perAccountRemote = getBlompRemoteName(email);
          if (!conf.includes(`[${perAccountRemote}]`) && cfg?.password) {
            try {
              const bin = getRcloneBinary();
              await new Promise((resolve) => {
                execFile(
                  bin,
                  [
                    "config", "create", perAccountRemote, "swift",
                    "env_auth=false",
                    `user=${email}`,
                    `key=${cfg.password}`,
                    "auth=https://authenticate.blomp.com/v2.0",
                    "tenant=storage",
                    "auth_version=2",
                  ],
                  { timeout: 15000 },
                  () => resolve()
                );
              });
              conf = fs.existsSync(configPath) ? fs.readFileSync(configPath, "utf8") : conf;
            } catch {}
          }
          const remoteName = conf.includes(`[${perAccountRemote}]`) ? perAccountRemote : "";
          if (!remoteName) return 0;

          // Pick a free local port (skip any port already in use by another account or orphaned process)
          const usedPorts = new Set(Array.from(blompRcloneServers.values()).map((s) => s.port));
          const hashOffset = parseInt(crypto.createHash("md5").update(key).digest("hex").slice(0, 4), 16) % 500;
          let port = 8100 + hashOffset;
          while (usedPorts.has(port) || (await isPortOpen(port))) {
            port++;
          }

          const bin = getRcloneBinary();
          const proc = spawn(bin, [
            "serve", "http", `${remoteName}:${email}`,
            "--addr", `127.0.0.1:${port}`,
            "--vfs-cache-mode", "off",
            "--vfs-read-chunk-size", "2M",
            "--vfs-read-chunk-size-limit", "64M",
            "--vfs-read-ahead", "32M",
            "--buffer-size", "32M",
            "--transfers", "8",
            "--checkers", "8",
            "--contimeout", "10s",
            "--timeout", "30s",
            "--low-level-retries", "10"
          ], { stdio: "ignore", detached: true });
          proc.on("exit", () => {
            const cur = blompRcloneServers.get(key);
            if (cur && cur.proc === proc) {
              blompRcloneServers.delete(key);
            }
          });
          proc.unref();
          blompRcloneServers.set(key, { port, proc, remoteName });
          console.log(`[Rclone Swift Engine] Blomp HTTP Server (${email}) running on 127.0.0.1:${port}`);
          return port;
        } catch {
          return 0;
        }
      }

      async function configureBlompRcloneRemote(email, password) {
        const bin = getRcloneBinary();
        const remoteName = getBlompRemoteName(email);
        await new Promise((resolve) => {
          execFile(bin, ["config", "delete", remoteName], { timeout: 5000 }, () => resolve());
        });
        await new Promise((resolve, reject) => {
          execFile(
            bin,
            [
              "config", "create", remoteName, "swift",
              "env_auth=false",
              `user=${email}`,
              `key=${password}`,
              "auth=https://authenticate.blomp.com/v2.0",
              "tenant=storage",
              "auth_version=2",
            ],
            { timeout: 15000 },
            (err) => (err ? reject(err) : resolve())
          );
        });
        await ensureBlompRcloneHttpServer(email);
      }

      async function authenticateBlomp(email, password) {
        const res = await fetch("https://authenticate.blomp.com/v2.0/tokens", {
          method: "POST",
          headers: { "Content-Type": "application/json", Accept: "application/json" },
          body: JSON.stringify({
            auth: {
              passwordCredentials: { username: email, password },
              tenantName: "storage",
            },
          }),
        });
        if (!res.ok) {
          const text = await res.text().catch(() => "");
          throw new Error(`Blomp authentication failed (${res.status}): ${text.slice(0, 120) || "Invalid email or password"}`);
        }
        const data = await res.json();
        const authToken = data?.access?.token?.id;
        const expiresAt = data?.access?.token?.expires ? new Date(data.access.token.expires).getTime() : Date.now() + 23 * 3600 * 1000;
        const objCatalog = (data?.access?.serviceCatalog || []).find((s) => s.type === "object-store");
        const storageUrl = objCatalog?.endpoints?.[0]?.publicURL;
        if (!authToken || !storageUrl) {
          throw new Error("Blomp did not return an OpenStack Swift storage URL.");
        }
        const saved = { email, password, authToken, storageUrl: storageUrl.replace(/\/+$/, ""), expiresAt };
        const key = email.trim().toLowerCase();
        blompSessionMap.set(key, saved);
        const store = loadAllBlompConfigs();
        store.activeEmail = email;
        store.accounts[key] = saved;
        saveAllBlompConfigs(store);
        return saved;
      }

      async function getActiveBlompSession(forceRefresh = false, targetEmail = "") {
        const key = (targetEmail || "").trim().toLowerCase();
        const cfg = (key ? blompSessionMap.get(key) : null) || loadSavedBlompConfig(targetEmail);
        if (!cfg || !cfg.email || !cfg.password) return null;
        const cfgKey = cfg.email.trim().toLowerCase();
        if (!forceRefresh && cfg.authToken && cfg.storageUrl && cfg.expiresAt > Date.now() + 60_000) {
          blompSessionMap.set(cfgKey, cfg);
          return cfg;
        }
        return await authenticateBlomp(cfg.email, cfg.password);
      }

      // Pre-warm all saved Blomp Rclone HTTP servers at boot so Blomp movies start instantly
      setTimeout(() => {
        try {
          const store = loadAllBlompConfigs();
          for (const acct of Object.values(store.accounts || {})) {
            if (acct?.email && acct?.password) {
              ensureBlompRcloneHttpServer(acct.email).catch(() => {});
            }
          }
        } catch {}
      }, 1500);

      server.middlewares.use("/api/blomp/connect", async (req, res) => {
        res.setHeader("Content-Type", "application/json");
        if (req.method !== "POST" && req.method !== "GET") {
          res.statusCode = 405;
          return res.end(JSON.stringify({ error: "Method not allowed" }));
        }
        try {
          const body = await readJsonBody(req);
          const email = (body.email || "").toString().trim();
          const password = (body.password || "").toString();
          if (!email || !password) {
            res.statusCode = 400;
            return res.end(JSON.stringify({ error: "Blomp email and password are required" }));
          }
          const session = await authenticateBlomp(email, password);
          try { await configureBlompRcloneRemote(email, password); } catch (re) {
            console.warn("[Rclone Swift Config notice]:", re.message);
          }
          return res.end(JSON.stringify({ connected: true, email: session.email, rcloneSwift: true }));
        } catch (e) {
          res.statusCode = 401;
          return res.end(JSON.stringify({ error: e.message || "Blomp login failed" }));
        }
      });

      server.middlewares.use("/api/blomp/status", async (req, res) => {
        res.setHeader("Content-Type", "application/json");
        const parsed = url.parse(req.url, true);
        const targetEmail = (parsed.query.email || "").toString().trim();
        const store = loadAllBlompConfigs();
        const accounts = Object.values(store.accounts)
          .filter((a) => a && a.email && a.password)
          .map((a) => ({ email: a.email }));
        const cfg = targetEmail ? loadSavedBlompConfig(targetEmail) : loadSavedBlompConfig();
        return res.end(JSON.stringify({
          configured: Boolean(cfg?.email && cfg?.password) || accounts.length > 0,
          email: cfg?.email || accounts[0]?.email || "",
          accounts,
        }));
      });

      server.middlewares.use("/api/blomp/disconnect", async (req, res) => {
        res.setHeader("Content-Type", "application/json");
        const parsed = url.parse(req.url, true);
        let targetEmail = (parsed.query.email || "").toString().trim();
        if (!targetEmail && req.method === "POST") {
          try {
            const body = await readJsonBody(req);
            targetEmail = (body?.email || "").toString().trim();
          } catch {}
        }

        if (targetEmail) {
          const key = targetEmail.toLowerCase();
          blompSessionMap.delete(key);
          const srv = blompRcloneServers.get(key);
          if (srv?.proc) {
            try { srv.proc.kill("SIGKILL"); } catch {}
          }
          blompRcloneServers.delete(key);
          const remoteName = getBlompRemoteName(targetEmail);
          try {
            execFile(getRcloneBinary(), ["config", "delete", remoteName], { timeout: 5000 }, () => {});
          } catch {}
          const store = loadAllBlompConfigs();
          delete store.accounts[key];
          if ((store.activeEmail || "").toLowerCase() === key) {
            store.activeEmail = Object.values(store.accounts)[0]?.email || "";
          }
          if (Object.keys(store.accounts).length === 0) {
            if (fs.existsSync(BLOMP_CONFIG_PATH)) {
              try { fs.unlinkSync(BLOMP_CONFIG_PATH); } catch {}
            }
          } else {
            saveAllBlompConfigs(store);
          }
          return res.end(JSON.stringify({ disconnected: true, email: targetEmail }));
        }

        // Disconnect all Blomp accounts
        blompSessionMap.clear();
        for (const srv of blompRcloneServers.values()) {
          if (srv?.proc) {
            try { srv.proc.kill("SIGKILL"); } catch {}
          }
        }
        blompRcloneServers.clear();
        try {
          execFile(getRcloneBinary(), ["config", "delete", "blomp"], { timeout: 5000 }, () => {});
        } catch {}
        if (fs.existsSync(BLOMP_CONFIG_PATH)) {
          try { fs.unlinkSync(BLOMP_CONFIG_PATH); } catch {}
        }
        return res.end(JSON.stringify({ disconnected: true }));
      });

      server.middlewares.use("/api/blomp/scan", async (req, res) => {
        res.setHeader("Content-Type", "application/json");
        try {
          const parsed = url.parse(req.url, true);
          const targetEmail = (parsed.query.email || "").toString().trim();
          let session = await getActiveBlompSession(false, targetEmail);
          if (!session) {
            return res.end(JSON.stringify({ items: [], error: "Blomp not connected" }));
          }
          await ensureBlompRcloneHttpServer(session.email);
          const remoteName = getBlompRemoteName(session.email);
          const videoExtRe = /\.(mp4|mkv|avi|mov|wmv|webm|flv|m4v|ts)$/i;

          // Primary: Rclone Swift lsjson (handles large Swift DLO/SLO segments & nested folders)
          const rcloneItems = await new Promise((resolve) => {
            execFile(
              getRcloneBinary(),
              ["lsjson", `${remoteName}:${session.email}`, "-R"],
              { maxBuffer: 10 * 1024 * 1024, timeout: 25000 },
              (err, stdout) => {
                if (err || !stdout) return resolve(null);
                try {
                  const arr = JSON.parse(stdout.slice(stdout.indexOf("[")));
                  resolve(
                    arr
                      .filter((o) => !o.IsDir && o.Path && videoExtRe.test(o.Path))
                      .map((o) => ({
                        ID: `blomp:${session.email}:${o.Path}`,
                        Name: path.basename(o.Path),
                        Path: o.Path,
                        AccountEmail: session.email,
                        Size: Number(o.Size || 0),
                        ModTime: o.ModTime || "",
                        IsDir: false,
                      }))
                  );
                } catch {
                  resolve(null);
                }
              }
            );
          });
          if (Array.isArray(rcloneItems)) {
            return res.end(JSON.stringify({ items: rcloneItems, email: session.email, ok: true, via: "rclone-swift" }));
          }

          // Fallback: Direct OpenStack Swift REST API
          const containerUrl = `${session.storageUrl}/${encodeURIComponent(session.email)}?format=json`;
          let listRes = await fetch(containerUrl, { headers: { "X-Auth-Token": session.authToken } });
          if (listRes.status === 401) {
            session = await getActiveBlompSession(true, session.email);
            listRes = await fetch(containerUrl, { headers: { "X-Auth-Token": session.authToken } });
          }
          if (!listRes.ok) {
            return res.end(JSON.stringify({ items: [], error: `Blomp scan failed (${listRes.status})` }));
          }
          const objects = await listRes.json();
          const items = (Array.isArray(objects) ? objects : [])
            .filter((o) => o && o.name && videoExtRe.test(o.name))
            .map((o) => ({
              ID: `blomp:${session.email}:${o.name}`,
              Name: path.basename(o.name),
              Path: o.name,
              AccountEmail: session.email,
              Size: Number(o.bytes || 0),
              ModTime: o.last_modified || "",
              IsDir: false,
            }));
          return res.end(JSON.stringify({ items, email: session.email, ok: true }));
        } catch (e) {
          return res.end(JSON.stringify({ items: [], error: e.message }));
        }
      });

      server.middlewares.use("/api/blomp-range-proxy", async (req, res) => {
        const parsed = url.parse(req.url, true);
        const explicitAccount = (parsed.query.account || "").toString().trim();
        const { email: targetAccountEmail, objPath } = parseBlompTarget((parsed.query.path || "").toString(), explicitAccount);
        if (!objPath) {
          res.statusCode = 400;
          return res.end("Missing Blomp object path");
        }
        let resClosed = false;
        const abortCtrl = new AbortController();
        const onClose = () => {
          resClosed = true;
          try { abortCtrl.abort(); } catch {}
        };
        req.on("close", onClose);
        res.on("close", onClose);

        try {
          let session = await getActiveBlompSession(false, targetAccountEmail);
          if (!session) {
            res.statusCode = 401;
            return res.end("Blomp not connected");
          }
          const encodedObj = objPath.split("/").map(encodeURIComponent).join("/");
          const targetUrl = `${session.storageUrl}/${encodeURIComponent(session.email)}/${encodedObj}`;
          const headers = { "X-Auth-Token": session.authToken };
          if (req.headers.range) headers.Range = req.headers.range;

          let upRes = await fetch(targetUrl, {
            method: req.method === "HEAD" ? "HEAD" : "GET",
            headers,
            signal: abortCtrl.signal,
          });
          if (upRes.status === 401) {
            session = await getActiveBlompSession(true, session.email);
            headers["X-Auth-Token"] = session.authToken;
            upRes = await fetch(targetUrl, {
              method: req.method === "HEAD" ? "HEAD" : "GET",
              headers,
              signal: abortCtrl.signal,
            });
          }

          const outHeaders = {
            "Accept-Ranges": "bytes",
            "Content-Type": upRes.headers.get("content-type") || "application/octet-stream",
          };
          const cl = upRes.headers.get("content-length");
          const cr = upRes.headers.get("content-range");
          if (cl) outHeaders["Content-Length"] = cl;
          if (cr) outHeaders["Content-Range"] = cr;

          res.writeHead(upRes.status, outHeaders);
          if (req.method === "HEAD" || !upRes.body) return res.end();

          const reader = upRes.body.getReader();
          while (!resClosed) {
            const { done, value } = await reader.read();
            if (done || resClosed) break;
            if (!res.write(value)) {
              await new Promise((resolve) => res.once("drain", resolve));
            }
          }
          if (!resClosed) res.end();
        } catch (err) {
          if (err?.name !== "AbortError" && !resClosed) {
            if (!res.headersSent) {
              res.statusCode = 502;
              res.end(err?.message || "Blomp proxy error");
            } else {
              try { res.destroy(); } catch {}
            }
          }
        }
      });

      // ---------------- ONEDRIVE (RCLONE 127.0.0.1:8082) & TERABOX (ALIST BRIDGE) ----------------
      const TERABOX_CONFIG_PATH = path.join(CLOUD_METADATA_DIR, "terabox_config.json");
      let onedriveRcloneHttpProc = null;

      function loadSavedTeraboxConfig() {
        try {
          if (fs.existsSync(TERABOX_CONFIG_PATH)) {
            return JSON.parse(fs.readFileSync(TERABOX_CONFIG_PATH, "utf8"));
          }
        } catch {}
        return null;
      }

      async function getAlistAdminToken(cfg, forceRefresh = false) {
        if (!cfg?.host) return "";
        if (cfg.token && !forceRefresh) return cfg.token;
        const host = cfg.host.replace(/\/+$/, "");
        try {
          const loginR = await fetch(`${host}/api/auth/login`, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              username: cfg.username || "admin",
              password: cfg.password || "admin123",
            }),
          });
          const loginJson = await loginR.json();
          if (loginJson?.data?.token) {
            cfg.token = loginJson.data.token;
            try {
              const existing = fs.existsSync(TERABOX_CONFIG_PATH)
                ? JSON.parse(fs.readFileSync(TERABOX_CONFIG_PATH, "utf8"))
                : { ...cfg };
              existing.token = cfg.token;
              fs.writeFileSync(TERABOX_CONFIG_PATH, JSON.stringify(existing, null, 2));
            } catch {}
            return cfg.token;
          }
        } catch {}
        return cfg.token || "";
      }

      const alistRawUrlCache = new Map();

      async function resolveTeraboxAlistStreamUrl(tbCfg, cleanTbPath, forceRefresh = false) {
        const cached = alistRawUrlCache.get(cleanTbPath);
        if (!forceRefresh && cached && Date.now() - cached.ts < 60000) {
          return cached;
        }
        const host = (tbCfg?.host || "http://127.0.0.1:5244").replace(/\/+$/, "").replace("://localhost:", "://127.0.0.1:");
        const encodedPath = cleanTbPath.split("/").map(encodeURIComponent).join("/");
        try {
          let token = await getAlistAdminToken(tbCfg, false);
          let r = await fetch(`${host}/api/fs/get`, {
            method: "POST",
            headers: {
              "Content-Type": "application/json",
              ...(token ? { Authorization: token } : {}),
            },
            body: JSON.stringify({ path: cleanTbPath, password: "" }),
          });
          let json = await r.json().catch(() => ({}));
          if (json?.code === 401 || r.status === 401) {
            token = await getAlistAdminToken(tbCfg, true);
            r = await fetch(`${host}/api/fs/get`, {
              method: "POST",
              headers: {
                "Content-Type": "application/json",
                ...(token ? { Authorization: token } : {}),
              },
              body: JSON.stringify({ path: cleanTbPath, password: "" }),
            });
            json = await r.json().catch(() => ({}));
          }
          let resolved = "";
          if (json?.data?.raw_url) {
            resolved = json.data.raw_url.replace("://localhost:", "://127.0.0.1:");
          } else if (json?.data?.sign) {
            resolved = `${host}/p${encodedPath}?sign=${encodeURIComponent(json.data.sign)}`;
          }
          const size = Number(json?.data?.size || 0);
          if (resolved) {
            const entry = { url: resolved, size, ts: Date.now() };
            alistRawUrlCache.set(cleanTbPath, entry);
            return entry;
          }
        } catch {}
        return { url: `${host}/p${encodedPath}`, size: 0 };
      }

      function ensureOnedriveRcloneHttpServer() {
        try {
          const configPath = getRcloneConfigPath();
          if (!fs.existsSync(configPath)) return;
          const conf = fs.readFileSync(configPath, "utf8");
          if (!conf.includes("[onedrive]")) return;
          const bin = getRcloneBinary();
          if (!onedriveRcloneHttpProc || onedriveRcloneHttpProc.killed || onedriveRcloneHttpProc.exitCode !== null) {
            onedriveRcloneHttpProc = spawn(bin, [
              "serve", "http", "onedrive:",
              "--addr", "127.0.0.1:8082",
              "--vfs-cache-mode", "off",
              "--vfs-read-chunk-size", "1M",
              "--vfs-read-chunk-size-limit", "32M",
              "--vfs-read-ahead", "8M",
              "--buffer-size", "8M",
              "--transfers", "4",
              "--checkers", "4",
              "--low-level-retries", "10"
            ], { stdio: "ignore", detached: true });
            onedriveRcloneHttpProc.on("exit", () => { onedriveRcloneHttpProc = null; });
            onedriveRcloneHttpProc.unref();
            console.log("[Rclone OneDrive Engine] HTTP Server running on 127.0.0.1:8082");
          }
        } catch {}
      }

      server.middlewares.use("/api/onedrive/status", (req, res) => {
        res.setHeader("Content-Type", "application/json");
        try {
          const configPath = getRcloneConfigPath();
          if (!fs.existsSync(configPath)) return res.end(JSON.stringify({ configured: false }));
          const conf = fs.readFileSync(configPath, "utf8");
          const configured = conf.includes("[onedrive]");
          if (configured) ensureOnedriveRcloneHttpServer();
          return res.end(JSON.stringify({ configured }));
        } catch {
          return res.end(JSON.stringify({ configured: false }));
        }
      });

      server.middlewares.use("/api/onedrive/connect", async (req, res) => {
        res.setHeader("Content-Type", "application/json");
        if (req.method !== "POST" && req.method !== "GET") {
          res.statusCode = 405;
          return res.end(JSON.stringify({ error: "Method not allowed" }));
        }
        try {
          const body = await readJsonBody(req);
          const bin = getRcloneBinary();
          let tokenJson = "";

          if (body.useBrowserLogin) {
            // Free port 53682 if a previous rclone authorize process is still lingering
            try {
              if (activeLoginProc) {
                try { activeLoginProc.kill("SIGKILL"); } catch {}
                activeLoginProc = null;
              }
              await new Promise((r) => {
                execFile(
                  "powershell",
                  [
                    "-NoProfile",
                    "-Command",
                    "Get-NetTCPConnection -LocalPort 53682 -ErrorAction SilentlyContinue | ForEach-Object { Stop-Process -Id $_.OwningProcess -Force -ErrorAction SilentlyContinue }",
                  ],
                  { timeout: 3000, windowsHide: true },
                  () => r()
                );
              });
            } catch {}

            const authProc = spawn(bin, ["authorize", "onedrive"], {
              stdio: ["ignore", "pipe", "pipe"],
              detached: true,
              windowsHide: false,
            });
            activeLoginProc = authProc;
            authProc.unref();

            let responded = false;
            let combinedOut = "";
            const finishResponse = (payload, status = 200) => {
              if (responded) return;
              responded = true;
              res.statusCode = status;
              return res.end(JSON.stringify(payload));
            };

            const finalizeOneDriveToken = async (tokJson) => {
              let driveId = "";
              let driveType = "personal";
              try {
                const parsedTok = JSON.parse(tokJson);
                if (parsedTok?.access_token) {
                  const gRes = await fetch("https://graph.microsoft.com/v1.0/me/drive", {
                    headers: { Authorization: `Bearer ${parsedTok.access_token}` },
                  });
                  if (gRes.ok) {
                    const gData = await gRes.json();
                    if (gData?.id) driveId = String(gData.id);
                    if (gData?.driveType) driveType = String(gData.driveType);
                  }
                }
              } catch {}

              await new Promise((resolve) => {
                execFile(bin, ["config", "delete", "onedrive"], { timeout: 5000 }, () => resolve());
              });
              const createArgs = [
                "config",
                "create",
                "onedrive",
                "onedrive",
                `token=${tokJson}`,
                `drive_type=${driveType}`,
              ];
              if (driveId) createArgs.push(`drive_id=${driveId}`);
              await new Promise((resolve, reject) => {
                execFile(bin, createArgs, { timeout: 15000 }, (err) => (err ? reject(err) : resolve()));
              });
              ensureOnedriveRcloneHttpServer();
            };

            let tokenSaved = false;
            const handleChunk = async (chunk) => {
              const text = chunk.toString();
              combinedOut += text;

              const urlMatch = combinedOut.match(/https?:\/\/127\.0\.0\.1:\d+\/auth\?state=[^\s\r\n]+/);
              if (urlMatch && urlMatch[0] && !responded) {
                finishResponse({ launched: true, authUrl: urlMatch[0] });
              }

              if (!tokenSaved) {
                const tokMatch = combinedOut.match(/(\{[\s\S]*?"access_token"[\s\S]*?\})/);
                if (tokMatch && tokMatch[1]) {
                  tokenSaved = true;
                  const cleanTok = tokMatch[1].replace(/\r?\n/g, "").trim();
                  try {
                    await finalizeOneDriveToken(cleanTok);
                  } catch (e) {
                    console.warn("[OneDrive Connect] Failed saving token:", e?.message);
                  }
                }
              }
            };

            authProc.stdout?.on("data", handleChunk);
            authProc.stderr?.on("data", handleChunk);
            authProc.on("error", (err) => {
              if (activeLoginProc === authProc) activeLoginProc = null;
              finishResponse({ error: err.message || "Failed to start OneDrive login" }, 400);
            });
            authProc.on("exit", (code) => {
              if (activeLoginProc === authProc) activeLoginProc = null;
              if (!responded) {
                finishResponse(
                  { error: combinedOut.trim() || `OneDrive login exited (code ${code})` },
                  400
                );
              }
            });
            setTimeout(() => {
              if (!responded) {
                finishResponse({ launched: true });
              }
            }, 4000);
            return;
          } else {
            const rawToken = (body.token || "").toString().trim();
            if (!rawToken) {
              res.statusCode = 400;
              return res.end(JSON.stringify({ error: "OneDrive token or browser sign-in is required" }));
            }
            if (rawToken.startsWith("{")) {
              tokenJson = rawToken;
            } else {
              tokenJson = JSON.stringify({ access_token: rawToken, token_type: "Bearer" });
            }
          }

          let driveId = "";
          let driveType = "personal";
          try {
            const parsedTok = JSON.parse(tokenJson);
            if (parsedTok?.access_token) {
              const gRes = await fetch("https://graph.microsoft.com/v1.0/me/drive", {
                headers: { Authorization: `Bearer ${parsedTok.access_token}` },
              });
              if (gRes.ok) {
                const gData = await gRes.json();
                if (gData?.id) driveId = String(gData.id);
                if (gData?.driveType) driveType = String(gData.driveType);
              }
            }
          } catch {}

          await new Promise((resolve) => {
            execFile(bin, ["config", "delete", "onedrive"], { timeout: 5000 }, () => resolve());
          });
          const createArgs = [
            "config",
            "create",
            "onedrive",
            "onedrive",
            `token=${tokenJson}`,
            `drive_type=${driveType}`,
          ];
          if (driveId) createArgs.push(`drive_id=${driveId}`);
          await new Promise((resolve, reject) => {
            execFile(bin, createArgs, { timeout: 15000 }, (err) => (err ? reject(err) : resolve()));
          });
          ensureOnedriveRcloneHttpServer();
          return res.end(JSON.stringify({ connected: true }));
        } catch (e) {
          res.statusCode = 400;
          return res.end(JSON.stringify({ error: e.message || "OneDrive connection failed" }));
        }
      });

      server.middlewares.use("/api/onedrive/scan", (req, res) => {
        res.setHeader("Content-Type", "application/json");
        const bin = getRcloneBinary();
        ensureOnedriveRcloneHttpServer();
        const videoExtRe = /\.(mp4|mkv|avi|mov|wmv|webm|flv|m4v|ts)$/i;
        execFile(
          bin,
          ["lsjson", "-R", "onedrive:", "--max-depth", "5", "--exclude", "/Personal Vault/**"],
          { maxBuffer: 25 * 1024 * 1024, timeout: 45000 },
          (err, stdout) => {
            try {
              const jsonStart = (stdout || "").indexOf("[");
              if (jsonStart !== -1) {
                const items = JSON.parse(stdout.slice(jsonStart));
                const videos = items.filter((f) => !f.IsDir && videoExtRe.test(f.Name || ""));
                return res.end(JSON.stringify({ items: videos }));
              }
              if (err) {
                return res.end(JSON.stringify({ items: [], error: err.message }));
              }
              return res.end(JSON.stringify({ items: [] }));
            } catch (e) {
              return res.end(JSON.stringify({ items: [], error: e.message }));
            }
          }
        );
      });

      server.middlewares.use("/api/onedrive/disconnect", (req, res) => {
        res.setHeader("Content-Type", "application/json");
        if (onedriveRcloneHttpProc) {
          try { onedriveRcloneHttpProc.kill("SIGKILL"); } catch {}
          onedriveRcloneHttpProc = null;
        }
        execFile(getRcloneBinary(), ["config", "delete", "onedrive"], { timeout: 5000 }, () => {});
        return res.end(JSON.stringify({ disconnected: true }));
      });

      const teraboxPathToFsidMap = new Map();
      const teraboxDlinkCache = new Map();
      const TERABOX_UA =
        "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36";

      function parseTeraboxCookieInput(rawInput) {
        const s = (rawInput || "").toString().trim();
        if (!s) return { ndus: "", cookieHeader: "" };
        // 1. JSON export (Cookie-Editor JSON array or object)
        if (s.startsWith("[") || s.startsWith("{")) {
          try {
            const parsed = JSON.parse(s);
            const arr = Array.isArray(parsed) ? parsed : [parsed];
            const pairs = arr
              .filter((c) => c && c.name && c.value !== undefined)
              .map((c) => `${String(c.name).trim()}=${String(c.value).trim()}`);
            const found = arr.find((c) => c && String(c.name || "").toLowerCase() === "ndus" && c.value);
            if (pairs.length > 0) {
              return {
                ndus: found ? String(found.value).trim() : "",
                cookieHeader: pairs.join("; "),
              };
            }
          } catch {}
        }
        // 2. Netscape cookie format (tab-separated lines)
        if (s.includes("\t")) {
          const pairs = [];
          let ndusVal = "";
          for (const line of s.split(/\r?\n/)) {
            const trimmed = line.trim();
            if (!trimmed || trimmed.startsWith("#")) continue;
            const cols = trimmed.split("\t");
            if (cols.length >= 7) {
              const name = cols[5].trim();
              const val = cols[6].trim();
              if (name) {
                pairs.push(`${name}=${val}`);
                if (name.toLowerCase() === "ndus") ndusVal = val;
              }
            }
          }
          if (pairs.length > 0) {
            return { ndus: ndusVal, cookieHeader: pairs.join("; ") };
          }
        }
        // 3. Header String format (e.g. "foo=1; ndus=XYZ; bar=2")
        const cleanSingleLine = s.replace(/[\r\n]+/g, " ").trim();
        const headerMatch = cleanSingleLine.match(/(?:^|;\s*)ndus=([^;\r\n]+)/i);
        if (cleanSingleLine.includes("=") && cleanSingleLine.includes(";")) {
          return {
            ndus: headerMatch ? headerMatch[1].trim() : "",
            cookieHeader: cleanSingleLine,
          };
        }
        const rawNdus = cleanSingleLine.replace(/^ndus=/i, "").trim();
        return { ndus: rawNdus, cookieHeader: rawNdus ? `ndus=${rawNdus}` : "" };
      }

      async function teraboxApiJson(apiPath, cookieInput, preferredDomain) {
        const { cookieHeader } = parseTeraboxCookieInput(cookieInput);
        const domains = preferredDomain
          ? [preferredDomain, "https://dm.1024terabox.com", "https://www.terabox.com", "https://www.1024tera.com"]
          : ["https://dm.1024terabox.com", "https://www.terabox.com", "https://www.1024tera.com"];
        const tried = new Set();
        let lastErr = null;
        for (const dom of domains) {
          if (!dom || tried.has(dom)) continue;
          tried.add(dom);
          try {
            const res = await fetch(`${dom}${apiPath}`, {
              headers: {
                "User-Agent": TERABOX_UA,
                Referer: `${dom}/main`,
                Cookie: cookieHeader,
                Accept: "application/json, text/plain, */*",
              },
            });
            if (!res.ok) continue;
            const json = await res.json();
            if (json && typeof json.errno === "number") {
              return { json, domain: dom };
            }
          } catch (err) {
            lastErr = err;
          }
        }
        throw lastErr || new Error("Unable to reach TeraBox API");
      }

      async function resolveTeraboxDlink(filePath, explicitFsid) {
        const cfg = loadSavedTeraboxConfig();
        if (!cfg?.cookie) throw new Error("TeraBox session cookie not configured");
        const cleanPath = filePath.startsWith("/") ? filePath : `/${filePath}`;

        const cached = teraboxDlinkCache.get(cleanPath);
        if (cached && Date.now() - cached.at < 20 * 60 * 1000) {
          return { dlink: cached.dlink, cookie: cfg.cookie, domain: cfg.domain };
        }

        const { json: metaJson, domain } = await teraboxApiJson(
          `/api/filemetas?blocks=0&dlink=1&target=${encodeURIComponent(JSON.stringify([cleanPath]))}&web=1&app_id=250528`,
          cfg.cookie,
          cfg.domain
        );
        const dlink = metaJson?.info?.[0]?.dlink;
        if (!dlink) {
          throw new Error(`TeraBox could not resolve stream link (errno ${metaJson?.errno ?? "unknown"})`);
        }
        teraboxDlinkCache.set(cleanPath, { dlink, at: Date.now() });
        return { dlink, cookie: cfg.cookie, domain };
      }

      let teraboxJsTokenCache = { token: "", domain: "", at: 0 };

      async function getTeraboxJsToken(cookieInput, preferredDomain) {
        if (teraboxJsTokenCache.token && Date.now() - teraboxJsTokenCache.at < 20 * 60 * 1000) {
          return teraboxJsTokenCache;
        }
        const { cookieHeader } = parseTeraboxCookieInput(cookieInput);
        const dom = preferredDomain || "https://dm.1024terabox.com";
        const res = await fetch(`${dom}/main`, {
          headers: { "User-Agent": TERABOX_UA, Cookie: cookieHeader },
        });
        const html = await res.text();
        const m = html.match(/fn%28%22([A-Fa-f0-9]+)%22%29/) || html.match(/jsToken\s*[:=]\s*['"]([^'"]+)['"]/);
        const token = m?.[1] || "";
        if (token) {
          teraboxJsTokenCache = { token, domain: dom, at: Date.now() };
        }
        return teraboxJsTokenCache;
      }

      async function getTeraboxHlsPlaylist(filePath) {
        const cfg = loadSavedTeraboxConfig();
        if (!cfg?.cookie) throw new Error("TeraBox session cookie not configured");
        const cleanPath = filePath.startsWith("/") ? filePath : `/${filePath}`;
        const dom = cfg.domain || "https://dm.1024terabox.com";
        const { cookieHeader } = parseTeraboxCookieInput(cfg.cookie);
        const { token: jsToken } = await getTeraboxJsToken(cookieHeader, dom);

        for (const typ of ["M3U8_AUTO_1080", "M3U8_AUTO_720", "M3U8_AUTO_480", "M3U8_AUTO_360"]) {
          const su = `${dom}/api/streaming?path=${encodeURIComponent(cleanPath)}&app_id=250528&clienttype=0&type=${typ}&jsToken=${encodeURIComponent(jsToken)}`;
          const rs = await fetch(su, {
            headers: { "User-Agent": TERABOX_UA, Referer: `${dom}/main`, Cookie: cookieHeader },
          });
          if (!rs.ok) continue;
          const text = await rs.text();
          if (text.includes("#EXTM3U")) {
            return text;
          }
        }
        throw new Error("TeraBox could not generate HLS stream for this file");
      }

      server.middlewares.use("/api/terabox-hls", async (req, res) => {
        try {
          const parsed = url.parse(req.url || "/", true);
          const filePath = (parsed.query.path || "").toString();
          if (!filePath) {
            res.statusCode = 400;
            return res.end("Missing path");
          }
          const playlist = await getTeraboxHlsPlaylist(filePath);
          res.writeHead(200, {
            "Content-Type": "application/vnd.apple.mpegurl",
            "Access-Control-Allow-Origin": "*",
            "Cache-Control": "no-cache",
          });
          return res.end(playlist);
        } catch (err) {
          if (!res.headersSent) {
            res.statusCode = 502;
            res.end(err?.message || "TeraBox HLS error");
          }
        }
      });

      server.middlewares.use("/api/terabox-range-proxy", async (req, res) => {
        try {
          const parsed = url.parse(req.url || "/", true);
          const filePath = (parsed.query.path || "").toString();
          const explicitFsid = (parsed.query.fsid || "").toString();
          if (!filePath && !explicitFsid) {
            res.statusCode = 400;
            return res.end("Missing path or fsid");
          }
          const tbCfg = loadSavedTeraboxConfig();
          let upstream = null;
          if (!tbCfg || tbCfg.mode !== "cookie" || !tbCfg.cookie) {
            const cleanTbPath = filePath.startsWith("/") ? filePath : `/${filePath}`;
            for (let attempt = 0; attempt < 2; attempt++) {
              const resolvedEntry = await resolveTeraboxAlistStreamUrl(tbCfg, cleanTbPath, attempt > 0);
              const targetUrl = typeof resolvedEntry === "string" ? resolvedEntry : resolvedEntry.url;
              const fileSize = typeof resolvedEntry === "object" ? Number(resolvedEntry.size || 0) : 0;
              const reqHeaders = { "User-Agent": TERABOX_UA };
              if (req.headers.range) {
                const m = String(req.headers.range).match(/^bytes=(\d+)-(\d*)$/);
                if (m && fileSize > 0) {
                  const start = Number(m[1]);
                  if (start >= fileSize) {
                    res.writeHead(416, {
                      "Access-Control-Allow-Origin": "*",
                      "Content-Range": `bytes */${fileSize}`,
                    });
                    return res.end();
                  }
                  const reqEnd = m[2] !== "" ? Number(m[2]) : Math.min(start + 4 * 1024 * 1024 - 1, fileSize - 1);
                  const clampedEnd = Math.min(reqEnd, fileSize - 1);
                  reqHeaders["Range"] = `bytes=${start}-${clampedEnd}`;
                } else {
                  reqHeaders["Range"] = req.headers.range;
                }
              }
              const resp = await fetch(targetUrl, {
                method: req.method === "HEAD" ? "HEAD" : "GET",
                headers: reqHeaders,
                redirect: "follow",
              });
              const ctype = (resp.headers.get("content-type") || "").toLowerCase();
              if (ctype.includes("application/json") && attempt === 0) {
                try { await resp.body?.cancel(); } catch {}
                continue;
              }
              upstream = resp;
              break;
            }
          } else {
            const { dlink, cookie, domain } = await resolveTeraboxDlink(filePath, explicitFsid);
            const headers = {
              "User-Agent": TERABOX_UA,
              Referer: `${domain || "https://dm.1024terabox.com"}/main`,
              Cookie: parseTeraboxCookieInput(cookie).cookieHeader,
            };
            if (req.headers.range) headers["Range"] = req.headers.range;
            upstream = await fetch(dlink, {
              method: req.method === "HEAD" ? "HEAD" : "GET",
              headers,
              redirect: "follow",
            });
          }
          const respHeaders = { "Access-Control-Allow-Origin": "*", "Accept-Ranges": "bytes" };
          upstream.headers.forEach((v, k) => {
            if (!["content-encoding", "transfer-encoding", "connection"].includes(k.toLowerCase())) {
              respHeaders[k] = v;
            }
          });
          res.writeHead(upstream.status, respHeaders);
          if (req.method === "HEAD" || !upstream.body) {
            return res.end();
          }
          const reader = upstream.body.getReader();
          const pump = async () => {
            while (true) {
              const { done, value } = await reader.read();
              if (done) break;
              if (!res.writableEnded) res.write(Buffer.from(value));
            }
            if (!res.writableEnded) res.end();
          };
          req.on("close", () => {
            try { reader.cancel(); } catch {}
          });
          pump().catch(() => { try { res.end(); } catch {} });
        } catch (err) {
          if (!res.headersSent) {
            res.statusCode = 502;
            res.end(err?.message || "TeraBox proxy error");
          }
        }
      });

      server.middlewares.use("/api/terabox/status", (req, res) => {
        res.setHeader("Content-Type", "application/json");
        const cfg = loadSavedTeraboxConfig();
        return res.end(JSON.stringify({
          configured: Boolean(cfg?.host || cfg?.cookie),
          mode: cfg?.mode || (cfg?.cookie ? "cookie" : "alist"),
          host: cfg?.host || "",
          path: cfg?.path || (cfg?.mode === "cookie" ? "/" : "/TeraBox/Movies"),
        }));
      });

      server.middlewares.use("/api/terabox/connect", async (req, res) => {
        res.setHeader("Content-Type", "application/json");
        if (req.method !== "POST" && req.method !== "GET") {
          res.statusCode = 405;
          return res.end(JSON.stringify({ error: "Method not allowed" }));
        }
        try {
          const body = await readJsonBody(req);
          const mode = body.mode === "cookie" || body.cookie ? "cookie" : "alist";
          if (mode === "cookie") {
            const { cookieHeader } = parseTeraboxCookieInput(body.cookie);
            if (!cookieHeader) {
              throw new Error("Please paste your TeraBox cookie or Cookie-Editor export");
            }
            const mountPath = (body.path || "/").toString().trim() || "/";
            const { json, domain } = await teraboxApiJson(
              `/api/list?dir=${encodeURIComponent(mountPath)}&num=20&order=time&desc=1&web=1&app_id=250528`,
              cookieHeader
            );
            console.log("[TeraBox Connect]", domain, "errno:", json.errno, "items:", json?.list?.length ?? 0);
            if (json.errno !== 0) {
              throw new Error(`Invalid or expired TeraBox cookie (errno ${json.errno}) — make sure 'ndus' cookie is included`);
            }
            if (!body.testOnly) {
              ensureCloudMetadataDir();
              fs.writeFileSync(
                TERABOX_CONFIG_PATH,
                JSON.stringify({ mode: "cookie", cookie: cookieHeader, domain, path: mountPath }, null, 2),
                "utf8"
              );
            }
            return res.end(JSON.stringify({ connected: true, mode: "cookie", domain, path: mountPath }));
          }

          const host = (body.host || "http://127.0.0.1:5244").toString().trim().replace(/\/+$/, "");
          const mountPath = (body.path || "/TeraBox/Movies").toString().trim() || "/";
          const token = (body.token || "").toString().trim();
          const settingsRes = await fetch(`${host}/api/public/settings`);
          if (!settingsRes.ok) {
            throw new Error(`Alist bridge returned HTTP ${settingsRes.status}`);
          }
          if (!body.testOnly) {
            ensureCloudMetadataDir();
            fs.writeFileSync(TERABOX_CONFIG_PATH, JSON.stringify({ mode: "alist", host, path: mountPath, token }, null, 2), "utf8");
          }
          return res.end(JSON.stringify({ connected: true, mode: "alist", host, path: mountPath }));
        } catch (e) {
          res.statusCode = 400;
          return res.end(JSON.stringify({ error: e.message || "Could not connect to TeraBox" }));
        }
      });

      server.middlewares.use("/api/terabox/browser-login", async (req, res) => {
        res.setHeader("Content-Type", "application/json");
        if (req.method !== "POST" && req.method !== "GET") {
          res.statusCode = 405;
          return res.end(JSON.stringify({ error: "Method not allowed" }));
        }
        try {
          const helperCandidates = [
            resolveAsarUnpacked(path.join(__dirname, "teraboxLoginHelper.cjs")),
            path.resolve(process.cwd(), "server", "teraboxLoginHelper.cjs"),
            path.resolve(process.cwd(), "frontend", "server", "teraboxLoginHelper.cjs"),
          ];
          const helperPath = helperCandidates.find((p) => fs.existsSync(p));
          if (!helperPath) {
            throw new Error("TeraBox login helper not found");
          }
          const electronCandidates = [
            path.resolve(__dirname, "..", "node_modules", "electron", "dist", "electron.exe"),
            path.resolve(process.cwd(), "node_modules", "electron", "dist", "electron.exe"),
            path.resolve(process.cwd(), "frontend", "node_modules", "electron", "dist", "electron.exe"),
          ];
          const electronBin = electronCandidates.find((p) => fs.existsSync(p));
          if (!electronBin) {
            throw new Error("Electron login runtime not found; use Direct Session Cookie (ndus) instead");
          }

          console.log("[TeraBox Login] Launching:", electronBin, helperPath);
          const spawnEnv = { ...process.env };
          delete spawnEnv.ELECTRON_RUN_AS_NODE;

          const result = await new Promise((resolve, reject) => {
            const child = spawn(electronBin, [helperPath], {
              stdio: ["ignore", "pipe", "pipe"],
              windowsHide: false,
              env: spawnEnv,
            });
            let out = "";
            let settled = false;
            const timer = setTimeout(() => {
              if (!settled) {
                settled = true;
                try { child.kill(); } catch {}
                reject(new Error("TeraBox login timed out after 3 minutes"));
              }
            }, 180000);

            child.stdout.on("data", (chunk) => {
              out += chunk.toString();
              const m = out.match(/TERABOX_RESULT:(\{.*?\})/);
              if (m && !settled) {
                settled = true;
                clearTimeout(timer);
                try {
                  resolve(JSON.parse(m[1]));
                } catch (err) {
                  reject(err);
                }
              }
            });

            child.on("error", (err) => {
              if (!settled) {
                settled = true;
                clearTimeout(timer);
                reject(err);
              }
            });

            child.on("close", (code) => {
              if (!settled) {
                settled = true;
                clearTimeout(timer);
                reject(new Error(code === 1 ? "TeraBox login window was closed before completing sign-in" : `TeraBox login exited (${code})`));
              }
            });
          });

          const cleanNdus = (result?.cookie || "").toString().trim();
          const dom = result?.domain || "https://www.terabox.com";
          if (!cleanNdus) {
            throw new Error("No TeraBox session cookie captured");
          }
          ensureCloudMetadataDir();
          fs.writeFileSync(
            TERABOX_CONFIG_PATH,
            JSON.stringify({ mode: "cookie", cookie: cleanNdus, domain: dom, path: "/" }, null, 2),
            "utf8"
          );
          return res.end(JSON.stringify({ connected: true, mode: "cookie", domain: dom, path: "/" }));
        } catch (e) {
          res.statusCode = 400;
          return res.end(JSON.stringify({ error: e.message || "TeraBox direct login failed" }));
        }
      });

      server.middlewares.use("/api/terabox/scan", async (req, res) => {
        res.setHeader("Content-Type", "application/json");
        const cfg = loadSavedTeraboxConfig();
        if (!cfg?.host && !cfg?.cookie) {
          return res.end(JSON.stringify({ items: [], error: "TeraBox not connected" }));
        }
        const videoExtRe = /\.(mp4|mkv|avi|mov|wmv|webm|flv|m4v|ts)$/i;
        const collected = [];
        if (cfg.mode === "cookie" && cfg.cookie) {
          async function walkTeraboxCookie(dirPath, depth) {
            if (depth > 3) return;
            const { json } = await teraboxApiJson(
              `/api/list?dir=${encodeURIComponent(dirPath)}&num=200&order=time&desc=1&web=1&app_id=250528`,
              cfg.cookie,
              cfg.domain
            );
            if (json.errno !== 0) return;
            for (const item of json?.list || []) {
              const itemPath = item.path || `${dirPath.replace(/\/+$/, "")}/${item.server_filename}`;
              if (item.fs_id) teraboxPathToFsidMap.set(itemPath, String(item.fs_id));
              if (item.isdir === 1) {
                await walkTeraboxCookie(itemPath, depth + 1);
              } else if (videoExtRe.test(item.server_filename || "")) {
                collected.push({
                  ID: `terabox:${itemPath}`,
                  Name: item.server_filename,
                  Path: itemPath,
                  Size: Number(item.size || 0),
                  IsDir: false,
                  ModTime: item.server_mtime ? new Date(item.server_mtime * 1000).toISOString() : "",
                });
              }
            }
          }
          try {
            await walkTeraboxCookie(cfg.path || "/", 0);
            return res.end(JSON.stringify({ items: collected }));
          } catch (e) {
            return res.end(JSON.stringify({ items: [], error: e.message }));
          }
        }

        // Auto-fetch admin token if missing (Alist mode)
        await getAlistAdminToken(cfg, false);

        async function walkAlist(dirPath, depth) {
          if (depth > 3) return;
          const r = await fetch(`${cfg.host}/api/fs/list`, {
            method: "POST",
            headers: {
              "Content-Type": "application/json",
              ...(cfg.token ? { Authorization: cfg.token } : {}),
            },
            body: JSON.stringify({ path: dirPath, password: "", page: 1, per_page: 200, refresh: false }),
          });
          if (!r.ok) return;
          const json = await r.json();
          const content = json?.data?.content || [];
          for (const item of content) {
            const full = `${dirPath.replace(/\/+$/, "")}/${item.name}`;
            if (item.is_dir) {
              await walkAlist(full, depth + 1);
            } else if (videoExtRe.test(item.name || "")) {
              collected.push({
                ID: `terabox:${full}`,
                Name: item.name,
                Path: full,
                Size: Number(item.size || 0),
                IsDir: false,
                ModTime: item.modified || "",
              });
            }
          }
        }
        try {
          await walkAlist(cfg.path || "/", 0);
          return res.end(JSON.stringify({ items: collected }));
        } catch (e) {
          return res.end(JSON.stringify({ items: [], error: e.message }));
        }
      });

      server.middlewares.use("/api/terabox/disconnect", (req, res) => {
        res.setHeader("Content-Type", "application/json");
        if (fs.existsSync(TERABOX_CONFIG_PATH)) {
          try { fs.unlinkSync(TERABOX_CONFIG_PATH); } catch {}
        }
        return res.end(JSON.stringify({ disconnected: true }));
      });

      server.middlewares.use("/api/transcode-stream", async (req, res) => {
        const parsed = url.parse(req.url, true);
        const rawVideoUrl = parsed.query.url;
        const seekTime = parsed.query.t;
        const seekSec = seekTime ? Math.max(0, Math.floor(parseFloat(seekTime))) : 0;
        const quality = parsed.query.q || parsed.query.quality || "auto";
        const audioTrack = parsed.query.audio !== undefined ? parseInt(parsed.query.audio) : 0;

        if (!rawVideoUrl) {
          res.statusCode = 400;
          return res.end("Missing video url parameter");
        }

        try {
          ensureRcloneHttpServer();
      ensureOnedriveRcloneHttpServer();
      setTimeout(() => {
        if (onedriveRcloneHttpProc) {
          fetch("http://127.0.0.1:8082/").catch(() => {});
        }
      }, 1500);

          let authToken = parsed.query.token ? decodeURIComponent(parsed.query.token) : "";
          const tokenMatch = rawVideoUrl.match(/[?&]access_token=([^&]+)/);
          if (tokenMatch) {
            authToken = decodeURIComponent(tokenMatch[1]);
          }

          const queryFileId = (parsed.query.fileId || "").toString().trim();
          const gdriveMatch =
            rawVideoUrl.match(/\/drive\/v3\/files\/([a-zA-Z0-9_-]+)/) ||
            rawVideoUrl.match(/\/(?:file\/)?d\/([a-zA-Z0-9_-]+)/) ||
            rawVideoUrl.match(/[?&]id=([a-zA-Z0-9_-]+)/);

          // Fast Path 0: Check completed local disk cache FIRST (0ms network — works for t=0 AND seekSec > 0!)
          const cacheDir = path.join(os.tmpdir(), "kinnema_video_cache");
          if (!fs.existsSync(cacheDir)) {
            try { fs.mkdirSync(cacheDir, { recursive: true }); } catch {}
          }

          let resolvedFileId = queryFileId || (gdriveMatch ? gdriveMatch[1] : "");
          let cleanStreamUrl = "";

          // Direct Blomp Rclone Swift -> Swift REST Proxy Fallback (supports multi-account)
          if (rawVideoUrl.startsWith("blomp://") || rawVideoUrl.includes("/api/blomp-range-proxy")) {
            const addr = server.httpServer && typeof server.httpServer.address === "function" ? server.httpServer.address() : null;
            const port = (addr && typeof addr === "object" && addr.port) ? addr.port : 3000;
            const parsedQuery = rawVideoUrl.includes("/api/blomp-range-proxy") ? url.parse(rawVideoUrl, true).query : {};
            const rawBlompPath = rawVideoUrl.startsWith("blomp://")
              ? rawVideoUrl.slice("blomp://".length)
              : (parsedQuery.path || "").toString();
            const { email: blompAccountEmail, objPath: blompObjPath } = parseBlompTarget(rawBlompPath, (parsedQuery.account || "").toString());
            const blompPort = await ensureBlompRcloneHttpServer(blompAccountEmail);
            let rcloneBlompAlive = false;
            if (blompPort) {
              for (let i = 0; i < 16; i++) {
                if (await isPortOpen(blompPort)) {
                  rcloneBlompAlive = true;
                  break;
                }
                await new Promise((r) => setTimeout(r, 250));
              }
            }
            if (rcloneBlompAlive) {
              const safeBlompPath = blompObjPath.split("/").map(encodeURIComponent).join("/");
              cleanStreamUrl = `http://127.0.0.1:${blompPort}/${safeBlompPath}`;
            } else {
              const acctParam = blompAccountEmail ? `&account=${encodeURIComponent(blompAccountEmail)}` : "";
              cleanStreamUrl = `http://127.0.0.1:${port}/api/blomp-range-proxy?path=${encodeURIComponent(blompObjPath)}${acctParam}`;
            }
            authToken = "";
            if (!resolvedFileId) {
              resolvedFileId = `blomp_${crypto.createHash("md5").update(`${blompAccountEmail}:${blompObjPath}`).digest("hex").slice(0, 12)}`;
            }
          } else if (rawVideoUrl.startsWith("onedrive://")) {
            const odPath = rawVideoUrl.slice("onedrive://".length).replace(/^\/+/, "");
            ensureOnedriveRcloneHttpServer();
            for (let i = 0; i < 16; i++) {
              if (await isPortOpen(8082)) break;
              await new Promise((r) => setTimeout(r, 250));
            }
            cleanStreamUrl = `http://127.0.0.1:8082/${odPath.split("/").map(encodeURIComponent).join("/")}`;
            authToken = "";
            if (!resolvedFileId) {
              resolvedFileId = `onedrive_${crypto.createHash("md5").update(odPath).digest("hex").slice(0, 12)}`;
            }
          } else if (rawVideoUrl.startsWith("terabox://")) {
            const tbPath = rawVideoUrl.slice("terabox://".length);
            const tbCfg = loadSavedTeraboxConfig();
            const cleanTbPath = tbPath.startsWith("/") ? tbPath : `/${tbPath}`;
            if (tbCfg?.mode === "cookie" && tbCfg?.cookie) {
              cleanStreamUrl = `${activeServerOrigin}/api/terabox-hls?path=${encodeURIComponent(cleanTbPath)}`;
            } else {
              cleanStreamUrl = `${activeServerOrigin}/api/terabox-range-proxy?path=${encodeURIComponent(cleanTbPath)}`;
            }
            authToken = "";
            if (!resolvedFileId) {
              resolvedFileId = `terabox_${crypto.createHash("md5").update(tbPath).digest("hex").slice(0, 12)}`;
            }
          }

          if (!resolvedFileId && (rawVideoUrl.includes("127.0.0.1:8080") || rawVideoUrl.includes("localhost:8080"))) {
            if (Object.keys(rcloneIdMap).length === 0) loadRcloneIdMap();
            let pathname = "";
            try { pathname = decodeURIComponent(url.parse(rawVideoUrl).pathname || "").replace(/^\/+/, ""); } catch {}
            if (pathname) {
              for (const [id, fullPath] of Object.entries(rcloneIdMap)) {
                if (fullPath === pathname || fullPath.endsWith("/" + pathname) || pathname.endsWith(path.basename(fullPath))) {
                  resolvedFileId = id;
                  break;
                }
              }
            }
          }

          const earlyCacheKey = resolvedFileId ? `gdrive_${resolvedFileId}_q${quality}_a${audioTrack}` : "";
          const earlyCachedPath = earlyCacheKey ? path.join(cacheDir, `${earlyCacheKey}.mp4`) : "";
          const earlyCompletePath = earlyCacheKey ? path.join(cacheDir, `${earlyCacheKey}.complete`) : "";

          if (earlyCachedPath && fs.existsSync(earlyCachedPath) && fs.existsSync(earlyCompletePath)) {
            const stat = fs.statSync(earlyCachedPath);
            if (stat.size > 1024 * 1024) {
              if (seekSec === 0) {
                const range = req.headers.range;
                if (range) {
                  const parts = range.replace(/bytes=/, "").split("-");
                  const start = parseInt(parts[0], 10);
                  const end = parts[1] ? parseInt(parts[1], 10) : stat.size - 1;
                  const chunksize = end - start + 1;
                  res.writeHead(206, {
                    "Content-Range": `bytes ${start}-${end}/${stat.size}`,
                    "Accept-Ranges": "bytes",
                    "Content-Length": chunksize,
                    "Content-Type": "video/mp4",
                    "Cache-Control": "public, max-age=86400",
                    "X-Kinnema-Cache": "HIT",
                    "Access-Control-Allow-Origin": "*",
                  });
                  fs.createReadStream(earlyCachedPath, { start, end }).pipe(res);
                  return;
                } else {
                  res.writeHead(200, {
                    "Content-Length": stat.size,
                    "Accept-Ranges": "bytes",
                    "Content-Type": "video/mp4",
                    "Cache-Control": "public, max-age=86400",
                    "X-Kinnema-Cache": "HIT",
                    "Access-Control-Allow-Origin": "*",
                  });
                  fs.createReadStream(earlyCachedPath).pipe(res);
                  return;
                }
              } else {
                // Seek directly inside the local completed SSD file (<150ms!)
                cleanStreamUrl = earlyCachedPath;
                authToken = "";
              }
            }
          }

          // Fast Seek Cache: reuse verified cleanStreamUrl & authToken on seeks for 5 minutes (0ms URL resolution)
          const urlCacheKey = `${rawVideoUrl}|${resolvedFileId}`;
          const cachedResolved = resolvedUrlCache.get(urlCacheKey);
          let rcloneAlive = false;

          if (!cleanStreamUrl && cachedResolved && Date.now() - cachedResolved.ts < 5 * 60 * 1000) {
            cleanStreamUrl = cachedResolved.cleanStreamUrl;
            if (cachedResolved.authToken) authToken = cachedResolved.authToken;
            if (cachedResolved.resolvedFileId) resolvedFileId = cachedResolved.resolvedFileId;
          } else if (!cleanStreamUrl) {
            if (Object.keys(rcloneIdMap).length === 0 || (resolvedFileId && !rcloneIdMap[resolvedFileId])) {
              loadRcloneIdMap();
            }
            rcloneAlive = await getFastRcloneAlive();
          }

          // Ultra-Fast Authenticated Google Drive API v3 Path (~1s TTFB), unless in 15s 403 cooldown
          if (!cleanStreamUrl && resolvedFileId && Date.now() > driveApiCooldownUntil) {
            const freshRcloneToken = (await getActiveRcloneToken()) || authToken;
            if (freshRcloneToken) {
              cleanStreamUrl = `https://www.googleapis.com/drive/v3/files/${resolvedFileId}?alt=media&supportsAllDrives=true`;
              authToken = freshRcloneToken;
            }
          }

          // Ensure rcloneIdMap is populated if Rclone is active and we still haven't mapped this file
          if (!cleanStreamUrl && rcloneAlive && Object.keys(rcloneIdMap).length === 0) {
            await Promise.race([refreshRcloneIdMap(), new Promise((r) => setTimeout(r, 5000))]);
          }

          // Ultra-Fast Path 1: Check if already pointing to local Rclone (and auto-correct missing folder prefixes)
          if (cleanStreamUrl) {
            // Already resolved from fast seek cache
          } else if (rawVideoUrl.includes("127.0.0.1:8080") || rawVideoUrl.includes("localhost:8080")) {
            let pathname = decodeURIComponent(url.parse(rawVideoUrl).pathname || "").replace(/^\/+/, "");
            let corrected = null;
            if (pathname) {
              for (const [id, fullPath] of Object.entries(rcloneIdMap)) {
                if (fullPath === pathname || fullPath.endsWith("/" + pathname) || pathname.endsWith(path.basename(fullPath))) {
                  corrected = fullPath;
                  if (!resolvedFileId) resolvedFileId = id;
                  break;
                }
              }
            }
            if (!corrected && resolvedFileId && rcloneIdMap[resolvedFileId]) {
              corrected = rcloneIdMap[resolvedFileId];
            }
            if (corrected) {
              const relPath = corrected.split("/").map(encodeURIComponent).join("/");
              cleanStreamUrl = `http://127.0.0.1:8080/${relPath}`;
            } else {
              try {
                const u = url.parse(rawVideoUrl);
                const safePath = decodeURIComponent(u.pathname || "").split("/").map(encodeURIComponent).join("/");
                cleanStreamUrl = `http://127.0.0.1:8080${safePath}${u.search || ""}`;
              } catch {
                cleanStreamUrl = rawVideoUrl;
              }
            }
            authToken = "";
          }
          // Ultra-Fast Path 2: Check if file ID maps directly to local Rclone media
          else if (rcloneAlive && resolvedFileId && rcloneIdMap[resolvedFileId]) {
            const relPath = rcloneIdMap[resolvedFileId].split("/").map(encodeURIComponent).join("/");
            cleanStreamUrl = `http://127.0.0.1:8080/${relPath}`;
            authToken = "";
          }
          // Ultra-Fast Path 3: Search rcloneIdMap by filename/path match
          else if (rcloneAlive) {
            let matchedRelPath = null;
            for (const [id, p] of Object.entries(rcloneIdMap)) {
              if (rawVideoUrl.includes(id) || (resolvedFileId && id === resolvedFileId)) {
                matchedRelPath = p;
                break;
              }
            }
            if (matchedRelPath) {
              const relPath = matchedRelPath.split("/").map(encodeURIComponent).join("/");
              cleanStreamUrl = `http://127.0.0.1:8080/${relPath}`;
              authToken = "";
            }
          }

          // Verify local Rclone URL actually exists ONLY if it wasn't resolved from cache or rcloneIdMap
          const mappedById = Boolean(resolvedFileId && rcloneIdMap[resolvedFileId]);
          if (!cachedResolved && !mappedById && cleanStreamUrl && (cleanStreamUrl.includes("127.0.0.1:8080") || cleanStreamUrl.includes("localhost:8080"))) {
            let rcloneHit = false;
            try {
              const headRes = await fetch(cleanStreamUrl, { method: "HEAD" });
              rcloneHit = headRes.ok;
            } catch {}
            if (!rcloneHit) {
              // Refresh map once in case file was recently added or shared
              await Promise.race([refreshRcloneIdMap(), new Promise((r) => setTimeout(r, 4000))]);
              if (resolvedFileId && rcloneIdMap[resolvedFileId]) {
                const relPath = rcloneIdMap[resolvedFileId].split("/").map(encodeURIComponent).join("/");
                const retryUrl = `http://127.0.0.1:8080/${relPath}`;
                try {
                  const retryRes = await fetch(retryUrl, { method: "HEAD" });
                  if (retryRes.ok) {
                    cleanStreamUrl = retryUrl;
                    rcloneHit = true;
                  }
                } catch {}
              }
              if (!rcloneHit) {
                console.log(`[Kinnema Stream] Local Rclone 404 for ${cleanStreamUrl}, switching to authenticated Google Drive API v3 (fileId: ${resolvedFileId || "none"})`);
                cleanStreamUrl = "";
              }
            }
          }

          // Fallback Path: Authenticated Google Drive API v3 (never hit HTML download page when Rclone token exists)
          if (!cleanStreamUrl) {
            const freshRcloneToken = authToken || (await getActiveRcloneToken());
            if (resolvedFileId && freshRcloneToken) {
              cleanStreamUrl = `https://www.googleapis.com/drive/v3/files/${resolvedFileId}?alt=media&supportsAllDrives=true`;
              authToken = freshRcloneToken;
            } else {
              let streamUrl = await resolveDirectVideoUrl(rawVideoUrl);
              if (streamUrl.startsWith("/")) {
                streamUrl = activeServerOrigin + streamUrl;
              }
              cleanStreamUrl = streamUrl
                .replace(/([?&])access_token=[^&]+(&|$)/, "$1")
                .replace(/[?&]$/, "");

              if (cleanStreamUrl.includes("drive.usercontent.google.com")) {
                authToken = "";
              } else if (!authToken && freshRcloneToken) {
                authToken = freshRcloneToken;
              }
            }
          }

          if (cleanStreamUrl && !cleanStreamUrl.endsWith(".mp4") && (!cachedResolved || Date.now() - cachedResolved.ts >= 5 * 60 * 1000)) {
            resolvedUrlCache.set(urlCacheKey, {
              cleanStreamUrl,
              authToken,
              resolvedFileId,
              ts: Date.now(),
            });
          }

          const baseCacheKey = resolvedFileId
            ? `gdrive_${resolvedFileId}`
            : (gdriveMatch && gdriveMatch[1]
                ? `gdrive_${gdriveMatch[1]}`
                : crypto.createHash("md5").update(cleanStreamUrl).digest("hex"));
          const cacheKey = `${baseCacheKey}_q${quality}_a${audioTrack}`;
          const cachedFilePath = path.join(cacheDir, `${cacheKey}.mp4`);
          const completeMarkerPath = path.join(cacheDir, `${cacheKey}.complete`);

          // 1. CACHE HIT: ONLY if playback starts from 0 (seekSec === 0) AND complete marker exists!
          if (seekSec === 0 && fs.existsSync(cachedFilePath) && fs.existsSync(completeMarkerPath)) {
            const stat = fs.statSync(cachedFilePath);
            if (stat.size > 1024 * 1024) {
              const range = req.headers.range;
              if (range) {
                const parts = range.replace(/bytes=/, "").split("-");
                const start = parseInt(parts[0], 10);
                const end = parts[1] ? parseInt(parts[1], 10) : stat.size - 1;
                const chunksize = end - start + 1;
                res.writeHead(206, {
                  "Content-Range": `bytes ${start}-${end}/${stat.size}`,
                  "Accept-Ranges": "bytes",
                  "Content-Length": chunksize,
                  "Content-Type": "video/mp4",
                  "Cache-Control": "public, max-age=86400",
                  "X-Kinnema-Cache": "HIT",
                  "Access-Control-Allow-Origin": "*",
                });
                fs.createReadStream(cachedFilePath, { start, end }).pipe(res);
                return;
              } else {
                res.writeHead(200, {
                  "Content-Length": stat.size,
                  "Accept-Ranges": "bytes",
                  "Content-Type": "video/mp4",
                  "Cache-Control": "public, max-age=86400",
                  "X-Kinnema-Cache": "HIT",
                  "Access-Control-Allow-Origin": "*",
                });
                fs.createReadStream(cachedFilePath).pipe(res);
                return;
              }
            }
          }

          // 2. Active Continuous Transcode & Stream Buffer Session
          const requestedHw = (parsed.query.hw || "auto").toLowerCase();
          let isDirectCopy = parsed.query.copy === "1" || quality === "original" || quality === "direct";

          // Strict Chromium Safety: Never direct-copy MKV or 10-bit HEVC/x265 into browser video element
          const mappedPath = rcloneIdMap[resolvedFileId] || cleanStreamUrl || "";
          if (
            /\.(mkv|avi|wmv|flv|webm)/i.test(mappedPath) ||
            /hevc|x265|10bit/i.test(mappedPath)
          ) {
            isDirectCopy = false;
          }

          const fallbackRcloneUrl =
            resolvedFileId && rcloneIdMap[resolvedFileId]
              ? `http://127.0.0.1:8080/${rcloneIdMap[resolvedFileId].split("/").map(encodeURIComponent).join("/")}`
              : "";

          const session = await getOrCreateTranscodeSession({
            cacheKey,
            cleanStreamUrl,
            seekSec,
            authToken,
            cacheDir,
            quality,
            audioTrack,
            requestedHw,
            isDirectCopy,
            playerId: (parsed.query.pid || "default").toString(),
            fallbackRcloneUrl,
          });

          session.clients.add(res);
          session.lastAccess = Date.now();

          // Check if client requested a specific bounded byte-range (e.g. metadata probe bytes=0-1023)
          const range = req.headers.range;
          let requestedStart = 0;
          let isBoundedRange = false;
          let requestedEnd = null;

          if (range) {
            const parts = range.replace(/bytes=/, "").split("-");
            requestedStart = parseInt(parts[0], 10) || 0;
            if (parts[1] && parts[1].trim().length > 0 && !isNaN(parseInt(parts[1], 10))) {
              requestedEnd = parseInt(parts[1], 10);
              isBoundedRange = true;
            }
          }

          // Case A: Specific bounded byte-range request (e.g. metadata probe bytes=0-1023)
          if (isBoundedRange && requestedEnd !== null) {
            const currentSize = session.bytesWritten;
            const end = Math.min(requestedEnd, currentSize > 0 ? currentSize - 1 : requestedEnd);
            if (end >= requestedStart && fs.existsSync(session.partFilePath)) {
              const chunkSize = end - requestedStart + 1;
              res.writeHead(206, {
                "Content-Range": `bytes ${requestedStart}-${end}/*`,
                "Accept-Ranges": "bytes",
                "Content-Length": chunkSize,
                "Content-Type": "video/mp4",
                "Cache-Control": "no-cache",
                "Access-Control-Allow-Origin": "*",
              });
              fs.createReadStream(session.partFilePath, { start: requestedStart, end }).pipe(res);
              req.on("close", () => {
                session.clients.delete(res);
              });
              return;
            }
          }

          // Case B: CONTINUOUS STREAM (Progressive chunked streaming)
          // Keep response open and stream already-buffered disk data, then seamlessly pipe live transcode chunks!
          res.writeHead(200, {
            "Content-Type": "video/mp4",
            "Transfer-Encoding": "chunked",
            "Cache-Control": "no-cache, no-store, must-revalidate",
            "Connection": "keep-alive",
            "Access-Control-Allow-Origin": "*",
          });
          if (typeof res.flushHeaders === "function") {
            try { res.flushHeaders(); } catch {}
          }

          const snapshotSize = session.bytesWritten;

          // If there are already bytes on disk, read from 0 (or requestedStart) so client receives MP4 container atoms
          if (snapshotSize > 0 && fs.existsSync(session.partFilePath)) {
            // CATCH-UP PATH: Stream cached bytes first then switch to live
            const queue = [];
            let isCatchingUp = true;

            const liveListener = (chunk) => {
              if (res.writableEnded) return;
              if (isCatchingUp) {
                queue.push(chunk);
              } else {
                session.writeWithBackpressure(res, chunk);
              }
            };
            session.listeners.add(liveListener);

            const diskRead = fs.createReadStream(session.partFilePath, {
              start: requestedStart,
              end: snapshotSize - 1,
            });
            diskRead.pipe(res, { end: false });
            diskRead.on("end", () => {
              isCatchingUp = false;
              while (queue.length > 0 && !res.writableEnded) {
                res.write(queue.shift());
              }
              if (session.isComplete && !res.writableEnded) {
                res.end();
              }
            });
            diskRead.on("error", () => {
              isCatchingUp = false;
              while (queue.length > 0 && !res.writableEnded) {
                res.write(queue.shift());
              }
              if (session.isComplete && !res.writableEnded) {
                res.end();
              }
            });

            req.on("close", () => {
              session.listeners.delete(liveListener);
              session.clients.delete(res);
              if (session.clients.size === 0) {
                setTimeout(() => {
                  if (session.clients.size === 0 && !session.isKilled) {
                    console.log(`[Kinnema Transcode] Client socket closed. Stopping FFmpeg: ${session.key}`);
                    session.destroy();
                  }
                }, 1000);
              }
            });
          } else {
            // FAST PATH: New stream from 0 or seek offset (no data on disk yet):
            // Pipe directly from FFmpeg live output into response with 0 disk latency!
            const liveListener = (chunk) => {
              if (res.writableEnded) return;
              session.writeWithBackpressure(res, chunk);
            };
            session.listeners.add(liveListener);
            req.on("close", () => {
              session.listeners.delete(liveListener);
              session.clients.delete(res);
              if (session.clients.size === 0) {
                setTimeout(() => {
                  if (session.clients.size === 0 && !session.isKilled) {
                    console.log(`[Kinnema Transcode] Client socket closed. Stopping FFmpeg: ${session.key}`);
                    session.destroy();
                  }
                }, 1000);
              }
            });
            if (session.isComplete && !res.writableEnded) {
              res.end();
            }
          }
        } catch (err) {
          console.error("Transcode route failure:", err);
          if (!res.headersSent) {
            res.statusCode = 500;
            res.end(err.message || "Server error");
          }
        }
      });

  activeCleanupCallbacks.add(() => {
    try {
      for (const s of activeTranscodeSessions.values()) {
        try { s.destroy(); } catch {}
      }
      if (rcloneHttpProc) { try { rcloneHttpProc.kill("SIGKILL"); } catch {} }
      for (const srv of blompRcloneServers.values()) {
        if (srv?.proc) { try { srv.proc.kill("SIGKILL"); } catch {} }
      }
      blompRcloneServers.clear();
    } catch {}
  });
}

const MIME_TYPES = {
  ".html": "text/html; charset=utf-8",
  ".js": "application/javascript; charset=utf-8",
  ".mjs": "application/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".svg": "image/svg+xml",
  ".ico": "image/x-icon",
  ".woff": "font/woff",
  ".woff2": "font/woff2",
  ".webp": "image/webp",
  ".vtt": "text/vtt; charset=utf-8",
};

export function startStandaloneCloudServer({ port = 3000, distDir, dataDir, resourcesPath } = {}) {
  const routes = [];
  const middlewares = {
    use(route, handler) {
      routes.push({ route, handler });
    },
  };

  registerCloudStreamMiddlewares(middlewares, { dataDir, resourcesPath });

  // Sort longest prefix first so /api/blomp/scan matches before /api/blomp
  routes.sort((a, b) => b.route.length - a.route.length);

  const httpServer = http.createServer(async (req, res) => {
    const reqUrl = req.url || "/";
    const pathname = url.parse(reqUrl).pathname || "/";

    // Proxy /google-proxy/* -> https://www.googleapis.com/* (same as Vite dev proxy)
    if (pathname.startsWith("/google-proxy/")) {
      const targetUrl = "https://www.googleapis.com" + reqUrl.slice("/google-proxy".length);
      try {
        const headers = {};
        if (req.headers.authorization) headers["Authorization"] = req.headers.authorization;
        if (req.headers.range) headers["Range"] = req.headers.range;
        const upstream = await fetch(targetUrl, { method: req.method || "GET", headers });
        const respHeaders = {};
        upstream.headers.forEach((v, k) => {
          if (!["content-encoding", "transfer-encoding"].includes(k.toLowerCase())) {
            respHeaders[k] = v;
          }
        });
        respHeaders["Access-Control-Allow-Origin"] = "*";
        res.writeHead(upstream.status, respHeaders);
        if (upstream.body) {
          const reader = upstream.body.getReader();
          const pump = async () => {
            while (true) {
              const { done, value } = await reader.read();
              if (done) break;
              if (!res.writableEnded) res.write(Buffer.from(value));
            }
            if (!res.writableEnded) res.end();
          };
          pump().catch(() => { try { res.end(); } catch {} });
        } else {
          res.end();
        }
      } catch (err) {
        res.statusCode = 502;
        res.end(err.message || "Proxy error");
      }
      return;
    }

    for (const r of routes) {
      if (pathname === r.route || pathname.startsWith(r.route + "/") || pathname.startsWith(r.route + "?")) {
        const origUrl = req.url;
        req.url = reqUrl.slice(r.route.length) || "/";
        try {
          await r.handler(req, res, () => {});
        } catch (err) {
          if (!res.headersSent) {
            res.statusCode = 500;
            res.end(err?.message || "Server error");
          }
        }
        req.url = origUrl;
        return;
      }
    }

    // Serve static frontend files from distDir with SPA fallback
    if (distDir && fs.existsSync(distDir)) {
      const cleanRel = decodeURIComponent(pathname).replace(/^\/+/, "");
      let filePath = path.join(distDir, cleanRel || "index.html");
      if (!fs.existsSync(filePath) || fs.statSync(filePath).isDirectory()) {
        filePath = path.join(distDir, "index.html");
      }
      if (fs.existsSync(filePath)) {
        const ext = path.extname(filePath).toLowerCase();
        res.writeHead(200, { "Content-Type": MIME_TYPES[ext] || "application/octet-stream" });
        fs.createReadStream(filePath).pipe(res);
        return;
      }
    }

    res.statusCode = 404;
    res.end("Not Found");
  });

  return new Promise((resolve, reject) => {
    httpServer.on("error", (err) => {
      if ((err.code === "EADDRINUSE" || err.code === "EACCES") && port !== 0) {
        httpServer.listen(0, "0.0.0.0", () => {
          const addr = httpServer.address();
          activeServerOrigin = `http://127.0.0.1:${addr.port}`;
          resolve({ server: httpServer, port: addr.port, origin: activeServerOrigin });
        });
      } else {
        reject(err);
      }
    });
    httpServer.listen(port, "0.0.0.0", () => {
      const addr = httpServer.address();
      activeServerOrigin = `http://127.0.0.1:${addr.port}`;
      resolve({ server: httpServer, port: addr.port, origin: activeServerOrigin });
    });
  });
}
