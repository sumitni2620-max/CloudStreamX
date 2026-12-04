const { app, BrowserWindow } = require("electron");

const CHROME_UA =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36";

let finished = false;

async function checkLoggedInAndCapture(win) {
  if (finished || win.isDestroyed()) return;
  try {
    const cookies = await win.webContents.session.cookies.get({ name: "ndus" });
    const match = cookies.find(
      (c) =>
        c.value &&
        c.value.length > 10 &&
        ((c.domain || "").includes("terabox") || (c.domain || "").includes("1024tera"))
    );
    if (!match) return;

    const rawDom = (match.domain || "").toLowerCase();
    const domain = rawDom.includes("1024terabox")
      ? "https://dm.1024terabox.com"
      : rawDom.includes("1024tera")
        ? "https://www.1024tera.com"
        : "https://www.terabox.com";

    const res = await fetch(
      `${domain}/api/list?dir=%2F&num=1&order=time&desc=1&web=1&app_id=250528`,
      {
        headers: {
          "User-Agent": CHROME_UA,
          Referer: `${domain}/main`,
          Cookie: `ndus=${match.value}`,
        },
      }
    );
    if (res.ok) {
      const json = await res.json();
      if (json && json.errno === 0) {
        finished = true;
        process.stdout.write(`TERABOX_RESULT:${JSON.stringify({ cookie: match.value, domain })}\n`);
        setTimeout(() => app.quit(), 150);
      }
    }
  } catch {}
}

app.whenReady().then(() => {
  const win = new BrowserWindow({
    width: 1020,
    height: 760,
    title: "Sign in to TeraBox — CloudStreamX",
    autoHideMenuBar: true,
    show: false,
    backgroundColor: "#09090b",
    webPreferences: {
      nodeIntegration: false,
      contextIsolation: true,
      partition: "persist:terabox-login",
    },
  });

  win.webContents.setUserAgent(CHROME_UA);
  win.loadURL("https://dm.1024terabox.com/");
  win.once("ready-to-show", () => {
    win.show();
    win.focus();
    win.setAlwaysOnTop(true);
    setTimeout(() => {
      if (!win.isDestroyed()) win.setAlwaysOnTop(false);
    }, 2000);
  });
  let fallbackTried = false;
  win.webContents.on("did-fail-load", (_e, code) => {
    if (!fallbackTried && code !== -3) {
      fallbackTried = true;
      win.loadURL("https://www.terabox.com/");
    }
  });

  const interval = setInterval(() => checkLoggedInAndCapture(win), 1200);
  win.webContents.on("did-navigate", () => checkLoggedInAndCapture(win));
  win.webContents.on("did-navigate-in-page", () => checkLoggedInAndCapture(win));

  win.on("closed", () => {
    clearInterval(interval);
    if (!finished) {
      process.exit(1);
    }
  });
});

app.on("window-all-closed", () => {
  if (!finished) process.exit(1);
});
