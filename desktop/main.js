// Lumina Stock desktop app (Electron).
//
// The shop's data and the website stay where they are: the offline kit runs the Lumina server
// (Next.js + PostgreSQL) on the MAIN computer. This app is the window around it:
//   - on the main computer it opens http://localhost:<port> (the kit writes desktop.json),
//   - on a counter PC it finds the main computer on the shop network (or takes its address)
//     and opens that.
// The license stays on the main computer's server: until it is valid, every page shows the
// activation screen (/license), on every PC.
"use strict";

const { app, BrowserWindow, ipcMain, shell, Menu, nativeTheme } = require("electron");
const { execFile } = require("node:child_process");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");

const PRODUCT = "Lumina Stock";
const DEFAULT_PORT = 3000;
// Where the kit installs the server: C:\LuminaStock (Windows kit), /opt/lumina-stock (Linux kit).
const INSTALL_ROOT =
  process.env.LUMINA_INSTALL_ROOT || (process.platform === "win32" ? "C:\\LuminaStock" : "/opt/lumina-stock");
// Written by the kit installer on the main computer: { "port": 3000 }.
const MAIN_PC_FILE = path.join(INSTALL_ROOT, "desktop.json");
const SERVER_TASK = "Lumina Stock";
const LAUNCHER = path.join(__dirname, "launcher", "index.html");

app.setAppUserModelId("pk.lumina.stock.desktop");
nativeTheme.themeSource = "dark";

if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on("second-instance", () => {
    if (!win) return;
    if (win.isMinimized()) win.restore();
    win.show();
    win.focus();
  });
}

/** @type {BrowserWindow | null} */
let win = null;
let currentServer = null;

// ---------------------------------------------------------------- settings
function settingsFile() {
  return path.join(app.getPath("userData"), "settings.json");
}

function readSettings() {
  try {
    return JSON.parse(fs.readFileSync(settingsFile(), "utf8"));
  } catch {
    return {};
  }
}

function writeSettings(next) {
  fs.mkdirSync(path.dirname(settingsFile()), { recursive: true });
  fs.writeFileSync(settingsFile(), JSON.stringify({ ...readSettings(), ...next }, null, 2));
}

/** This PC runs the Lumina server itself (installed by the kit). */
function mainPcConfig() {
  try {
    const cfg = JSON.parse(fs.readFileSync(MAIN_PC_FILE, "utf8"));
    const port = Number(cfg.port) || DEFAULT_PORT;
    return { port };
  } catch {
    return null;
  }
}

function bootInfo() {
  const override = process.env.LUMINA_SERVER_URL;
  const main = mainPcConfig();
  const saved = readSettings();
  const common = { version: app.getVersion(), language: saved.language || "en" };
  if (override) return { ...common, role: "main", serverUrl: normalizeUrl(override) };
  if (main) return { ...common, role: "main", serverUrl: `http://localhost:${main.port}` };
  return { ...common, role: "counter", serverUrl: saved.serverUrl || null };
}

// "192.168.1.10", "192.168.1.10:3000", "http://shop-pc:3000/sales" -> "http://192.168.1.10:3000"
function normalizeUrl(input) {
  let text = String(input || "").trim();
  if (!text) return null;
  if (!/^https?:\/\//i.test(text)) text = `http://${text}`;
  try {
    const u = new URL(text);
    if (!u.port && u.protocol === "http:") u.port = String(DEFAULT_PORT);
    return `${u.protocol}//${u.host}`;
  } catch {
    return null;
  }
}

// ---------------------------------------------------------------- finding the server
async function probe(url, timeoutMs = 2500) {
  try {
    const res = await fetch(`${url}/api/license`, { signal: AbortSignal.timeout(timeoutMs), cache: "no-store" });
    if (!res.ok) return { ok: false };
    const body = await res.json();
    if (body.product !== PRODUCT) return { ok: false };
    return { ok: true, url, licensed: Boolean(body.valid) };
  } catch {
    return { ok: false };
  }
}

function lanPrefixes() {
  const prefixes = new Set();
  for (const list of Object.values(os.networkInterfaces())) {
    for (const nic of list || []) {
      if (nic.family !== "IPv4" || nic.internal || nic.address.startsWith("169.254.")) continue;
      prefixes.add(nic.address.split(".").slice(0, 3).join("."));
    }
  }
  return [...prefixes];
}

/** Asks every address of this PC's networks (x.y.z.1-254) whether it is a Lumina server. */
async function scan(sender, port = DEFAULT_PORT) {
  const targets = [];
  for (const prefix of lanPrefixes()) for (let i = 1; i < 255; i++) targets.push(`http://${prefix}.${i}:${port}`);
  const found = [];
  let done = 0;
  let next = 0;
  async function worker() {
    while (next < targets.length) {
      const url = targets[next++];
      const result = await probe(url, 1200);
      done += 1;
      if (result.ok) {
        found.push(result);
        if (!sender.isDestroyed()) sender.send("lumina:scan-found", result);
      }
      if (done % 16 === 0 && !sender.isDestroyed()) sender.send("lumina:scan-progress", { done, total: targets.length });
    }
  }
  await Promise.all(Array.from({ length: 48 }, worker));
  return { found, total: targets.length, networks: lanPrefixes().map((p) => `${p}.x`) };
}

// Windows: the server runs as the scheduled task "Lumina Stock" (SYSTEM). Asking it to start
// needs no answer: when this user may not start it, the launcher just keeps waiting for it.
// Linux: systemd starts it with the PC and restarts it by itself; nothing to ask.
function askServerToStart() {
  if (process.platform !== "win32") return;
  execFile("schtasks.exe", ["/Run", "/TN", SERVER_TASK], { windowsHide: true, timeout: 10_000 }, () => {});
}

// ---------------------------------------------------------------- window
function showLauncher(reason) {
  if (!win) return;
  currentServer = null;
  win.loadFile(LAUNCHER, { query: reason ? { reason } : {} });
}

function openServer(url) {
  if (!win) return;
  currentServer = url;
  win.loadURL(url);
}

function isSameServer(url) {
  try {
    return currentServer && new URL(url).origin === new URL(currentServer).origin;
  } catch {
    return false;
  }
}

function fromLauncher(event) {
  return event.senderFrame?.url?.startsWith("file:");
}

function createWindow() {
  win = new BrowserWindow({
    width: 1366,
    height: 820,
    minWidth: 1024,
    minHeight: 640,
    show: false,
    backgroundColor: "#09090b",
    title: PRODUCT,
    icon: path.join(__dirname, "build", "icon.png"),
    autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(__dirname, "preload.js"),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      spellcheck: false,
    },
  });

  win.once("ready-to-show", () => {
    win.maximize();
    win.show();
  });

  // Print windows (invoices, thermal receipts) are opened empty and filled by the page: keep
  // them inside the app. Same-server pages open as app windows too; everything else (WhatsApp,
  // websites) goes to the normal browser.
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (url === "about:blank" || url === "" || isSameServer(url)) {
      return {
        action: "allow",
        overrideBrowserWindowOptions: {
          autoHideMenuBar: true,
          backgroundColor: "#ffffff",
          icon: path.join(__dirname, "build", "icon.png"),
          webPreferences: { contextIsolation: true, nodeIntegration: false, sandbox: true },
        },
      };
    }
    if (/^(https?|mailto|tel|whatsapp):/i.test(url)) shell.openExternal(url);
    return { action: "deny" };
  });

  win.webContents.on("will-navigate", (event, url) => {
    if (url.startsWith("file:") || isSameServer(url)) return;
    event.preventDefault();
    if (/^https?:/i.test(url)) shell.openExternal(url);
  });

  // Main computer switched off / cable out: back to the launcher, which keeps trying.
  win.webContents.on("did-fail-load", (_e, code, _desc, url, isMainFrame) => {
    if (!isMainFrame || code === -3 /* aborted by a new navigation */) return;
    if (url.startsWith("file:")) return;
    showLauncher("lost");
  });

  win.webContents.on("render-process-gone", () => showLauncher("lost"));

  // No menu bar means no browser shortcuts (Ctrl+R, F5...): the app's own F-keys stay free.
  // A few window keys are added back here.
  win.webContents.on("before-input-event", (event, input) => {
    if (input.type !== "keyDown") return;
    const ctrl = input.control || input.meta;
    const key = input.key;
    if (key === "F11") {
      event.preventDefault();
      if (win.webContents.isFullScreen?.() || win.isFullScreen()) {
        win.webContents.executeJavaScript("document.fullscreenElement && document.exitFullscreen()").catch(() => {});
        win.setFullScreen(false);
      } else {
        win.setFullScreen(true);
      }
    } else if (ctrl && (key === "=" || key === "+")) {
      event.preventDefault();
      win.webContents.setZoomLevel(Math.min(win.webContents.getZoomLevel() + 0.5, 4));
    } else if (ctrl && key === "-") {
      event.preventDefault();
      win.webContents.setZoomLevel(Math.max(win.webContents.getZoomLevel() - 0.5, -3));
    } else if (ctrl && key === "0") {
      event.preventDefault();
      win.webContents.setZoomLevel(0);
    } else if (ctrl && input.shift && key.toLowerCase() === "s") {
      // Connection screen (change main computer, see the address in use).
      event.preventDefault();
      showLauncher("settings");
    } else if (ctrl && input.shift && key === "F12") {
      event.preventDefault();
      win.webContents.toggleDevTools();
    }
  });

  win.on("page-title-updated", (event, title) => {
    event.preventDefault();
    win.setTitle(title && !title.startsWith("http") ? title : PRODUCT);
  });

  showLauncher();
}

// ---------------------------------------------------------------- launcher API
ipcMain.handle("lumina:boot", (event) => (fromLauncher(event) ? { ...bootInfo(), platform: process.platform } : null));
ipcMain.handle("lumina:probe", (event, url) => (fromLauncher(event) ? probe(normalizeUrl(url) || "") : { ok: false }));
ipcMain.handle("lumina:scan", (event, port) => (fromLauncher(event) ? scan(event.sender, Number(port) || DEFAULT_PORT) : null));
ipcMain.handle("lumina:start-server", (event) => {
  if (fromLauncher(event)) askServerToStart();
});
ipcMain.handle("lumina:open", async (event, input, remember) => {
  if (!fromLauncher(event)) return { ok: false };
  const url = normalizeUrl(input);
  if (!url) return { ok: false, error: "address" };
  const result = await probe(url);
  if (!result.ok) return { ok: false, error: "unreachable", url };
  if (remember) writeSettings({ serverUrl: url });
  openServer(url);
  return { ok: true, url };
});
ipcMain.handle("lumina:forget", (event) => {
  if (fromLauncher(event)) writeSettings({ serverUrl: null });
});
ipcMain.handle("lumina:set-language", (event, language) => {
  if (fromLauncher(event) && (language === "en" || language === "ur")) writeSettings({ language });
});

// ---------------------------------------------------------------- start
app.whenReady().then(() => {
  Menu.setApplicationMenu(null);
  createWindow();
});

app.on("window-all-closed", () => app.quit());
