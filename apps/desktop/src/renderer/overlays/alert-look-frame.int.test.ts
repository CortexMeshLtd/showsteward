/**
 * An alert's own look as it is on stream (decision 72, S-O68, O-35): the real overlay page, animations and closed frames, from
 * the real overlay server, in a real Chromium. The checker is switched off (`looks` here serves anything), as in
 * widget-look-frame.int.test.ts, which tries the frame's walls themselves.
 *
 * Time is pretended (look-clock.test.ts): it goes on only in `forward` and `within`, a step for each picture the browser draws.
 */
import { copyFile, mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { chromium, type Browser, type BrowserContext, type BrowserServer, type Frame, type Page } from "@playwright/test";
import {
  ALERT_LOOK_SETS,
  alertCardNow,
  builtInThemeParts,
  LOOK_LIMITS,
  LOOK_PREVIEW_OVERLAY,
  oneLine,
  type AlertCardReport,
  type AlertLookReport,
  type AlertsTried,
  type AnimationPlayCard,
  type AnyAlertKey,
  type LookContent,
  type LookDocument,
  type LookFrame,
  type LookOver,
  type LookOverReport,
  type OverlayThemeId,
  type PlayerState,
} from "@showsteward/protocol";
import { build, type Rolldown } from "vite";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { forward, mayHang, picturesSettled, withPretendClock, within } from "./look-clock.test.js";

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
  previews(): {
    lastStatus: {
      errors: readonly string[];
      alertLooks?: { looks: readonly AlertLookReport[]; cards: readonly AlertCardReport[]; over?: LookOverReport };
    } | null;
  }[];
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
  await withPretendClock(context);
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

/** The page as the Studio's preview opens it. */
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
const stateOf = (id: string) => status()?.looks.find((l) => l.look === id)?.state;
const ready = (page: Page, id: string) => within(page, 10_000, () => expect(stateOf(id)).toBe("ready"));
const frameOf = (page: Page, id: string): Frame => page.frames().find((f) => f.url().includes(`/look/${id}/`))!;
const outside = () => asked.filter((url) => !url.startsWith(`http://127.0.0.1:${port}/`));
const stageThere = (page: Page) => within(page, 1_000, async () => expect(await page.locator(".ss-anim-stage").count()).toBe(1));
/** What only stops a test that has hung, and says nothing of how long it takes: that is up to the computer. */
const SAFETY_MS = 240_000;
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

const seenAs = (page: Page, now: { alerts: number; builtIn: boolean; own: boolean }, ms = 1_000) =>
  within(page, ms, async () => expect(await seen(page)).toEqual(now));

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

const allOver = (page: Page, ms: number) => within(page, ms, async () => expect((await seen(page)).alerts).toBe(0));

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

  const showsNow = (page: Page, now: { builtIn: boolean; own: boolean }) => within(page, 1_000, async () => expect(await shows(page)).toEqual(now));
  const showsOwn = (page: Page) => showsNow(page, { builtIn: false, own: true });

  it(
    "is drawn from its own HTML exactly where the built-in one is, in each corner, with a short name and the longest",
    async () => {
      giveSound();
      const page = await open();
      sounds(true);
      await ready(page, "sound");
      let n = 0;
      for (const user of ["tin_can_tom", "the_one_who_builds_in_ra1n"])
        for (const text of [`${user} played #baa`, `${user} played #baa and everybody in the whole village came to look at it`])
          for (const place of CORNERS) {
            hear(`s${++n}`, place, { user, text });
            await showsOwn(page);
            // Both have come in.
            await forward(page, 450);
            const builtIn = await page.locator(".ss-sound-alert .card").evaluate(rect);
            const box = await page.locator(".ss-sound-look").evaluate(rect);
            const [left, top, width, height] = await frameOf(page, "sound").locator(".card").evaluate(rect);
            const own = [box[0] + left, box[1] + top, width, height];
            for (const [i, at] of own.entries())
              expect(Math.abs(at - builtIn[i]!), `${place} ${text} ${JSON.stringify([own, builtIn])}`).toBeLessThanOrEqual(2);
            expect(await frameOf(page, "sound").locator(".line").textContent()).toBe(await page.locator(".ss-sound-alert .line").textContent());
          }
      expect(outside()).toEqual([]);
      expect(server.pages()[0]!.lastStatus!.errors.filter((e) => !e.includes("could not play"))).toEqual([]);
    },
    SAFETY_MS,
  );

  it(
    "puts HTML that says nothing of its place in the corner, where the built-in one is, and lets its own CSS put it elsewhere",
    async () => {
      giveSound({ html: "<div class='a'>{name}</div><div class='b'>{sound}</div>", css: "div { height: 40px }" });
      const page = await open();
      sounds(true);
      await ready(page, "sound");
      for (const [i, place] of CORNERS.entries()) {
        hear(`p${i}`, place);
        await showsOwn(page);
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
      await ready(page, "sound");
      hear("own", "top-right");
      await showsOwn(page);
      expect((await frameOf(page, "sound").locator(".a").evaluate(rect)).slice(0, 3)).toEqual([0, 0, 975]);
    },
    SAFETY_MS,
  );

  it.each(["marquee", "clean", "neon", "cosy"] as const)("has the edges, colours and font the built-in one has in a theme made from %s", async (from) => {
    giveSound(builtInLook("sound-alert", from));
    const page = await open();
    sounds(true, { look: from, accent: null, font: "theme", own: { parts: builtInThemeParts(from), picture: null, font: null } });
    await ready(page, "sound");
    hear("a", "top-left");
    await showsOwn(page);
    const how = (card: Element) => {
      const { borderTopWidth, borderTopStyle, borderTopColor, borderTopLeftRadius, boxShadow, textShadow, color, fontSize, fontWeight, lineHeight } =
        getComputedStyle(card);
      const { color: sound } = getComputedStyle([...card.querySelectorAll("*")].findLast((e) => e.textContent === "#baa")!);
      return { borderTopWidth, borderTopStyle, borderTopColor, borderTopLeftRadius, boxShadow, textShadow, color, fontSize, fontWeight, lineHeight, sound };
    };
    expect(await frameOf(page, "sound").locator(".card").evaluate(how)).toEqual(await page.locator(".ss-sound-alert .card").evaluate(how));
  });

  it(
    "writes a viewer's name and the streamer's words as those very letters, whatever they hold",
    async () => {
      giveSound({ html: '<p>{name}|{sound}|{line}</p><p each="piece">{words}</p>', css: "" });
      const page = await open();
      sounds(true);
      await ready(page, "sound");
      for (const [i, name] of HOSTILE_NAMES.entries()) {
        const user = name.slice(0, 100);
        hear(`h${i}`, "top", { user, text: `${user} played #baa`.slice(0, 280) });
        await within(page, 1_000, async () => expect(await frameOf(page, "sound").evaluate(() => document.body.textContent)).toContain(user));
        await picturesSettled(frameOf(page, "sound"));
        const inside = await frameOf(page, "sound").evaluate(() => ({
          elements: [...new Set([...document.body.querySelectorAll("*")].map((e) => e.localName))],
          attributes: [...new Set([...document.body.querySelectorAll("*")].flatMap((e) => e.getAttributeNames()))].filter((a) => a !== "class"),
          ran: "__ran" in window,
        }));
        expect(inside).toEqual({ elements: ["p"], attributes: [], ran: false });
      }
      expect([outside(), obs]).toEqual([[], []]);
      expect(await page.evaluate(() => "__ran" in window)).toBe(false);
    },
    SAFETY_MS,
  );

  it(
    "goes through its moments, leaves nothing behind, and gives the built-in one its place in the same moment when it fails",
    async () => {
      giveSound();
      const page = await open();
      sounds(true);
      await ready(page, "sound");
      const becomes = (classes: string, ms: number) =>
        within(page, ms, async () => expect(await frameOf(page, "sound").evaluate(() => document.body.className)).toBe(classes));
      hear("a", "bottom-left");
      await becomes("at-bottom coming-in", 1_000);
      await becomes("at-bottom on-show", 1_000);
      await becomes("at-bottom going-out", 3_000);
      await showsNow(page, { builtIn: false, own: false });
      expect(await frameOf(page, "sound").evaluate(() => [getComputedStyle(document.documentElement).display, document.body.innerText.trim()])).toEqual([
        "none",
        "",
      ]);
      // It goes somewhere, which is one way for it to fail.
      hear("b", "top-right");
      await showsOwn(page);
      await page.evaluate(() => (document.querySelector<HTMLIFrameElement>("iframe.ss-look")!.src += "?again"));
      await showsNow(page, { builtIn: true, own: false });
      expect(await page.locator(".ss-sound-alert .line").textContent()).toBe("tin_can_tom played #baa");
      await within(page, 1_000, () => expect(stateOf("sound")).toBe("undrawn"));
      // The theme has none any more: as it was before there were any.
      sounds(false);
      hear("c", "top-left");
      await showsNow(page, { builtIn: true, own: false });
      expect(await page.locator("iframe").count()).toBe(0);
    },
    SAFETY_MS,
  );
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

  it(
    "gives way to the built-in card within the same alert, and leaves the page and the other looks as they were",
    async () => {
      give("hang", HANG.html, HANG.css);
      give("board", LINES, ".card { width: 900px; height: 300px; background: green }");
      const page = await open("", await hung());
      show("hang", "board");
      await ready(page, "hang");
      await ready(page, "board");
      // Fine as a cheer: that is what makes it hard to notice.
      play("cheer", "hang", { ms: 1500 });
      await seenAs(page, { alerts: 1, builtIn: false, own: true });
      await allOver(page, 3_000);
      await record(page);
      await mayHang(page);
      play("paid", "hang", { alert: "donation", ms: 5000 });
      play("after", "board", { ms: 5000 });
      await within(page, 8_000, () => expect(stateOf("hang")).toBe("stuck"));
      await allOver(page, 12_000);
      const log = await recorded(page);
      const on = log.filter((l) => l.alerts > 0);
      const [first] = on;
      // A second is what a frame may take to answer; then the card is there, and for the rest of the alert.
      const card = on.find((l) => l.builtIn)!;
      expect(card.at - first!.at).toBeLessThan(LOOK_LIMITS.answer.lateMs + 900);
      expect(on.filter((l) => l.at > card.at && l.at < first!.at + 4_900).every((l) => l.builtIn)).toBe(true);
      // Both alerts were as long as they are. And the page never stood still with the look: it drew picture after picture, each of
      // which is a line here, from the look's last answer until the card was there, and went on.
      expect(Math.abs(on.at(-1)!.at - first!.at - 10_000)).toBeLessThan(300);
      expect(on.indexOf(card)).toBeGreaterThan(LOOK_LIMITS.answer.lateMs / 20);
      expect(status()!.cards.find((c) => c.play === "paid")).toMatchObject({ how: "broke", why: "time", length: 5000 });
      // The other look was stopped with it, and is back.
      await ready(page, "board");
      play("next", "board", { ms: 1500 });
      await seenAs(page, { alerts: 1, builtIn: false, own: true });
    },
    SAFETY_MS,
  );

  it(
    "is found out by the Studio's preview, which names the alert, with a cheer on show or the donation itself",
    async () => {
      give("hang", HANG.html, HANG.css);
      const page = await open(PREVIEW, await hung());
      await mayHang(page);
      preview("hang");
      await within(page, 20_000, () => expect(tried("hang")).toEqual({ done: true, stuck: "donation", blank: [] }));
      // The cheer is there again.
      await ready(page, "hang");
      // What a look somebody else made is opened as: the donation itself is on show.
      give("again", HANG.html, HANG.css);
      preview("again", "donation");
      await within(page, 20_000, () => expect(tried("again")?.stuck).toBe("donation"));
      expect(stateOf("again")).toBe("stuck");
    },
    SAFETY_MS,
  );

  it(
    "is found out though the frame it is tried in has no size until later, and is never told of it",
    async () => {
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
      await mayHang(page);
      preview("late");
      await within(page, 12_000, () => expect(tried("late")).toEqual({ done: true, stuck: "donation", blank: [] }));
      // The one on show was stopped with it, and is drawn again.
      await within(page, 5_000, async () => expect(await page.locator(".ss-anim__under[data-covered]").count()).toBeGreaterThan(0));
    },
    SAFETY_MS,
  );

  it(
    "has said it is playing before it stops a page that shares its process, which is how the Core finds it (silence.ts)",
    async () => {
      give("hang", HANG.html, HANG.css);
      const page = await open("", await hung("--disable-features=IsolateSandboxedIframes"));
      show("hang");
      await ready(page, "hang");
      expect(status()!.looks[0]!.playing).toBeUndefined();
      play("paid", "hang", { alert: "donation", ms: 5000 });
      // Time never gets there: the page stops on its way.
      const answers = forward(page, 5_000).then(
        () => "moves",
        () => "gone",
      );
      await expect.poll(() => status()?.looks[0]?.playing).toBe(true);
      // Another page of the same browser, in a process of its own, draws for seven seconds. This one says nothing all the while.
      const beside = await (await context.browser()!.newContext()).newPage();
      const drew = beside.evaluate(async () => {
        for (let i = 0; i < 420; i++) await new Promise(requestAnimationFrame);
        return "stands still";
      });
      expect(await Promise.race([answers, drew])).toBe("stands still");
      // Nothing more was heard of it: this is its last word.
      expect(status()!.looks[0]).toMatchObject({ look: "hang", state: "ready", playing: true });
    },
    SAFETY_MS,
  );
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

  it(
    "has the built-in card within the same alert, whichever way it is hidden, and only in that kind",
    async () => {
      const page = await open();
      for (const [i, [name, css]] of Object.entries(HIDDEN).entries()) {
        give(`x${i}`, LINES, CARD + css);
        show(`x${i}`);
        await ready(page, `x${i}`);
        if (i === 0) {
          play("cheer", "x0", { ms: 1500 });
          await seenAs(page, { alerts: 1, builtIn: false, own: true });
          await allOver(page, 3_000);
          expect(status()?.cards.filter((c) => c.play === "cheer")).toEqual([]);
        }
        play(`d${i}`, `x${i}`, { alert: "donation", ms: 4000 });
        await within(page, 4_000, () => expect(status()?.cards.at(-1)?.play, name).toBe(`d${i}`));
        const said = status()!.cards.at(-1)!;
        expect([said.how, said.until < 1_500], name).toEqual(["unseen", true]);
        await within(page, 1_000, async () => expect(await seen(page)).toMatchObject({ alerts: 1, builtIn: true }));
        send("overlay.animation.stop", { id: `d${i}` });
        await allOver(page, 1_000);
        // Known now: the next donation has the built-in card from its first moment.
        if (i > 0) continue;
        await record(page);
        play("again", `x${i}`, { alert: "donation", ms: 1500 });
        await within(page, 1_000, async () => expect((await seen(page)).alerts).toBe(1));
        await allOver(page, 3_000);
        expect(status()!.cards.at(-1)).toMatchObject({ play: "again", how: "unseen", until: 0 });
      }
    },
    SAFETY_MS,
  );

  it(
    "is named by the Studio's preview, which tries every kind",
    async () => {
      const page = await open(PREVIEW);
      give("shy", LINES, CARD + HIDDEN["isn't displayed"]!);
      give("long", LINES, `${CARD}.long-name .card { opacity: 0 }`);
      give("fine", LINES, `${CARD}.card { animation: in 2s both } @keyframes in { from { opacity: 0 } }`);
      for (const [id, blank] of [
        ["shy", ["donation"]],
        ["long", ["donation"]],
        ["fine", []],
      ] as const) {
        preview(id);
        await within(page, 10_000, () => expect(tried(id)).toEqual({ done: true, stuck: null, blank }));
      }
    },
    SAFETY_MS,
  );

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
  it(
    "is never one that comes in slowly, moves, or is drawn in a way of its own: the built-in card doesn't show for a moment",
    async () => {
      const page = await open();
      const all = [
        ...Object.entries(FINE).map(([name, css]) => ({ name, html: LINES, css: CARD + css })),
        ...ALERT_LOOK_SETS.map((set) => ({ name: `the ${set} card`, ...builtInLook("alert", set) })),
      ].map((l, i) => ({ ...l, id: `f${i}` }));
      for (const { id, html, css } of all) give(id, html, css);
      const atOnce = LOOK_LIMITS.alerts.open;
      for (let from = 0; from < all.length; from += atOnce) {
        const some = all.slice(from, from + atOnce);
        show(...some.map(({ id }) => id));
        for (const { id } of some) await ready(page, id);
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
        await within(page, 1_000, async () => expect((await seen(page)).alerts).toBe(some.length));
        await allOver(page, 7_000);
        const flashed = new Set(await page.evaluate(() => (window as unknown as { bad: string[] }).bad));
        const named = (ids: readonly string[]) => some.filter(({ id }) => ids.includes(id)).map(({ name }) => name);
        // The page says why a moment after the card has gone.
        await forward(page, 1_000);
        const unseen = (status()?.cards ?? []).filter((c) => c.how === "unseen").map((c) => c.play);
        expect([named([...flashed]), named(unseen)]).toEqual([[], []]);
      }
    },
    SAFETY_MS,
  );

  /** Seen for a while, but not around the middle of the alert: the built-in card finishes one of these, and is there from the start of none. */
  const AT_ITS_OWN_TIME: Readonly<Record<string, string>> = {
    "is gone after 1.2 s": ".card { animation: a .5s 1.2s both } @keyframes a { to { opacity: 0 } }",
    "comes in after 3.5 s": ".card { animation: a .3s 3.5s both } @keyframes a { from { opacity: 0 } }",
    "is there for its last second": ".card { opacity: 0 } .going-out .card { opacity: 1 }",
  };
  /** Looks at one out of sight, as the Core asks the page of the previews to, and gives back what it says it shows at no moment. */
  async function looksOver(page: Page, id: string, more: Partial<LookOver> = {}): Promise<LookOverReport> {
    const as = (kind: AnyAlertKey, variation: number | null = null, tier?: string) => ({
      ...{ kind, lengthMs: 6_000 },
      now: alertCardNow(
        { alert: kind, values: { user: "Wren", amount: "500", ...(tier ? { tier } : {}) } },
        { title: "Wren", main: "gave £5.00", second: "gg", variation },
      ),
    });
    const turn = ++n;
    const alerts = [as("donation"), as("cheer"), as("cheer", 3), ...[1, 2, 3].map((t) => as("subscription", null, `Tier ${t}`))];
    const lookOver: LookOver = { turn, look: look(id), theme: { look: "clean", accent: null, font: "theme" }, alerts, ...more };
    const { layout } = state([]);
    const [stage] = layout.widgets;
    const widget = { ...stage!, id: "look-over", live: { lookOver } };
    expect(server.publishState(LOOK_PREVIEW_OVERLAY, { layout: { ...layout, widgets: [widget] } })).toMatchObject({ ok: true });
    const said = () => server.previews()[0]?.lastStatus?.alertLooks?.over;
    await within(page, 30_000, () => expect(said()).toMatchObject({ turn, done: true }));
    return said()!;
  }

  it(
    "is found before there is an alert, whichever way it is hidden: only that kind, that size or that tier",
    async () => {
      const page = await open(PREVIEW);
      const found: Record<string, readonly string[]> = {};
      const all = {
        ...HIDDEN,
        size: ".cheer.variation-3 .card { opacity: 0 }",
        tier: ".tier-2 .card { display: none }",
        "every one": ".card { display: none }",
      };
      for (const [name, css] of Object.entries(all)) {
        give("typed", LINES, CARD + css);
        found[name] = (await looksOver(page, "typed")).hides;
        // Out of sight, and gone again.
        expect(await page.locator("iframe").count()).toBe(0);
      }
      expect(found).toEqual({
        ...Object.fromEntries(Object.keys(HIDDEN).map((name) => [name, ["donation *"]])),
        ...{ size: ["cheer variation-3"], tier: ["subscription tier-2"], "every one": ["donation *", "cheer *", "subscription *"] },
      });
    },
    SAFETY_MS,
  );

  it(
    "is never one that viewers see at any moment, when it is looked at out of sight",
    async () => {
      const page = await open(PREVIEW);
      const all = [
        ...Object.entries({ ...FINE, ...AT_ITS_OWN_TIME }).map(([name, css]) => ({ name, html: LINES, css: CARD + css })),
        ...ALERT_LOOK_SETS.map((set) => ({ name: `the ${set} card`, ...builtInLook("alert", set) })),
      ];
      const found: Record<string, unknown> = {};
      for (const { name, html, css } of all) {
        give("typed", html, css);
        const { hides, whole } = await looksOver(page, "typed");
        found[name] = [hides, whole];
      }
      expect(found).toEqual(Object.fromEntries(all.map(({ name }) => [name, [[], true]])));
    },
    SAFETY_MS,
  );

  it(
    "is looked for in every size a streamer has, however quickly they are tried",
    async () => {
      const page = await open(PREVIEW);
      const as = (variation: number) => ({
        ...{ kind: "cheer" as const, lengthMs: 6_000 },
        now: alertCardNow({ alert: "cheer", values: { user: "Wren", amount: "500" } }, { title: "Wren", main: "Cheered 500 bits", second: "", variation }),
      });
      give("typed", LINES, `${CARD}.cheer.variation-399 .card { opacity: 0 }`);
      const { hides, whole } = await looksOver(page, "typed", { alerts: Array.from({ length: 400 }, (_, i) => as(i + 1)) });
      expect([hides, whole]).toEqual([["cheer variation-399"], true]);
    },
    SAFETY_MS,
  );

  it(
    "is looked for at every moment of a sound's small alert too",
    async () => {
      const page = await open(PREVIEW);
      const sound = { user: "tin_can_tom", text: "tin_can_tom played #baa", name: "#baa", place: "top" };
      const found: Record<string, readonly string[]> = {};
      for (const [name, css] of Object.entries({
        nothing: ".card { opacity: 0 }",
        "early only": ".card { animation: a .2s .6s both } @keyframes a { to { opacity: 0 } }",
        "late only": ".card { opacity: 0 } .going-out .card { opacity: 1 }",
        fine: "",
      })) {
        const { html, css: own } = builtInLook("sound-alert");
        documents.set("typed", { type: "sound-alert", html, css: own + css, files: [] });
        found[name] = (await looksOver(page, "typed", { alerts: [], sound })).hides;
      }
      expect(found).toEqual({ nothing: [""], "early only": [], "late only": [], fine: [] });
    },
    SAFETY_MS,
  );
});

describe("an alert's own look, in a real browser", () => {
  it(
    "is drawn where the card is, through its three moments, and nothing is left of it afterwards",
    async () => {
      give(
        "board",
        LINES,
        `.card { width: 900px; height: 300px; background: rgb(0, 200, 0) } .coming-in .t { animation: in var(--alert-in) both } @keyframes in { from { opacity: 0 } }`,
      );
      const page = await open();
      show("board");
      await ready(page, "board");
      const frame = frameOf(page, "board");
      expect(await frame.evaluate(() => getComputedStyle(document.documentElement).display)).toBe("none");
      await frame.evaluate(() => {
        const log: [string, number][] = [];
        Object.assign(window, { log });
        new MutationObserver(() =>
          log.push([["coming-in", "on-show", "going-out"].filter((c) => document.body.classList.contains(c)).join(), performance.now()]),
        ).observe(document.body, { attributes: true, attributeFilter: ["class"] });
      });
      play("a", "board", { ms: 3000 });
      await within(page, 1_000, async () => expect(await frame.evaluate(() => document.body.className)).toContain("on-show"));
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
      // Waited for: it may still be drawing the last of its way in.
      const box = () =>
        page.locator(".ss-anim-look.is-on iframe").evaluate((e) => {
          const { x, width, height } = e.getBoundingClientRect();
          return [x, width, height].map(Math.round);
        });
      await within(page, 1_000, async () => expect(await box()).toEqual([480, 960, 360]));
      await seenAs(page, { alerts: 0, builtIn: false, own: false }, 4_000);
      const log = await frame.evaluate(() => (window as unknown as { log: [string, number][] }).log);
      const moments = log.filter(([m], i) => m !== "" && m !== log[i - 1]?.[0]);
      expect(moments.map(([m]) => m)).toEqual(["coming-in", "on-show", "going-out"]);
      expect(Math.abs(moments[2]![1] - moments[0]![1] - 2440)).toBeLessThan(150);
      expect(await frame.evaluate(() => getComputedStyle(document.documentElement).display)).toBe("none");
      expect([outside(), obs, status()?.cards]).toEqual([[], [], []]);
    },
    SAFETY_MS,
  );

  it(
    "writes whatever a viewer is called or sends as those very letters",
    async () => {
      give("board", LINES);
      const page = await open();
      show("board");
      await ready(page, "board");
      for (const [i, name] of HOSTILE_NAMES.entries()) {
        play(`n${i}`, "board", { user: name, message: name });
        const frame = frameOf(page, "board");
        // As in the built-in card, on one line and with nothing that turns the words round.
        const asOneLine = oneLine(name).slice(0, 500).trim();
        await within(page, 1_000, async () => expect(await frame.evaluate(() => document.querySelector("p")!.textContent)).toBe(asOneLine));
        await picturesSettled(frame);
        expect(await frame.evaluate(() => [document.querySelectorAll("body *").length, "__ran" in window])).toEqual([5, false]);
        send("overlay.animation.stop", { id: `n${i}` });
        await allOver(page, 1_000);
      }
      expect([outside(), obs, await page.evaluate(() => "__ran" in window)]).toEqual([[], [], false]);
    },
    SAFETY_MS,
  );

  it(
    "lets no hostile look do anything, ready or playing, with the checker switched off",
    async () => {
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
      for (let from = 0; from < all.length; from += LOOK_LIMITS.alerts.open) {
        const some = all.slice(from, from + LOOK_LIMITS.alerts.open);
        show(...some.map(({ id }) => id));
        for (const { id } of some) await ready(page, id);
        for (const { id } of some) play(id, id, { together: true });
        await within(page, 1_000, async () => expect((await seen(page)).alerts).toBe(some.length));
        await forward(page, 1_000);
        for (const { id, name } of some) {
          await picturesSettled(frameOf(page, id));
          const inside = await frameOf(page, id).evaluate(() => ({
            ran: "__ran" in window,
            bad: document.body.querySelectorAll("script,style,iframe,object,embed,meta,base,link,form,video,audio,template").length,
          }));
          expect(inside, name).toEqual({ ran: false, bad: 0 });
        }
        for (const { id } of some) send("overlay.animation.stop", { id });
        await seenAs(page, { alerts: 0, builtIn: false, own: false });
      }
      expect([outside(), obs, await page.evaluate(() => "__ran" in window)]).toEqual([[], [], false]);
    },
    SAFETY_MS,
  );

  it(
    "gives way to the built-in card at the same moment when its frame goes, and the alert ends when it would have",
    async () => {
      give("board", LINES, ".card { width: 900px; height: 300px; background: green }");
      const page = await open();
      show("board");
      await ready(page, "board");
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
      await forward(page, 1_200);
      expect(await seen(page)).toEqual({ alerts: 1, builtIn: false, own: true });
      // It never can, but if it did: anywhere else is another page.
      await page.locator(".ss-anim-look.is-on iframe").evaluate((f: HTMLIFrameElement) => (f.src = `${f.src}?again`));
      await seenAs(page, { alerts: 1, builtIn: true, own: false });
      await allOver(page, 5_000);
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
    },
    SAFETY_MS,
  );

  it(
    "stands at any moment on the Studio's preview, moves to another, and measures itself half-way through (S-O67)",
    async () => {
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
        expect(
          server.publishState(LOOK_PREVIEW_OVERLAY, { layout: { ...layout, widgets: [{ ...stage, live: { look: "clean", cardSample } }] } }),
        ).toMatchObject({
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
      await within(page, 10_000, async () => expect((await seen(page)).own).toBe(true));
      const stands = (id: string, there: object, ms = 1_000) => within(page, ms, async () => expect(await now(id)).toMatchObject(there));
      const measured = (id: string) => status()?.looks.find((l) => l.look === id)?.measured;
      await stands("board", { x: 100, fades: "1.00", moment: "on-show" });
      await within(page, 5_000, () => expect(measured("board")).toMatchObject({ cut: 0, blank: false }));
      // How smoothly it moves was counted by playing it, and it is back where it was.
      await within(page, 10_000, () => expect(measured("board")?.moves).toBeDefined());
      expect(await now("board")).toEqual({ x: 100, fades: "1.00", moment: "on-show" });
      at("board", 3500, 2);
      await stands("board", { x: 350, fades: "0.50", moment: "going-out" });
      at("board", 0, 3);
      await stands("board", { x: 0, fades: "1.00", moment: "coming-in" });
      // Played from there it goes to its end and stays.
      at("board", 2800, 4, true);
      await stands("board", { fades: "0.00", moment: "going-out" }, 5_000);
      at("wide", 200, 5);
      await within(page, 10_000, () => expect(measured("wide")).toMatchObject({ cut: 140, blank: false }));
      at("shy", 200, 6);
      await within(page, 10_000, () => expect(measured("shy")).toMatchObject({ blank: true }));
    },
    SAFETY_MS,
  );

  it("is gone at once with the panic button, to the last pixel", async () => {
    give("board", "<b></b>", "body { background: rgb(255, 0, 0) }", { inMs: 100, outMs: 100 });
    const page = await open();
    show("board");
    await ready(page, "board");
    const pixel = async () => (await page.screenshot({ clip: { x: 940, y: 200, width: 4, height: 4 }, omitBackground: true })).toString("base64");
    const clear = await pixel();
    play("a", "board");
    await forward(page, 600);
    expect(await pixel()).not.toBe(clear);
    server.publishState("overlay", state(["board"], { hidden: true }));
    await within(page, 50, async () => expect(await pixel()).toBe(clear));
  });

  it("comes in and goes out by its own CSS when it has a way of its own, and the animation leaves it still", async () => {
    give("tear", "<b>{title}</b>", ".going-out b { animation: tear var(--alert-out) both } @keyframes tear { to { translate: 0 200px } }", {
      inMs: 200,
      outMs: 900,
    });
    const page = await open();
    show("tear");
    await ready(page, "tear");
    play("a", "tear", { ms: 2500 });
    const box = page.locator(".ss-anim-look .ss-anim__box");
    await within(page, 1_000, async () => expect((await seen(page)).own).toBe(true));
    // From its first moment: not faded in or moved by the animation.
    expect(await box.evaluate((e) => [getComputedStyle(e).opacity, getComputedStyle(e).scale, e.getAnimations().length])).toEqual(["1", "none", 0]);
    await within(page, 3_000, async () => expect(await frameOf(page, "tear").evaluate(() => document.body.classList.contains("going-out"))).toBe(true));
    expect(await frameOf(page, "tear").evaluate(() => getComputedStyle(document.documentElement).getPropertyValue("--alert-out"))).toBe("0.9s");
    expect(await box.evaluate((e) => getComputedStyle(e).opacity)).toBe("1");
  });

  it(
    "never has more than eight frames in a gift bomb played together, and one for a queue",
    async () => {
      give("board", LINES, ".card { width: 900px; height: 300px; background: green }");
      const page = await open();
      show("board");
      await ready(page, "board");
      let most = 0;
      const count = async () => (most = Math.max(most, await page.locator("iframe").count()));
      for (let i = 0; i < 30; i++) {
        play(`g${i}`, "board", { together: true, ms: 2500 });
        await forward(page, 30);
        await count();
      }
      for (let i = 0; i < 10; i++) await forward(page, 100).then(count);
      expect(most).toBeLessThanOrEqual(LOOK_LIMITS.alerts.open);
      expect(most).toBeGreaterThan(1);
      await allOver(page, 5_000);
      expect(server.pages()[0]!.lastStatus!.errors).toEqual([]);
    },
    SAFETY_MS,
  );

  it.each(ALERT_LOOK_SETS)("draws the copy of %s's card with a long name and message, and nothing cut off", async (set) => {
    const { html, css } = builtInLook("alert", set);
    give(set, html, css);
    const page = await open();
    show(set);
    await ready(page, set);
    for (const [k, said] of [{}, { user: "the_one_who_builds_in_ra1n", message: "W".repeat(300) }].entries()) {
      play(`${set}-${k}`, set, said);
      await within(page, 1_000, async () => expect((await seen(page)).own).toBe(true));
      await forward(page, 700);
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
      await allOver(page, 1_000);
    }
  });
});

describe("a theme's own card", () => {
  const playing = async (animation: string) => {
    const page = await open();
    show();
    await stageThere(page);
    play("a", null, { animation });
    await within(page, 1_000, async () => expect(await page.locator(".ss-anim__box").count()).toBe(1));
    return page;
  };

  it("blinks as its theme says with Reduce flashing on, which is for steps the streamer's own animations take", async () => {
    const page = await playing("ammo-crate-big-cheer");
    const lamps = () =>
      page.evaluate(() => {
        const roots = [...document.querySelectorAll("*")].flatMap((e) => (e.shadowRoot ? [e.shadowRoot] : []));
        const flash = roots.flatMap((r) => r.getAnimations()).find((a) => (a as CSSAnimation).animationName === "flash");
        return flash ? (flash.effect as KeyframeEffect).getKeyframes().map((k) => k.easing) : null;
      });
    // The browser's own name for step-end.
    await within(page, 1_000, async () => expect(await lamps()).toEqual(["steps(1)", "steps(1)", "steps(1)"]));
  });

  it("goes from where it floats, and by no more than its way out says", async () => {
    const page = await playing("cosy-follow");
    // Its clock is put at one moment after another, so how quick the PC is makes no difference.
    const at = (moments: readonly number[]) =>
      page.locator(".ss-anim__box").evaluate((box, moments) => {
        const all = box.getAnimations();
        for (const a of all) a.pause();
        return moments.map((ms) => {
          for (const a of all) a.currentTime = ms;
          return parseFloat(getComputedStyle(box).translate.split(" ")[1] ?? "0");
        });
      }, moments);
    const [there, down, leaving, gone] = (await at([480, 4_480, 5_440, 5_999.9])) as [number, number, number, number];
    expect([there, down]).toEqual([0, 13.44]);
    // On its way up again when it starts to go, and 19.2 px above that at the end.
    expect(leaving).toBeGreaterThan(there);
    expect(leaving).toBeLessThan(down);
    expect(gone - leaving).toBeCloseTo(-19.2, 1);
  });
});

describe("an animation that isn't ShowSteward's own (decision 92)", () => {
  const document = (html: string, css: string) => ({
    ...{ format: "showsteward-animation", version: 3, kind: "html", id: "mine", name: "Mine", group: "mine", stage: { width: 1920, height: 1080 } },
    ...{ durationMs: 20_000, html, css },
  });
  const playMine = (id: string, html: string, css: string, user = "Wren") =>
    send("overlay.animation.play", {
      ...{ id, animation: "mine", document: document(html, css), lane: "alerts", variables: { user }, text: {}, durationMs: null, sound: null },
      ...{ together: false, test: false, tag: null, countdownTo: null },
    });

  it("is drawn and moves in a closed frame, its words are only text, and its effects are drawn", async () => {
    const page = await open();
    show();
    await stageThere(page);
    playMine(
      "m",
      '<p class="box" data-line="title">{user}</p><ss-effect kind="confetti" count="60" for="20s"></ss-effect>',
      ".box { position: absolute; margin: 0; width: 400px; height: 200px; background: rgb(255, 0, 0); animation: over 20s linear } @keyframes over { to { translate: 1000px } }",
      "<img src=x onerror=obsUsed()>",
    );
    const frame = page.locator("iframe.ss-closed");
    await within(page, 1_000, async () => expect(await frame.count()).toBe(1));
    expect(await frame.getAttribute("sandbox")).toBe("allow-same-origin");
    const now = () =>
      frame.evaluate((f: HTMLIFrameElement) => {
        const box = f.contentDocument!.querySelector<HTMLElement>(".box")!;
        const { backgroundColor, translate } = f.contentWindow!.getComputedStyle(box);
        return {
          words: box.textContent,
          inside: box.childElementCount,
          backgroundColor,
          at: parseFloat(translate),
          confetti: f.contentDocument!.querySelectorAll("ss-effect path").length,
        };
      });
    await within(page, 2_000, async () => expect((await now()).confetti).toBeGreaterThan(5));
    const first = await now();
    expect(first).toMatchObject({ words: "<img src=x onerror=obsUsed()>", inside: 0, backgroundColor: "rgb(255, 0, 0)" });
    // 1000 px in twenty seconds.
    await forward(page, 1_000);
    expect((await now()).at - first.at).toBeCloseTo(50, 0);
    expect([outside(), obs]).toEqual([[], []]);
    send("overlay.animation.stop", { id: "m" });
    await within(page, 1_000, async () => expect(await frame.count()).toBe(0));
  });

  it("runs nothing and asks for nothing, even one that the checker never saw", async () => {
    const page = await open();
    show();
    await stageThere(page);
    const frame = page.locator("iframe.ss-closed");
    const bad = '<p onclick="obsUsed()">Hello</p><script>obsUsed()</script><iframe src="https://example.com/"></iframe><img src="https://example.com/a.png">';
    playMine("bad", bad, 'p { background: url("https://example.com/b.png") }');
    await within(page, 1_000, async () => expect(await frame.count()).toBe(1));
    // And one that somehow had them would run nothing: its page's policy, and its sandbox.
    await frame.evaluate((f: HTMLIFrameElement) => {
      const doc = f.contentDocument!;
      const script = doc.createElement("script");
      script.textContent = "obsUsed()";
      const button = doc.createElement("button");
      button.setAttribute("onclick", "obsUsed()");
      doc.body.append(script, button, Object.assign(doc.createElement("img"), { src: "https://example.com/a.png" }));
      button.click();
    });
    // Each picture has been refused, and time goes on.
    await expect.poll(() => frame.evaluate((f: HTMLIFrameElement) => [...f.contentDocument!.images].every((image) => image.complete))).toBe(true);
    await forward(page, 1_000);
    expect([outside(), obs]).toEqual([[], []]);
  });
});
