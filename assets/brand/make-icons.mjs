/* global process, Buffer, console */
// Renders showsteward-icon.svg to PNGs and a Windows .ico.
// Sizes of 64 pixels and under use the simplified showsteward-icon-tray.svg.
// Usage: node assets/brand/make-icons.mjs  (needs Chrome or Edge installed)
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const fullSvg = path.join(here, "showsteward-icon.svg");
const traySvg = path.join(here, "showsteward-icon-tray.svg");
const TRAY_MAX = 64;
const outDir = path.join(here, "png");
const sizes = [16, 24, 32, 48, 64, 128, 256, 512, 1024];
const icoSizes = [16, 24, 32, 48, 64, 256];

const browser = [
  process.env.CHROME_PATH,
  "C:/Program Files/Google/Chrome/Application/chrome.exe",
  "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe",
  "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
  "/usr/bin/google-chrome",
  "/usr/bin/chromium",
].find((p) => p && fs.existsSync(p));
if (!browser) throw new Error("No Chrome or Edge found. Set CHROME_PATH.");

fs.mkdirSync(outDir, { recursive: true });
const page = path.join(outDir, "_render.html");
for (const size of sizes) {
  const svg = size <= TRAY_MAX ? traySvg : fullSvg;
  fs.writeFileSync(
    page,
    `<!doctype html><style>html,body{margin:0;background:transparent}img{display:block}</style><img src="${pathToFileURL(svg).href}" width="${size}" height="${size}">`,
  );
  const png = path.join(outDir, `icon-${size}.png`);
  execFileSync(
    browser,
    [
      "--headless=new",
      "--disable-gpu",
      "--hide-scrollbars",
      "--default-background-color=00000000",
      `--window-size=${size},${size}`,
      `--screenshot=${png}`,
      pathToFileURL(page).href,
    ],
    { stdio: "ignore" },
  );
}
fs.rmSync(page);

// .ico with PNG-compressed entries (supported since Windows Vista).
const images = icoSizes.map((s) => fs.readFileSync(path.join(outDir, `icon-${s}.png`)));
const header = Buffer.alloc(6);
header.writeUInt16LE(1, 2);
header.writeUInt16LE(images.length, 4);
let offset = 6 + 16 * images.length;
const entries = images.map((img, i) => {
  const e = Buffer.alloc(16);
  e.writeUInt8(icoSizes[i] === 256 ? 0 : icoSizes[i], 0);
  e.writeUInt8(icoSizes[i] === 256 ? 0 : icoSizes[i], 1);
  e.writeUInt16LE(1, 4);
  e.writeUInt16LE(32, 6);
  e.writeUInt32LE(img.length, 8);
  e.writeUInt32LE(offset, 12);
  offset += img.length;
  return e;
});
fs.writeFileSync(path.join(here, "showsteward-icon.ico"), Buffer.concat([header, ...entries, ...images]));
console.log(`Wrote ${sizes.length} PNGs and showsteward-icon.ico`);
