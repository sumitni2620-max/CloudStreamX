import { BrowserWindow, ipcMain } from "electron";
import { spawn } from "child_process";
import * as fs from "fs";
import * as path from "path";

function findMpvBinary(): string {
  const candidates = [
    ...(process.resourcesPath ? [path.join(process.resourcesPath, "mpv", "mpv.exe")] : []),
    path.resolve(__dirname, "..", "..", "mpv", "mpv.exe"),
    path.resolve(__dirname, "..", "mpv", "mpv.exe"),
    "C:\\Program Files\\mpv\\mpv.exe",
    "mpv.exe",
  ];
  return candidates.find((p) => fs.existsSync(p)) || "mpv.exe";
}

export function stopEmbeddedMpv(): void {
  // External libmpv player runs as an independent window; nothing to kill on app hide.
}

export function registerMpvIpcHandlers(
  _mainWindow: BrowserWindow,
  getBackendOrigin: () => string
): void {
  ipcMain.handle(
    "mpv:play",
    async (_event, payload: { url: string; title?: string; startSec?: number; authToken?: string; hw?: string }) => {
      if (!payload?.url) return { ok: false, error: "Missing stream URL" };

      const backendOrigin = getBackendOrigin();
      // Kill any active FFmpeg transcode process before launching external libmpv
      try {
        await fetch(`${backendOrigin}/api/transcode-stop`, { method: "POST" }).catch(() => {});
      } catch {}

      let resolvedUrl = payload.url;
      try {
        const res = await fetch(`${backendOrigin}/api/resolve-stream-url?url=${encodeURIComponent(payload.url)}`);
        if (res.ok) {
          const data = (await res.json()) as { streamUrl?: string };
          if (data?.streamUrl) resolvedUrl = data.streamUrl;
        }
      } catch {}

      const mpvBin = findMpvBinary();
      const hwdecFlag =
        payload.hw === "cpu"
          ? "--hwdec=no"
          : payload.hw === "nvdec"
            ? "--hwdec=nvdec,cuda-copy,auto-safe"
            : "--hwdec=auto-safe";
      const args = [
        hwdecFlag,
        "--profile=fast",
        "--vo=gpu-next,gpu,direct3d",
        "--cache=yes",
        "--demuxer-max-bytes=200MiB",
        "--demuxer-max-back-bytes=50MiB",
        "--demuxer-readahead-secs=60",
        "--cache-secs=60",
        "--cache-pause-initial=no",
        "--demuxer-lavf-probesize=262144",
        "--demuxer-lavf-analyzeduration=0.5",
        "--osc=yes",
        "--force-window=immediate",
        "--no-terminal",
        "--user-agent=VLC/3.0.17.4 LibVLC/3.0.9",
        ...(payload.authToken && resolvedUrl.includes("googleapis.com")
          ? [`--http-header-fields=Authorization: Bearer ${payload.authToken}`]
          : []),
        ...(payload.startSec && payload.startSec > 0 ? [`--start=${Math.floor(payload.startSec)}`] : []),
        ...(payload.title ? [`--force-media-title=${payload.title}`] : []),
        resolvedUrl,
      ];

      const proc = spawn(mpvBin, args, {
        stdio: "ignore",
        detached: true,
        windowsHide: false,
      });
      proc.unref();

      return { ok: true, streamUrl: resolvedUrl, mpvBin };
    }
  );
}
