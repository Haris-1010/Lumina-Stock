// Renders build/icon.svg to build/icon.png (512 px). electron-builder makes the Windows .ico
// from it. Needs Playwright (npx playwright install chromium) only when the icon changes.
import { chromium } from "playwright";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import path from "node:path";

const dir = path.dirname(fileURLToPath(import.meta.url));
const svg = readFileSync(path.join(dir, "icon.svg"), "utf8");
const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 512, height: 512 } });
await page.setContent(`<html><body style="margin:0;background:transparent">${svg.replace("<svg ", '<svg width="512" height="512" ')}</body></html>`);
await page.screenshot({ path: path.join(dir, "icon.png"), omitBackground: true });
await browser.close();
console.log("build/icon.png written");
