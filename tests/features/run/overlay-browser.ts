/**
 * The real overlay page, for the scenarios about how the overlay looks: what fits, what is cut off, what can be read, what moves.
 * It is open in the run's own browser as OBS has it: for each of the overlay's sources in the pretend OBS, at that source's size, and
 * told as OBS tells it when its source goes on or off air (its eye, or another scene).
 *
 * How a scenario uses it: `@real-overlay` beside its level, and nothing else. Every other sentence about what is on stream goes on as
 * it does without (overlay-page.ts), and the sentences that look are in steps/shared/overlay-looks.ts, for a widget or an alert by any
 * of its names. A step of your own asks `world.realOverlay.words("Goal bar")`: every line of words that can be seen, with its place,
 * its size and the card it is on; or `picture("Goal bar")`.
 *
 * What is made up is said in overlay-in-page.mjs: its time, its connection, and that nothing of it is heard. It costs about a second.
 */
import { cp, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import type { BrowserContext, Clock, Frame, Page } from "@playwright/test";
import type { LookSheet } from "../../../apps/desktop/src/bridge/look-preview-api.js";
import { OVERLAY_PAGE_BUILD_FILE } from "../../../packages/protocol/src/index.js";
import { openObsSocket } from "../../../packages/core/src/overlay-server/testing.js";
import type { Alongside } from "../../../packages/core/src/ports/testing.js";
import { overlayInPage, type Box, type InOverlay, type LooksLike, type Moving, type Said, type SeenWords } from "./overlay-in-page.mjs";
import { PAGES } from "./pages.mjs";
import { theBrowser } from "./windows.js";
import type { World } from "./world.js";

/** Where the browser has it. At the Core's own address Chrome would also make a connection by itself, which it then never uses. */
const HOST = "overlay.showsteward.test";
const SITE = `https://${HOST}`;
/** What stays as it is for this long has come in, unless a line is still on its way; and all of it is there this soon. */
const [LOOK_MS, STANDS_MS, COMES_IN_MS] = [100, 500, 6_000];
const isSame = (one: readonly SeenWords[], other: readonly SeenWords[]): boolean => {
  const [a, b] = [one, other].map((all) => JSON.stringify(all.map(({ words, opacity }) => [words, opacity])));
  return a === b;
};
const GONE = /closed|destroyed|navigation|detached/i;
/** In the page: overlay-in-page.mjs. */
declare const overlayThere: InOverlay;

/** What the app's own browser says it is (Electron): the Core refuses the Studio's preview to a page in OBS. */
const NOT_OBS = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) ShowSteward Chrome/150.0.0.0 Electron/45.0.0 Safari/537.36";

/** A page of the overlay's that isn't on stream: the Studio's preview (look-preview.ts). */
export interface PageBeside {
  readonly page: RealOverlayPage;
  /** Once the page is at rest. False: that made something happen, so it is looked at again. */
  rested(): Promise<boolean>;
  /** What it was last told to draw, and how big each of it is. */
  sheet(): LookSheet | null;
}

/** The most it is moved at once. */
const STEP_MS = 250;
/** Every real overlay page of a scenario, moved with its pretend clock. */
export class RealOverlay implements Alongside {
  private readonly open = new Map<string, RealOverlayPage>();
  /** Those that aren't on stream: the one the Studio's previews are drawn by. */
  readonly beside = new Set<PageBeside>();
  /** The scenario has @real-overlay. */
  isUsed = false;
  /** Somebody who has less motion set on their computer: Windows' "Animation effects" are off. */
  lessMotion = false;
  /** Where this story's own page is, for one in which a newer ShowSteward brings a newer page. */
  folder: string | null = null;
  async hasItsOwn(folder: string): Promise<void> {
    this.folder ??= folder;
    await this.isBuild("the-one-before");
  }
  /** As ShowSteward's own page is built: it knows which one it is, and the file beside it says so too. */
  private async isBuild(build: string): Promise<void> {
    const [from, folder] = [path.join(PAGES, "overlay-page"), this.folder!];
    await cp(from, folder, { recursive: true });
    await writeFile(path.join(folder, "player.js"), `const __SHOWSTEWARD_PAGE_BUILD__ = "${build}";\n${await readFile(path.join(from, "player.js"), "utf8")}`);
    await writeFile(path.join(folder, OVERLAY_PAGE_BUILD_FILE), JSON.stringify({ build }));
  }
  /** A newer ShowSteward has taken the place of the one there was: the page finds it as it connects again. */
  async isUpdated(): Promise<void> {
    await this.isBuild("the-new-one");
    for (const page of this.open.values()) page.losesTouch();
  }

  constructor(readonly world: World) {}

  /** Addresses that aren't answered yet, or ever: the page goes on without them, and nothing waits for them. */
  private held: { what: RegExp; until: Promise<void>; goes: () => void } | null = null;
  holdsBack(what: RegExp): void {
    let goes = (): void => undefined;
    const until = new Promise<void>((resolve) => void (goes = resolve));
    this.held = { what, until, goes };
  }
  letsGo(): void {
    if (!this.held) throw new Error("Nothing is held back from the overlay");
    this.held.goes();
    this.held = null;
  }
  heldBack(address: string): Promise<void> | null {
    return this.held?.what.test(new URL(address).pathname) ? this.held.until : null;
  }

  get unrest(): string {
    return [...this.open.values()].flatMap(({ unrest }) => (unrest ? [`\nThe overlay isn't at rest: ${unrest}`] : [])).join("");
  }

  /** OBS has this page open, with a source as big as this. */
  opens(address: string, size: { width: number; height: number }): void {
    if (!this.isUsed || this.open.has(address)) return;
    const page = new RealOverlayPage(this.world, address, size);
    this.open.set(address, page);
    this.world.after(() => page.end());
  }
  closes(address: string): void {
    void this.open.get(address)?.end();
    this.open.delete(address);
  }
  isOnAir(address: string, on: boolean): void {
    this.open.get(address)?.isOnAir(on);
  }

  /** The same page, somewhere else than in OBS. */
  opensBeside(address: string, size: { width: number; height: number }): RealOverlayPage {
    const page = new RealOverlayPage(this.world, address, size, NOT_OBS);
    this.world.after(() => page.end());
    return page;
  }

  /** What the page on air shows: the one the viewers see. */
  private async onAir(): Promise<RealOverlayPage> {
    if (!this.isUsed) throw new Error("How the overlay looks takes the real page: give the scenario @real-overlay");
    const pages = [...this.open.values()].filter((page) => page.isSeen);
    if (pages.length !== 1) throw new Error(`${pages.length} overlay pages are on air`);
    await this.world.time.settle();
    return pages[0]!;
  }
  /**
   * Every line of words viewers can see, or those of a widget or an animation by any of its names, once it has come in: its lines come
   * one after another, and a card with one still to come looks different from what the viewers will see.
   */
  async words(name?: string): Promise<SeenWords[]> {
    const { time } = this.world;
    let [now, stands] = [await this.wordsNow(name), 0];
    for (let waited = 0; stands < STANDS_MS && waited < COMES_IN_MS; waited += LOOK_MS) {
      await time.advance(LOOK_MS);
      const next = await this.wordsNow(name);
      stands = next.length > 0 && !next.some(({ comes }) => comes) && isSame(now, next) ? stands + LOOK_MS : 0;
      now = next;
    }
    if (stands < STANDS_MS) throw new Error(`${name ?? "The overlay"} has no words on stream that stay as they are:\n  ${this.world.overlay.inWords()}`);
    return now;
  }
  /** As they are at this moment, come in or not. */
  async wordsNow(name?: string): Promise<SeenWords[]> {
    const all = await (await this.onAir()).words();
    if (name === undefined) return all;
    return this.of(name, all);
  }
  /** Each has its connection to ShowSteward. */
  get isConnected(): boolean {
    return [...this.open.values()].every((page) => page.isConnected);
  }
  /** What moves of this now, by its animations and for how long each goes on, in ms. */
  async moving(name: string): Promise<number[]> {
    return this.of(name, await (await this.onAir()).moving()).map(({ ms }) => ms);
  }
  /** Those that are in this widget or animation. */
  private of<T extends Pick<SeenWords, "widget" | "play">>(name: string, all: readonly T[]): T[] {
    const wanted = this.world.overlay.called(name);
    if (wanted.length === 0) throw new Error(`"${name}" isn't on stream. What is:\n  ${this.world.overlay.inWords()}`);
    // An alert with HTML of its own is drawn beside the element that has its id: of those the page says only which stage they are on.
    const onStage = (stage: string | null) => this.world.overlay.shows().filter((one) => one.play && one.widget?.id === stage);
    return all.filter(({ widget, play }) => {
      if (play !== null || onStage(widget).length === 0) return wanted.some((one) => (one.play ? one.play.id === play : one.widget?.id === widget));
      if (!wanted.some((one) => one.play && one.widget?.id === widget)) return false;
      if (onStage(widget).length > 1) throw new Error("Two with HTML of their own play at once, and the page doesn't say which words are whose");
      return true;
    });
  }
  /** What a theme's HTML has under this selector and can be seen, with these of its style: a badge that is a picture or a word, a border. */
  async looksLike(selector: string, style: readonly string[] = []): Promise<LooksLike[]> {
    return (await this.onAir()).looksLike(selector, style);
  }
  /** How well each of these stands out from what is behind it, 1 to 21. */
  async contrasts(words: readonly SeenWords[]): Promise<number[]> {
    return (await this.onAir()).contrasts(words.map(({ boxes }) => boxes[0]!));
  }
  /** Whether alerts are drawn over what plays full screen, a replay too; null while nothing does. */
  async alertsAreInFront(): Promise<boolean | null> {
    return (await this.onAir()).alertsAreInFront();
  }
  async picture(): Promise<Buffer> {
    return (await this.onAir()).picture();
  }
  /** For whoever looks into a scenario that failed. */
  async pictures(name: (n: number) => string): Promise<string[]> {
    const files = [];
    for (const [i, page] of this.all().entries()) if (await page.picture(name(i + 1)).catch(() => null)) files.push(name(i + 1));
    return files;
  }

  private all(): RealOverlayPage[] {
    return [...this.open.values(), ...[...this.beside].map(({ page }) => page)];
  }
  async rest(still: boolean): Promise<boolean> {
    const all = await Promise.all(this.all().map((page) => page.rest(still)));
    if (!all.every(Boolean)) return false;
    const rested = await Promise.all([...this.beside].map((one) => one.rested()));
    return rested.every(Boolean);
  }
  async move(ms: number, leap = false): Promise<void> {
    await Promise.all(this.all().map((page) => page.move(ms, leap)));
  }
  step(): number {
    return this.all().length > 0 ? STEP_MS : Infinity;
  }
}

export class RealOverlayPage {
  isSeen = true;
  private readonly sockets = new Map<number, ReturnType<typeof openObsSocket>>();
  private readonly giving = new Set<Promise<unknown>>();
  private readonly loading = new Set<unknown>();
  /** Over only once the page has read the answer or let go of it. */
  private readonly answered = new WeakSet<object>();
  private readonly origin: string;
  private readonly opened: Promise<Page>;
  private context: BrowserContext | null = null;
  private clock: Clock | null = null;
  /** What it has said that has come in here, and all that goes between the two. */
  private came = 0;
  private traffic = 0;
  /** What everything was like at the last look: at rest is when nothing has come of it since. */
  private before = "";
  private quietAt = -1;

  constructor(
    private readonly world: World,
    address: string,
    size: { width: number; height: number },
    private readonly browser?: string,
  ) {
    this.origin = new URL(address).origin;
    this.opened = this.start(address, size);
    // Said where it is waited for: at rest.
    this.opened.catch(() => undefined);
  }

  private async start(address: string, size: { width: number; height: number }): Promise<Page> {
    const { world, origin } = this;
    const context = (this.context = await (
      await theBrowser()
    ).newContext({
      viewport: size,
      locale: "en-GB",
      timezoneId: "Europe/London",
      reducedMotion: world.realOverlay.lessMotion ? "reduce" : "no-preference",
    }));
    await context.exposeBinding("overlayPageSays", (_, said: Said) => this.hear(said));
    await context.route("**/*", async (route) => {
      const request = route.request();
      const url = new URL(request.url());
      // Twitch's pictures too: nothing of a scenario reaches the internet.
      if (url.origin !== SITE) return route.abort();
      await world.realOverlay.heldBack(request.url());
      const { range } = request.headers();
      // A look's own frame has no origin, and its fonts are asked for without one.
      const from = request.resourceType() === "font" && url.pathname.startsWith("/look/") ? "null" : origin;
      const answer = await fetch(url.href.replace(SITE, origin), { headers: { Origin: from, ...(range ? { Range: range } : {}) } }).catch(() => null);
      if (!answer) return route.abort();
      const { host } = new URL(origin);
      const headers = [...answer.headers].map(([name, value]) => [name, value.replaceAll(`http://${host}`, SITE).replaceAll(`ws://${host}`, `wss://${HOST}`)]);
      return route.fulfill({
        status: answer.status,
        headers: Object.fromEntries(headers) as Record<string, string>,
        body: Buffer.from(await answer.arrayBuffer()),
      });
    });
    await context.addInitScript(overlayInPage);
    await context.clock.install({ time: world.time.now() - 1 });
    await context.clock.pauseAt(world.time.now());
    await context.addInitScript("overlayThere.begins()");
    this.clock = context.clock;
    const page = await context.newPage();
    const { broken } = world.windows;
    page.on("pageerror", (err) => broken.push(`the overlay: ${err.message}`));
    page.on("console", (line) => world.windows.isWrong(line) && broken.push(`the overlay: ${line.text()}`));
    page.on("request", (request) => void (world.realOverlay.heldBack(request.url()) ?? this.loading.add(request)));
    page.on("response", (answer) => void this.answered.add(answer.request()));
    for (const over of ["requestfinished", "requestfailed"] as const)
      page.on(over as "requestfinished", (request) => {
        this.loading.delete(request);
        this.traffic++;
      });
    await page.goto(address.replace(origin, SITE));
    page.on("framenavigated", (frame) => frame === page.mainFrame() && this.loadsAnew());
    return page;
  }

  // ------------------------------------------------------------ between the page and ShowSteward, and OBS

  /** By itself: it begins again, with a connection of its own. */
  private loadsAnew(): void {
    const old = [...this.sockets.values()];
    this.sockets.clear();
    for (const socket of old) socket.close();
    this.came = 0;
    this.world.overlay.loaded++;
  }
  losesTouch(): void {
    for (const socket of this.sockets.values()) socket.close();
  }
  get isConnected(): boolean {
    return this.sockets.size > 0;
  }
  private hear(said: Said): void {
    this.came++;
    this.traffic++;
    const { socket } = said;
    if ("opens" in said) {
      const { host, pathname } = new URL(said.opens);
      if (host !== HOST || pathname !== "/feed") throw new Error(`The overlay asks for ${said.opens}`);
      const mine = openObsSocket(
        `${this.origin}/overlay/${said.key ? `?key=${said.key}` : ""}`,
        {
          open: () => this.give(socket, "open"),
          message: (text) => this.give(socket, "message", text),
          close: (code) => {
            if (!this.sockets.delete(socket)) return;
            this.give(socket, "close", code);
          },
        },
        this.browser,
      );
      this.sockets.set(socket, mine);
    } else if ("text" in said) this.sockets.get(socket)?.send(said.text);
    else this.sockets.get(socket)?.close();
  }
  private give(socket: number, type: "open" | "message" | "close", data?: unknown): void {
    this.does((page) => page.evaluate(([socket, type, data]) => overlayThere.gives(socket, type, data), [socket, type, data] as const));
  }
  private does(what: (page: Page) => Promise<unknown>): void {
    this.traffic++;
    const done = this.opened
      .then(what)
      // A page that closes has nobody to give it to.
      .catch((err: unknown) => void (GONE.test(String(err)) || this.ending || this.world.windows.broken.push(`the overlay: ${String(err)}`)))
      .finally(() => this.giving.delete(done));
    this.giving.add(done);
  }
  /** As OBS says it to a browser source: whether it is shown anywhere, and whether what goes out has it in it. */
  isOnAir(on: boolean): void {
    if (on === this.isSeen) return;
    this.isSeen = on;
    this.does((page) =>
      page.evaluate((on) => {
        const { dispatchEvent, CustomEvent: Told } = globalThis as unknown as {
          dispatchEvent: (event: object) => void;
          CustomEvent: new (type: string, about: { detail: object }) => object;
        };
        dispatchEvent(new Told("obsSourceVisibleChanged", { detail: { visible: on } }));
        dispatchEvent(new Told("obsSourceActiveChanged", { detail: { active: on } }));
      }, on),
    );
  }

  // ------------------------------------------------------------ time, and rest

  async move(ms: number, leap: boolean): Promise<void> {
    if (this.ending) return;
    await this.opened;
    this.moved++;
    this.unrest = `its clock doesn't get ${ms} ms on`;
    await (leap ? this.clock?.fastForward(ms) : this.clock?.runFor(ms));
    this.unrest = "";
  }
  /** The frames with a script of ShowSteward's in them: the page itself last, as it hears from the others. */
  private frames(page: Page): Frame[] {
    return [...page.frames().filter((frame) => frame !== page.mainFrame() && frame.url().startsWith(SITE)), page.mainFrame()];
  }
  /** Why it wasn't at rest when it was last looked at, or that it is being moved: what a scenario waits for whose time ran out. */
  unrest = "";
  async rest(still: boolean): Promise<boolean> {
    if (this.ending) return this.end().then(() => true);
    if (still && this.quietAt === this.traffic) return true;
    const page = await this.opened;
    const { traffic } = this;
    this.unrest = "it hasn't taken what it was given";
    await Promise.all(this.giving);
    const silent = new Set(this.frames(page));
    const waits = (): void => void (this.unrest = `nothing comes back from ${[...silent].map((one) => one.url().replace(SITE, "")).join(", ")}`);
    waits();
    const look = async (frame: Frame): Promise<{ said: number; changes: number } | null> => {
      const isPage = frame === page.mainFrame();
      const said = await frame
        .evaluate((draws) => overlayThere.rest(draws), isPage)
        .catch((err: unknown) => {
          // A frame that has gone or loads again: looked at afresh.
          if (GONE.test(String(err)) || !isPage) return null;
          throw err;
        });
      silent.delete(frame);
      waits();
      return said;
    };
    // Side by side, as there may be one for every widget; the page itself once they have all said theirs to it.
    const inIt = [...silent].slice(0, -1);
    const looks = [...(await Promise.all(inIt.map(look))), await look(page.mainFrame())];
    const now = JSON.stringify([this.traffic, looks]);
    const isSame = now === this.before && this.traffic === traffic;
    this.before = now;
    if (!isSame || looks.includes(null) || this.loading.size > 0 || this.came < looks.at(-1)!.said) {
      const loads = [...this.loading].map((request) => {
        const one = request as { url(): string };
        return `${one.url().replace(SITE, "")}${this.answered.has(one) ? " (answered, and left unread)" : ""}`;
      });
      this.unrest = loads.length > 0 ? `it still loads ${loads.join(", ")}` : looks.includes(null) ? "a frame in it has only just begun" : `it goes on: ${now}`;
      await new Promise((resolve) => setImmediate(resolve));
      return false;
    }
    this.quietAt = traffic;
    this.unrest = "";
    return true;
  }

  /** Counts whatever has gone to it or come from it, and all the time it was moved. */
  get changes(): number {
    return this.traffic + this.moved;
  }
  private moved = 0;
  async resize(size: { width: number; height: number }): Promise<void> {
    this.traffic++;
    await (await this.opened).setViewportSize(size);
  }
  /** Runs this in the page. What it gives may take the page's own time to come: nothing waits for it. */
  async run(code: string): Promise<unknown> {
    return (await this.opened).evaluate(code);
  }

  // ------------------------------------------------------------ what can be seen

  async words(): Promise<SeenWords[]> {
    const page = await this.opened;
    const all = await page.evaluate(() => overlayThere.seen());
    for (const frame of this.frames(page).slice(0, -1)) {
      const element = await frame.frameElement();
      const place = await element.evaluate((frame) => overlayThere.placeOf(frame));
      // Out of sight, whatever is in it.
      if (place) all.push(...(await frame.evaluate((place) => overlayThere.seen(place), place)));
    }
    return all;
  }
  async moving(): Promise<Moving[]> {
    const page = await this.opened;
    // It finds where each frame is.
    await page.evaluate(() => overlayThere.seen());
    const all = await page.evaluate(() => overlayThere.moving());
    for (const frame of this.frames(page).slice(0, -1)) {
      const place = await (await frame.frameElement()).evaluate((frame) => overlayThere.placeOf(frame));
      if (place) all.push(...(await frame.evaluate((place) => overlayThere.moving(place), place)));
    }
    return all;
  }
  async looksLike(selector: string, style: readonly string[]): Promise<LooksLike[]> {
    const page = await this.opened;
    const all = [];
    for (const frame of this.frames(page))
      all.push(...(await frame.evaluate(([selector, style]) => overlayThere.looksLike(selector, style), [selector, style] as const)));
    return all;
  }
  async contrasts(boxes: readonly Box[]): Promise<number[]> {
    const page = await this.opened;
    const picture = (await page.screenshot({ omitBackground: true })).toString("base64");
    return page.evaluate(([picture, boxes]) => overlayThere.contrasts(picture, boxes), [picture, boxes] as const);
  }
  async alertsAreInFront(): Promise<boolean | null> {
    const page = await this.opened;
    return page.evaluate(() => {
      const { document, getComputedStyle } = globalThis as unknown as {
        document: { querySelector(selector: string): object | null };
        getComputedStyle: (el: object) => { zIndex: string };
      };
      // Those after it that say the same lane only play its sounds.
      const [alerts, effects] = ["alerts", "effects"].map((lane) => document.querySelector(`.ss-anim-stage[data-lane="${lane}"]`));
      if (!alerts || !effects || !document.querySelector(".ss-replay")) return null;
      return Number(getComputedStyle(alerts).zIndex) > Number(getComputedStyle(effects).zIndex);
    });
  }
  async picture(file?: string): Promise<Buffer> {
    return (await this.opened).screenshot({ timeout: 5_000, omitBackground: true, ...(file ? { path: file } : {}) });
  }

  private ending: Promise<void> | null = null;
  end(): Promise<void> {
    for (const socket of this.sockets.values()) socket.close();
    this.sockets.clear();
    return (this.ending ??= this.opened.then(
      () => this.context?.close(),
      () => this.context?.close(),
    ));
  }
}
