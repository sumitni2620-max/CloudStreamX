# CloudStreamX

A zero-home-server personal cloud cinema streaming platform built with React, Vite, FFmpeg hardware transcoding, and direct HTTP Range streaming.

## Features
- **Google Drive Streaming (OAuth + Rclone Engine)**: Connect your own Google account with optional personal OAuth `Client ID` & `Client Secret` for unthrottled `<5s` remote MKV seeking.
- **Blomp Cloud Storage (OpenStack Swift API)**: Direct login with your Blomp email & password and HTTP `206` Range streaming.
- **RAM Head+Tail Range Proxy**: Caches MKV headers and `Cues` in memory (`1 MB` head + `1 MB` tail) to cut remote seek latency from `~9.5s` down to `~1.3s`.
- **Hardware-Accelerated FFmpeg Bridge**: Single-GPU D3D11VA decode + `h264_amf` / `libx264` transcoding with TCP backpressure pacing so CPU/GPU stay cool.
- **Smart TMDB Metadata**: Enter your own TMDB API Key & Read Access Token to automatically match filenames to official posters, backdrops, ratings, cast, and synopses (with automatic temporary fallback when unmatched).

## Quick Start
```bash
cd frontend
npm install
npm run dev
```
Open `http://127.0.0.1:3000/` in your browser.

## Setup
1. Go to **Cloud Drives** → **Connect Cloud** and sign in to **Google Drive** (optionally add your personal Google Cloud OAuth Client ID & Secret for `<5s` seeks) or **Blomp**.
2. Open **Browse Folders → Scan My Folder**, paste your **TMDB API Key / Read Access Token**, and click **Save TMDB**.
3. Paste your Google Drive folder URL/ID and click **Scan** (or scan Blomp directly).

## Security
- Credentials, OAuth tokens, and TMDB keys are stored locally only (`cloud_metadata/` and Rclone config), ignored by `.gitignore`, and can be wiped anytime via **Purge Old Data**.
