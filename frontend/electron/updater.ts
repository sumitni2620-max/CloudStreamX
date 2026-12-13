import { app, BrowserWindow, ipcMain, shell } from "electron";
import { autoUpdater } from "electron-updater";

const GITHUB_OWNER = "sumitni2620-max";
const GITHUB_REPO = "CloudStreamX";
const GITHUB_RELEASES_API = `https://api.github.com/repos/${GITHUB_OWNER}/${GITHUB_REPO}/releases/latest`;
const GITHUB_RELEASES_URL = `https://github.com/${GITHUB_OWNER}/${GITHUB_REPO}/releases/latest`;

export interface ElectronUpdateInfo {
  version: string;
  releaseName?: string;
  releaseNotes?: string;
  releaseDate?: string;
  htmlUrl?: string;
}

export interface UpdateDownloadProgress {
  percent: number;
  transferred: number;
  total: number;
  bytesPerSecond: number;
}

interface UpdaterState {
  currentVersion: string;
  available: ElectronUpdateInfo | null;
  downloaded: ElectronUpdateInfo | null;
  progress: UpdateDownloadProgress | null;
  isDownloading: boolean;
  error: string | null;
}

const state: UpdaterState = {
  currentVersion: app.getVersion(),
  available: null,
  downloaded: null,
  progress: null,
  isDownloading: false,
  error: null,
};

let activeWindow: BrowserWindow | null = null;
let handlersRegistered = false;
let canUseAutoUpdaterDownload = false;

function normalizeVersion(v: string): string {
  return String(v || "").trim().replace(/^v/i, "");
}

function isNewerVersion(candidate: string, current: string): boolean {
  const a = normalizeVersion(candidate).split(/[.-]/).map((n) => parseInt(n, 10) || 0);
  const b = normalizeVersion(current).split(/[.-]/).map((n) => parseInt(n, 10) || 0);
  const len = Math.max(a.length, b.length, 3);
  for (let i = 0; i < len; i++) {
    const av = a[i] ?? 0;
    const bv = b[i] ?? 0;
    if (av > bv) return true;
    if (av < bv) return false;
  }
  return false;
}

function sendToWindow(channel: string, payload: unknown): void {
  if (activeWindow && !activeWindow.isDestroyed()) {
    activeWindow.webContents.send(channel, payload);
  }
}

async function checkGithubReleasesFallback(): Promise<ElectronUpdateInfo | null> {
  const res = await fetch(GITHUB_RELEASES_API, {
    headers: {
      Accept: "application/vnd.github+json",
      "User-Agent": "CloudStreamX-Updater",
    },
  });
  if (!res.ok) {
    throw new Error(`GitHub Releases check failed (${res.status})`);
  }
  const data = (await res.json()) as {
    tag_name?: string;
    name?: string;
    body?: string;
    published_at?: string;
    html_url?: string;
  };
  const latest = normalizeVersion(data.tag_name || data.name || "");
  if (!latest || !isNewerVersion(latest, state.currentVersion)) {
    return null;
  }
  return {
    version: latest,
    releaseName: data.name || `v${latest}`,
    releaseNotes: data.body || "",
    releaseDate: data.published_at || "",
    htmlUrl: data.html_url || GITHUB_RELEASES_URL,
  };
}

export function registerUpdaterIpcHandlers(mainWindow: BrowserWindow): void {
  activeWindow = mainWindow;
  if (handlersRegistered) return;
  handlersRegistered = true;

  autoUpdater.autoDownload = false;
  autoUpdater.autoInstallOnAppQuit = true;

  autoUpdater.on("update-available", (info) => {
    canUseAutoUpdaterDownload = true;
    const mapped: ElectronUpdateInfo = {
      version: normalizeVersion(info.version),
      releaseName: info.releaseName || `v${info.version}`,
      releaseNotes:
        typeof info.releaseNotes === "string"
          ? info.releaseNotes
          : Array.isArray(info.releaseNotes)
            ? info.releaseNotes.map((r) => r.note || "").join("\n")
            : "",
      releaseDate: info.releaseDate,
    };
    state.available = mapped;
    state.error = null;
    sendToWindow("update-available", mapped);
  });

  autoUpdater.on("update-not-available", () => {
    canUseAutoUpdaterDownload = true;
    state.available = null;
    state.error = null;
  });

  autoUpdater.on("download-progress", (progressObj) => {
    const progress: UpdateDownloadProgress = {
      percent: progressObj.percent || 0,
      transferred: progressObj.transferred || 0,
      total: progressObj.total || 0,
      bytesPerSecond: progressObj.bytesPerSecond || 0,
    };
    state.isDownloading = true;
    state.progress = progress;
    sendToWindow("update-download-progress", progress);
  });

  autoUpdater.on("update-downloaded", (info) => {
    const mapped: ElectronUpdateInfo = {
      version: normalizeVersion(info.version),
      releaseName: info.releaseName || `v${info.version}`,
      releaseDate: info.releaseDate,
    };
    state.downloaded = mapped;
    state.isDownloading = false;
    state.progress = null;
    state.error = null;
    sendToWindow("update-downloaded", mapped);
  });

  autoUpdater.on("error", (err) => {
    const msg = err?.message || "Update check failed";
    state.isDownloading = false;
    state.error = msg;
    sendToWindow("update-error", msg);
  });

  ipcMain.handle("app:get-update-state", async () => {
    return {
      currentVersion: state.currentVersion,
      available: state.available,
      downloaded: state.downloaded,
      progress: state.progress,
      isDownloading: state.isDownloading,
      error: state.error,
    };
  });

  ipcMain.handle("app:check-update", async () => {
    state.error = null;
    state.currentVersion = app.getVersion();

    if (app.isPackaged) {
      try {
        const result = await autoUpdater.checkForUpdates();
        if (result?.updateInfo && isNewerVersion(result.updateInfo.version, state.currentVersion)) {
          canUseAutoUpdaterDownload = true;
          return {
            currentVersion: state.currentVersion,
            available: state.available,
            downloaded: state.downloaded,
            error: state.error,
          };
        }
        return {
          currentVersion: state.currentVersion,
          available: state.available,
          downloaded: state.downloaded,
          error: state.error,
        };
      } catch (err: any) {
        // Portable builds or offline/missing app-update.yml fall back to GitHub Releases API
        canUseAutoUpdaterDownload = false;
        console.warn("autoUpdater.checkForUpdates failed, using GitHub API fallback:", err?.message || err);
      }
    }

    try {
      const ghUpdate = await checkGithubReleasesFallback();
      state.available = ghUpdate;
      state.error = null;
      if (ghUpdate) {
        sendToWindow("update-available", ghUpdate);
      }
    } catch (err: any) {
      state.error = err?.message || "Could not reach GitHub Releases";
    }

    return {
      currentVersion: state.currentVersion,
      available: state.available,
      downloaded: state.downloaded,
      error: state.error,
    };
  });

  ipcMain.handle("app:download-update", async () => {
    state.error = null;
    if (app.isPackaged && canUseAutoUpdaterDownload) {
      state.isDownloading = true;
      await autoUpdater.downloadUpdate();
      return { started: true };
    }
    const targetUrl = state.available?.htmlUrl || GITHUB_RELEASES_URL;
    await shell.openExternal(targetUrl);
    state.isDownloading = false;
    return { started: false, openedBrowser: true, url: targetUrl };
  });

  ipcMain.handle("app:install-update", async () => {
    if (app.isPackaged && state.downloaded) {
      autoUpdater.quitAndInstall(false, true);
      return { installing: true };
    }
    return { installing: false };
  });
}
