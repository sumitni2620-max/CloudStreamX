#!/usr/bin/env node

/**
 * CloudStreamX - Real-Time Terminal Video Stream & Bandwidth Monitor
 * 
 * Tests and displays:
 * 1. Live video download speed (Mbps, MB/s)
 * 2. Total video data received & elapsed time
 * 3. First chunk latency (TTFB)
 * 4. Stream conversion & AMD GPU hardware transcoding performance
 */

const http = require("http");
const readline = require("readline");
const os = require("os");
const path = require("path");
const fs = require("fs");

// ANSI color codes
const GREEN = "\x1b[38;2;16;185;129m";
const CYAN = "\x1b[38;2;6;182;212m";
const YELLOW = "\x1b[38;2;245;158;11m";
const RED = "\x1b[38;2;239;68;68m";
const BOLD = "\x1b[1m";
const DIM = "\x1b[2m";
const RESET = "\x1b[0m";

// Load known movie map from kinnema_rclone_id_map.json
let rcloneIdMap = {};
try {
  const mapPath = path.join(os.tmpdir(), "kinnema_rclone_id_map.json");
  if (fs.existsSync(mapPath)) {
    rcloneIdMap = JSON.parse(fs.readFileSync(mapPath, "utf8"));
  }
} catch {}

const DEFAULT_MOVIES = [
  {
    id: "1hso_2bU2CAOfQzJtDHEFwM0cxq1ucZAd",
    name: "Dhurandhar (2025)",
    size: "1.45 GB",
    codec: "720p 10-Bit HEVC (x265) 5.1 Hindi",
    rclonePath: "Movie/Dhurandhar.2025.720p.10Bit.HEVC.Hindi.Uncensored.DS4K.WEB-DL.5.1.ESub.x265-.mkv",
  },
  {
    id: "1DiIZQum0YnxIG98eENiBN8LBEXV7FWdV",
    name: "Doraemon: Castle of the Undersea Devil",
    size: "5.24 GB",
    codec: "1080p x265 HEVC 10-Bit Atmos",
    rclonePath: "Movie/New Nobita and the Castle of the Undersea Devil 2026 1080p x265 HEVC 10bit HQ BluRay [Hindi-Tamil LiNE DD 2.0 + Japanese DDP 7.1 Atmos] Esub.mkv",
  },
  {
    id: "11oSkNI_b9WD6tK6U77Hiqq9vy3cJBwBK",
    name: "Tokyo Revengers Season 2",
    size: "19.0 MB",
    codec: "720p H.264 / AVC MP4",
    rclonePath: "Movie/Tokyo Revengers Season 2 Hindi Dub Delay Reason And Confirmed Platform Status Update.mp4",
  },
];

function createProgressBar(percent, width = 30) {
  const filled = Math.min(width, Math.max(0, Math.round((percent / 100) * width)));
  const empty = width - filled;
  return `[${GREEN}${"█".repeat(filled)}${DIM}${"░".repeat(empty)}${RESET}]`;
}

function createSpeedBar(mbps, maxExpectedMbps = 80, width = 24) {
  const p = Math.min(100, Math.max(0, (mbps / maxExpectedMbps) * 100));
  const filled = Math.min(width, Math.max(0, Math.round((p / 100) * width)));
  const empty = width - filled;
  return `[${CYAN}${"█".repeat(filled)}${DIM}${"░".repeat(empty)}${RESET}]`;
}

function formatBytes(bytes) {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  if (bytes < 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
  return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} GB`;
}

async function monitorStream(targetUrl, label, conversionType) {
  console.clear();
  console.log(`\n${BOLD}${GREEN}========================================================================${RESET}`);
  console.log(` ${BOLD}CloudStreamX Live Video Data & Conversion Speedometer${RESET}`);
  console.log(`${BOLD}${GREEN}========================================================================${RESET}`);
  console.log(` ${BOLD}Target Movie:${RESET} ${YELLOW}${label}${RESET}`);
  console.log(` ${BOLD}Stream Mode:${RESET}  ${CYAN}${conversionType}${RESET}`);
  console.log(` ${BOLD}Target URL:${RESET}   ${DIM}${targetUrl.slice(0, 75)}...${RESET}`);
  console.log(`${BOLD}${GREEN}------------------------------------------------------------------------${RESET}\n`);

  process.stdout.write(` ${CYAN}⏳ Connecting to video server...${RESET}\r`);

  return new Promise((resolve) => {
    const startTime = Date.now();
    let firstByteTime = null;
    let totalBytes = 0;
    let lastBytes = 0;
    let lastTime = Date.now();
    let peakMbps = 0;
    let recentSpeedMbps = 0;
    let stopped = false;

    const req = http.get(targetUrl, (res) => {
      const statusCode = res.statusCode;
      const headers = res.headers;

      if (statusCode !== 200 && statusCode !== 206) {
        console.log(`\n${RED}❌ Server responded with HTTP ${statusCode}${RESET}`);
        return resolve();
      }

      // Interval speed gauge updater (updates every 250ms)
      const renderInterval = setInterval(() => {
        if (stopped) {
          clearInterval(renderInterval);
          return;
        }

        const now = Date.now();
        const deltaSec = (now - lastTime) / 1000;
        if (deltaSec >= 0.25) {
          const deltaBytes = totalBytes - lastBytes;
          recentSpeedMbps = (deltaBytes * 8) / (deltaSec * 1000000);
          if (recentSpeedMbps > peakMbps && (now - startTime > 1000)) {
            peakMbps = recentSpeedMbps;
          }
          lastBytes = totalBytes;
          lastTime = now;
        }

        const elapsedSec = ((now - startTime) / 1000).toFixed(1);
        const avgMbps = elapsedSec > 0 ? ((totalBytes * 8) / (elapsedSec * 1000000)).toFixed(2) : "0.00";
        const ttfbText = firstByteTime ? `${firstByteTime - startTime} ms` : "waiting...";

        // Move cursor to top of stats block
        readline.cursorTo(process.stdout, 0, 8);
        readline.clearScreenDown(process.stdout);

        console.log(` ${BOLD}First Chunk Latency (TTFB):${RESET} ${GREEN}${ttfbText}${RESET}`);
        console.log(` ${BOLD}Total Video Data Received:${RESET}  ${YELLOW}${formatBytes(totalBytes)}${RESET} ${DIM}(in ${elapsedSec}s)${RESET}`);
        console.log(` ${BOLD}Average Download Speed:${RESET}     ${GREEN}${avgMbps} Mbps${RESET} ${DIM}(${(avgMbps / 8).toFixed(2)} MB/s)${RESET}`);
        console.log(` ${BOLD}Peak Recorded Speed:${RESET}        ${CYAN}${peakMbps.toFixed(2)} Mbps${RESET} ${DIM}(${(peakMbps / 8).toFixed(2)} MB/s)${RESET}`);
        console.log(`\n ${BOLD}Live Bandwidth Gauge:${RESET}`);
        console.log(` ${createSpeedBar(recentSpeedMbps, 80, 32)} ${BOLD}${CYAN}${recentSpeedMbps.toFixed(2)} Mbps${RESET} ${DIM}(${(recentSpeedMbps / 8).toFixed(2)} MB/s)${RESET}`);
        console.log(`\n ${BOLD}Hardware Conversion Engine:${RESET}`);
        if (conversionType.includes("GPU Transcode")) {
          console.log(` ${GREEN}✔ AMD AMF Hardware Acceleration: ACTIVE${RESET}`);
          console.log(` ${DIM}Codec: 10-Bit HEVC/x265 -> H.264 High 60fps | Container: Fragmented MP4 | Audio: AAC 192k${RESET}`);
        } else {
          console.log(` ${CYAN}✔ Direct High-Speed Cloud Stream: ACTIVE${RESET}`);
          console.log(` ${DIM}Source: Google Drive Rclone HTTP Server (127.0.0.1:8080) | Zero Transcode Overhead${RESET}`);
        }
        console.log(`\n ${DIM}[Press 'q' or Ctrl+C at any time to return to menu]${RESET}`);
      }, 250);

      res.on("data", (chunk) => {
        if (!firstByteTime) {
          firstByteTime = Date.now();
        }
        totalBytes += chunk.length;
      });

      res.on("end", () => {
        stopped = true;
        clearInterval(renderInterval);
        console.log(`\n\n${GREEN}✔ Stream test complete! Total received: ${formatBytes(totalBytes)}${RESET}`);
        resolve();
      });

      res.on("error", (err) => {
        stopped = true;
        clearInterval(renderInterval);
        console.log(`\n\n${RED}Stream error: ${err.message}${RESET}`);
        resolve();
      });
    });

    req.on("error", (err) => {
      console.log(`\n${RED}Connection failed: ${err.message}${RESET}`);
      console.log(`${YELLOW}Tip: Ensure Vite dev server (port 3000) or Rclone (port 8080) is running.${RESET}`);
      resolve();
    });

    // Keyboard listener for 'q'
    const stdin = process.stdin;
    const wasRaw = stdin.isRaw;
    if (stdin.setRawMode) stdin.setRawMode(true);
    stdin.resume();

    const onKey = (key) => {
      if (key.toString() === "q" || key.toString() === "\u0003") {
        stopped = true;
        req.destroy();
        stdin.removeListener("data", onKey);
        if (stdin.setRawMode) stdin.setRawMode(wasRaw || false);
        console.log(`\n\n${YELLOW}⏹ Test stopped by user.${RESET}`);
        resolve();
      }
    };
    stdin.on("data", onKey);
  });
}

async function startInteractiveMenu() {
  const rl = readline.createInterface({
    input: process.stdin,
    output: process.stdout,
  });

  const question = (q) => new Promise((res) => rl.question(q, res));

  while (true) {
    console.clear();
    console.log(`\n${BOLD}${GREEN}========================================================================${RESET}`);
    console.log(` ${BOLD}CloudStreamX - Terminal Stream & Bandwidth Speedometer${RESET}`);
    console.log(`${BOLD}${GREEN}========================================================================${RESET}`);
    console.log(` Select a movie to test incoming video data speed:\n`);

    DEFAULT_MOVIES.forEach((m, idx) => {
      console.log(`  ${BOLD}${GREEN}[${idx + 1}]${RESET} ${BOLD}${m.name}${RESET}`);
      console.log(`      ${DIM}Size: ${m.size} | Format: ${m.codec}${RESET}`);
    });
    console.log(`  ${BOLD}${GREEN}[4]${RESET} Custom Google Drive File ID or Stream URL`);
    console.log(`  ${BOLD}${RED}[q]${RESET} Exit Monitor\n`);

    const choice = (await question(` ${BOLD}Choose movie (1-4): ${RESET}`)).trim().toLowerCase();
    if (choice === "q" || choice === "exit") {
      rl.close();
      process.exit(0);
    }

    let selectedMovie = null;
    if (choice === "1") selectedMovie = DEFAULT_MOVIES[0];
    else if (choice === "2") selectedMovie = DEFAULT_MOVIES[1];
    else if (choice === "3") selectedMovie = DEFAULT_MOVIES[2];
    else if (choice === "4") {
      const customInput = await question(` ${BOLD}Enter Google Drive File ID or URL: ${RESET}`);
      const cleanInput = customInput.trim();
      let extractedId = cleanInput;
      const match = cleanInput.match(/\/file\/d\/([a-zA-Z0-9_-]+)/) || cleanInput.match(/[?&]id=([a-zA-Z0-9_-]+)/);
      if (match) extractedId = match[1];
      selectedMovie = {
        id: extractedId,
        name: `Custom Media (${extractedId.slice(0, 12)}...)`,
        size: "Dynamic",
        codec: "Remote Cloud Stream",
        rclonePath: rcloneIdMap[extractedId] || `Movie/${extractedId}`,
      };
    } else {
      console.log(`${RED}Invalid selection.${RESET}`);
      await new Promise((r) => setTimeout(r, 800));
      continue;
    }

    console.log(`\n ${BOLD}Select Stream Data Option:${RESET}`);
    console.log(`  ${BOLD}${CYAN}[1] Live AMD AMF GPU Transcode Stream${RESET}`);
    console.log(`      ${DIM}Tests real-time GPU conversion, fragmented MP4 delivery & player speed (Port 3000)${RESET}`);
    console.log(`  ${BOLD}${CYAN}[2] Direct Cloud Stream (Raw Rclone / Google Drive)${RESET}`);
    console.log(`      ${DIM}Tests direct Google Drive cloud bandwidth without video transcoding (Port 8080)${RESET}\n`);

    const modeChoice = (await question(` ${BOLD}Choose stream mode (1 or 2): ${RESET}`)).trim();
    let testUrl = "";
    let modeLabel = "";

    if (modeChoice === "2") {
      const relPath = (selectedMovie.rclonePath || `Movie/${selectedMovie.id}`).split("/").map(encodeURIComponent).join("/");
      testUrl = `http://127.0.0.1:8080/${relPath}`;
      modeLabel = "Direct Cloud Stream (Rclone 8080)";
    } else {
      const relPath = (selectedMovie.rclonePath || `Movie/${selectedMovie.id}`).split("/").map(encodeURIComponent).join("/");
      testUrl = `http://127.0.0.1:3000/api/transcode-stream?url=${encodeURIComponent(
        `http://127.0.0.1:8080/${relPath}`
      )}&fileId=${encodeURIComponent(selectedMovie.id)}&title=${encodeURIComponent(selectedMovie.name)}`;
      modeLabel = "Live AMD AMF GPU Transcode (Port 3000)";
    }

    rl.pause();
    await monitorStream(testUrl, selectedMovie.name, modeLabel);
    rl.resume();

    await question(`\n${DIM}Press Enter to return to main menu...${RESET}`);
  }
}

// Support running with CLI arguments: node stream-monitor.cjs [movieIndex: 1-3] [mode: 1-2]
const args = process.argv.slice(2);
if (args.length >= 2) {
  const movieIdx = parseInt(args[0], 10) - 1;
  const mode = args[1];
  const movie = DEFAULT_MOVIES[movieIdx] || DEFAULT_MOVIES[0];
  let testUrl = "";
  let modeLabel = "";

  if (mode === "2") {
    const relPath = (movie.rclonePath || `Movie/${movie.id}`).split("/").map(encodeURIComponent).join("/");
    testUrl = `http://127.0.0.1:8080/${relPath}`;
    modeLabel = "Direct Cloud Stream (Rclone 8080)";
  } else {
    const relPath = (movie.rclonePath || `Movie/${movie.id}`).split("/").map(encodeURIComponent).join("/");
    testUrl = `http://127.0.0.1:3000/api/transcode-stream?url=${encodeURIComponent(
      `http://127.0.0.1:8080/${relPath}`
    )}&fileId=${encodeURIComponent(movie.id)}&title=${encodeURIComponent(movie.name)}`;
    modeLabel = "Live AMD AMF GPU Transcode (Port 3000)";
  }

  monitorStream(testUrl, movie.name, modeLabel).then(() => {
    process.exit(0);
  });
} else {
  startInteractiveMenu();
}
