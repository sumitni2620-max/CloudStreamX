import { app, BrowserWindow, ipcMain, screen, shell } from "electron";
import * as os from "os";
import * as path from "path";
import { pathToFileURL } from "url";
import { fsIpcHandlers } from "./fs";
import { registerMpvIpcHandlers, stopEmbeddedMpv } from "./mpvPlayer";
import { registerTmdbIpcHandlers } from "./tmdb";
import { registerUpdaterIpcHandlers } from "./updater";

let activeBackendOrigin = "http://127.0.0.1:3000";
let cleanupBackendFn: (() => void) | null = null;

async function ensureProductionBackend(): Promise<string> {
  const appPath = app.getAppPath();
  const serverPath = path.join(appPath, "server", "cloudStreamServer.mjs").replace(/app\.asar([\\/])/i, "app.asar.unpacked$1");
  const distDir = path.join(appPath, "dist");
  const dynamicImport = new Function("p", "return import(p)") as (p: string) => Promise<any>;
  const mod = await dynamicImport(pathToFileURL(serverPath).href);
  cleanupBackendFn = mod.cleanupCloudStreamProcesses || null;
  const info = await mod.startStandaloneCloudServer({
    port: 3000,
    distDir,
    dataDir: app.getPath("userData"),
    resourcesPath: process.resourcesPath,
  });
  activeBackendOrigin = info.origin || "http://127.0.0.1:3000";
  return activeBackendOrigin;
}

// Enable Hardware-Accelerated 10-bit HEVC & GPU Rasterization on Windows / NVIDIA GPUs
app.commandLine.appendSwitch("enable-features", "PlatformHEVCDecoderSupport");
app.commandLine.appendSwitch("enable-gpu-rasterization");
app.commandLine.appendSwitch("enable-zero-copy");
app.commandLine.appendSwitch("ignore-gpu-blocklist");
app.commandLine.appendSwitch("autoplay-policy", "no-user-gesture-required");
app.commandLine.appendSwitch("force_high_performance_gpu");

const isDev = process.env.NODE_ENV === "development" || !app.isPackaged;

function createWindow(): void {
  const workArea = screen.getPrimaryDisplay().workArea;
  const targetWidth = Math.min(1600, Math.round(workArea.width * 0.92));
  const targetHeight = Math.min(960, Math.round(workArea.height * 0.92));

  // Create the browser window
  const mainWindow = new BrowserWindow({
    width: targetWidth,
    height: targetHeight,
    x: workArea.x + Math.round((workArea.width - targetWidth) / 2),
    y: workArea.y + Math.round((workArea.height - targetHeight) / 2),
    webPreferences: {
      nodeIntegration: false,
      contextIsolation: true,
      preload: path.join(__dirname, "preload.js"),
      webSecurity: false, // Disable web security to bypass CORS
      webviewTag: true, // Enable native Chromium <webview> tag for Google Drive Web View
    },
    icon: isDev
      ? path.join(__dirname, "../public/icons/icon-256x256.png")
      : path.join(app.getAppPath(), "public/icons/icon-256x256.png"),
    titleBarStyle: "hidden",
    frame: false,
    show: false, // Don't show until ready-to-show
  });

  // Window control IPC handlers
  ipcMain.handle("window:minimize", () => {
    mainWindow.minimize();
  });

  ipcMain.handle("window:maximize", () => {
    if (mainWindow.isMaximized()) {
      mainWindow.unmaximize();
      return false;
    } else {
      mainWindow.maximize();
      return true;
    }
  });

  ipcMain.handle("window:close", () => {
    mainWindow.close();
  });

  // Video probe handler for desktop cinema player
  registerMpvIpcHandlers(mainWindow, () => activeBackendOrigin);

  ipcMain.handle("media:probeVideo", async (_event, videoUrl: string) => {
    try {
      const res = await fetch(
        `${activeBackendOrigin}/api/probe-video?url=${encodeURIComponent(videoUrl)}`
      );
      if (res.ok) {
        return await res.json();
      }
    } catch (err) {
      console.warn("media:probeVideo probe fetch error:", err);
    }
    return null;
  });

  // Disable CORS and allow embedding Google Drive web preview
  mainWindow.webContents.session.webRequest.onBeforeSendHeaders(
    (details, callback) => {
      // Only spoof VLC for non-Google, non-local direct media streams
      if (
        !details.url.includes("google.com") &&
        !details.url.includes("googleapis.com") &&
        !details.url.includes("127.0.0.1") &&
        !details.url.includes("localhost")
      ) {
        details.requestHeaders["User-Agent"] = "VLC/3.0.17.4 LibVLC/3.0.9";
      }
      callback({ requestHeaders: details.requestHeaders });
    }
  );

  mainWindow.webContents.session.webRequest.onHeadersReceived(
    (details, callback) => {
      const responseHeaders = { ...(details.responseHeaders || {}) };
      // Strip framing restrictions for Google Drive preview embeds
      delete responseHeaders["x-frame-options"];
      delete responseHeaders["X-Frame-Options"];
      delete responseHeaders["content-security-policy"];
      delete responseHeaders["Content-Security-Policy"];
      responseHeaders["Access-Control-Allow-Origin"] = ["*"];
      responseHeaders["Access-Control-Allow-Methods"] = ["GET, POST, PUT, DELETE, OPTIONS"];
      responseHeaders["Access-Control-Allow-Headers"] = ["*"];
      responseHeaders["Access-Control-Allow-Credentials"] = ["true"];
      callback({ responseHeaders });
    }
  );

  // Load the app
  if (isDev) {
    mainWindow.loadURL("http://localhost:3000");
    // Only open DevTools if explicitly requested via environment variable
    if (process.env.OPEN_DEVTOOLS === "true") {
      mainWindow.webContents.openDevTools({ mode: "detach" });
    }
  } else {
    ensureProductionBackend()
      .then((origin) => {
        console.log("CloudStreamX standalone backend running at:", origin);
        mainWindow.loadURL(origin);
      })
      .catch((err) => {
        console.error("Failed starting standalone backend, falling back to file://", err);
        const appPath = app.getAppPath();
        const htmlPath = path.join(appPath, "dist", "index.html");
        mainWindow.loadURL(`file://${htmlPath}`);
      });

    mainWindow.webContents.on("did-finish-load", () => {
      console.log("Page loaded successfully");
    });
  }

  // Show window when ready to prevent visual flash
  mainWindow.once("ready-to-show", () => {
    if (workArea.width <= 1920) {
      mainWindow.maximize();
    }
    mainWindow.show();
  });

  registerUpdaterIpcHandlers(mainWindow);

  // Handle external links
  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    shell.openExternal(url);
    return { action: "deny" };
  });

  // Handle navigation to external URLs
  mainWindow.webContents.on("will-navigate", (event, navigationUrl) => {
    const parsedUrl = new URL(navigationUrl);

    // Allow file:// URLs for local navigation and localhost for dev
    if (
      parsedUrl.origin !== "http://localhost:3000" &&
      !navigationUrl.startsWith("file://")
    ) {
      event.preventDefault();
      shell.openExternal(navigationUrl);
    }
  });
}

// This method will be called when Electron has finished initialization
app.whenReady().then(() => {
  createWindow();
  fsIpcHandlers(ipcMain);
  registerTmdbIpcHandlers(ipcMain);

  ipcMain.handle("system:getHardwareInfo", async () => {
    let gpuInfo = null;
    let gpuFeatureStatus = null;
    try {
      gpuInfo = await app.getGPUInfo("basic");
      gpuFeatureStatus = app.getGPUFeatureStatus();
    } catch {}
    return {
      cpus: os.cpus(),
      totalMemory: os.totalmem(),
      freeMemory: os.freemem(),
      platform: process.platform,
      arch: process.arch,
      gpuInfo,
      gpuFeatureStatus,
    };
  });

  app.on("activate", () => {
    // On macOS it's common to re-create a window in the app when the
    // dock icon is clicked and there are no other windows open.
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

// Quit when all windows are closed, except on macOS
app.on("window-all-closed", () => {
  stopEmbeddedMpv();
  if (cleanupBackendFn) cleanupBackendFn();
  if (process.platform !== "darwin") app.quit();
});

app.on("will-quit", () => {
  stopEmbeddedMpv();
  if (cleanupBackendFn) cleanupBackendFn();
});

// Security: Prevent new window creation
app.on("web-contents-created", (event, contents) => {
  contents.setWindowOpenHandler(({ url }) => {
    shell.openExternal(url);
    return { action: "deny" };
  });
});
