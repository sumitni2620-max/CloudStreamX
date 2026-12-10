# CloudStreamX

A lightweight, personal cloud cinema streaming platform for Windows (Electron + React + Node.js) that streams movies directly from your cloud drives with GPU hardware acceleration, external `libmpv` & VLC support, and Mobile / Android TV Wi-Fi streaming.

Setup video link-
Join Our Telegram channel
https://t.me/sktechies
---

## Key Features

### 1. Multi-Cloud Drive Support
- **Google Drive (OAuth + Rclone Engine):** Connect via Rclone with optional personal Google Cloud OAuth `Client ID` & `Client Secret` for unthrottled `<5s` remote MKV seeking and instant cached folder browsing.
- **Blomp Cloud Storage (Multi-Account OpenStack Swift + Rclone):** Connect **2 or more Blomp accounts** simultaneously. Each account gets its own Rclone Swift remote, pre-warmed HTTP server at boot, `2M` fast-start chunking (`32M` read-ahead), and `206` Range proxy.
- **Microsoft OneDrive:** Direct Rclone integration with streaming support.
<<<<<<< HEAD
- **WebDAV:** Connect any WebDAV media server.
=======
>>>>>>> 58a97df25a400785078ab665a6e1763a8d64b692
- **Edit Drive Name:** Click the **Pencil** icon on any drive card in **Cloud Drives** to give each drive a custom label (e.g., `4K Movies`, `Anime Drive`).
- **Smart Background Sync:** Auto-sync pauses automatically while a video is playing and runs on a 5-minute cooldown so it never causes playback buffering.

### 2. Built-in Player & Hardware Acceleration
- **Shaka MSE / HTML5 Player:** Smooth seeking, watch progress auto-save, playback speed (`0.5x`–`2x`), volume boost, aspect ratio & video EQ controls, and multi-track audio/subtitle selection.
- **Hardware-Accelerated FFmpeg Bridge:** Supports **NVIDIA NVENC (`h264_nvenc`)**, **Intel QuickSync (`h264_qsv`)**, **AMD AMF (`h264_amf`)**, **Windows D3D11VA** hardware decode, and fast `superfast` + `zerolatency` `libx264` CPU fallback.
- **Zero-Transcode Direct Copy (`-c:v copy`):** Remuxes compatible video streams without re-encoding video frames.

### 3. Fallback Players (Zero-FFmpeg GPU Decoding)
When you want **0% FFmpeg CPU/RAM** or a file has heavy 10-bit HEVC / AV1 / Dolby AC3/DTS codecs:
1. **External `libmpv` Player (`Play libmpv (0% FFmpeg)`):**
   - Click **Play libmpv (0% FFmpeg)** in the top bar of the in-app player.
   - Immediately kills any active `ffmpeg.exe` process, saves your current timestamp, and opens a standalone `mpv` window with GPU hardware decoding (`--hwdec=auto-safe`, `--profile=fast`), `200 MiB` cache (`--demuxer-max-bytes=200MiB`), and fast startup (`--cache-pause-initial=no`).
2. **External Desktop VLC (`VLC` / `Launch in Desktop VLC Media Player`):**
   - Launches installed `vlc.exe` with GPU hardware decoding (`--avcodec-hw=any --network-caching=3000`) and **0% FFmpeg**.
3. **Google Drive Web Preview:**
   - Available inside the player error/fallback panel for Google Drive files.

### 4. Smart TMDB Metadata & Library UI
- **TMDB Enrichment:** Enter your TMDB API Key / Read Access Token to automatically fetch posters, backdrops, ratings, genres, director, cast, and synopses.
- **Fix Match:** Click **Fix Match** on any movie banner to manually search and bind the correct TMDB title.
- **Watchlist & Continue Watching:** Tracks playback progress and saves favorites locally.

---

## How to Connect Different Cloud Drives

Go to **Cloud Drives → Connect Cloud** (or **Connect Cloud Drive**) and choose your provider tab:

### 1. Google Drive (OAuth + Rclone)
1. Select the **Google Drive** tab.
2. *(Optional, recommended for fastest `<5s` MKV seeking)* Enter your own Google Cloud OAuth **Client ID** (`xxxxx.apps.googleusercontent.com`) and **Client Secret** (`GOCSPX-...`).
3. Complete the Google sign-in / Rclone authorization.
4. Click **Browse Folders → Scan My Folder**, paste your Google Drive folder URL/ID, and click **Scan**.

### 2. Blomp Cloud Storage (Single or Multiple Accounts)
1. Select the **Blomp** tab.
2. Enter your Blomp **Email** and **Password** and click Connect.
3. To add a **2nd or 3rd Blomp account**, open **Connect Cloud → Blomp** again and sign in with the other Blomp email & password (each account gets its own card and Rclone Swift stream).
4. Click **Sync Movies** or **Browse Folders** to load your videos.

### 3. Microsoft OneDrive
1. Select the **OneDrive** tab.
2. Connect via Rclone or paste your OneDrive Bearer Token (`EwB...`) / Rclone JSON token.
3. Click **Sync Movies** or **Browse Folders** to scan your OneDrive videos.

### 4. WebDAV
1. Select the **WebDAV** tab.
2. Enter your WebDAV **Server URL** (e.g., `https://nas.local:5005/dav/movies`), **Username**, and **Password**, then connect.

*(Tip: Click the **Pencil** icon on any connected drive card in **Cloud Drives** to rename it anytime.)*

---

## Troubleshooting: If a Video Doesn't Play or Buffers

If a movie fails to start, shows an expired link/token error, or needs a fresh scan, follow these steps in the **Cloud Drives** menu:

1. **Go to `Cloud Drives`:** Click **Cloud Drives** in the top navigation bar.
2. **Re-scan Movies:**
   - Click **Sync Movies** on the specific drive card, **or**
   - Click **Browse Folders** → select your folder → click **Scan** to refresh the file list and IDs.
3. **Disconnect & Reconnect the Drive:**
   - Click the **Trash** icon (**Disconnect Service**) on the drive card to clear stale mount processes and tokens for that drive.
   - Click **Connect Cloud** (or **Connect Cloud Drive**) and sign in / reconnect your drive.
4. **Purge Old Data (Full Clean Reset):**
   - If stale tokens, old Rclone daemons, or corrupted caches persist, click **Purge Old Data** in the **Cloud Drives** header.
   - This wipes all saved cloud tokens, `cloud_metadata` caches, `localStorage` keys, and resets background daemons so you can **Connect Cloud** from a 100% clean state.
5. **Switch to a Fallback Player:**
   - Inside the player, click **Play libmpv (0% FFmpeg)** in the top bar, or click the **VLC** button to play directly with GPU hardware decoding.

---

## Mobile & Android TV VLC Streaming (Over Wi-Fi)

You can copy any movie link on your PC and stream it directly in **VLC for Android / iOS / Android TV** with **~1–5% PC CPU** (0% FFmpeg) and **~5–15% Mobile/TV CPU** (hardware decoding 10-bit HEVC & AV1):

1. Keep **CloudStreamX** open on your PC.
2. Make sure your **PC and Phone / Android TV are on the same Wi-Fi** (or connected via your Phone/PC Hotspot).
3. Open any movie banner in CloudStreamX and click **Copy Link** (or click **Copy Stream Link** inside the player).
   - CloudStreamX automatically generates a Wi-Fi LAN URL (`http://<PC-LAN-IP>:<PORT>/api/lan-stream?...` or direct cloud HTTPS URL).
4. On your Phone or Android TV, open **VLC** → **More / Browse → Streams (Open Network Stream)** → paste the link → **Play**.

### Wi-Fi / Firewall Checklist (If Mobile VLC Won't Connect)
- **Windows Network Profile:** Open **Windows Settings → Network & Internet → Wi-Fi → your Wi-Fi name** and set **Network profile type** to **Private** *(Windows defaults Wi-Fi to Public, which blocks inbound connections even if Private Firewall is off)*.
- **Windows Firewall:** Allow `CloudStreamX.exe` on **Private / Public** networks if prompted.
- **Router AP / Client Isolation:** Make sure **AP Isolation / Client Isolation / Block Relay** is **Disabled** in your router settings (and avoid Guest Wi-Fi).
  - *Tip if AP Isolation is locked ON:* Connect your Phone to your Fiber router Wi-Fi, turn on **Mobile Hotspot (Wi-Fi Sharing)** on your Phone, and connect your Android TV to your Phone's Hotspot.

---

## Development & Build

```bash
cd frontend
npm install

# Run Vite dev server
npm run dev

# Compile Electron + Vite + Package Windows (Setup + Portable)
npm run electron:build:win

# Package Portable .exe only
npx electron-builder --win portable
```

## Security & Local Storage
- All cloud credentials, OAuth tokens, Blomp accounts, and TMDB keys are stored **locally only** in `cloud_metadata/` and the local Rclone config (ignored by `.gitignore`), and can be wiped anytime using **Purge Old Data**.
