// Photographs every widget and alert of the overlay's themes, as the overlay page itself draws them, or holds two such sets
// of pictures against each other. Uses the Microsoft Edge that is on the PC, out of sight.
//
//   node tools/theme-sheet/shoot.mjs <folder> [--themes a,b] [--only goal,alert] [--root <other checkout>] [--at 0.05]
//   node tools/theme-sheet/shoot.mjs <folder> --layout [--themes a,b] [--root <other checkout>]
// The same, of eight widgets at once as on a usual stream, and how much of the picture each of them covers.
// A theme: its id, "neon+" with another accent and font, "own-neon" a copy of it as the streamer's own, "own" one from scratch.
//   node tools/theme-sheet/shoot.mjs <folder> --base [--themes a,b] [--only wipe,clap] [--root <other checkout>] [--at 0.05]
// The base animations (celebrations, reactions, text and transitions), each coming in, half way and going out.
//   node tools/theme-sheet/shoot.mjs --compare <before> <after> <where the differences go>
/* global window, Image, OffscreenCanvas, btoa */
import { createServer } from "node:http";
import { mkdir, readdir, readFile, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import process from "node:process";
import { Buffer } from "node:buffer";
import { fileURLToPath, URL } from "node:url";
import { chromium } from "@playwright/test";
import { build } from "vite";

const here = path.dirname(fileURLToPath(import.meta.url));
const args = process.argv.slice(2);
const option = (name) => {
  const at = args.indexOf(`--${name}`);
  return at < 0 ? null : args.splice(at, 2)[1];
};
const flag = (name) => {
  const at = args.indexOf(`--${name}`);
  return at >= 0 && args.splice(at, 1).length > 0;
};
const list = (text) => text?.split(",").filter(Boolean) ?? null;
const PAGES = 6;

async function browserOf() {
  return chromium.launch({ channel: "msedge", headless: true, args: ["--force-color-profile=srgb"] });
}

async function shoot(out) {
  const root = path.resolve(option("root") ?? path.join(here, "../.."));
  const only = list(option("only"));
  const at = option("at");
  const wantedThemes = list(option("themes"));
  const layout = flag("layout");
  const base = flag("base");
  const bundle = path.join(here, "../../node_modules/.cache/theme-sheet", String(process.pid));
  await build({
    configFile: false,
    root: here,
    logLevel: "error",
    publicDir: false,
    resolve: {
      conditions: ["@showsteward/source", "browser", "module", "import", "default"],
      alias: {
        "@showsteward/player": path.join(root, "packages/player/src/index.ts"),
        "@showsteward/protocol/widget-look-rules": path.join(root, "packages/protocol/src/widget-look-rules.ts"),
        "@showsteward/protocol/look-text": path.join(root, "packages/protocol/src/look-text.ts"),
        "@showsteward/protocol/theme-page": path.join(root, "packages/protocol/src/theme-page.ts"),
        "@showsteward/protocol": path.join(root, "packages/protocol/src/index.ts"),
      },
    },
    build: {
      outDir: bundle,
      emptyOutDir: true,
      minify: false,
      reportCompressedSize: false,
      lib: { entry: path.join(here, "page.ts"), formats: ["es"], fileName: () => "page.js" },
    },
  });
  const assets = path.join(root, "packages/core/built-in-assets");
  const files = {
    "/": [
      "text/html",
      '<!doctype html><meta charset="utf-8"><link rel="stylesheet" href="/player.css"><style>html,body{background:#2b3a44}</style><body><script type="module" src="/page.js"></script>',
    ],
    "/page.js": ["text/javascript", await readFile(path.join(bundle, "page.js"))],
    "/player.css": ["text/css", await readFile(path.join(root, "packages/player/page/player.css"))],
    "/assets/sheet.png": ["image/png", await readFile(path.join(here, "sheet.png"))],
  };
  const server = createServer((request, response) => {
    const { pathname } = new URL(request.url, "http://x");
    const give = (type, body) => response.writeHead(200, { "content-type": type }).end(body);
    if (pathname === "/music-art/sample-cover") return give(...files["/assets/sheet.png"]);
    if (files[pathname]) return give(...files[pathname]);
    if (/^\/assets\/[\w.-]+$/.test(pathname))
      return readFile(path.join(assets, pathname.slice(8))).then(
        (body) => give("font/ttf", body),
        () => response.writeHead(404).end(),
      );
    response.writeHead(404).end();
  });
  await new Promise((done) => server.listen(0, "127.0.0.1", done));
  const { port } = server.address();
  await rm(out, { recursive: true, force: true });
  const browser = await browserOf();
  try {
    const open = async () => {
      const page = await browser.newPage({ viewport: { width: 1920, height: 1080 } });
      page.on("pageerror", (error) => process.stderr.write(`page: ${error.message}\n`));
      // Twitch's emotes, from here: nothing is asked of anybody else.
      await page.route(/static-cdn\.jtvnw\.net|\/chat-pictures\/e\./, async (route) =>
        /gone/.test(route.request().url())
          ? route.fulfill({ status: 404 })
          : route.fulfill({ status: 200, contentType: "image/png", body: await readFile(path.join(here, "sheet.png")) }),
      );
      await page.clock.setFixedTime(Date.UTC(2026, 11, 27, 19));
      await page.goto(`http://127.0.0.1:${port}/`);
      await page.waitForFunction("window.sheet");
      return page;
    };
    const first = await open();
    const themes = wantedThemes ?? ["marquee", "clean", "neon", "cosy", "marquee+", "clean+", "neon+", "cosy+", "own", "own-marquee", "own-neon"];
    if (layout) {
      await mkdir(out, { recursive: true });
      for (const theme of wantedThemes ?? themes.slice(0, 4)) {
        const covers = await first.evaluate((theme) => window.sheet.layout(theme), theme);
        await first.screenshot({ path: path.join(out, `${theme}.png`), omitBackground: true });
        const all = Object.values(covers).reduce((a, b) => a + b, 0);
        process.stdout.write(
          `${theme}: ${all.toFixed(1)}%  ${Object.entries(covers)
            .map(([type, share]) => `${type} ${share.toFixed(2)}`)
            .join("  ")}\n`,
        );
      }
      return;
    }
    const jobs = [];
    if (base) {
      for (const theme of wantedThemes ?? ["marquee"]) {
        await mkdir(path.join(out, theme), { recursive: true });
        const all = await first.evaluate(() => window.sheet.base);
        const moments = at === null ? ["in", "mid", "out"] : [Number(at)];
        for (const id of all.filter((id) => !only || only.includes(id)))
          jobs.push(...moments.map((moment) => ({ theme, how: "base", id: `${id}--${moment}`, animation: id, moment, width: 1920, height: 1080 })));
      }
    }
    for (const theme of base ? [] : themes) {
      await mkdir(path.join(out, theme), { recursive: true });
      const [scenes, alerts] = await first.evaluate((set) => [window.sheet.scenes, window.sheet.alerts(set)], theme);
      const wanted = ({ id }) => !only || only.some((o) => id === o || id.startsWith(`${o}--`));
      jobs.push(...scenes.filter(wanted).map((s) => ({ theme, how: "widget", ...s })), ...alerts.filter(wanted).map((s) => ({ theme, how: "alert", ...s })));
    }
    const total = jobs.length;
    const sizes = {};
    const work = async (page) => {
      for (let job = jobs.shift(); job; job = jobs.shift()) {
        const { theme, how, id, width, height } = job;
        await page.setViewportSize({ width, height });
        const errors =
          how === "base"
            ? await page.evaluate(([theme, id, moment]) => window.sheet.animation(theme, id, moment), [theme, job.animation, job.moment])
            : await page.evaluate(
                ([how, theme, id, at]) =>
                  how === "alert" ? window.sheet.alert(theme, id, at === null ? undefined : Number(at)) : window.sheet.widget(theme, id),
                [how, theme, id, at],
              );
        if (errors.length > 0) process.stderr.write(`${theme} ${id}: ${errors.join("; ")}\n`);
        await page.screenshot({ path: path.join(out, theme, `${id}.png`) });
        if (how === "widget") sizes[`${theme}/${id}`] = await page.evaluate(() => window.sheet.size());
      }
    };
    await Promise.all([work(first), ...Array.from({ length: PAGES - 1 }, async () => work(await open()))]);
    // How wide and high each widget is drawn, glows aside.
    await writeFile(path.join(out, "sizes.json"), JSON.stringify(sizes, null, 1));
    process.stdout.write(`${total} pictures in ${out}\n`);
  } finally {
    await browser.close();
    server.close();
    await rm(bundle, { recursive: true, force: true });
  }
}

/** The share of dots that differ by more than a little, for each picture that is in both; the worst first. */
async function compare(before, after, out) {
  await mkdir(out, { recursive: true });
  const browser = await browserOf();
  try {
    const page = await browser.newPage();
    const rows = [];
    for (const theme of (await readdir(before)).filter((name) => !name.includes("."))) {
      const there = await readdir(path.join(after, theme)).catch(() => []);
      for (const file of await readdir(path.join(before, theme))) {
        if (!there.includes(file)) continue;
        const [a, b] = await Promise.all([before, after].map(async (dir) => (await readFile(path.join(dir, theme, file))).toString("base64")));
        if (a === b) {
          rows.push({ name: `${theme}/${file}`, share: 0 });
          continue;
        }
        const { share, picture } = await page.evaluate(
          async ([a, b]) => {
            const load = async (data) => {
              const image = new Image();
              image.src = `data:image/png;base64,${data}`;
              await image.decode();
              return image;
            };
            const [one, two] = await Promise.all([load(a), load(b)]);
            const canvas = new OffscreenCanvas(one.width, one.height);
            const pen = canvas.getContext("2d", { willReadFrequently: true });
            const read = (image) => {
              pen.clearRect(0, 0, one.width, one.height);
              pen.drawImage(image, 0, 0);
              return pen.getImageData(0, 0, one.width, one.height);
            };
            const [p, q] = [read(one), read(two)];
            let off = 0;
            for (let i = 0; i < p.data.length; i += 4) {
              const far = Math.max(...[0, 1, 2].map((c) => Math.abs(p.data[i + c] - q.data[i + c])));
              if (far > 24) off++;
              for (const c of [0, 1, 2]) q.data[i + c] = far > 24 ? [255, 0, 80][c] : p.data[i + c] / 3;
            }
            const all = new OffscreenCanvas(one.width * 3, one.height);
            const wide = all.getContext("2d");
            wide.drawImage(one, 0, 0);
            wide.drawImage(two, one.width, 0);
            wide.putImageData(q, one.width * 2, 0);
            const bytes = new Uint8Array(await (await all.convertToBlob({ type: "image/png" })).arrayBuffer());
            let text = "";
            for (let i = 0; i < bytes.length; i += 32768) text += String.fromCharCode(...bytes.subarray(i, i + 32768));
            return { share: off / (one.width * one.height), picture: btoa(text) };
          },
          [a, b],
        );
        rows.push({ name: `${theme}/${file}`, share });
        if (share > 0) await writeFile(path.join(out, `${theme}--${file}`), Buffer.from(picture, "base64"));
      }
    }
    rows.sort((a, b) => b.share - a.share);
    for (const { name, share } of rows) if (share > 0) process.stdout.write(`${(share * 100).toFixed(2).padStart(6)}%  ${name}\n`);
    process.stdout.write(`${rows.length} pictures held against each other, ${rows.filter((r) => r.share === 0).length} the same\n`);
  } finally {
    await browser.close();
  }
}

if (args[0] === "--compare") await compare(...args.slice(1, 4).map((p) => path.resolve(p)));
else await shoot(path.resolve(args.find((a, i) => !a.startsWith("--") && !args[i - 1]?.startsWith("--")) ?? "theme-sheet"));
