# Lumina Stock desktop app (Windows and Linux)

Electron window around the Lumina server. Nothing of the website is copied in here: the
offline kit runs the server (Next.js + PostgreSQL) on the shop's **main computer**, and this
app opens it like a normal Windows program (own icon, no address bar, no browser keys).

| PC | What it opens | How it knows |
| --- | --- | --- |
| Main computer | `http://localhost:<port>` | `desktop.json` (`{"port":3000}`) written by the kit installer: `C:\LuminaStock\` (Windows), `/opt/lumina-stock/` (Linux) |
| Counter PC | the main computer on the shop network | first start: searches the network (`/api/license` on port 3000 of every x.y.z.1–254 address) or takes the address typed in; remembered in `%APPDATA%\Lumina Stock\settings.json` (Linux: `~/.config/Lumina Stock/`) |

The **license** stays on the main computer. Until it is valid the server shows the activation
screen (`/license`) on every PC: Installation ID with Copy / WhatsApp, and the license as a
dropped `.json` file or pasted text (Ctrl+V anywhere on the page).

## Keys in the app

- `F11` full screen, `Ctrl +` / `Ctrl −` / `Ctrl 0` zoom
- `Ctrl+Shift+S` connection screen (change main computer)
- `Ctrl+Shift+F12` developer tools (support)
- There is no menu bar, so browser keys (`Ctrl+R`, `F5`…) do nothing and the app's own F-keys work.

## Build

`deploy\Make-Kit.cmd` builds it with the kit (step 5/6) and puts
`desktop\Lumina-Stock-Desktop-Setup-<version>.exe` into the kit; `Install.cmd` installs it on
the main PC silently. `-NoDesktop` leaves it out.

`deploy\Make-Kit-Linux.cmd` (or `node deploy/make-linux-kit.mjs`) builds the Linux version
into the Linux kit (step 5/7, `desktop/app` + `desktop/icon.png`; `--no-desktop` leaves it
out). `install.sh` installs it on the main PC; counter PCs run `sudo bash install-desktop.sh`.
It goes to `/opt/lumina-stock-desktop`, with a menu entry, a desktop icon, the command
`lumina-stock`, and Chromium's sandbox helper set to root + setuid (needed on Ubuntu 24.04).

By hand, on Windows with Node.js 20+:

```bat
cd desktop
npm ci
npm run dist:win
```

Output: `desktop\dist\Lumina-Stock-Desktop-Setup-<version>.exe`. `npm run dist:linux` makes
the Linux build in `desktop/dist/linux-unpacked` (works on Windows and Linux). Raise `version` in
`package.json` for every release you give out.

If electron-builder stops with *"Cannot create symbolic link"*, run the command prompt as
administrator once (or turn on Windows Developer Mode): its signing tools archive contains links.

Try it without building: `npm start` (set `LUMINA_SERVER_URL=http://localhost:3000` to act as
the main computer). Open `launcher/index.html?demo=connect` in a browser to see the launcher
design without Electron.

`build/icon.png` is made from `build/icon.svg` with `npm run icons` (needs Playwright).
