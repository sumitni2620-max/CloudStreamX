<p align="center">
  <img src="assets/cloudstreamx-banner.svg" alt="CloudStreamX â€” Your cloud library. One cinema." width="100%" />
</p>

<h1 align="center">CloudStreamX</h1>

<p align="center">
  <strong>Connect your cloud drives, build your personal media library, and stream from one clean interface.</strong>
</p>

<p align="center">
  <code>React 19</code> Â· <code>TypeScript</code> Â· <code>Vite</code> Â· <code>Electron</code> Â· <code>Capacitor</code> Â· <code>Shaka Player</code>
</p>

<p align="center">
  <a href="https://github.com/sumitni2620-max/CloudStreamX">GitHub repository</a>
  &nbsp;Â·&nbsp;
  <a href="https://t.me/sktechies">Telegram updates</a>
</p>

<p align="center"><em>Bring your own storage. Keep your library yours.</em></p>

---

## What is CloudStreamX?

CloudStreamX is a cross-platform media player for browsing and streaming video files from cloud storage you connect yourself. It combines cloud-drive browsing, a poster-based library, TMDB details, and a built-in player, with desktop and mobile project targets in the source tree.

CloudStreamX is a client for your own storage. It does not provide a movie or TV catalogue.

## At a glance

| Cloud connections | Library and playback | Other ways to watch |
| --- | --- | --- |
| Google Drive Â· Blomp Â· OneDrive Â· TeraBox Â· WebDAV | TMDB artwork and details Â· search Â· favorites Â· watch progress Â· subtitles | Electron desktop Â· Capacitor Android/iOS projects Â· VLC over local Wi-Fi |

## Features

### One library for your drives

- Connect Google Drive, Blomp, Microsoft OneDrive, TeraBox, or a WebDAV/NAS endpoint.
- Browse folders, scan video files, sync a library, and give connected drives custom names.
- Use Google OAuth/Rclone support, provider sign-in flows, or WebDAV credentials depending on the service.
- Stream from the connected source using range requests and provider-specific buffering paths. Playback quality depends on the file, provider, network, and device.

### A cinema-style media experience

- Enrich scanned files with TMDB posters, backdrops, ratings, genres, cast, director, and synopses.
- Find the right title with manual **Fix Match** search.
- Browse movies, series, seasons, and episodes in a visual library.
- Keep favorites and continue-watching progress in local app storage.

### Flexible playback

- Built-in Shaka/HTML5 playback with seeking, playback-speed controls, and audio/subtitle track selection where the source supports them.
- HLS playback and codec-specific paths, including HEVC support in compatible environments.
- Open difficult files in external mpv or VLC when installed.
- Optional FFmpeg processing and direct-copy paths are available for compatible media and configured builds.

### More than a player

- Subtitle search and download integrations.
- Multi-language interface resources.
- A local plugin framework.
- **Experimental:** watch-together rooms and device sync using Nostr.

## Screenshots

<p align="center">
  <img src="assets/screenshots/home-library.jpg" alt="CloudStreamX home screen and cloud movie library" width="100%" />
</p>

<table>
  <tr>
    <td width="50%"><img src="assets/screenshots/cloud-drives.jpg" alt="Connected cloud drives overview" width="100%" /></td>
    <td width="50%"><img src="assets/screenshots/connection-flow.jpg" alt="Google Drive connection settings" width="100%" /></td>
  </tr>
  <tr>
    <td width="50%"><img src="assets/screenshots/movie-details.jpg" alt="Movie details, synopsis, and cast" width="100%" /></td>
    <td width="50%"><img src="assets/screenshots/player-controls.jpg" alt="Video player controls and playback status" width="100%" /></td>
  </tr>
</table>

## How it fits together

```mermaid
flowchart LR
  subgraph Cloud[Your cloud storage]
    GD[Google Drive]
    BL[Blomp]
    OD[OneDrive]
    TB[TeraBox]
    WD[WebDAV / NAS]
  end

  subgraph App[CloudStreamX on your device]
    UI[React library and settings]
    API[Local cloud and stream services]
    PLAYER[Shaka / HTML5 player]
    EXT[Optional mpv or VLC]
    DATA[Local library state]
  end

  META[TMDB metadata] --> UI
  GD --> API
  BL --> API
  OD --> API
  TB --> API
  WD --> API
  API --> PLAYER
  API --> EXT
  PLAYER --> DATA
  UI --> DATA
```

Cloud files are requested from the provider you connect; TMDB supplies catalogue metadata. Local app state is used for library preferences and viewing progress.

## Platform targets

| Target | What is in this repository |
| --- | --- |
| Web | Vite app and production web build |
| Windows, macOS, Linux | Electron packaging scripts and builder configuration |
| Android, iOS | Capacitor project directories and native build configuration |
| Android TV / VLC clients | A documented local-network stream workflow; this is not a separate TV app target |

Native project files are present, but the exact experience can vary by platform, codec support, and provider. Check the build output on the device you plan to use.

## Get started from source

### Requirements

- Git
- Node.js compatible with the Vite version in `frontend/package.json`
- npm for the root utilities and pnpm 10 for the frontend
- For native builds: Android Studio for Android; Xcode on macOS for iOS

### Install and run the web app

```bash
git clone https://github.com/sumitni2620-max/CloudStreamX.git
cd CloudStreamX

# Root utility dependencies
npm install

# Frontend dependencies and Vite app
cd frontend
corepack enable
pnpm install
pnpm dev
```

Use the local URL printed by Vite. To run the desktop app during development, use:

```bash
pnpm electron:dev
```

### Build the app

Run these from `frontend/`:

```bash
pnpm build                 # Web assets
pnpm electron:build:win    # Windows installer and portable build
pnpm electron:build:mac    # macOS package
pnpm electron:build:linux  # Linux package
```

The Electron packager references extra runtime files in `electron-builder.json`, including Rclone, mpv, FFmpeg, and FFprobe. Make sure the required binaries are available at the configured paths before packaging; the Windows helper below sets up Rclone, but does not install every optional player binary.

### Build the mobile projects

After installing frontend dependencies, build the web assets and sync the native project:

```bash
pnpm build
npx cap sync android
npx cap open android
```

For iOS, run `npx cap sync ios` and `npx cap open ios` on a Mac with Xcode installed.

## Connect a cloud drive

1. Open **Cloud Drives** and choose **Connect Cloud**.
2. Select a provider and follow its sign-in or endpoint form.
3. Browse to a media folder and run **Scan** or **Sync Movies**.
4. To enrich the library, open **TMDB API** and add your own TMDB API key or read access token.

Provider-specific notes:

- **Google Drive:** Sign in through the OAuth flow. The app also supports a personal Google OAuth client configuration.
- **Blomp:** Sign in with the Blomp account you want to connect.
- **OneDrive:** Complete the connection flow shown in the app.
- **TeraBox:** The connection screen offers direct-login/cookie and Alist bridge options. Treat cookies as credentials.
- **WebDAV/NAS:** Enter the endpoint URL and, when required, its username and password.

## Optional: Rclone WebDAV bridge on Windows

The repository includes a helper for exposing a configured Google Drive remote as a local WebDAV endpoint:

1. Run `Setup-Rclone-GoogleDrive.bat` and complete the Google sign-in in your browser.
2. Run `Start-Rclone-4K-Stream.bat` and keep its window open.
3. In CloudStreamX, connect a **WebDAV / NAS** source at `http://127.0.0.1:8080`.

This helper binds to the local machine. For playback on another device, use CloudStreamX's **Copy Link** flow on a trusted home network and open that link in VLC.

## Troubleshooting

- **A drive or folder looks stale:** reconnect the provider, then scan the folder again.
- **A stream stops or seeking fails:** check provider access and network stability; try mpv or VLC for files the in-app player cannot decode.
- **TMDB details are missing:** verify the key/token in **TMDB API**, then retry the match.
- **VLC on a phone or TV cannot connect:** put both devices on the same private Wi-Fi, allow the app through the host firewall, and turn off guest-network/client isolation.

## Privacy and safe use

- Cloud tokens, provider credentials, TeraBox cookies, and TMDB keys are sensitive. Keep local app data private and never commit credentials to the repository.
- The app's local streaming service can be used by devices on your network. Keep it on a trusted LAN and do not expose its ports to the public internet.
- Only connect accounts and stream media you are authorized to access. CloudStreamX does not host or bundle video content.

## Contributing and support

Issues and pull requests are welcome. Include your operating system, the provider, and a short description of the steps to reproduce a problem. Remove access tokens, cookies, and private file links from logs before sharing them.

- [Open an issue](https://github.com/sumitni2620-max/CloudStreamX/issues)
- [Telegram updates](https://t.me/sktechies)

---

<p align="center"><sub>Made for personal libraries, long playlists, and one more episode.</sub></p>
