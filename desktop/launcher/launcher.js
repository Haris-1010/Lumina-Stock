// Launcher screen: shown while the app connects to the Lumina server, and on counter PCs to
// find the main computer. Talks to the main process through window.luminaDesktop (preload.js).
"use strict";

const TEXT = {
  en: {
    splashTitle: "Lumina Stock",
    splashConnecting: "Connecting to the main computer…",
    splashStarting: "Starting the Lumina server on this computer…",
    splashWaitingMain: "The Lumina server is still starting. This can take a minute after Windows starts.",
    splashLost: "The main computer is not answering. Trying again…",
    hintMain: "If this keeps showing: restart the computer, or see C:\\LuminaStock\\logs\\server-error.log (Linux: journalctl -u lumina-stock)",
    hintCounter: "Check that the main computer is on and connected to the same network (cable / Wi-Fi).",
    retryNow: "Try now",
    changeComputer: "Change main computer",
    setupEyebrow: "Counter PC setup",
    connectTitle: "Connect to the main computer",
    connectText: "Your shop's data lives on the main computer. This PC connects to it over the shop network.",
    fact1: "Found automatically on the same network",
    fact2: "Remembered: next time it opens straight away",
    fact3: "Licence and data stay on the main computer",
    scanIdle: "Search the shop network",
    scanning: "Searching the network…",
    scanDoneSome: (n) => `Found ${n} Lumina computer${n === 1 ? "" : "s"}`,
    scanDoneNone: "No Lumina computer found",
    scanSub: (nets) => (nets.length ? `Network ${nets.join(", ")}` : "This PC is not connected to a network"),
    scanAgain: "Search again",
    noneFound: "Make sure the main computer is on, Lumina Stock is installed there, and both PCs are on the same network. Or type its address below.",
    licensed: "Activated",
    notLicensed: "Not activated yet",
    open: "Open →",
    orManual: "or enter the address",
    addressLabel: "Main computer address",
    addressHelp: "Shown at the end of the installation on the main computer, e.g. 192.168.1.10 (port 3000 is added by itself).",
    connect: "Connect",
    errAddress: "That does not look like an address. Example: 192.168.1.10",
    errUnreachable: (u) => `No Lumina server answered at ${u}. Check the address and that the main computer is on.`,
    currentServer: "Connected to",
    backToApp: "Back to the app",
    keys: "F11 full screen · Ctrl + / − zoom · Ctrl+Shift+S this screen",
    version: (v) => `Desktop app v${v}`,
  },
  ur: {
    splashTitle: "لومینا اسٹاک",
    splashConnecting: "مین کمپیوٹر سے رابطہ ہو رہا ہے…",
    splashStarting: "اس کمپیوٹر پر لومینا سرور شروع ہو رہا ہے…",
    splashWaitingMain: "سرور ابھی شروع ہو رہا ہے۔ ونڈوز کھلنے کے بعد ایک منٹ لگ سکتا ہے۔",
    splashLost: "مین کمپیوٹر جواب نہیں دے رہا۔ دوبارہ کوشش ہو رہی ہے…",
    hintMain: "اگر یہی نظر آتا رہے تو کمپیوٹر ری اسٹارٹ کریں، یا C:\\LuminaStock\\logs\\server-error.log دیکھیں (لینکس: journalctl -u lumina-stock)۔",
    hintCounter: "دیکھیں کہ مین کمپیوٹر آن ہے اور اسی نیٹ ورک (کیبل / وائی فائی) پر ہے۔",
    retryNow: "ابھی کوشش کریں",
    changeComputer: "مین کمپیوٹر بدلیں",
    setupEyebrow: "کاؤنٹر پی سی سیٹ اپ",
    connectTitle: "مین کمپیوٹر سے جوڑیں",
    connectText: "دکان کا سارا ڈیٹا مین کمپیوٹر پر ہے۔ یہ پی سی دکان کے نیٹ ورک سے اس کے ساتھ جڑتا ہے۔",
    fact1: "اسی نیٹ ورک پر خود بخود مل جاتا ہے",
    fact2: "یاد رہتا ہے: اگلی بار سیدھا کھل جائے گا",
    fact3: "لائسنس اور ڈیٹا مین کمپیوٹر پر ہی رہتے ہیں",
    scanIdle: "دکان کا نیٹ ورک تلاش کریں",
    scanning: "نیٹ ورک تلاش ہو رہا ہے…",
    scanDoneSome: (n) => `${n} لومینا کمپیوٹر ملے`,
    scanDoneNone: "کوئی لومینا کمپیوٹر نہیں ملا",
    scanSub: (nets) => (nets.length ? `نیٹ ورک \u2066${nets.join(", ")}\u2069` : "یہ پی سی کسی نیٹ ورک سے نہیں جڑا"),
    scanAgain: "دوبارہ تلاش کریں",
    noneFound: "دیکھیں کہ مین کمپیوٹر آن ہے، اس پر لومینا اسٹاک انسٹال ہے اور دونوں پی سی ایک ہی نیٹ ورک پر ہیں۔ یا نیچے اس کا ایڈریس لکھیں۔",
    licensed: "ایکٹیویٹ ہے",
    notLicensed: "ابھی ایکٹیویٹ نہیں",
    open: "کھولیں ←",
    orManual: "یا ایڈریس لکھیں",
    addressLabel: "مین کمپیوٹر کا ایڈریس",
    addressHelp: "مین کمپیوٹر پر انسٹالیشن کے آخر میں دکھایا جاتا ہے، مثلاً 192.168.1.10 (پورٹ 3000 خود لگ جاتا ہے)۔",
    connect: "جوڑیں",
    errAddress: "یہ ایڈریس درست نہیں لگتا۔ مثال: 192.168.1.10",
    errUnreachable: (u) => `\u2066${u}\u2069 پر کوئی لومینا سرور نہیں ملا۔ ایڈریس چیک کریں اور دیکھیں کہ مین کمپیوٹر آن ہے۔`,
    currentServer: "جڑا ہوا ہے",
    backToApp: "ایپ پر واپس",
    keys: "F11 فل اسکرین · Ctrl + / − زوم · Ctrl+Shift+S یہ اسکرین",
    version: (v) => `ڈیسک ٹاپ ایپ v${v}`,
  },
};

const $ = (id) => document.getElementById(id);
const params = new URLSearchParams(location.search);
const reason = params.get("reason");
const api = window.luminaDesktop || demoApi(params.get("demo"));

let lang = "en";
let boot = null;
let scanning = false;
let retryTimer = null;
const t = (key, ...args) => {
  const v = TEXT[lang][key];
  return typeof v === "function" ? v(...args) : v;
};

function applyLanguage() {
  document.documentElement.lang = lang;
  document.documentElement.dir = lang === "ur" ? "rtl" : "ltr";
  document.querySelectorAll("[data-t]").forEach((el) => {
    const v = TEXT[lang][el.dataset.t];
    if (typeof v === "string") el.textContent = v;
  });
  $("lang").textContent = lang === "ur" ? "English" : "اردو";
  if (boot) $("version").textContent = t("version", boot.version);
}

function show(view) {
  for (const v of ["splash", "connect"]) $(`view-${v}`).hidden = v !== view;
}

// ---------------------------------------------------------------- splash / waiting
function splash(textKey, { hint = null, actions = false } = {}) {
  show("splash");
  $("splash-text").dataset.t = textKey;
  $("splash-text").textContent = t(textKey);
  $("splash-hint").hidden = !hint;
  if (hint) { $("splash-hint").dataset.t = hint; $("splash-hint").textContent = t(hint); }
  $("splash-actions").hidden = !actions;
  $("to-connect").hidden = boot.role === "main";
}

async function connectLoop(url) {
  clearTimeout(retryTimer);
  const lost = reason === "lost";
  splash(lost ? "splashLost" : boot.role === "main" ? "splashStarting" : "splashConnecting");
  let tries = 0;
  const attempt = async () => {
    tries += 1;
    const r = await api.probe(url);
    if (r.ok) {
      await api.open(url, boot.role === "counter");
      return;
    }
    if (boot.role === "main") {
      if (tries === 1) api.startServer();
      if (tries >= 3) splash("splashWaitingMain", { hint: tries >= 30 ? "hintMain" : null, actions: true });
    } else if (tries >= 2) {
      splash("splashLost", { hint: "hintCounter", actions: true });
    }
    retryTimer = setTimeout(attempt, boot.role === "main" ? 2000 : 4000);
  };
  attempt();
}

// ---------------------------------------------------------------- connect / scan
const pcIcon = '<svg viewBox="0 0 24 24" fill="none" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="2" y="3" width="20" height="14" rx="2"/><path d="M8 21h8M12 17v4"/></svg>';

function addServer(result) {
  const list = $("found");
  if ([...list.querySelectorAll("button")].some((b) => b.dataset.url === result.url)) return;
  const li = document.createElement("li");
  const btn = document.createElement("button");
  btn.type = "button";
  btn.className = "server";
  btn.dataset.url = result.url;
  const host = result.url.replace(/^https?:\/\//, "");
  btn.innerHTML = `<span class="pc">${pcIcon}</span><span class="meta"><span class="addr" dir="ltr"></span><br><span class="badge ${result.licensed ? "ok" : "warn"}"></span></span><span class="go"></span>`;
  btn.querySelector(".addr").textContent = host;
  btn.querySelector(".badge").textContent = result.licensed ? t("licensed") : t("notLicensed");
  btn.querySelector(".go").textContent = t("open");
  btn.addEventListener("click", () => openAddress(result.url));
  li.appendChild(btn);
  list.appendChild(li);
  $("found-empty").hidden = true;
}

async function runScan() {
  if (scanning) return;
  scanning = true;
  $("found").innerHTML = "";
  $("found-empty").hidden = true;
  $("radar").classList.add("on");
  $("scan").disabled = true;
  $("scan-title").textContent = t("scanning");
  $("scan-sub").textContent = "";
  $("scan-bar").hidden = false;
  $("scan-fill").style.width = "0%";
  const result = await api.scan();
  scanning = false;
  $("radar").classList.remove("on");
  $("scan").disabled = false;
  $("scan-bar").hidden = true;
  const n = result ? result.found.length : 0;
  $("scan-title").textContent = n ? t("scanDoneSome", n) : t("scanDoneNone");
  $("scan-sub").textContent = result ? t("scanSub", result.networks) : "";
  $("found-empty").hidden = n > 0;
  if (n === 1 && !reason) $("found").querySelector("button")?.focus();
}

async function openAddress(address) {
  $("manual-error").hidden = true;
  const r = await api.open(address, true);
  if (r.ok) return;
  $("manual-error").textContent = r.error === "address" ? t("errAddress") : t("errUnreachable", r.url || address);
  $("manual-error").hidden = false;
}

function connectView() {
  clearTimeout(retryTimer);
  show("connect");
  const current = boot.serverUrl;
  $("current").hidden = !(reason === "settings" && current);
  if (current) {
    $("current-url").textContent = current.replace(/^https?:\/\//, "");
    $("address").value = current.replace(/^https?:\/\//, "").replace(/:3000$/, "");
  }
  $("address").focus();
  runScan();
}

// ---------------------------------------------------------------- start
async function start() {
  boot = await api.boot();
  lang = boot.language === "ur" ? "ur" : "en";
  applyLanguage();

  api.onScanFound(addServer);
  api.onScanProgress(({ done, total }) => { $("scan-fill").style.width = `${Math.round((done / total) * 100)}%`; });

  $("lang").addEventListener("click", () => {
    lang = lang === "ur" ? "en" : "ur";
    api.setLanguage(lang);
    applyLanguage();
    $("found").querySelectorAll(".server").forEach((b) => {
      b.querySelector(".go").textContent = t("open");
      b.querySelector(".badge").textContent = b.querySelector(".badge").classList.contains("ok") ? t("licensed") : t("notLicensed");
    });
  });
  $("scan").addEventListener("click", runScan);
  $("retry").addEventListener("click", () => connectLoop(boot.serverUrl));
  $("to-connect").addEventListener("click", connectView);
  $("back").addEventListener("click", () => connectLoop(boot.serverUrl));
  $("manual").addEventListener("submit", (e) => {
    e.preventDefault();
    openAddress($("address").value);
  });
  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape" && reason === "settings" && boot.serverUrl) connectLoop(boot.serverUrl);
  });

  if (reason === "settings" && boot.role === "counter") connectView();
  else if (boot.serverUrl) connectLoop(boot.serverUrl);
  else connectView();
}

start();

// ---------------------------------------------------------------- browser preview (no Electron)
// Open launcher/index.html?demo=connect (or waiting) in a browser to look at the design.
function demoApi(demo) {
  const handlers = {};
  return {
    boot: async () => ({ role: demo === "waiting" ? "main" : "counter", serverUrl: demo === "waiting" ? "http://localhost:3000" : null, version: "1.0.0", language: new URLSearchParams(location.search).get("lang") || "en" }),
    probe: async () => ({ ok: false }),
    startServer: async () => {},
    setLanguage: async () => {},
    forget: async () => {},
    open: async (u) => ({ ok: false, error: "unreachable", url: u }),
    onScanFound: (fn) => (handlers.found = fn),
    onScanProgress: (fn) => (handlers.progress = fn),
    scan: () =>
      new Promise((resolve) => {
        let done = 0;
        const timer = setInterval(() => {
          done += 32;
          handlers.progress?.({ done, total: 254 });
          if (done === 96) handlers.found?.({ url: "http://192.168.1.10:3000", licensed: true });
          if (done >= 254) {
            clearInterval(timer);
            resolve({ found: [{}], total: 254, networks: ["192.168.1.x"] });
          }
        }, 120);
      }),
  };
}
