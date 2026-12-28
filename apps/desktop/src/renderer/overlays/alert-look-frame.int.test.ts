/**
 * An alert's own look as it is on stream (decision 72, S-O68, O-35): the real overlay page, animations and closed frames, from
 * the real overlay server, in a real Chromium. The checker is switched off (`looks` here serves anything), as in
 * widget-look-frame.int.test.ts, which tries the frame's walls themselves.
 */
import { copyFile, mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { chromium, type Browser, type BrowserContext, type BrowserServer, type Frame, type Page } from "@playwright/test";
import {
  ALERT_LOOK_SETS,
  ALERT_REPORTS_MAX,
  builtInThemeParts,
  LOOK_LIMITS,
  LOOK_PREVIEW_OVERLAY,
  oneLine,
  type AlertCardReport,
  type AlertLookReport,
  type AlertsTried,
  type AnimationPlayCard,
  type LookContent,
  type LookDocument,
  type LookFrame,
  type OverlayThemeId,
  type PlayerState,
} from "@showsteward/protocol";
import { build, type Rolldown } from "vite";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";

const packages = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..", "..", "..", "..", "packages");
const player = path.join(packages, "player");
/** Parts of the Core nothing but its own tests and this one needs. */
const ofCore = <T>(file: string): Promise<T> => import(pathToFileURL(path.join(packages, "core", "src", file)).href) as Promise<T>;
const { HOSTILE_LOOKS, HOSTILE_NAMES } = await ofCore<{
  HOSTILE_LOOKS: readonly { name: string; html?: string; css?: string }[];
  HOSTILE_NAMES: readonly string[];
}>("widget-looks/testing/hostile.ts");
const { builtInLook } = await ofCore<{ builtInLook: (type: "alert" | "sound-alert", theme?: OverlayThemeId) => LookContent }>("widget-looks/built-in.ts");
/** What this test uses of the overlay server. */
interface OverlayServer {
  start(): Promise<{ port: number }>;
  stop(): Promise<void>;
  publishState(overlay: string, state: unknown): { ok: boolean };
  publishEvent(event: object, overlay?: string): { ok: boolean };
  pages(): { lastStatus: { errors: readonly string[]; alertLooks?: { looks: readonly AlertLookReport[]; cards: readonly AlertCardReport[] } } | null }[];
  previews(): { lastStatus: { errors: readonly string[]; alertLooks?: { looks: readonly AlertLookReport[]; cards: readonly AlertCardReport[] } } | null }[];
}
const { createOverlayServer } = await ofCore<{ createOverlayServer: (deps: object) => OverlayServer }>("overlay-server/index.ts");
const HASH = "a".repeat(64);

let dir: string;
let server: OverlayServer;
let port: number;
let browser: Browser;
let context: BrowserContext;
const documents = new Map<string, LookDocument>();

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
  dir = await mkdtemp(path.join(os.tmpdir(), "showsteward-alert-looks-"));
  for (const name of ["overlay", "assets"]) await mkdir(path.join(dir, name));
  await bundle("page.ts", "es", "player.js");
  await bundle("look-frame/frame.ts", "iife", "look.js");
  for (const name of ["index.html", "player.css"]) await writeFile(path.join(dir, "overlay", name), await readFile(path.join(player, "page", name)));
  const fonts = ["nunito.ttf", "bungee.ttf"];
  for (const name of fonts) await copyFile(path.join(packages, "core", "built-in-assets", name), path.join(dir, "assets", name));
  const asset = (name: string) => ({ root: path.join(dir, "assets"), file: path.join(dir, "assets", name), contentType: "font/ttf", immutable: false });
  server = createOverlayServer({
    mounts: [{ name: "overlay", dir: path.join(dir, "overlay") }],
    port: 0,
    assets: { resolve: (id: string) => Promise.resolve(fonts.includes(id) ? asset(id) : null) },
    looks: { document: (id: string) => documents.get(id) ?? null, file: () => Promise.resolve(null) },
  });
  ({ port } = await server.start());
  browser = await chromium.launch({ channel: "chrome" }).catch(() => chromium.launch({ channel: "msedge" }));
}, 120_000);

afterEach(async () => {
  await context?.close();
  documents.clear();
});
afterAll(async () => {
  await browser?.close();
  await server?.stop();
  await rm(dir, { recursive: true, force: true });
});

/** Everything asked for outside this page, and every use of OBS's controls, in the test that is running. */
let asked: string[] = [];
let obs: string[] = [];

async function open(query = "", from = browser): Promise<Page> {
  asked = [];
  obs = [];
  context = await from.newContext({ viewport: { width: 1920, height: 1080 } });
  await context.exposeBinding("obsUsed", ({ frame }) => void obs.push(new URL(frame.url()).pathname));
  await context.addInitScript(() => {
    const used = () => void (globalThis as unknown as { obsUsed(): void }).obsUsed();
    (window as unknown as { obsstudio: unknown }).obsstudio = { startStreaming: used, stopStreaming: used, setCurrentScene: used, pluginVersion: "2.24" };
  });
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

/** The page as the Studio's preview opens it. OBS's own takes a look off for being slow, which on a slow computer any is. */
const PREVIEW = `?overlay=${LOOK_PREVIEW_OVERLAY}`;

const give = (id: string, html: string, css = "", ownWay?: LookDocument["ownWay"]) =>
  documents.set(id, { type: "alert", html, css, files: [], ...(ownWay ? { ownWay } : {}) });
const look = (id: string): LookFrame => {
  const ownWay = documents.get(id)?.ownWay;
  return { look: id, hash: HASH, at: 1, turn: 0, ...(ownWay ? { ownWay } : {}) };
};
const state = (ids: readonly string[], more: Partial<PlayerState> = {}): PlayerState => ({
  layout: {
    canvas: { width: 1920, height: 1080 },
    widgets: [
      {
        ...{ id: "alerts", type: "animation-stage", x: 0, y: 0, width: 1920, height: 1080, layer: 1, visible: true, props: { lane: "alerts" } },
        live: { look: "marquee", ...(ids.length > 0 ? { cardLooks: ids.map(look) } : {}) },
      },
    ],
  },
  ...more,
});
const show = (...ids: string[]) => expect(server.publishState("overlay", state(ids))).toMatchObject({ ok: true });
let n = 0;
const send = (type: string, payload: object) =>
  expect(server.publishEvent({ id: `e${++n}`, type, timestamp: Date.now(), source: "overlay", payload }, "overlay")).toMatchObject({ ok: true });
interface Said {
  user?: string;
  message?: string;
  ms?: number | null;
  together?: boolean;
  animation?: string;
  alert?: "cheer" | "donation";
}
function play(
  id: string,
  own: string | null,
  { user = "Wren", message = "gg", ms = null, together = false, animation = "clean-cheer", alert = "cheer" }: Said = {},
) {
  const values = { user, amount: "500", bits: "500", message };
  const card: AnimationPlayCard | null = own === null ? null : { look: look(own), alert, variation: 2, values };
  send("overlay.animation.play", {
    ...{ id, animation, lane: "alerts", variables: values, text: {}, durationMs: ms, sound: null, together, test: false, tag: null, countdownTo: null },
    ...(card ? { card } : {}),
  });
}
const status = () => (server.pages()[0] ?? server.previews()[0])?.lastStatus?.alertLooks;
const ready = (id: string) => expect.poll(() => status()?.looks.find((l) => l.look === id)?.state, { timeout: 10_000 }).toBe("ready");
const frameOf = (page: Page, id: string): Frame => page.frames().find((f) => f.url().includes(`/look/${id}/`))!;
const outside = () => asked.filter((url) => !url.startsWith(`http://127.0.0.1:${port}/`));
const LINES = '<div class="card"><b class="t">{title}</b><i>{main}</i><p>{second}</p><s>{user}{number}</s></div>';
/** What is seen of the built-in card and of the look now. */
const seen = (page: Page) =>
  page.evaluate(() => {
    const under = [...document.querySelectorAll(".ss-anim__under")].map(
      (e) => getComputedStyle(e).visibility === "visible" && Number(getComputedStyle(e).opacity) > 0.99,
    );
    const own = [...document.querySelectorAll(".ss-anim-look")].some(
      (e) => getComputedStyle(e).visibility === "visible" && Number(getComputedStyle(e).opacity) > 0.01,
    );
    return { alerts: document.querySelectorAll(".ss-anim[data-play]").length, builtIn: under.length > 0 && under.every(Boolean), own };
  });

/** The page's own record of what was on show, frame by frame. */
type Shown = { readonly at: number; readonly alerts: number; readonly builtIn: boolean };
const record = (page: Page) =>
  page.evaluate(() => {
    const log: Shown[] = [];
    Object.assign(window, { log });
    const tick = () => {
      const under = document.querySelector(".ss-anim__under");
      log.push({
        at: performance.now(),
        alerts: document.querySelectorAll(".ss-anim[data-play]").length,
        builtIn: under !== null && getComputedStyle(under).visibility === "visible" && Number(getComputedStyle(under).opacity) > 0.99,
      });
      requestAnimationFrame(tick);
    };
    tick();
  });
const recorded = (page: Page): Promise<Shown[]> => page.evaluate(() => (window as unknown as { log: Shown[] }).log);

/** GitHub's shared computers, with few processors and no graphics card: how smoothly they draw says nothing of the app. */
const SLOW_PC = Boolean(process.env.CI);

/** About 800 bytes that a browser never finishes laying out, once the alert is a donation. */
const HANG = {
  html: `${'<div class="g">'.repeat(28)}a b c d<br>x<br>y${"</div>".repeat(28)}<b>{title}</b>`,
  css: ".donation .g { column-count: 3; padding: 1px; border: 1px solid }",
};

describe("the small alert of a sound (O-30, decision 72)", () => {
  const CORNERS = ["top-left", "top", "top-right", "bottom-left", "bottom-right"] as const;
  const sounds = (own: boolean, theme?: PlayerState["theme"]) => {
    const { layout } = state([]);
    const live = { look: theme?.look ?? "marquee", ...(own ? { soundLook: look("sound") } : {}) };
    const now = { layout: { ...layout, widgets: [{ ...layout.widgets[0]!, live }] }, ...(theme ? { theme } : {}) };
    expect(server.publishState("overlay", now)).toMatchObject({ ok: true });
  };
  const hear = (id: string, place: string, { user = "tin_can_tom", text = `${user} played #baa` }: { user?: string; text?: string } = {}) =>
    send("overlay.sounds.play", {
      ...{ id, asset: "a1b2c3d4e5f6a7b8", kind: "sound", startMs: 0, durationMs: 1_000, volume: 1, name: "#baa", by: user, test: false },
      alert: { user, text, place, showMs: 3_000 },
    });
  const giveSound = ({ html, css }: { html: string; css: string } = builtInLook("sound-alert")) =>
    documents.set("sound", { type: "sound-alert", html, css, files: [] });
  type Rect = readonly [left: number, top: number, width: number, height: number];
  const rect = (e: Element): Rect => {
    const { left, top, width, height } = e.getBoundingClientRect();
    return [left, top, width, height].map(Math.round) as unknown as Rect;
  };
  const shows = (page: Page) =>
    page.evaluate(() => {
      const on = (e: Element | null) => e !== null && getComputedStyle(e).visibility === "visible" && Number(getComputedStyle(e).opacity) > 0.99;
      return { builtIn: on(document.querySelector(".ss-sound-alert")), own: on(document.querySelector(".ss-sound-look .ss-anim-look")) };
    });

  it("is drawn from its own HTML exactly where the built-in one is, in each corner, with a short name and the longest", async () => {
    giveSound();
    const page = await open();
    sounds(true);
    await ready("sound");
    let n = 0;
    for (const user of ["tin_can_tom", "the_one_who_builds_in_ra1n"])
      for (const text of [`${user} played #baa`, `${user} played #baa and everybody in the whole village came to look at it`])
        for (const place of CORNERS) {
          hear(`s${++n}`, place, { user, text });
          await expect.poll(() => shows(page), { interval: 20 }).toEqual({ builtIn: false, own: true });
          // Both have come in.
          await page.waitForTimeout(450);
          const builtIn = await page.locator(".ss-sound-alert .card").evaluate(rect);
          const box = await page.locator(".ss-sound-look").evaluate(rect);
          const [left, top, width, height] = await frameOf(page, "sound").locator(".card").evaluate(rect);
          const own = [box[0] + left, box[1] + top, width, height];
          for (const [i, at] of own.entries()) expect(Math.abs(at - builtIn[i]!), `${place} ${text} ${JSON.stringify([own, builtIn])}`).toBeLessThanOrEqual(2);
          expect(await frameOf(page, "sound").locator(".line").textContent()).toBe(await page.locator(".ss-sound-alert .line").textContent());
        }
    expect(outside()).toEqual([]);
    expect(server.pages()[0]!.lastStatus!.errors.filter((e) => !e.includes("could not play"))).toEqual([]);
  }, 60_000);

  it("puts HTML that says nothing of its place in the corner, where the built-in one is, and lets its own CSS put it elsewhere", async () => {
    giveSound({ html: "<div class='a'>{name}</div><div class='b'>{sound}</div>", css: "div { height: 40px }" });
    const page = await open();
    sounds(true);
    await ready("sound");
    for (const [i, place] of CORNERS.entries()) {
      hear(`p${i}`, place);
      await expect.poll(() => shows(page), { interval: 20 }).toEqual({ builtIn: false, own: true });
      const [first, second] = await Promise.all([".a", ".b"].map((part) => frameOf(page, "sound").locator(part).evaluate(rect)));
      const [left, top, width] = first!;
      expect([place, top, second![1], left]).toEqual([
        place,
        place.startsWith("bottom") ? 300 - 46 - 80 : 46,
        place.startsWith("bottom") ? 300 - 46 - 40 : 86,
        place.endsWith("left") ? 46 : place.endsWith("right") ? 975 - 46 - width : Math.round((975 - width) / 2),
      ]);
    }
    giveSound({ html: "<div class='a'>{name}</div>", css: "body { display: block; padding: 0 }" });
    await page.reload();
    await ready("sound");
    hear("own", "top-right");
    await expect.poll(() => shows(page), { interval: 20 }).toEqual({ builtIn: false, own: true });
    expect((await frameOf(page, "sound").locator(".a").evaluate(rect)).slice(0, 3)).toEqual([0, 0, 975]);
  }, 30_000);

  it.each(["marquee", "clean", "neon", "cosy"] as const)("has the edges, colours and font the built-in one has in a theme made from %s", async (from) => {
    giveSound(builtInLook("sound-alert", from));
    const page = await open();
    sounds(true, { look: from, accent: null, font: "theme", own: { parts: builtInThemeParts(from), picture: null, font: null } });
    await ready("sound");
    hear("a", "top-left");
    await expect.poll(() => shows(page), { interval: 20 }).toEqual({ builtIn: false, own: true });
    const how = (card: Element) => {
      const { borderTopWidth, borderTopStyle, borderTopColor, borderTopLeftRadius, boxShadow, textShadow, color, fontSize, fontWeight, lineHeight } =
        getComputedStyle(card);
      const { color: sound } = getComputedStyle([...card.querySelectorAll("*")].findLast((e) => e.textContent === "#baa")!);
      return { borderTopWidth, borderTopStyle, borderTopColor, borderTopLeftRadius, boxShadow, textShadow, color, fontSize, fontWeight, lineHeight, sound };
    };
    expect(await frameOf(page, "sound").locator(".card").evaluate(how)).toEqual(await page.locator(".ss-sound-alert .card").evaluate(how));
  });

  it("writes a viewer's name and the streamer's words as those very letters, whatever they hold", async () => {
    giveSound({ html: '<p>{name}|{sound}|{line}</p><p each="piece">{words}</p>', css: "" });
    const page = await open();
    sounds(true);
    await ready("sound");
    for (const [i, name] of HOSTILE_NAMES.entries()) {
      const user = name.slice(0, 100);
      hear(`h${i}`, "top", { user, text: `${user} played #baa`.slice(0, 280) });
      await expect.poll(() => frameOf(page, "sound").evaluate(() => document.body.textContent)).toContain(user);
      const inside = await frameOf(page, "sound").evaluate(() => ({
        elements: [...new Set([...document.body.querySelectorAll("*")].map((e) => e.localName))],
        attributes: [...new Set([...document.body.querySelectorAll("*")].flatMap((e) => e.getAttributeNames()))].filter((a) => a !== "class"),
        ran: "__ran" in window,
      }));
      expect(inside).toEqual({ elements: ["p"], attributes: [], ran: false });
    }
    expect([outside(), obs]).toEqual([[], []]);
    expect(await page.evaluate(() => "__ran" in window)).toBe(false);
  }, 30_000);

  it("goes through its moments, leaves nothing behind, and gives the built-in one its place in the same moment when it fails", async () => {
    giveSound();
    const page = await open();
    sounds(true);
    await ready("sound");
    const classes = () => frameOf(page, "sound").evaluate(() => document.body.className);
    hear("a", "bottom-left");
    await expect.poll(classes, { interval: 20 }).toBe("at-bottom coming-in");
    await expect.poll(classes, { interval: 20 }).toBe("at-bottom on-show");
    await expect.poll(classes, { interval: 20, timeout: 4_000 }).toBe("at-bottom going-out");
    await expect.poll(() => shows(page), { interval: 20 }).toEqual({ builtIn: false, own: false });
    expect(await frameOf(page, "sound").evaluate(() => [getComputedStyle(document.documentElement).display, document.body.innerText.trim()])).toEqual([
      "none",
      "",
    ]);
    // It goes somewhere, which is one way for it to fail.
    hear("b", "top-right");
    await expect.poll(() => shows(page), { interval: 20 }).toEqual({ builtIn: false, own: true });
    await page.evaluate(() => (document.querySelector<HTMLIFrameElement>("iframe.ss-look")!.src += "?again"));
    await expect.poll(() => shows(page)).toEqual({ builtIn: true, own: false });
    expect(await page.locator(".ss-sound-alert .line").textContent()).toBe("tin_can_tom played #baa");
    await expect.poll(() => status()?.looks.find((l) => l.look === "sound")?.state).toBe("undrawn");
    // The theme has none any more: as it was before there were any.
    sounds(false);
    hear("c", "top-left");
    await expect.poll(() => shows(page)).toEqual({ builtIn: true, own: false });
    expect(await page.locator("iframe").count()).toBe(0);
  }, 30_000);
});

describe("a look that never finishes drawing one kind of alert (decision 72)", () => {
  /** One for each test: a browser with a page that hangs doesn't close by itself. */
  let own: BrowserServer;
  async function hung(...args: string[]): Promise<Browser> {
    own = await chromium.launchServer({ channel: "chrome", args }).catch(() => chromium.launchServer({ channel: "msedge", args }));
    return chromium.connect(own.wsEndpoint());
  }
  afterEach(async () => {
    context = undefined!;
    await own.kill();
    await expect.poll(() => server.pages().length).toBe(0);
  });

  it("gives way to the built-in card within the same alert, and leaves the page and the other looks as they were", async () => {
    give("hang", HANG.html, HANG.css);
    give("board", LINES, ".card { width: 900px; height: 300px; background: green }");
    const page = await open("", await hung());
    show("hang", "board");
    await ready("hang");
    await ready("board");
    // Fine as a cheer: that is what makes it hard to notice.
    play("cheer", "hang", { ms: 1500 });
    await expect.poll(() => seen(page)).toEqual({ alerts: 1, builtIn: false, own: true });
    await expect.poll(async () => (await seen(page)).alerts, { timeout: 5_000 }).toBe(0);
    await record(page);
    play("paid", "hang", { alert: "donation", ms: 5000 });
    play("after", "board", { ms: 5000 });
    await expect.poll(() => status()?.looks.find((l) => l.look === "hang")?.state, { timeout: 15_000 }).toBe("stuck");
    await expect.poll(async () => (await seen(page)).alerts, { timeout: 15_000 }).toBe(0);
    const log = await recorded(page);
    const on = log.filter((l) => l.alerts > 0);
    const [first] = on;
    // A second is what a frame may take to answer; then the card is there, and for the rest of the alert.
    const card = on.find((l) => l.builtIn)!;
    expect(card.at - first!.at).toBeLessThan(LOOK_LIMITS.answer.lateMs + 900);
    expect(on.filter((l) => l.at > card.at && l.at < first!.at + 4_900).every((l) => l.builtIn)).toBe(true);
    // Both alerts were as long as they are, and the page never stood still for as long as the look hangs.
    expect(Math.abs(on.at(-1)!.at - first!.at - 10_000)).toBeLessThan(300);
    expect(Math.max(...log.slice(1).map((l, i) => l.at - log[i]!.at))).toBeLessThan(SLOW_PC ? 2_000 : 500);
    expect(status()!.cards.find((c) => c.play === "paid")).toMatchObject({ how: "broke", why: "time", length: 5000 });
    // The other look was stopped with it, and is back.
    await ready("board");
    play("next", "board", { ms: 1500 });
    await expect.poll(() => seen(page)).toEqual({ alerts: 1, builtIn: false, own: true });
  }, 60_000);

  it("is found out by the Studio's preview, which names the alert, with a cheer on show or the donation itself", async () => {
    give("hang", HANG.html, HANG.css);
    await open(PREVIEW, await hung());
    preview("hang");
    await expect.poll(() => tried("hang"), { timeout: 20_000 }).toEqual({ done: true, stuck: "donation", blank: [] });
    // The cheer is there again.
    await ready("hang");
    // What a look somebody else made is opened as: the donation itself is on show.
    give("again", HANG.html, HANG.css);
    preview("again", "donation");
    await expect.poll(() => tried("again")?.stuck, { timeout: 20_000 }).toBe("donation");
    expect(status()!.looks.find((l) => l.look === "again")!.state).toBe("stuck");
  }, 40_000);

  it("is found out though the frame it is tried in has no size until later, and is never told of it", async () => {
    give("late", HANG.html, HANG.css);
    const page = await open(PREVIEW, await hung());
    // As in a window whose picture isn't being drawn just then.
    await page.evaluate(() => {
      new MutationObserver((changes) => {
        for (const { addedNodes } of changes)
          for (const node of addedNodes) {
            const box = node.parentElement;
            if (!(node instanceof HTMLIFrameElement) || box?.style.visibility !== "hidden") continue;
            box.style.display = "none";
            setTimeout(() => (box.style.display = ""), 700);
          }
      }).observe(document.body, { childList: true, subtree: true });
    });
    preview("late");
    await expect.poll(() => tried("late"), { timeout: 12_000 }).toEqual({ done: true, stuck: "donation", blank: [] });
    // The one on show was stopped with it, and is drawn again.
    await expect.poll(() => page.locator(".ss-anim__under[data-covered]").count(), { timeout: 5_000 }).toBeGreaterThan(0);
  }, 40_000);

  it("has said it is playing before it stops a page that shares its process, which is how the Core finds it (silence.ts)", async () => {
    give("hang", HANG.html, HANG.css);
    const page = await open("", await hung("--disable-features=IsolateSandboxedIframes"));
    show("hang");
    await ready("hang");
    expect(status()!.looks[0]!.playing).toBeUndefined();
    play("paid", "hang", { alert: "donation", ms: 5000 });
    await expect.poll(() => status()?.looks[0]?.playing, { timeout: 5_000 }).toBe(true);
    const answers = page.evaluate(() => "moves").catch(() => "gone");
    expect(await Promise.race([answers, new Promise((done) => setTimeout(done, 7_000, "stands still"))])).toBe("stands still");
    // Nothing more was heard of it: this is its last word.
    expect(status()!.looks[0]).toMatchObject({ look: "hang", state: "ready", playing: true });
  }, 60_000);
});

/** A look on the Studio's preview as a cheer, measured, and tried as a donation, a raid and a cheer. */
function preview(id: string, alert: "cheer" | "donation" = "cheer") {
  const values = { user: "Wren", amount: "500", bits: "500", message: "gg" };
  const play = { id: "sample", animation: "clean-cheer", lane: "alerts", variables: values, text: {}, durationMs: 4000 };
  const as = (alert: string, user = "Wren") => ({ alert, values: { ...values, user }, title: user, main: "gave £5.00", second: "gg", lengthMs: 6000 });
  const tries = [as("donation"), as("donation", "the_one_who_builds_in_ra1n"), as("raid"), as("cheer")];
  const cardSample = { play, alert, variation: null, values, look: { ...look(id), measure: true }, tries, at: 1000, playing: false, turn: ++n };
  const { layout } = state([]);
  const [stage] = layout.widgets;
  expect(server.publishState(LOOK_PREVIEW_OVERLAY, { layout: { ...layout, widgets: [{ ...stage, live: { look: "clean", cardSample } }] } })).toMatchObject({
    ok: true,
  });
}
const tried = (id: string): AlertsTried | undefined => status()?.looks.find((l) => l.look === id)?.measured?.alerts;

describe("an alert nobody can see in its look (decision 72)", () => {
  /** Each is fine as a cheer, and passes the checker. */
  const HIDDEN: Readonly<Record<string, string>> = {
    "isn't displayed": "body.donation { display: none !important }",
    "is hidden": ".donation .card { visibility: hidden }",
    "is see-through": ".donation .card { opacity: 0 }",
    "is see-through by a filter": ".donation .card { filter: opacity(0) }",
    "has see-through words": ".donation .card { color: transparent }",
    "has words that are nearly see-through": ".donation .card { color: rgba(255, 255, 255, 0.02) }",
    "has them so in another way of writing colours": ".donation .card { color: oklch(0.9 0.1 90 / 2%) }",
    "has words of no size, and others in their place":
      '.donation .card { font-size: 0 } .donation b::after { content: "BigSpender gave £500"; font-size: 40px }',
    "is outside the box": ".donation .card { transform: translateX(2000px) }",
    "is far to the left": ".donation .card { position: absolute; left: -9999px }",
    "has its words pushed out": ".donation .card { text-indent: -9999px; white-space: nowrap; overflow: hidden } .donation s { display: none }",
    "is cut to nothing": ".donation .card { height: 0; overflow: hidden; border: 0 }",
    "is clipped away": ".donation .card { clip-path: inset(50%) }",
    "is made tiny": ".donation .card { transform: scale(.01) }",
  };
  const CARD = ".card { width: 900px; height: 300px; font-size: 40px; background: rgb(0, 90, 0); color: white } ";

  it("has the built-in card within the same alert, whichever way it is hidden, and only in that kind", async () => {
    const page = await open();
    for (const [i, [name, css]] of Object.entries(HIDDEN).entries()) {
      give(`x${i}`, LINES, CARD + css);
      show(`x${i}`);
      await ready(`x${i}`);
      if (i === 0) {
        play("cheer", "x0", { ms: 1500 });
        await expect.poll(() => seen(page)).toEqual({ alerts: 1, builtIn: false, own: true });
        await expect.poll(async () => (await seen(page)).alerts, { timeout: 4_000 }).toBe(0);
        expect(status()?.cards.filter((c) => c.play === "cheer")).toEqual([]);
      }
      play(`d${i}`, `x${i}`, { alert: "donation", ms: 4000 });
      await expect.poll(() => status()?.cards.at(-1)?.play, { timeout: 4_000, message: name }).toBe(`d${i}`);
      const said = status()!.cards.at(-1)!;
      expect([said.how, said.until < 1_500], name).toEqual(["unseen", true]);
      await expect.poll(() => seen(page)).toMatchObject({ alerts: 1, builtIn: true });
      send("overlay.animation.stop", { id: `d${i}` });
      await expect.poll(async () => (await seen(page)).alerts).toBe(0);
      // Known now: the next donation has the built-in card from its first moment.
      if (i > 0) continue;
      await record(page);
      play("again", `x${i}`, { alert: "donation", ms: 1500 });
      await expect.poll(async () => (await seen(page)).alerts).toBe(1);
      await expect.poll(async () => (await seen(page)).alerts, { timeout: 4_000 }).toBe(0);
      expect(status()!.cards.at(-1)).toMatchObject({ play: "again", how: "unseen", until: 0 });
    }
  }, 90_000);

  it("is named by the Studio's preview, which tries every kind", async () => {
    await open(PREVIEW);
    give("shy", LINES, CARD + HIDDEN["isn't displayed"]!);
    give("long", LINES, `${CARD}.long-name .card { opacity: 0 }`);
    give("fine", LINES, `${CARD}.card { animation: in 2s both } @keyframes in { from { opacity: 0 } }`);
    for (const [id, blank] of [
      ["shy", ["donation"]],
      ["long", ["donation"]],
      ["fine", []],
    ] as const) {
      preview(id);
      await expect.poll(() => tried(id), { timeout: 10_000 }).toEqual({ done: true, stuck: null, blank });
    }
  }, 40_000);

  /** Each can be seen, sooner or later or in its own way. */
  const FINE: Readonly<Record<string, string>> = {
    "fades in slowly": ".card { animation: a 2.4s both } @keyframes a { from { opacity: 0 } }",
    "waits, then slides in": ".card { animation: a 1s 1.2s both } @keyframes a { from { transform: translateX(1500px) } }",
    "opens like a curtain": ".card { animation: a 2s both } @keyframes a { from { clip-path: inset(0 50%) } to { clip-path: inset(0) } }",
    "blinks for ever": ".card { animation: a .6s steps(1) infinite } @keyframes a { 50% { opacity: 0 } }",
    "scrolls through": ".card { animation: a 4s linear infinite } @keyframes a { from { transform: translateX(960px) } to { transform: translateX(-960px) } }",
    "grows its words one by one":
      ".card b { display: inline-block; overflow: hidden; white-space: nowrap; animation: a 2s steps(8) both } @keyframes a { from { width: 0 } }",
    "has a picture's colours in its words":
      ".card { color: transparent; background: linear-gradient(red, gold); -webkit-background-clip: text; background-clip: text }",
    "shows only who it is": ".card i, .card p, .card s { display: none }",
    "is half out of its box": ".card { transform: translateX(450px) }",
    "goes out half-way": ".card { animation: a .5s 2.2s both } @keyframes a { to { opacity: 0 } }",
    "is outlined only": ".card { color: transparent; -webkit-text-stroke: 1px white }",
    "is in a box that is cut": ".card { overflow: hidden; border-radius: 40px; clip-path: polygon(0 0, 100% 0, 95% 100%, 5% 100%) }",
  };
  it("is never one that comes in slowly, moves, or is drawn in a way of its own: the built-in card doesn't show for a moment", async () => {
    const page = await open();
    const all = [
      ...Object.entries(FINE).map(([name, css]) => ({ name, html: LINES, css: CARD + css })),
      ...ALERT_LOOK_SETS.map((set) => ({ name: `the ${set} card`, ...builtInLook("alert", set) })),
    ].map((l, i) => ({ ...l, id: `f${i}` }));
    for (const { id, html, css } of all) give(id, html, css);
    // No more on a slow computer than are reported, so that each built-in card there has its reason to show.
    const atOnce = SLOW_PC ? Math.min(LOOK_LIMITS.alerts.ready, ALERT_REPORTS_MAX.cards) : LOOK_LIMITS.alerts.ready;
    for (let from = 0; from < all.length; from += atOnce) {
      const some = all.slice(from, from + atOnce);
      show(...some.map(({ id }) => id));
      for (const { id } of some) await ready(id);
      await page.evaluate(() => {
        const bad: string[] = [];
        Object.assign(window, { bad });
        const tick = () => {
          for (const e of document.querySelectorAll<HTMLElement>(".ss-anim__under"))
            if (getComputedStyle(e).visibility === "visible" && Number(getComputedStyle(e).opacity) > 0.01)
              bad.push(e.closest<HTMLElement>(".ss-anim[data-play]")?.dataset.play ?? "?");
          requestAnimationFrame(tick);
        };
        tick();
      });
      for (const { id } of some) play(id, id, { alert: "donation", together: true, ms: 5000 });
      await expect.poll(async () => (await seen(page)).alerts).toBe(some.length);
      await expect.poll(async () => (await seen(page)).alerts, { timeout: 8_000 }).toBe(0);
      const flashed = new Set(await page.evaluate(() => (window as unknown as { bad: string[] }).bad));
      const named = (ids: readonly string[]) => some.filter(({ id }) => ids.includes(id)).map(({ name }) => name);
      const wrong = () => {
        const cards = status()?.cards ?? [];
        // Too slow to draw it in time, the built-in card is right to come, and is said to be there for that.
        const excused = SLOW_PC ? cards.filter((c) => c.how !== "unseen").map((c) => c.play) : [];
        return [named([...flashed].filter((id) => !excused.includes(id))), named(cards.filter((c) => c.how === "unseen").map((c) => c.play))];
      };
      // The page says why a moment after the card has gone.
      await expect.poll(wrong).toEqual([[], []]);
    }
  }, 90_000);
});

describe("an alert's own look, in a real browser", () => {
  it("is drawn where the card is, through its three moments, and nothing is left of it afterwards", async () => {
    give(
      "board",
      LINES,
      `.card { width: 900px; height: 300px; background: rgb(0, 200, 0) } .coming-in .t { animation: in var(--alert-in) both } @keyframes in { from { opacity: 0 } }`,
    );
    const page = await open();
    show("board");
    await ready("board");
    const frame = frameOf(page, "board");
    expect(await frame.evaluate(() => getComputedStyle(document.documentElement).display)).toBe("none");
    await frame.evaluate(() => {
      const log: [string, number][] = [];
      Object.assign(window, { log });
      const from = performance.now();
      new MutationObserver(() =>
        log.push([["coming-in", "on-show", "going-out"].filter((c) => document.body.classList.contains(c)).join(), performance.now() - from]),
      ).observe(document.body, { attributes: true, attributeFilter: ["class"] });
    });
    play("a", "board", { ms: 3000 });
    await expect.poll(() => frame.evaluate(() => document.body.className)).toContain("on-show");
    expect(
      await frame.evaluate(() => {
        const of = getComputedStyle(document.documentElement);
        return {
          words: document.body.innerText.replace(/\s+/g, " ").trim(),
          classes: [...document.body.classList].sort(),
          times: ["--alert-length", "--alert-in", "--alert-out", "--number"].map(
            (v) => of.getPropertyValue(v) || getComputedStyle(document.body).getPropertyValue(v),
          ),
          box: [innerWidth, innerHeight],
        };
      }),
    ).toEqual({
      words: "WrenCheered 500 bits gg Wren500",
      classes: ["at-top", "cheer", "has-message", "on-show", "variation-2"],
      times: ["3s", "0.48s", "0.56s", "500"],
      box: [960, 360],
    });
    expect(await seen(page)).toEqual({ alerts: 1, builtIn: false, own: true });
    // In the middle at the top, where Clean's card is: 900 px of the canvas's 1920 wide.
    // Waited for: a slow computer may still be drawing the last of its way in.
    const box = () =>
      page.locator(".ss-anim-look.is-on iframe").evaluate((e) => {
        const { x, width, height } = e.getBoundingClientRect();
        return [x, width, height].map(Math.round);
      });
    await expect.poll(box).toEqual([480, 960, 360]);
    await expect.poll(() => seen(page), { timeout: 5_000 }).toEqual({ alerts: 0, builtIn: false, own: false });
    const log = await frame.evaluate(() => (window as unknown as { log: [string, number][] }).log);
    const moments = log.filter(([m], i) => m !== "" && m !== log[i - 1]?.[0]);
    expect(moments.map(([m]) => m)).toEqual(["coming-in", "on-show", "going-out"]);
    expect(Math.abs(moments[2]![1] - moments[0]![1] - 2440)).toBeLessThan(150);
    expect(await frame.evaluate(() => getComputedStyle(document.documentElement).display)).toBe("none");
    expect([outside(), obs, status()?.cards]).toEqual([[], [], []]);
  }, 30_000);

  it("writes whatever a viewer is called or sends as those very letters", async () => {
    give("board", LINES);
    const page = await open();
    show("board");
    await ready("board");
    for (const [i, name] of HOSTILE_NAMES.entries()) {
      play(`n${i}`, "board", { user: name, message: name });
      const frame = frameOf(page, "board");
      // As in the built-in card, on one line and with nothing that turns the words round.
      const asOneLine = oneLine(name).slice(0, 500).trim();
      await expect.poll(() => frame.evaluate(() => document.querySelector("p")!.textContent)).toBe(asOneLine);
      expect(await frame.evaluate(() => [document.querySelectorAll("body *").length, "__ran" in window])).toEqual([5, false]);
      send("overlay.animation.stop", { id: `n${i}` });
      await expect.poll(async () => (await seen(page)).alerts).toBe(0);
    }
    expect([outside(), obs, await page.evaluate(() => "__ran" in window)]).toEqual([[], [], false]);
  }, 40_000);

  it("lets no hostile look do anything, ready or playing, with the checker switched off", async () => {
    const page = await open();
    // First that this test would see it: the same in a frame with neither wall, which asks for a picture from outside.
    await page.route("**/look/open/", (route) =>
      route.fulfill({ contentType: "text/html", body: `<body>${HOSTILE_LOOKS[0]!.html!}<img src="http://evil.test/p.png">` }),
    );
    await page.evaluate(() => {
      const frame = document.createElement("iframe");
      frame.src = "/look/open/";
      document.body.append(frame);
    });
    await expect.poll(() => page.evaluate(() => "__ran" in window)).toBe(true);
    await expect.poll(() => [outside().length, obs.length]).toEqual([1, 1]);
    await page.reload();
    [asked, obs] = [[], []];
    for (const [i, { html = "<p>{title}</p>", css = "" }] of HOSTILE_LOOKS.entries()) give(`h${i}`, html, css);
    const all = HOSTILE_LOOKS.map((h, i) => ({ name: h.name, id: `h${i}` }));
    for (let from = 0; from < all.length; from += LOOK_LIMITS.alerts.ready) {
      const some = all.slice(from, from + LOOK_LIMITS.alerts.ready);
      show(...some.map(({ id }) => id));
      for (const { id } of some) await ready(id);
      for (const { id } of some) play(id, id, { together: true });
      await expect.poll(async () => (await seen(page)).alerts).toBe(some.length);
      await page.waitForTimeout(150);
      for (const { id, name } of some) {
        const inside = await frameOf(page, id).evaluate(() => ({
          ran: "__ran" in window,
          bad: document.body.querySelectorAll("script,style,iframe,object,embed,meta,base,link,form,video,audio,template").length,
        }));
        expect(inside, name).toEqual({ ran: false, bad: 0 });
      }
      for (const { id } of some) send("overlay.animation.stop", { id });
      await expect.poll(() => seen(page)).toEqual({ alerts: 0, builtIn: false, own: false });
    }
    expect([outside(), obs, await page.evaluate(() => "__ran" in window)]).toEqual([[], [], false]);
  }, 90_000);

  it("gives way to the built-in card at the same moment when its frame goes, and the alert ends when it would have", async () => {
    give("board", LINES, ".card { width: 900px; height: 300px; background: green }");
    const page = await open();
    show("board");
    await ready("board");
    await page.evaluate(() => {
      const log: { at: number; alerts: number; builtIn: boolean; covered: boolean }[] = [];
      Object.assign(window, { log });
      const tick = () => {
        const under = document.querySelector<HTMLElement>(".ss-anim__under");
        log.push({
          at: performance.now(),
          alerts: document.querySelectorAll(".ss-anim[data-play]").length,
          builtIn: under !== null && Number(getComputedStyle(under).opacity) > 0.99,
          covered: under?.dataset.covered !== undefined,
        });
        requestAnimationFrame(tick);
      };
      tick();
    });
    play("a", "board", { ms: 3000 });
    play("b", "board", { ms: 1500 });
    await page.waitForTimeout(1200);
    expect(await seen(page)).toEqual({ alerts: 1, builtIn: false, own: true });
    // It never can, but if it did: anywhere else is another page.
    await page.locator(".ss-anim-look.is-on iframe").evaluate((f: HTMLIFrameElement) => (f.src = `${f.src}?again`));
    await expect.poll(() => seen(page)).toEqual({ alerts: 1, builtIn: true, own: false });
    await expect.poll(async () => (await seen(page)).alerts, { timeout: 6_000 }).toBe(0);
    const log = await page.evaluate(() => (window as unknown as { log: { at: number; alerts: number; builtIn: boolean; covered: boolean }[] }).log);
    const on = log.filter((l) => l.alerts > 0);
    // In the very frame its look let go of it the built-in card is all there: it doesn't fade in over nothing.
    expect(on[0]).toMatchObject({ builtIn: false, covered: true });
    expect(on.find((l) => !l.covered)).toMatchObject({ builtIn: true });
    // Both alerts, one after the other, and never none or two between them.
    expect(Math.abs(on.at(-1)!.at - on[0]!.at - 4500)).toBeLessThan(200);
    expect([Math.max(...on.map((l) => l.alerts)), log.slice(log.indexOf(on[0]!), log.indexOf(on.at(-1)!)).every((l) => l.alerts > 0)]).toEqual([1, true]);
    const cards = status()!.cards;
    expect(cards[0]).toMatchObject({ play: "a", how: "broke", why: "gone", length: 3000 });
    expect(cards[1]).toMatchObject({ play: "b", how: "late" });
  }, 30_000);

  it("stands at any moment on the Studio's preview, moves to another, and measures itself half-way through (S-O67)", async () => {
    give(
      "board",
      LINES,
      `body { place-content: start } .card { position: relative; width: 900px; height: 300px; background: green }
.t { position: absolute; left: 0; animation: cross var(--alert-length) linear both } @keyframes cross { to { transform: translateX(400px) } }
.going-out .card { animation: go var(--alert-out) linear both } @keyframes go { to { opacity: 0 } }`,
      { inMs: 300, outMs: 1000 },
    );
    give("wide", "<b>{title}</b>", "b { display: block; width: 1100px; height: 20px; background: red } body { place-content: start; justify-items: start }");
    give("shy", "<b>{title}</b>", ".on-show b { opacity: 0 }");
    const page = await open(PREVIEW);
    const values = { user: "Wren", amount: "500", bits: "500", message: "gg" };
    const at = (id: string, ms: number, turn: number, playing = false) => {
      const play = { id: "sample", animation: "clean-cheer", lane: "alerts", variables: values, text: {}, durationMs: 4000 };
      const cardSample = { play, alert: "cheer", variation: null, values, look: { ...look(id), measure: true }, at: ms, playing, turn };
      const { layout } = state([]);
      const [stage] = layout.widgets;
      expect(server.publishState(LOOK_PREVIEW_OVERLAY, { layout: { ...layout, widgets: [{ ...stage, live: { look: "clean", cardSample } }] } })).toMatchObject({
        ok: true,
      });
    };
    const now = (id: string) =>
      frameOf(page, id).evaluate(() => ({
        x: Math.round(new DOMMatrix(getComputedStyle(document.querySelector(".t")!).transform).e),
        fades: Number(getComputedStyle(document.querySelector(".card")!).opacity).toFixed(2),
        moment: document.body.className.replace(/cheer|has-message|at-top/g, "").trim(),
      }));
    at("board", 1000, 1);
    await expect.poll(async () => (await seen(page)).own, { timeout: 10_000 }).toBe(true);
    await expect.poll(() => now("board")).toEqual({ x: 100, fades: "1.00", moment: "on-show" });
    await expect.poll(() => status()?.looks[0]?.measured, { timeout: 5_000 }).toMatchObject({ cut: 0, blank: false });
    // How smoothly it moves was counted by playing it, and it is back where it was.
    await expect.poll(() => status()?.looks[0]?.measured?.moves, { timeout: 10_000 }).toBeDefined();
    expect(await now("board")).toEqual({ x: 100, fades: "1.00", moment: "on-show" });
    at("board", 3500, 2);
    await expect.poll(() => now("board")).toEqual({ x: 350, fades: "0.50", moment: "going-out" });
    at("board", 0, 3);
    await expect.poll(() => now("board")).toEqual({ x: 0, fades: "1.00", moment: "coming-in" });
    // Played from there it goes to its end and stays.
    at("board", 2800, 4, true);
    await expect.poll(() => now("board"), { timeout: 5_000 }).toMatchObject({ fades: "0.00", moment: "going-out" });
    at("wide", 200, 5);
    await expect.poll(() => status()?.looks.find((l) => l.look === "wide")?.measured, { timeout: 10_000 }).toMatchObject({ cut: 140, blank: false });
    at("shy", 200, 6);
    await expect.poll(() => status()?.looks.find((l) => l.look === "shy")?.measured, { timeout: 10_000 }).toMatchObject({ blank: true });
  }, 40_000);

  it("is gone at once with Skip and with the panic button", async () => {
    give("board", "<b></b>", "body { background: rgb(255, 0, 0) }", { inMs: 100, outMs: 100 });
    const page = await open();
    show("board");
    await ready("board");
    const pixel = async () => (await page.screenshot({ clip: { x: 940, y: 200, width: 4, height: 4 }, omitBackground: true })).toString("base64");
    const clear = await pixel();
    play("a", "board");
    await page.waitForTimeout(600);
    const red = await pixel();
    expect(red).not.toBe(clear);
    send("overlay.animation.stop", { id: "a" });
    await expect.poll(pixel, { timeout: 700 }).toBe(clear);
    play("b", "board");
    await expect.poll(pixel).toBe(red);
    server.publishState("overlay", state(["board"], { hidden: true }));
    await expect.poll(pixel).toBe(clear);
  });

  it("comes in and goes out by its own CSS when it has a way of its own, and the animation leaves it still", async () => {
    give("tear", "<b>{title}</b>", ".going-out b { animation: tear var(--alert-out) both } @keyframes tear { to { translate: 0 200px } }", {
      inMs: 200,
      outMs: 900,
    });
    const page = await open();
    show("tear");
    await ready("tear");
    play("a", "tear", { ms: 2500 });
    const box = page.locator(".ss-anim-look .ss-anim__box");
    await expect.poll(async () => (await seen(page)).own).toBe(true);
    // From its first moment: not faded in or moved by the animation.
    expect(await box.evaluate((e) => [getComputedStyle(e).opacity, getComputedStyle(e).scale, e.getAnimations().length])).toEqual(["1", "none", 0]);
    await expect.poll(() => frameOf(page, "tear").evaluate(() => document.body.classList.contains("going-out")), { timeout: 5_000 }).toBe(true);
    expect(await frameOf(page, "tear").evaluate(() => getComputedStyle(document.documentElement).getPropertyValue("--alert-out"))).toBe("0.9s");
    expect(await box.evaluate((e) => getComputedStyle(e).opacity)).toBe("1");
  });

  it("never has more than eight frames in a gift bomb played together, and one for a queue", async () => {
    give("board", LINES, ".card { width: 900px; height: 300px; background: green }");
    const page = await open();
    show("board");
    await ready("board");
    let most = 0;
    const count = async () => (most = Math.max(most, await page.locator("iframe").count()));
    for (let i = 0; i < 30; i++) {
      play(`g${i}`, "board", { together: true, ms: 2500 });
      await page.waitForTimeout(30);
      await count();
    }
    for (let i = 0; i < 10; i++) await page.waitForTimeout(100).then(count);
    expect(most).toBeLessThanOrEqual(LOOK_LIMITS.alerts.open);
    expect(most).toBeGreaterThan(1);
    await expect.poll(async () => (await seen(page)).alerts, { timeout: 8_000 }).toBe(0);
    expect(server.pages()[0]!.lastStatus!.errors).toEqual([]);
  }, 30_000);

  it.each(ALERT_LOOK_SETS)("draws the copy of %s's card with a long name and message, and nothing cut off", async (set) => {
    const { html, css } = builtInLook("alert", set);
    give(set, html, css);
    const page = await open();
    show(set);
    await ready(set);
    for (const [k, said] of [{}, { user: "the_one_who_builds_in_ra1n", message: "W".repeat(300) }].entries()) {
      play(`${set}-${k}`, set, said);
      await expect.poll(async () => (await seen(page)).own).toBe(true);
      await page.waitForTimeout(700);
      const card = await frameOf(page, set).evaluate(() => {
        // What the whole of it is in: every theme has a name of its own for that.
        const { left, top, right, bottom, width } = document.body.firstElementChild!.getBoundingClientRect();
        // Words made smaller to fit end in "…" once they would be too small to read (fit.ts). Room kept beside them is theirs too.
        const over = [...document.querySelectorAll<HTMLElement>(".main, .words, [data-fit]")].some(
          (e) =>
            e.scrollWidth > e.clientWidth + Math.max(1, parseFloat(getComputedStyle(e).paddingRight)) &&
            e.dataset.cut === undefined &&
            getComputedStyle(e).display !== "inline",
        );
        return { inside: left >= 0 && top >= 0 && right <= innerWidth && bottom <= innerHeight, wide: width > 200, over, words: document.body.innerText };
      });
      expect(card, String(k)).toMatchObject({ inside: true, wide: true, over: false });
      expect(card.words).not.toContain("{");
      send("overlay.animation.stop", { id: `${set}-${k}` });
      await expect.poll(async () => (await seen(page)).alerts).toBe(0);
    }
  });
});
