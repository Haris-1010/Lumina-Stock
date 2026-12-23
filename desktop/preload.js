// Bridge between the launcher screen (launcher/index.html) and the app. The main process only
// answers these calls from the launcher's own file:// page, never from a website.
"use strict";

const { contextBridge, ipcRenderer } = require("electron");

contextBridge.exposeInMainWorld("luminaDesktop", {
  isDesktop: true,
  boot: () => ipcRenderer.invoke("lumina:boot"),
  probe: (url) => ipcRenderer.invoke("lumina:probe", url),
  scan: (port) => ipcRenderer.invoke("lumina:scan", port),
  open: (url, remember = true) => ipcRenderer.invoke("lumina:open", url, remember),
  forget: () => ipcRenderer.invoke("lumina:forget"),
  startServer: () => ipcRenderer.invoke("lumina:start-server"),
  setLanguage: (language) => ipcRenderer.invoke("lumina:set-language", language),
  onScanFound: (fn) => ipcRenderer.on("lumina:scan-found", (_e, result) => fn(result)),
  onScanProgress: (fn) => ipcRenderer.on("lumina:scan-progress", (_e, progress) => fn(progress)),
});
