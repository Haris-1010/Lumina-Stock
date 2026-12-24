#!/usr/bin/env node
// Lumina Stock - make a new offline installation kit for LINUX PCs.
//
// Runs on the development PC, Windows (double-click deploy\Make-Kit-Linux.cmd) or Linux
// (node deploy/make-linux-kit.mjs). Needs Node.js 20+, npm and internet (packages only).
//
//   node deploy/make-linux-kit.mjs [--out <folder>] [--no-tar] [--no-desktop] [--clean-npm] [--port 3000]
//
// Each run makes a NEW folder <out>/LuminaKit-Linux_<date>_<time> and <that>.tar.gz:
//   install.sh, install-desktop.sh, reset-admin-password.sh, README.txt, version.txt
//   files/        lumina-services.sh, lumina-backup.sh, lumina-restore.sh, lumina-desktop.sh
//   desktop/      app/ (Lumina Stock desktop app for Linux, Electron) and icon.png
//   app/          the built website (Next.js standalone server, Prisma engines for Linux)
//   tools/        database schema tool (Prisma CLI + Linux engines) and store/owner setup
//   installers/   node-<version>-linux-x64.tar.gz, embedded-postgres-linux-x64-<version>.tgz
// Installers are downloaded once into deploy/installers/linux (git-ignored) and reused.
// Default <out>: D:\ on Windows (if there is a D: drive), else the home folder.

import { spawnSync } from "node:child_process";
import { cpSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

// PostgreSQL 17 for Linux x64 as a portable folder (bin, lib, share), from npm.
const PG_PACKAGE = "@embedded-postgres/linux-x64@17.12.0-beta.19";
// Prisma engines for the usual Linux PCs: Debian/Ubuntu/Mint with OpenSSL 1.1 (Ubuntu 20.04,
// Debian 11) or 3 (Ubuntu 22.04+, Debian 12+), and Fedora / RHEL 9 family.
const LINUX_TARGETS = ["debian-openssl-1.1.x", "debian-openssl-3.0.x", "rhel-openssl-3.0.x"];

const isWin = process.platform === "win32";
const deploy = path.dirname(fileURLToPath(import.meta.url));
const repo = path.dirname(deploy);
const kitSrc = path.join(deploy, "kit-linux");
const cache = path.join(deploy, "installers", "linux");

function option(name, fallback) {
  const i = process.argv.indexOf(`--${name}`);
  return i > -1 && i + 1 < process.argv.length ? process.argv[i + 1] : fallback;
}
const flag = (name) => process.argv.includes(`--${name}`);
const outRoot = path.resolve(option("out", isWin && existsSync("D:\\") ? "D:\\" : homedir()));
const port = option("port", "3000");
const step = (t) => console.log(`\n\x1b[36m== ${t}\x1b[0m`);

function run(cmd, args, { cwd = repo, env = {} } = {}) {
  // npm / npx are .cmd files on Windows: they need a shell there, which splits arguments at
  // spaces (e.g. "D:\Development\New folder\..."), so those are quoted.
  const shellArgs = isWin ? args.map((a) => (/[\s&()^]/.test(a) ? `"${a}"` : a)) : args;
  const r = spawnSync(cmd, shellArgs, { cwd, stdio: "inherit", shell: isWin, env: { ...process.env, ...env } });
  if (r.status !== 0) throw new Error(`'${cmd} ${args.join(" ")}' failed (exit code ${r.status ?? r.error?.message})`);
}
function copyDir(from, to) {
  cpSync(from, to, { recursive: true, verbatimSymlinks: true });
}
// Shell scripts must keep Linux line endings, even from a Windows checkout.
function copyText(from, to) {
  writeFileSync(to, readFileSync(from, "utf8").replace(/\r\n/g, "\n"));
}
function removeMatching(dir, re) {
  if (!existsSync(dir)) return;
  for (const f of readdirSync(dir)) if (re.test(f)) rmSync(path.join(dir, f), { force: true, recursive: true });
}
function stamp() {
  const d = new Date();
  const p = (n) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}_${p(d.getHours())}${p(d.getMinutes())}`;
}
// binaryTargets = ["native", ...Linux] in a copy of the schema.
function linuxSchema() {
  const text = readFileSync(path.join(repo, "prisma", "schema.prisma"), "utf8");
  const targets = ["native", ...LINUX_TARGETS].map((t) => `"${t}"`).join(", ");
  const re = /^(\s*binaryTargets\s*=\s*)\[[^\]]*\]/m;
  if (re.test(text)) return text.replace(re, `$1[${targets}]`);
  return text.replace(/(generator\s+client\s*\{)/, `$1\n  binaryTargets = [${targets}]`);
}
async function download(url, file) {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`${url}: HTTP ${res.status}`);
  writeFileSync(file, Buffer.from(await res.arrayBuffer()));
}

const output = path.join(outRoot, `LuminaKit-Linux_${stamp()}`);
const nodeVersion = process.version;
console.log("\x1b[36mLumina Stock - make a new offline installation kit for LINUX\x1b[0m");
console.log(`  Kit folder : ${output}`);
console.log(`  Node.js    : ${nodeVersion} (the kit gets node-${nodeVersion}-linux-x64)`);
const started = Date.now();

// ---------------------------------------------------------------- 1. packages
step("1/7 Packages");
const installedLock = path.join(repo, "node_modules", ".package-lock.json");
const lock = path.join(repo, "package-lock.json");
if (flag("clean-npm") || !existsSync(installedLock) || statSync(lock).mtimeMs > statSync(installedLock).mtimeMs) {
  run("npm", ["ci", "--no-audit", "--no-fund"]);
} else {
  console.log("   node_modules is up to date (use --clean-npm to reinstall).");
}

// ---------------------------------------------------------------- 2. build
step("2/7 Building the website (a few minutes)");
const kitSchema = path.join(repo, "prisma", "schema.linux-kit.prisma");
const standalone = path.join(repo, ".next", "standalone");
rmSync(standalone, { recursive: true, force: true });
// Route types left by "npm run dev" (.next/dev) or an older build (.next/types) still list
// pages removed since, and the build's type check fails on them. The build makes them again.
for (const stale of ["dev", "types"]) rmSync(path.join(repo, ".next", stale), { recursive: true, force: true });
writeFileSync(kitSchema, linuxSchema());
try {
  // Prisma client with the Linux engines, then the build (not "npm run build": it would
  // generate the client again with the normal targets).
  run("npx", ["prisma", "generate", "--schema", "prisma/schema.linux-kit.prisma"]);
  run("npx", ["next", "build"], {
    env: {
      LUMINA_STANDALONE: "1",
      NEXT_PUBLIC_APP_URL: `http://localhost:${port}`,
      NEXT_PUBLIC_APP_DOMAIN: "localhost",
      NEXT_TELEMETRY_DISABLED: "1",
    },
  });
} finally {
  rmSync(kitSchema, { force: true });
  // Back to the normal Prisma client for development.
  try { run("npx", ["prisma", "generate"]); } catch (e) { console.warn(`   (prisma generate for development failed: ${e.message})`); }
}
if (!existsSync(path.join(standalone, "server.js"))) throw new Error("The build did not produce .next/standalone/server.js.");

// ---------------------------------------------------------------- 3. assemble
step(`3/7 Writing the kit to ${output}`);
mkdirSync(output, { recursive: true });
const app = path.join(output, "app");
copyDir(standalone, app);
copyDir(path.join(repo, ".next", "static"), path.join(app, ".next", "static"));
if (existsSync(path.join(repo, "public"))) copyDir(path.join(repo, "public"), path.join(app, "public"));
// Next.js copies this PC's .env files into the standalone folder: they hold the cloud database
// password and must never go to a customer. The Linux PC gets its own settings.
removeMatching(app, /^\.env/);
const appEngines = path.join(app, "node_modules", ".prisma", "client");
removeMatching(appEngines, /^(query_engine-windows|libquery_engine-darwin)/);
for (const t of LINUX_TARGETS) {
  if (!existsSync(path.join(appEngines, `libquery_engine-${t}.so.node`))) {
    throw new Error(`The Prisma engine for ${t} is missing from the build (${appEngines}).`);
  }
}
for (const f of ["install.sh", "reset-admin-password.sh", "README.txt"]) copyText(path.join(kitSrc, f), path.join(output, f));
mkdirSync(path.join(output, "files"));
for (const f of readdirSync(path.join(kitSrc, "files"))) copyText(path.join(kitSrc, "files", f), path.join(output, "files", f));
const git = (args) => spawnSync("git", ["-C", repo, ...args], { encoding: "utf8" });
const commit = (git(["rev-parse", "--short", "HEAD"]).stdout || "").trim();
const dirty = (git(["status", "--porcelain"]).stdout || "").trim() ? " +local changes" : "";
writeFileSync(path.join(output, "version.txt"), `built ${new Date().toISOString().slice(0, 16).replace("T", " ")} from ${commit}${dirty}`.trim() + "\n");

// ---------------------------------------------------------------- 4. tools
step("4/7 Database tools");
const tools = path.join(output, "tools");
mkdirSync(path.join(tools, "prisma"), { recursive: true });
copyText(path.join(deploy, "kit", "tools", "lumina-setup.mjs"), path.join(tools, "lumina-setup.mjs"));
writeFileSync(path.join(tools, "prisma", "schema.prisma"), linuxSchema());
const lockJson = JSON.parse(readFileSync(lock, "utf8"));
const toolsPkg = JSON.parse(readFileSync(path.join(deploy, "kit", "tools", "package.json"), "utf8"));
for (const name of Object.keys(toolsPkg.dependencies)) {
  const v = lockJson.packages?.[`node_modules/${name}`]?.version;
  if (!v) throw new Error(`${name} was not found in package-lock.json.`);
  toolsPkg.dependencies[name] = v;
}
writeFileSync(path.join(tools, "package.json"), JSON.stringify(toolsPkg, null, 2) + "\n");
// PRISMA_CLI_BINARY_TARGETS: the schema engine for Linux is downloaded too (not only this PC's).
const engineEnv = { PRISMA_CLI_BINARY_TARGETS: LINUX_TARGETS.join(","), CHECKPOINT_DISABLE: "1" };
run("npm", ["install", "--no-audit", "--no-fund", "--omit=dev"], { cwd: tools, env: engineEnv });
run("npx", ["prisma", "generate", "--schema", "prisma/schema.prisma"], { cwd: tools, env: engineEnv });
const cliEngines = path.join(tools, "node_modules", "@prisma", "engines");
for (const t of LINUX_TARGETS) {
  if (!existsSync(path.join(cliEngines, `schema-engine-${t}`))) throw new Error(`The Prisma schema engine for ${t} is missing (${cliEngines}).`);
}
removeMatching(path.join(tools, "node_modules", ".prisma", "client"), /^(query_engine-windows|libquery_engine-darwin)/);
// "db push" only needs the schema engine; the CLI's own query engines (~110 MB) are left out.
// lumina-setup.mjs uses the client's engines in node_modules/.prisma/client.
for (const d of [cliEngines, path.join(tools, "node_modules", "prisma")]) {
  removeMatching(d, /^(schema-engine-(windows|darwin)|query_engine-windows|libquery_engine-)/);
}

// ---------------------------------------------------------------- 5. desktop app
// Lumina Stock as a Linux program (Electron, ../desktop). install.sh puts it on the main PC;
// counter PCs run install-desktop.sh. --no-desktop leaves it out (browser only).
if (!flag("no-desktop")) {
  step("5/7 Desktop app (Linux)");
  const desktopSrc = path.join(repo, "desktop");
  const desktopInstalled = path.join(desktopSrc, "node_modules", ".package-lock.json");
  const desktopLock = path.join(desktopSrc, "package-lock.json");
  if (flag("clean-npm") || !existsSync(desktopInstalled) || statSync(desktopLock).mtimeMs > statSync(desktopInstalled).mtimeMs) {
    run("npm", ["ci", "--no-audit", "--no-fund"], { cwd: desktopSrc });
  }
  const desktopDist = path.join(desktopSrc, "dist");
  rmSync(desktopDist, { recursive: true, force: true });
  run("npm", ["run", "dist:linux"], { cwd: desktopSrc });
  const unpacked = path.join(desktopDist, "linux-unpacked");
  if (!existsSync(path.join(unpacked, "lumina-stock-desktop"))) {
    throw new Error(`The desktop app build did not produce ${path.join(unpacked, "lumina-stock-desktop")}.`);
  }
  mkdirSync(path.join(output, "desktop"), { recursive: true });
  copyDir(unpacked, path.join(output, "desktop", "app"));
  cpSync(path.join(desktopSrc, "build", "icon.png"), path.join(output, "desktop", "icon.png"));
  copyText(path.join(kitSrc, "install-desktop.sh"), path.join(output, "install-desktop.sh"));
  rmSync(desktopDist, { recursive: true, force: true });
} else {
  step("5/7 Desktop app (skipped: --no-desktop)");
}

// ---------------------------------------------------------------- 6. installers
step("6/7 Offline installers (Node.js and PostgreSQL for Linux)");
mkdirSync(cache, { recursive: true });
const nodeTar = `node-${nodeVersion}-linux-x64.tar.gz`;
if (!existsSync(path.join(cache, nodeTar))) {
  console.log(`   Downloading ${nodeTar} (once; kept in deploy/installers/linux)...`);
  await download(`https://nodejs.org/dist/${nodeVersion}/${nodeTar}`, path.join(cache, `${nodeTar}.part`));
  cpSync(path.join(cache, `${nodeTar}.part`), path.join(cache, nodeTar));
  rmSync(path.join(cache, `${nodeTar}.part`));
}
const pgFile = `embedded-postgres-linux-x64-${PG_PACKAGE.split("@").pop()}.tgz`;
if (!existsSync(path.join(cache, pgFile))) {
  console.log(`   Downloading ${PG_PACKAGE} (once)...`);
  run("npm", ["pack", PG_PACKAGE, "--pack-destination", cache, "--silent"]);
}
mkdirSync(path.join(output, "installers"));
for (const f of [nodeTar, pgFile]) cpSync(path.join(cache, f), path.join(output, "installers", f));

// ---------------------------------------------------------------- 7. tar.gz
if (!flag("no-tar")) {
  step("7/7 Making the .tar.gz");
  // Windows' own tar.exe (bsdtar), not one from Git, which reads "D:" as a network host.
  const tar = isWin ? path.join(process.env.SystemRoot || "C:\\Windows", "System32", "tar.exe") : "tar";
  const name = path.basename(output);
  const r = spawnSync(tar, ["-czf", `${name}.tar.gz`, name], { cwd: outRoot, stdio: "inherit" });
  if (r.status !== 0) throw new Error(`tar failed (exit code ${r.status ?? r.error?.message})`);
  console.log(`   ${output}.tar.gz (${(statSync(`${output}.tar.gz`).size / 1048576).toFixed(1)} MB)`);
}

console.log(`\n\x1b[32mDone in ${((Date.now() - started) / 60000).toFixed(1)} min. New Linux kit: ${output}\x1b[0m`);
console.log("On the Linux PC: unpack the .tar.gz, open a terminal in the folder, run:  sudo bash install.sh");
if (isWin) spawnSync("explorer.exe", [output]);
