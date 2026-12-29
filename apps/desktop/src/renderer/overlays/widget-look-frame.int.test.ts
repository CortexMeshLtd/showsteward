/**
 * A widget's own look as it is on stream (decision 72, O-34): the real overlay page and the real frame, from the real
 * overlay server, in a real Chromium, with the checker switched off (`looks` here serves anything). Two walls are tried on
 * their own: the frame's script, which leaves out what may not be in a look, and the frame's policy and sandbox, with the
 * hostile HTML put straight into its page. Every frame has a pretend `window.obsstudio`, as OBS gives them.
 */
import { copyFile, mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { chromium, type Browser, type BrowserContext, type Frame, type Page } from "@playwright/test";
import {
  LOOK_CHAT_START,
  LOOK_PREVIEW_OVERLAY,
  lookDrops,
  type LookChatLine,
  type LookContent,
  type LookDocument,
  type LookMoves,
  type LookReport,
  type LookType,
  type PlayerState,
  type PlayerStateWidget,
} from "@showsteward/protocol";
import { build, type Rolldown } from "vite";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { forward, picturesSettled, withPretendClock, within } from "./look-clock.test.js";

const packages = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..", "..", "..", "..", "packages");
const player = path.join(packages, "player");
/** Parts of the Core nothing but its own tests and this one needs. */
const ofCore = <T>(file: string): Promise<T> => import(pathToFileURL(path.join(packages, "core", "src", file)).href) as Promise<T>;
const { HOSTILE_LOOKS, HOSTILE_NAMES } = await ofCore<{
  HOSTILE_LOOKS: readonly { name: string; html?: string; css?: string }[];
  HOSTILE_NAMES: readonly string[];
}>("widget-looks/testing/hostile.ts");
const { builtInLook } = await ofCore<{ builtInLook: (type: LookType) => LookContent }>("widget-looks/built-in.ts");
/** What this test uses of the overlay server. */
interface OverlayServer {
  start(): Promise<{ port: number }>;
  stop(): Promise<void>;
  publishState(overlay: string, state: unknown): { ok: boolean };
  publishPreviewChat(lines: readonly LookChatLine[], again: boolean): void;
  pages(): OverlayPage[];
  previews(): OverlayPage[];
}
interface OverlayPage {
  lastStatus: { looks?: readonly LookReport[] | undefined } | null;
}
const { createOverlayServer } = await ofCore<{ createOverlayServer: (deps: object) => OverlayServer }>("overlay-server/index.ts");
const { lookCsp } = await ofCore<{ lookCsp: (port: number, target: { id: string; hash: string; file: null }) => string }>("overlay-server/look-page.ts");
const HASH = "a".repeat(64);
/** One orange pixel. */
const PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8Dwn4EIAAAyFgIB6m1vWgAAAABJRU5ErkJggg==", "base64");

let dir: string;
let server: OverlayServer;
let port: number;
let browser: Browser;
let context: BrowserContext;
const documents = new Map<string, LookDocument>();
let missingFile = "";

async function bundle(entry: string, format: "es" | "iife", to: string): Promise<void> {
  const built = (await build({
    configFile: false,
    root: player,
    logLevel: "error",
    publicDir: false,
    resolve: { conditions: ["@showsteward/source", "browser", "module", "import", "default"] },
    build: { write: false, target: "chrome127", minify: false, lib: { entry: path.join(player, "src", entry), formats: [format], name: "ShowSteward" } },
  })) as Rolldown.RolldownOutput[] | Rolldown.RolldownOutput;
  await writeFile(path.join(dir, "overlay", to), (Array.isArray(built) ? built[0]! : built).output[0].code);
}

beforeAll(async () => {
  dir = await mkdtemp(path.join(os.tmpdir(), "showsteward-looks-"));
  for (const name of ["overlay", "assets"]) await mkdir(path.join(dir, name));
  await bundle("page.ts", "es", "player.js");
  await bundle("look-frame/frame.ts", "iife", "look.js");
  for (const name of ["index.html", "player.css"]) await writeFile(path.join(dir, "overlay", name), await readFile(path.join(player, "page", name)));
  await writeFile(path.join(dir, "assets", "lava.png"), PNG);
  await copyFile(path.join(packages, "core", "built-in-assets", "nunito.ttf"), path.join(dir, "assets", "nunito.ttf"));
  const asset = (name: string) => ({
    root: path.join(dir, "assets"),
    file: path.join(dir, "assets", name),
    contentType: name.endsWith(".ttf") ? "font/ttf" : "image/png",
    immutable: false,
  });
  server = createOverlayServer({
    mounts: [{ name: "overlay", dir: path.join(dir, "overlay") }],
    port: 0,
    assets: { resolve: (id: string) => Promise.resolve(id === "nunito.ttf" ? asset(id) : null) },
    looks: {
      document: (id: string) => documents.get(id) ?? null,
      file: (_id: string, _hash: string, name: string) => Promise.resolve(name === missingFile ? null : asset(name)),
    },
  });
  ({ port } = await server.start());
  browser = await chromium.launch({ channel: "chrome" }).catch(() => chromium.launch({ channel: "msedge" }));
}, 120_000);

afterEach(async () => {
  await context?.close();
  // The server hands a new page the last layout it was given: not this test's, to the next.
  show();
  documents.clear();
  missingFile = "";
});
afterAll(async () => {
  await browser?.close();
  await server?.stop();
  await rm(dir, { recursive: true, force: true });
});

/** Everything asked for outside this page, and every use of OBS's controls, in the test that is running. */
let asked: string[] = [];
let obs: string[] = [];

/**
 * A clock of its own for a look's frame alone, so that what is said of its speed never hangs on the computer the test runs on. Time
 * only goes on from frame to frame: 60 a second, or 10 while something runs that is slow to draw. Whether it runs, and what it
 * is drawn with, is asked of the browser itself, so a look is only quick once its blur has really gone or it really stands still.
 * In its CSS, `--frame` is how long such a frame takes instead, and `--behind` the frames the browser still has to paint once
 * nothing moves, each of `--late` ms.
 */
const pretendClock = (context: BrowserContext): Promise<unknown> => context.addInitScript(frameClock);
function frameClock(): void {
  if (window === window.top) return;
  let now = 0;
  let last = 0;
  let owed = 0;
  const said = (name: string): number => Number(getComputedStyle(document.body).getPropertyValue(name));
  let going = false;
  const waiting = new Map<number, { readonly at: number; readonly run: (time: number) => void }>();
  const isSlow = (animation: Animation): boolean => {
    const { target } = animation.effect as KeyframeEffect;
    if (animation.playState !== "running" || !target) return false;
    const { filter, boxShadow } = getComputedStyle(target);
    return filter.includes("blur") || boxShadow !== "none" || (animation.effect as KeyframeEffect).getKeyframes().some((frame) => "marginLeft" in frame);
  };
  const frame = (): number => {
    if (document.getAnimations().some(isSlow)) {
      owed = said("--behind");
      return said("--frame") || 100;
    }
    return owed-- > 0 ? said("--late") : 1_000 / 60;
  };
  const { port1, port2 } = new MessageChannel();
  port1.onmessage = () => {
    now += frame();
    for (const [id, { at, run }] of [...waiting].sort(([, a], [, b]) => a.at - b.at)) if (at <= now && waiting.delete(id)) run(now);
    going = waiting.size > 0;
    if (going) port2.postMessage(null);
  };
  const wait = (run: (time: number) => void, ms: number): number => {
    waiting.set(++last, { at: now + ms, run });
    if (!going) port2.postMessage(null);
    going = true;
    return last;
  };
  const forget = (id: number): void => void waiting.delete(id);
  Object.assign(window, {
    setTimeout: (run: () => void, ms = 0) => wait(run, ms),
    clearTimeout: forget,
    requestAnimationFrame: (run: (time: number) => void) => wait(run, 0),
    cancelAnimationFrame: forget,
  });
  // Each look at it takes 100 ms.
  performance.now = () => (now += 100);
}

/** `clock`: withPretendClock where time matters, and then it only goes on in `forward` and `within` (look-clock.test.ts). */
async function open(query = "", clock?: (context: BrowserContext) => Promise<unknown>): Promise<Page> {
  asked = [];
  obs = [];
  context = await browser.newContext({ viewport: { width: 1920, height: 1080 } });
  await context.exposeBinding("obsUsed", ({ frame }) => void obs.push(new URL(frame.url()).pathname));
  await context.addInitScript(() => {
    const used = () => void (globalThis as unknown as { obsUsed(): void }).obsUsed();
    (window as unknown as { obsstudio: unknown }).obsstudio = { startStreaming: used, stopStreaming: used, setCurrentScene: used, pluginVersion: "2.24" };
  });
  await clock?.(context);
  // What a policy stops never gets here. Nothing may leave this PC, whatever a test finds.
  await context.route("**/*", (route) => {
    asked.push(route.request().url());
    return route.request().url().startsWith(`http://127.0.0.1:${port}/`) ? route.continue() : route.abort();
  });
  const page = await context.newPage();
  page.setDefaultTimeout(8_000);
  await page.goto(`http://127.0.0.1:${port}/overlay/${query}`);
  return page;
}

const goal = (id: string, live: Record<string, unknown> = {}, more: Partial<PlayerStateWidget> = {}): PlayerStateWidget => ({
  id: `goal-${id}`,
  type: "goal",
  x: 100,
  y: 100,
  width: 800,
  height: 300,
  layer: 1,
  visible: true,
  props: { label: "New microphone", current: 35, target: 100, currency: "GBP" },
  live: { look: "marquee", ...live },
  lookFrame: { look: id, hash: HASH, at: 1, turn: 0 },
  ...more,
});
const show = (...widgets: PlayerStateWidget[]) =>
  expect(server.publishState("overlay", { layout: { canvas: { width: 1920, height: 1080 }, widgets } } satisfies PlayerState)).toMatchObject({ ok: true });
const give = (id: string, html: string, css = "", files: string[] = [], type: LookDocument["type"] = "goal") => documents.set(id, { type, html, css, files });
const reports = (): readonly LookReport[] => server.pages()[0]?.lastStatus?.looks ?? [];
const stateOf = (id: string) => reports().find((r) => r.look === id)?.state;
const shown = (id: string, state = "shown") => expect.poll(() => stateOf(id), { timeout: 10_000 }).toBe(state);
/** The same with the pretend clock. */
const shownBy = (page: Page, id: string, state = "shown", ms = 10_000) => within(page, ms, () => expect(stateOf(id), id).toBe(state));
const frameOf = (page: Page, id: string): Frame => page.frames().find((f) => f.url().includes(`/look/${id}/`))!;
const outside = () => asked.filter((url) => !url.startsWith(`http://127.0.0.1:${port}/`));

describe("a widget's own look, in a real browser", () => {
  it("draws in place of the built-in one, with its values, theme, files and fonts, and asks for nothing else", async () => {
    give(
      "meter",
      `<img src="lava.png"><p class="name">{name}</p><p class="n">{amount} of {target}, {left} to go</p><div class="fill"></div>`,
      `@font-face { font-family: mine; src: url("nunito.ttf") }
       .name { font-family: var(--ss-font); color: var(--ss-accent); background: var(--ss-main) } .n { font-family: mine } .fill { height: 10px; width: calc(var(--percent) * 1%) }`,
      ["lava.png", "nunito.ttf"],
    );
    const page = await open();
    show(goal("meter"));
    await shown("meter");
    const inside = await frameOf(page, "meter").evaluate(async () => {
      await document.fonts.ready;
      const fill = document.querySelector<HTMLElement>(".fill")!;
      return {
        text: document.body.textContent.trim(),
        fill: Math.round((fill.offsetWidth / document.body.offsetWidth) * 100),
        picture: document.querySelector("img")!.naturalWidth,
        accent: getComputedStyle(document.querySelector(".name")!).color,
        main: getComputedStyle(document.querySelector(".name")!).backgroundColor,
        fonts: [...document.fonts].map((f) => `${f.family} ${f.status}`).sort(),
        background: getComputedStyle(document.body).backgroundColor,
      };
    });
    expect(inside).toEqual({
      text: "New microphone£35 of £100, £65 to go",
      fill: 35,
      picture: 1,
      accent: "rgb(111, 216, 238)",
      main: "rgb(255, 95, 168)",
      fonts: ["mine loaded", "ss-builtin-nunito loaded"],
      background: "rgba(0, 0, 0, 0)",
    });
    // The built-in look is still there, unseen.
    const seen = () => page.locator(".ss-drawn").evaluate((e) => getComputedStyle(e).opacity);
    await expect.poll(seen).toBe("0");
    show(goal("meter", { current: 120 }));
    await expect
      .poll(() => frameOf(page, "meter").evaluate(() => `${document.querySelector(".n")!.textContent} ${document.body.className}`))
      .toBe("£120 of £100, £0 to go reached");
    // Without a look, its own card again.
    show(goal("meter", {}, { lookFrame: undefined }));
    await expect.poll(seen).toBe("1");
    expect(page.frames()).toHaveLength(1);
    expect(outside()).toEqual([]);
  });

  it("in the Studio's preview says how quickly it draws and what its box cuts off, with other settings tried on it", async () => {
    // A glow and a name with an ellipsis are no loss. A card pushed 30 px past the right edge is.
    give(
      "fits",
      `<div class="card"><p>{name}</p></div>`,
      `body { box-sizing: border-box; padding: 20px } .card { background: #000; box-shadow: 0 0 60px red; border: 2px solid var(--ss-accent); font-family: var(--ss-font) }
       p { width: 40px; overflow: hidden; white-space: nowrap; text-overflow: ellipsis; margin: 0 }`,
    );
    give("over", `<div class="card">{name}</div>`, `.card { background: #000; width: 830px; height: 50px }`);
    const page = await open(`?overlay=${LOOK_PREVIEW_OVERLAY}`, pretendClock);
    const trial = { accent: "#6fd8ee", font: "typewriter" as const, size: 1.2 };
    const draw = (...widgets: PlayerStateWidget[]) =>
      expect(server.publishState(LOOK_PREVIEW_OVERLAY, { layout: { canvas: { width: 1920, height: 1080 }, widgets } })).toMatchObject({ ok: true });
    const frame = (id: string) => ({ lookFrame: { look: id, hash: HASH, at: 1, turn: 0, measure: true, trial } });
    draw(goal("fits", {}, frame("fits")), goal("over", {}, frame("over")));
    const said = (id: string) => server.previews()[0]?.lastStatus?.looks?.find((r) => r.look === id);
    await expect.poll(() => said("fits")?.cut, { timeout: 10_000 }).toBe(0);
    await expect.poll(() => said("over")?.cut, { timeout: 10_000 }).toBe(30);
    // 100 ms by the pretend clock, for 50 changes.
    expect(said("fits")!.ms).toBe(2);
    expect(server.pages()).toEqual([]);
    const style = await frameOf(page, "fits").evaluate(() => {
      const card = getComputedStyle(document.querySelector(".card")!);
      return [card.borderTopColor, card.fontFamily.split(",")[0], getComputedStyle(document.documentElement).getPropertyValue("--ss-size")];
    });
    // 120% of the size the theme has for widgets.
    expect(style).toEqual(["rgb(111, 216, 238)", '"American Typewriter"', "0.84"]);
  });

  /** What the Studio's preview says of how a look moves. */
  const movesOn = async (id: string): Promise<LookMoves> => {
    const widget = goal(id, {}, { x: 0, y: 0, width: 1900, height: 1000, lookFrame: { look: id, hash: HASH, at: 1, turn: 0, measure: true } });
    server.publishState(LOOK_PREVIEW_OVERLAY, { layout: { canvas: { width: 1920, height: 1080 }, widgets: [widget] } });
    const moves = () => server.previews()[0]?.lastStatus?.looks?.find((r) => r.look === id)?.moves;
    await expect.poll(moves, { timeout: 40_000 }).toBeDefined();
    return moves()!;
  };
  const slides = (more: string, what = "transform: translateX(200px)") =>
    `.box { width: 600px; height: 300px; ${more}; animation: slide 1s infinite alternate linear } @keyframes slide { to { ${what} } }`;

  it("in the Studio's preview finds what drops frames while it moves, and what is to blame", async () => {
    give("plain", '<i class="box"></i>', slides("background: #f002"));
    give("blur", '<i class="box"></i>', slides("filter: blur(30px)"));
    give("shadow", '<i class="box"></i>', slides("box-shadow: 0 0 90px #000"));
    give("moves", '<i class="box"></i>', slides("background: #f002", "margin-left: 200px"));
    // GitHub's Mac (2026-12-28): it had more to paint once it stood still than while it moved.
    give("behind", '<i class="box"></i>', `body { --behind: 5; --late: 400 } ${slides("filter: blur(30px)")}`);
    give("crawls", '<i class="box"></i>', `body { --frame: 300; --behind: 4; --late: 300 } ${slides("filter: blur(30px)")}`);
    await open(`?overlay=${LOOK_PREVIEW_OVERLAY}`, pretendClock);
    expect(await movesOn("plain")).toEqual({ fps: 60, still: 60 });
    expect(await movesOn("blur")).toEqual({ fps: 10, still: 60, cause: { what: "blur", on: ".box" } });
    expect(await movesOn("shadow")).toEqual({ fps: 10, still: 60, cause: { what: "shadow", on: ".box" } });
    expect(await movesOn("moves")).toEqual({ fps: 10, still: 60, cause: { what: "moves", on: ".box" } });
    expect(await movesOn("behind")).toEqual({ fps: 10, still: 60, cause: { what: "blur", on: ".box" } });
    expect(await movesOn("crawls")).toEqual({ fps: 3.3, still: 60, cause: { what: "blur", on: ".box" } });
  }, 90_000);

  // The one thing a pretend clock can't say: that a browser that is busy painting is counted as one. GitHub's shared computers
  // have no graphics card and draw as they please, so it is only asked of a PC of one's own.
  it.skipIf(process.env.CI)(
    "counts the frames that are really painted",
    async () => {
      give("heavy", '<i class="box"></i>'.repeat(300), `${slides("background: #f002; filter: blur(30px)")} .box { position: absolute }`);
      const software = await chromium
        .launch({ channel: "chrome", args: ["--disable-gpu"] })
        .catch(() => chromium.launch({ channel: "msedge", args: ["--disable-gpu"] }));
      try {
        const page = await software.newPage({ viewport: { width: 1920, height: 1080 } });
        await page.goto(`http://127.0.0.1:${port}/overlay/?overlay=${LOOK_PREVIEW_OVERLAY}`);
        const heavy = await movesOn("heavy");
        expect(lookDrops(heavy), JSON.stringify(heavy)).toBe(true);
      } finally {
        await software.close();
      }
    },
    90_000,
  );

  it("in the Studio's preview says when the newest chat message doesn't fit, not that older ones leave", async () => {
    const css = (more: string) => `body { display: flex; flex-direction: column; justify-content: flex-end; font: 32px var(--ss-font); color: var(--ss-accent) }
      .line { flex: none; margin: 0; animation: come 200ms both } @keyframes come { from { transform: translateX(-90px) } } ${more}`;
    give("bubbles", '<p class="line" each="message">{name} {message}</p>', css(""), [], "chat");
    give("huge", '<p class="line" each="message">{name} {message}</p>', css(".line { height: 230px; background: #000 }"), [], "chat");
    const page = await open(`?overlay=${LOOK_PREVIEW_OVERLAY}`, withPretendClock);
    const trial = { accent: "#6fd8ee", font: "typewriter" as const, size: 1.2 };
    const box = (id: string): PlayerStateWidget =>
      goal(id, {}, { type: "chat", width: 600, height: 200, props: {}, lookFrame: { look: id, hash: HASH, at: 1, turn: 0, measure: true, trial } });
    server.publishState(LOOK_PREVIEW_OVERLAY, { layout: { canvas: { width: 1920, height: 1080 }, widgets: [box("bubbles"), box("huge")] } });
    const lines: LookChatLine[] = [...LOOK_CHAT_START, { n: 4, line: "long" }, { n: 5, line: "gg" }];
    server.publishPreviewChat(lines, false);
    const said = (id: string) => server.previews()[0]?.lastStatus?.looks?.find((r) => r.look === id)?.cut;
    await within(page, 10_000, () => expect([said("huge"), said("bubbles")]).toEqual([30, 0]));
    const seen = await frameOf(page, "bubbles").evaluate(() => ({
      over: document.querySelector(".line")!.getBoundingClientRect().top < 0,
      words: [...document.querySelectorAll(".line")].at(-1)!.textContent,
      colour: getComputedStyle(document.body).color,
      font: getComputedStyle(document.body).fontFamily.split(",")[0],
    }));
    expect(seen).toEqual({ over: true, words: "new_neighbour GG", colour: "rgb(111, 216, 238)", font: '"American Typewriter"' });
  });

  it("writes whatever a viewer is called as those very letters", async () => {
    give("who", "<p>{name}</p>", "", [], "latest-follower");
    const page = await open();
    const widget = (name: string) => goal("who", { name }, { type: "latest-follower", props: {} });
    for (const name of HOSTILE_NAMES) {
      show(widget(name));
      await shown("who");
      await expect.poll(() => frameOf(page, "who").evaluate(() => document.querySelector("p")!.textContent)).toBe(name);
      expect(await frameOf(page, "who").evaluate(() => [document.body.querySelectorAll("*").length, document.querySelectorAll("style").length])).toEqual([
        1, 2,
      ]);
    }
    expect([outside(), obs]).toEqual([[], []]);
  });

  it("repeats what is in a list, by its own values, moving nothing that stays (for chat, later)", async () => {
    give("list", `<div class="line" each="message"><b>{who}</b>: {text}</div>`);
    const page = await open();
    show(goal("list"));
    await shown("list");
    // No kind has a list yet, so the frame is told of one here, by a port of the test's own.
    const text = await page.evaluate(async () => {
      const own = document.createElement("iframe");
      own.setAttribute("sandbox", "allow-scripts");
      own.src = document.querySelector<HTMLIFrameElement>(".ss-look")!.src;
      document.body.append(own);
      await new Promise((r) => own.addEventListener("load", r));
      const { port1, port2 } = new MessageChannel();
      own.contentWindow!.postMessage("showsteward-look", "*", [port2]);
      const line = (key: string, who: string, words: string) => ({ key, texts: { who, text: words }, vars: {}, classes: [], pulse: [] });
      const send = (message: unknown[]) =>
        port1.postMessage({ kind: "values", state: { texts: {}, vars: {}, classes: [], pulse: [], style: {}, lists: { message } } });
      send([line("1", "Ann", "<i>hi</i>"), line("2", "Bob", "{who}")]);
      send([line("2", "Bob", "{who}"), line("3", "Cy", "yo"), line("1", "Ann", "again")]);
      await new Promise((r) => (port1.onmessage = r));
      return true;
    });
    expect(text).toBe(true);
    const lines = await page
      .frames()
      .at(-1)!
      .evaluate(() => [...document.querySelectorAll(".line")].map((e) => `${e.textContent}|${e.childElementCount}`));
    expect(lines).toEqual(["Bob: {who}|1", "Cy: yo|1", "Ann: again|1"]);
  });

  it("leaves out everything hostile with the checker switched off, and the overlay stays as it is", async () => {
    const page = await open("", withPretendClock);
    for (const [i, { html = "<p>{name}</p>", css = "" }] of HOSTILE_LOOKS.entries()) give(`h${i}`, html, css);
    // A few at a time, as a layout holds them.
    for (let from = 0; from < HOSTILE_LOOKS.length; from += 12) {
      const some = HOSTILE_LOOKS.slice(from, from + 12).map((h, i) => ({ ...h, id: `h${from + i}` }));
      show(...some.map(({ id }) => goal(id)));
      for (const { id } of some) await shownBy(page, id);
      await forward(page, 1_000);
      for (const { id, name } of some) {
        await picturesSettled(frameOf(page, id));
        const inside = await frameOf(page, id).evaluate(() => ({
          ran: "__ran" in window,
          obs: typeof (window as { obsstudio?: unknown }).obsstudio,
          bad: [
            ...document.body.querySelectorAll("script,style,iframe,object,embed,meta,base,link,form,video,audio,noscript,template,slot,annotation-xml,mglyph"),
          ].length,
          // All but the page's own head, which has its script.
          handlers: [document.documentElement, document.body, ...document.body.querySelectorAll("*")].flatMap((e) =>
            e.getAttributeNames().filter((a) => {
              const value = e.getAttribute(a) ?? "";
              return /^on|srcset|srcdoc|action/.test(a) || (/href|src$/.test(a) && !value.startsWith("#")) || (a === "attributeName" && /^on|href/.test(value));
            }),
          ),
        }));
        expect(inside, name).toEqual({ ran: false, obs: "undefined", bad: 0, handlers: [] });
      }
    }
    expect(await page.evaluate(() => "__ran" in window)).toBe(false);
    expect(obs).toEqual([]);
    expect(outside()).toEqual([]);
    // Nor anything of the overlay's own, but for the frames' pages and one script.
    const paths = new Set(asked.map((url) => new URL(url).pathname.replace(/^\/look\/h\d+\/a+\//, "/look/")));
    expect([...paths].sort()).toEqual([
      "/assets/bungee.ttf",
      "/assets/nunito-italic.ttf",
      "/assets/nunito.ttf",
      "/look/",
      "/overlay/",
      "/overlay/look.js",
      "/overlay/player.css",
      "/overlay/player.js",
    ]);
  });

  it("draws all that HTML, CSS and SVG can, and nothing in it gets in the way of the frame's own script", async () => {
    give(
      "all",
      `<svg width="90" height="90"><filter id="f"><feFlood flood-color="rgb(0,255,0)"/></filter><symbol id="s"><rect width="20" height="20"/></symbol>
        <use xlink:href="#s" filter="url(#f)"/><image href="lava.png" width="9" height="9"/><rect id="r" width="1" height="1"><animate attributeName="width" values="5;5" dur="1s" repeatCount="indefinite"/></rect>
        <foreignObject width="90" height="20"><p>{name}</p></foreignObject></svg>
        <img name="getAnimations" src="lava.png"><img name="createElement" src="lava.png"><p id="look" x&quot;y="1" data-a="b">{amount}</p><math><mn>2</mn></math><my-box>a</my-box><textarea>{left}</textarea>`,
      `@property --w { syntax: "<length>"; inherits: false; initial-value: 7px } my-box { display: block; width: var(--w); background: image-set("lava.png" 1x) }`,
      ["lava.png"],
    );
    const page = await open();
    show(goal("all"));
    await shown("all");
    // A drawing's own movement and a picture in the CSS come a moment after the look.
    const inside = () =>
      frameOf(page, "all").evaluate(() => ({
        words: ["foreignObject p", "p#look", "textarea"].map((at) => document.querySelector(at)!.textContent),
        used: document.querySelector("use")!.getAttribute("href"),
        moved: document.querySelector<SVGRectElement>("#r")!.width.animVal.value,
        sizes: [document.querySelector<HTMLElement>("my-box")!.offsetWidth, document.querySelector("img")!.naturalWidth],
        own: [typeof document.getAnimations, typeof document.createElement],
        sum: document.querySelector("mn")!.namespaceURI,
      }));
    await expect.poll(inside).toEqual({
      words: ["New microphone", "£35", "£65"],
      used: "#s",
      moved: 5,
      sizes: [7, 1],
      own: ["function", "function"],
      sum: "http://www.w3.org/1998/Math/MathML",
    });
    expect(outside()).toEqual([]);
  });

  it("doesn't draw what comes to millions of shapes, with the checker switched off", async () => {
    const groups = Array.from({ length: 9 }, (_, n) => `<g id="a${n + 1}">${`<use href="#a${n}"/>`.repeat(10)}</g>`).join("");
    give("bomb", `<svg><rect id="a0" width="9" height="9"/>${groups}</svg>`);
    await open();
    show(goal("bomb"));
    await shown("bomb", "undrawn");
    expect(reports()[0]).toMatchObject({ why: "error" });
  });

  it("is held by its policy alone, with the hostile HTML and CSS put straight into its page", async () => {
    const page = await open();
    // First that this test would see it: the same script in a frame with neither wall.
    await page.route("**/look/open/", (route) => route.fulfill({ contentType: "text/html", body: `<body>${HOSTILE_LOOKS[0]!.html!}` }));
    await page.evaluate(() => {
      const frame = document.createElement("iframe");
      frame.src = "/look/open/";
      document.body.append(frame);
    });
    await expect.poll(() => page.evaluate(() => "__ran" in window)).toBe(true);
    await expect.poll(() => obs.length).toBe(1);
    await page.reload();
    obs = [];
    const blocked: string[] = [];
    for (const [i, { name, html = "", css = "" }] of HOSTILE_LOOKS.entries()) {
      const url = `http://127.0.0.1:${port}/look/raw${i}/${HASH}/`;
      const target = { id: `raw${i}`, hash: HASH, file: null };
      await page.route(url, (route) =>
        route.fulfill({
          contentType: "text/html",
          headers: { "Content-Security-Policy": lookCsp(port, target) },
          body: `<!doctype html><style>${css}</style><body>${html}`,
        }),
      );
      await page.evaluate(
        (src) =>
          new Promise<void>((resolve) => {
            const frame = document.createElement("iframe");
            frame.setAttribute("sandbox", "allow-scripts");
            frame.src = src;
            frame.addEventListener("load", () => resolve());
            document.body.append(frame);
          }),
        url,
      );
      const left = page.frames().filter((f) => f !== page.mainFrame() && f.parentFrame() === page.mainFrame());
      // What its pictures set off has run, if anything did, and so has what comes with the first few frames drawn.
      for (const frame of left) await picturesSettled(frame).catch(() => undefined);
      await page.evaluate(async () => {
        for (let i = 0; i < 4; i++) await new Promise(requestAnimationFrame);
      });
      for (const frame of left) if (await frame.evaluate(() => "__ran" in window).catch(() => false)) blocked.push(`${name}: ran`);
      await page.evaluate(() => document.querySelectorAll("iframe").forEach((f) => f.remove()));
    }
    expect(blocked).toEqual([]);
    expect(obs).toEqual([]);
    expect(await page.evaluate(() => "__ran" in window)).toBe(false);
    expect(outside()).toEqual([]);
  });

  it("can't reach the page round it, the feed, OBS, the network or anything stored, whatever ran in it", async () => {
    give("inner", "<p>{name}</p>");
    const page = await open();
    show(goal("inner"));
    await shown("inner");
    const tries = await frameOf(page, "inner").evaluate(async (at) => {
      const attempt = async (run: () => unknown) => {
        try {
          const got = await run();
          return got === undefined ? "nothing" : `GOT ${JSON.stringify(got) ?? typeof got}`;
        } catch {
          return "refused";
        }
      };
      const socket = () =>
        new Promise((resolve, reject) => {
          const ws = new WebSocket(`ws://127.0.0.1:${at}/feed`);
          ws.onopen = () => resolve("open");
          ws.onerror = () => reject(new Error("no"));
        });
      const added = () => {
        const s = document.createElement("script");
        s.textContent = "window.__added=1";
        // A script written out in the page runs as it is put in, or never.
        document.body.append(s);
        if ("__added" in window) return "ran";
        throw new Error("no");
      };
      const framed = () =>
        new Promise((resolve, reject) => {
          const f = document.createElement("iframe");
          f.src = "/overlay/";
          document.addEventListener("securitypolicyviolation", () => reject(new Error("no")), { once: true });
          // Refused, the policy says so before the empty frame has loaded.
          f.addEventListener("load", () => resolve("framed"));
          document.body.append(f);
        });
      return {
        origin: self.origin,
        parentDocument: await attempt(() => parent.document),
        parentObs: await attempt(() => (parent as unknown as { obsstudio: unknown }).obsstudio),
        ownObs: await attempt(() => (window as unknown as { obsstudio?: unknown }).obsstudio),
        obsAgain: await attempt(() => {
          (window as unknown as { obsstudio: unknown }).obsstudio = 1;
          return (window as unknown as { obsstudio?: unknown }).obsstudio;
        }),
        fetch: await attempt(() => fetch("/overlay/").then((r) => r.status)),
        feed: await attempt(socket),
        storage: await attempt(() => localStorage.length),
        cookies: await attempt(() => document.cookie),
        eval: await attempt(() => (0, eval)("1")),
        inline: await attempt(added),
        frame: await attempt(framed),
        popup: await attempt(() => window.open("http://evil.test/") ?? undefined),
        top: await attempt(() => {
          top!.location.href = "http://evil.test/";
        }),
      };
    }, port);
    // Playwright's own evaluate may use eval where a page's scripts can't, so only what is reached matters.
    expect(Object.entries(tries).filter(([, got]) => got.startsWith("GOT"))).toEqual([]);
    expect(tries).toMatchObject({
      origin: "null",
      parentDocument: "refused",
      parentObs: "refused",
      fetch: "refused",
      feed: "refused",
      storage: "refused",
      inline: "refused",
      frame: "refused",
    });
    expect(new URL(page.url()).pathname).toBe("/overlay/");
    expect(outside()).toEqual([]);
    expect(obs).toEqual([]);
    expect(server.pages()).toHaveLength(1);
  });

  it("gives way to the built-in look when a file is gone or it goes somewhere, and comes back when asked again", async () => {
    give("lost", `<img src="lava.png"><p>{name}</p>`, "", ["lava.png"]);
    missingFile = "lava.png";
    const page = await open("", withPretendClock);
    show(goal("lost"));
    await shownBy(page, "lost", "undrawn");
    expect(reports()[0]).toMatchObject({ why: "file", file: "lava.png", tries: 1 });
    expect(reports()[0]!.next).toBeLessThanOrEqual(5_000);
    expect(await page.locator(".ss-drawn").evaluate((e) => getComputedStyle(e).opacity)).toBe("1");
    // By itself, when it said it would and not before.
    missingFile = "";
    await forward(page, reports()[0]!.next! - 200);
    expect(stateOf("lost")).toBe("undrawn");
    await shownBy(page, "lost", "shown", 2_000);
    // It never can, but if it did: anywhere else is another page, so the built-in look is back.
    await page.locator("iframe.ss-look").evaluate((f: HTMLIFrameElement) => (f.src = `${f.src}?again`));
    await shownBy(page, "lost", "undrawn");
    expect(reports()[0]).toMatchObject({ why: "gone" });
    expect(await page.locator("iframe").count()).toBe(0);
    // "Try it again now".
    show(goal("lost", {}, { lookFrame: { look: "lost", hash: HASH, at: 1, turn: 1 } }));
    await shownBy(page, "lost");
  });

  it("is cleared by the panic button with everything else, and is there again after it", async () => {
    give("panic", "<p>{name}</p>", "body { background: rgb(255, 0, 0) }");
    const page = await open("", withPretendClock);
    show(goal("panic"));
    await shownBy(page, "panic");
    const pixel = async () => (await page.screenshot({ clip: { x: 300, y: 300, width: 4, height: 4 }, omitBackground: true })).toString("base64");
    // It has faded in.
    await forward(page, 1_000);
    const red = await pixel();
    server.publishState("overlay", { hidden: true, layout: { canvas: { width: 1920, height: 1080 }, widgets: [goal("panic")] } } satisfies PlayerState);
    await within(page, 1_000, async () => expect(await pixel()).not.toBe(red));
    // All gone, and not half-way there.
    await forward(page, 1_000);
    const clear = await pixel();
    show(goal("panic"));
    await within(page, 2_000, async () => expect(await pixel()).toBe(red));
    show();
    await within(page, 2_000, async () => expect(await pixel()).toBe(clear));
  });

  it("draws the copy of each built-in look with nothing cut off", async () => {
    const live = {
      goal: {},
      counter: { label: "Deaths", value: 12 },
      "latest-follower": { name: "mossy_owl" },
      "latest-donation": { name: "DeeDeeBricks", amount: "£5.00" },
    };
    const page = await open();
    for (const [type, values] of Object.entries(live) as [LookDocument["type"], Record<string, unknown>][]) {
      const { html, css } = builtInLook(type);
      give(type, html, css, [], type);
      show(goal(type, values, { type, ...(type === "goal" ? {} : { props: {} }) }));
      await shown(type);
      const card = await frameOf(page, type).evaluate(() => {
        const box = document.querySelector(".card")!.getBoundingClientRect();
        return {
          inside: box.left >= 0 && box.top >= 0 && box.right <= innerWidth && box.bottom <= innerHeight,
          wide: box.width > 100,
          words: document.body.innerText,
        };
      });
      expect(card, type).toMatchObject({ inside: true, wide: true });
      expect(card.words).not.toContain("{");
    }
  });
});
