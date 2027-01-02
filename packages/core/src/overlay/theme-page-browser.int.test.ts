/**
 * An exported theme page (decision 73, S-O50) opened from a folder in a real browser, unseen: it draws
 * the values in its block, runs nothing a theme brings with it, asks nothing of the network, says a
 * mistake in the words Import uses, keeps still for less motion, and its own "Save a copy" can be
 * imported again.
 */
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { crc32, deflateSync } from "node:zlib";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { chromium, type Browser, type Page } from "@playwright/test";
import {
  builtInThemeParts,
  THEME_FILE_FORMAT,
  THEME_FILE_VERSION,
  THEME_PAGE_LIMITS,
  themeFileSettingsSchema,
  writeLookText,
  type OwnThemeParts,
} from "@showsteward/protocol";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import type { CarriedLook } from "../look-files/index.js";
import { plainJobs, until } from "../ports/testing.js";
import { readThemePage, themePageHtml } from "./theme-page.js";

const here = path.dirname(fileURLToPath(import.meta.url));
const BUILDER = path.resolve(here, "..", "..", "..", "player", "scripts", "theme-page.mjs");
const NUNITO = path.resolve(here, "..", "..", "built-in-assets", "nunito-italic.ttf");
/** One pink dot, a whole PNG. */
const DOT = (() => {
  const chunk = (type: string, data: Buffer): Buffer => {
    const named = Buffer.concat([Buffer.from(type, "latin1"), data]);
    const [size, sum] = [Buffer.alloc(4), Buffer.alloc(4)];
    size.writeUInt32BE(data.length);
    sum.writeUInt32BE(crc32(named));
    return Buffer.concat([size, named, sum]);
  };
  const header = Buffer.from([0, 0, 0, 1, 0, 0, 0, 1, 8, 2, 0, 0, 0]);
  const dot = deflateSync(Buffer.from([0, 0xff, 0x5f, 0xa8]));
  return Buffer.concat([Buffer.from("89504e470d0a1a0a", "hex"), chunk("IHDR", header), chunk("IDAT", dot), chunk("IEND", Buffer.alloc(0))]);
})();
/** Would leave a mark, whichever way it got to run. */
const HOSTILE = `</script><img src=x onerror="ran=1"><script>ran=1</script>`;

/** The most work a page may be to open, in plain jobs (ports/testing.ts). */
const QUICK = 80;

let template = "";
let browser: Browser;
let font: Buffer;
let dir: string;
let page: Page;
/** Anything that went wrong on the page by itself, and anything it asked for beyond its own file. */
let broken: string[] = [];
let asked: string[] = [];

beforeAll(async () => {
  const { buildThemePageHtml } = (await import(pathToFileURL(BUILDER).href)) as { buildThemePageHtml: () => Promise<string> };
  [template, font] = await Promise.all([buildThemePageHtml(), readFile(NUNITO)]);
  // Windows always has Edge; Chrome is what the test plan uses.
  browser = await chromium.launch({ channel: "chrome" }).catch(() => chromium.launch({ channel: "msedge" }));
}, 120_000);
afterAll(() => browser?.close());

beforeEach(async () => {
  dir = await mkdtemp(path.join(os.tmpdir(), "showsteward-page-"));
  await open({});
});
afterEach(async () => {
  await page.close();
  await rm(dir, { recursive: true, force: true });
});

/** `clock`: the page's clock, its timers and what it draws by itself go on only as the test says (`passes`). */
async function open({ clock, ...options }: { reducedMotion?: "reduce"; clock?: boolean }): Promise<void> {
  await page?.close();
  page = await browser.newPage({ viewport: { width: 1280, height: 800 }, ...options });
  if (clock) {
    await page.clock.install({ time: 0 });
    await page.clock.pauseAt(1_000);
  }
  page.setDefaultTimeout(8_000);
  broken = [];
  asked = [];
  page.on("pageerror", (err) => broken.push(err.message));
  // The test's clock would go into every frame too, and a look's lets nothing run in it.
  const ofClock = (text: string) => clock === true && text.startsWith("Blocked script execution in 'about:srcdoc'");
  page.on("console", (m) => m.type() === "error" && !ofClock(m.text()) && broken.push(m.text()));
  page.on("dialog", (d) => void d.dismiss().then(() => broken.push("a dialog")));
  page.on("request", (r) => asked.push(r.url()));
}

const PARTS = builtInThemeParts("neon", { accent: "#6fa88a", font: "rounded" });
const htmlOf = (
  name: string,
  options: { parts?: OwnThemeParts; files?: boolean; file?: string; looks?: readonly CarriedLook[] } = {},
  built = template,
): string =>
  themePageHtml(built, {
    looks: options.looks ?? [],
    settings: themeFileSettingsSchema.parse({
      format: THEME_FILE_FORMAT,
      version: THEME_FILE_VERSION,
      name,
      madeFrom: "Neon",
      look: "neon",
      alertSet: "neon",
      parts: options.parts ?? PARTS,
      picture: options.files ? { name: options.file ?? "stars.png", format: "png" } : null,
      font: options.files ? { name: options.file ?? "BlockyCraft.ttf", family: options.file ?? "BlockyCraft", format: "ttf" } : null,
    }),
    picture: options.files ? DOT : null,
    font: options.files ? font : null,
  });

async function show(html: string, name = "theme.showsteward.html"): Promise<string> {
  const file = path.join(dir, name);
  await writeFile(file, html);
  await page.goto(pathToFileURL(file).href);
  await page.locator("html[data-ready]").waitFor();
  return file;
}
const text = (selector: string) => page.locator(selector).first().innerText();
/** What the theme's own widget in this place is drawn with. */
const drawnWith = (place: string, name: string): Promise<string> =>
  page.evaluate<string>(
    `getComputedStyle(document.querySelector(${JSON.stringify(`${place} .ss-drawn`)}).shadowRoot.querySelector("html")).getPropertyValue(${JSON.stringify(name)})`,
  );

describe("an exported theme page", () => {
  it("draws the theme in its block and asks nothing of the network", async () => {
    const parts: OwnThemeParts = {
      ...PARTS,
      alerts: { ...PARTS.alerts, fill: "picture", font: "own", text: "#102030", borderWidth: 7 },
      chat: { ...PARTS.chat, font: "kanit" },
    };
    const file = await show(htmlOf("Midnight Arcade", { parts, files: true }));
    expect(await page.title()).toBe("Midnight Arcade: a ShowSteward theme");
    await page.getByRole("button", { name: "Follower" }).click();
    await until(async () => expect(await page.locator("#ov-alert body").textContent()).toContain("mossy_owl"));
    expect(await drawnWith("#ov-alert", "--ss-card-text")).toBe("#102030");
    expect(await drawnWith("#ov-alert", "--ss-border-width")).toBe("7px");
    expect(await drawnWith("#ov-alert", "--ss-card")).toContain('url("blob:');
    expect(await text(".s1 p")).toContain("BlockyCraft");
    expect(await text("#from")).toBe("Made from Neon");
    expect(await text(".s2 p")).toContain("Kanit");
    // The theme's own font and the ones of ShowSteward's it uses, and no others, all from inside the file.
    expect(await page.evaluate(`[...new Set([...document.fonts].filter((f) => f.status === "loaded").map((f) => f.family))].sort().join()`)).toBe(
      "ss-builtin-bungee,ss-builtin-kanit,ss-builtin-nunito,ss-font-own",
    );
    // Change a line in the file, and the page is drawn from what it says now: there is no second copy of the values.
    await writeFile(file, (await readFile(file, "utf8")).replace("text: #102030", "text: #a0b0c0"));
    await page.reload();
    await page.locator("html[data-ready]").waitFor();
    await page.getByRole("button", { name: "Follower" }).click();
    expect(await drawnWith("#ov-alert", "--ss-card-text")).toBe("#a0b0c0");
    // Everything on the page still works.
    for (const name of ["Raid", "Jump!", "Change the game's scene", "Pause", "Put them all back"]) await page.getByRole("button", { name }).click();
    expect(asked.filter((url) => !url.startsWith("blob:"))).toEqual([pathToFileURL(file).href, pathToFileURL(file).href]);
    expect(broken).toEqual([]);
  });

  it("runs nothing a theme brings with it, in the file or typed in the box", async () => {
    const name = `</script><script>ran=1</script>`;
    await show(htmlOf(name, { files: true, file: HOSTILE }));
    expect(await page.locator("#name").textContent()).toBe(name);
    const box = page.getByLabel("Or try it here first");
    await box.fill(
      (await box.inputValue()).replace(/^name: .*$/m, "name: <img src=x onerror=ran=1>").replace(/^made from: .*$/m, `made from: ${"<b onclick=ran=1>"}`),
    );
    expect(await text("#ed-said")).toBe("It works. Save a copy to keep it.");
    await page.getByLabel("Your name in lights").fill("<img src=x onerror=ran=1>");
    await page.getByLabel("Your name in lights").blur();
    expect(await page.locator("img[onerror], img[src=x], #from b").count()).toBe(0);
    // Somebody's own script put in the file by hand has no hash in the page's policy: the browser refuses it.
    expect(broken).toEqual([]);
    await show(htmlOf("Midnight Arcade").replace("</body>", `<script>ran=1</script><img src="https://example.com/x.png" onerror="ran=1"></body>`));
    expect(await page.evaluate("typeof ran")).toBe("undefined");
    expect(broken.length).toBeGreaterThan(0);
    expect(broken.every((words) => words.includes("Content Security Policy"))).toBe(true);
  });

  it("says a mistake with the line and words Import uses", async () => {
    const good = htmlOf("Midnight Arcade", { files: true });
    // Saved by an editor with Windows' line ends, the lines keep their numbers.
    for (const html of [good.replace(/^corners: \d+/m, "corners: 460"), good.replace(/^corners: \d+/m, "corners: 460").replaceAll("\n", "\r\n")]) {
      const read = await readThemePage(await show(html));
      if (read.ok) throw new Error("it was not refused");
      expect(await text("#oops b")).toBe(read.refusal.title);
      const words = read.refusal.text.replace(" Nothing was added.", "");
      expect(await text("#oops li")).toBe(`Line ${read.refusal.line}: ${words.charAt(0).toLowerCase()}${words.slice(1)}`);
      expect((await page.locator(".ed pre .e").innerText()).trim()).toBe(String(read.refusal.line));
      expect(await page.getByRole("button", { name: "Save a copy" }).isDisabled()).toBe(true);
    }
    for (const html of [
      good.replace("version: 1", "version: 2"),
      good.replace("</body>", `<script type="text/showsteward-song"></script></body>`),
      good.replace("</body>", `<script type="text/showsteward-theme" id="second"></script></body>`),
      good.replace(/(id="showsteward-picture">)[^<]*/, "$1AAAA"),
      good.replace(/(id="showsteward-font">)[^<]*/, "$1AAAA"),
    ]) {
      const read = await readThemePage(await show(html));
      if (read.ok) throw new Error("it was not refused");
      expect(await text("#oops b")).toBe(read.refusal.title);
      expect(read.reason).toContain((await text("#oops")).split("\n").at(-1));
    }
  });

  /** What the browser has spent of the processor's time so far, over all its processes, in ms. */
  const spent = async (): Promise<number> => {
    const cdp = await browser.newBrowserCDPSession();
    const { processInfo } = await cdp.send("SystemInfo.getProcessInfo");
    await cdp.detach();
    return processInfo.reduce((all, one) => all + one.cpuTime * 1_000, 0);
  };

  it("opens in good time with a picture and font at their largest", async () => {
    const pad = (file: Buffer, bytes: number) => Buffer.concat([file, Buffer.alloc(bytes - file.length, 7)]);
    const html = themePageHtml(template, {
      settings: themeFileSettingsSchema.parse({
        format: THEME_FILE_FORMAT,
        version: THEME_FILE_VERSION,
        name: "Heavy",
        madeFrom: null,
        look: "neon",
        alertSet: "neon",
        parts: PARTS,
        picture: { name: "stars.png", format: "png" },
        font: { name: "BlockyCraft.ttf", family: "BlockyCraft", format: "ttf" },
      }),
      picture: pad(DOT, THEME_PAGE_LIMITS.pictureBytes),
      font: pad(font, THEME_PAGE_LIMITS.fontBytes),
    });
    expect(html.length).toBeLessThan(THEME_PAGE_LIMITS.fileBytes);
    const before = await spent();
    const file = await show(html);
    expect(plainJobs((await spent()) - before)).toBeLessThan(QUICK);
    expect(await readThemePage(file)).toMatchObject({ ok: true });
  });
});

const METER: CarriedLook = {
  name: "Redstone meter",
  type: "goal",
  html: '<img class="top" src="lava.png"><p class="n">{name}: {amount} of {target}</p>\n<p class="done" style="color: red">Full</p>',
  css: '@font-face { font-family: "Own"; src: url("Own.ttf") }\n.n { font-family: "Own", var(--ss-font); background: url(lava.png); width: calc(1% * var(--percent)) }\n.done { display: none }\n.reached .done { display: block }\n/* </script> \\u003c */',
  files: [],
};
const POSTER: CarriedLook = { name: "Wanted poster", type: "latest-follower", html: "<b>{name}</b>", css: ".new b { color: red }", files: [] };

describe("widget looks on an exported theme page", () => {
  const frame = (nth: number) => page.frameLocator(".lk iframe").nth(nth);
  const inFrame = (nth: number, words: string) =>
    page.evaluate(`(() => { const d = document.querySelectorAll(".lk iframe")[${nth}].contentDocument; return (${words}); })()`);

  it("draws each in place of the theme's own and as a sticker, with its own picture and font, and keeps its values up to date", async () => {
    const looks = [
      {
        ...METER,
        files: [
          { name: "lava.png", data: DOT },
          { name: "Own.ttf", data: font },
        ],
      },
      POSTER,
    ];
    const file = await show(htmlOf("Photocopy Punk", { looks }));
    expect(await page.locator("#ov-goal .ss-drawn").isHidden()).toBe(true);
    expect(await page.locator("#ov-goal iframe, #ov-more iframe").count()).toBe(2);
    expect(await page.locator(".spot.look h3").allInnerTexts()).toEqual(["Redstone meter", "Wanted poster"]);
    expect(await page.locator(".spot.look p").allInnerTexts()).toEqual(["HTML and CSS for goal bars", "HTML and CSS for the latest follower"]);
    // Its CSS, its style on one element, its picture and its font all count, under a policy that lets nobody add any.
    expect(await inFrame(0, "d.images[0].naturalWidth")).toBe(1);
    expect(await inFrame(0, `getComputedStyle(d.querySelector(".n")).backgroundImage`)).toContain('url("blob:');
    expect(await inFrame(0, `d.querySelector(".done").style.color`)).toBe("red");
    expect(await inFrame(0, `[...d.fonts].some((f) => f.family.includes("Own") && f.status === "loaded")`)).toBe(true);
    expect(await frame(0).locator(".n").innerText()).toMatch(/^A new hat: \d+ of 100$/);
    // A viewer's name is only ever words.
    await page.getByLabel("Your name in lights").fill("<img onerror=ran=1>");
    await page.getByRole("button", { name: "Follower" }).click();
    await until(async () => expect(await inFrame(1, "d.body.innerHTML")).toBe("<b>&lt;img onerror=ran=1&gt;</b>"));
    expect(await readThemePage(file)).toMatchObject({ ok: true, looks: [{ ok: true, files: [{ name: "lava.png" }, { name: "Own.ttf" }] }, { ok: true }] });
    expect(asked.filter((url) => !url.startsWith("blob:"))).toEqual([pathToFileURL(file).href]);
    expect(broken).toEqual([]);
  });

  it("runs nothing and asks nothing of a server, whatever a look holds, even with the checker taken out", async () => {
    // Not from ../widget-looks/index.js, which knows this module.
    const hostile = (await import(pathToFileURL(path.resolve(here, "..", "widget-looks", "testing", "hostile.ts")).href)) as {
      HOSTILE_LOOKS: readonly { name: string; html?: string; css?: string }[];
    };
    const { buildThemePageHtml } = (await import(pathToFileURL(BUILDER).href)) as { buildThemePageHtml: (plugins: unknown[]) => Promise<string> };
    const noChecks = "export const checkLookSource = () => ({ ok: true, problems: [], bytes: 0, parts: 0 });";
    let taken = 0;
    const unchecked = await buildThemePageHtml([
      { name: "no-checker", load: (id: string) => (/look-check[\\/]check\.ts$/.test(id) ? (taken++, noChecks) : null) },
    ]);
    expect(taken).toBe(1);
    let hits: string[] = [];
    const server: Server = createServer((req, res) => {
      hits.push(req.url ?? "");
      res.writeHead(200, { "access-control-allow-origin": "*", "content-type": "text/css" }).end("");
    });
    await new Promise<void>((done) => server.listen(0, "127.0.0.1", done));
    try {
      const here = `127.0.0.1:${(server.address() as AddressInfo).port}`;
      const looks = hostile.HOSTILE_LOOKS.filter((l) => !l.name.startsWith("too ")).map(({ name, html = "<p title='ab'>a</p>", css = "" }) => ({
        what: name,
        html: html.replaceAll("evil.test", here),
        css: css.replaceAll("evil.test", here),
      }));

      // The same looks in an ordinary page do both: this test can fail.
      await open({});
      const plain = path.join(dir, "plain.html");
      for (const { html, css } of looks) {
        await writeFile(plain, `<!DOCTYPE html><body>${html}<style>${css}</style></body>`);
        // Once all it asked for has come, or been refused. One that goes somewhere else is no answer.
        await page.goto(pathToFileURL(plain).href, { waitUntil: "load" }).catch(() => undefined);
        if (hits.length > 3 && (await page.evaluate("window.__ran").catch(() => 0)) === 1) break;
      }
      expect(hits.length).toBeGreaterThan(3);
      expect(await page.evaluate("window.__ran")).toBe(1);

      await open({});
      const carried = (n: number, l: (typeof looks)[number]): CarriedLook => ({ name: `Look ${n}`, type: "goal", html: l.html, css: l.css, files: [] });
      // In the file as it is opened, then every one of them typed in the box.
      await show(htmlOf("Mine", { looks: [carried(0, looks[0]!), { ...carried(1, looks[8]!), type: "counter" }] }, unchecked));
      hits = [];
      await page.getByRole("button", { name: "Look 0" }).click();
      const box = page.getByLabel("Or try it here first");
      for (const [n, look] of looks.entries()) {
        await box.fill(writeLookText(carried(n, look)));
        expect(await page.locator(".spot.look h3").first().innerText(), look.what).toBe(`Look ${n}`);
        const inside = (await inFrame(
          0,
          `[d.defaultView.location.href, d.defaultView.__ran, [...d.querySelectorAll("*")].flatMap((e) => [e.localName, ...e.getAttributeNames().filter((a) => !/href/.test(a) || !e.getAttribute(a).startsWith("#"))]).filter((x) => /^(script|iframe|object|embed|base|link|meta|form|video|audio|template)$|^on|href|srcset/.test(x)).join()]`,
        )) as unknown[];
        expect(inside, look.what).toEqual(["about:srcdoc", undefined, ""]);
      }
      // All the last of them could ask for or run, it has: it is there, and has been drawn.
      await page.evaluate(`(async () => {
        const inside = document.querySelector(".lk iframe").contentDocument;
        await inside.fonts.ready;
        await Promise.allSettled([...inside.images].map((i) => i.decode()));
        for (let i = 0; i < 2; i++) await new Promise((done) => requestAnimationFrame(done));
      })()`);
      expect(await page.evaluate("[typeof ran, typeof __ran]")).toEqual(["undefined", "undefined"]);
      expect(hits).toEqual([]);
      // What the browser did stop, it stopped for the page's policy. Nothing else went wrong.
      expect(broken.filter((words) => !/Content Security Policy|violates the following/.test(words))).toEqual([]);
    } finally {
      await new Promise((done) => server.close(done));
    }
  }, 60_000);
});
