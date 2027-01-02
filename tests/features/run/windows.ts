/**
 * The app's windows in a @screen scenario. The pages are the real ones, in a browser nobody sees, and so is the code between a
 * page and the Core (apps/desktop: the preload, the bridge and its hosts). Made up are Electron (electron.ts) and the
 * streamer's own computer. The pages' clock is the scenario's, and moves with it.
 */
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { chromium, type Browser, type BrowserContext, type Clock, type Page, type ConsoleMessage } from "@playwright/test";
import type { Session } from "electron";
import { inject } from "vitest";
import { startAppPagesHost } from "../../../apps/desktop/src/bridge/app-pages-host.js";
import { BRIDGE_CHANNELS } from "../../../apps/desktop/src/bridge/api.js";
import { createFileGrants } from "../../../apps/desktop/src/bridge/file-grants.js";
import { startGameFilesHost } from "../../../apps/desktop/src/bridge/game-files-host.js";
import {
  startBridgeHost,
  startCompactHost,
  startExtraWindowsHost,
  startFilesHost,
  startSettleHost,
  startTextSizeHost,
  startUpdatesHost,
  startWindowsHost,
} from "../../../apps/desktop/src/bridge/host.js";
import { startLooksHost } from "../../../apps/desktop/src/bridge/looks-host.js";
import { startMusicHost } from "../../../apps/desktop/src/bridge/music-host.js";
import { startPackagesHost } from "../../../apps/desktop/src/bridge/packages-host.js";
import { startThemesHost } from "../../../apps/desktop/src/bridge/themes-host.js";
import { startLookPreviewHost } from "../../../apps/desktop/src/look-preview/host.js";
import { startModViewWindows } from "../../../apps/desktop/src/modview-window/host.js";
import { createGivenPackages } from "../../../apps/desktop/src/window/open-file.js";
import { COMPACT_SIZE } from "../../../apps/desktop/src/window/compact.js";
import { extraWindowKey, extraWindowOf, extraWindowRoute, type ExtraWindowKey, type ExtraWindows } from "../../../apps/desktop/src/window/extra-windows.js";
import { addPanel } from "../../../apps/desktop/src/renderer/dashboard/layout-model.js";
import { DEFAULT_SIZES, windowKind } from "../../../apps/desktop/src/window/main-window.js";
import { isSafeExternalUrl } from "../../../apps/desktop/src/window/policy.js";
import { serveAppFiles } from "../../../apps/desktop/src/window/security.js";
import type { Alongside } from "../../../packages/core/src/ports/testing.js";
import { defaultLayout, parseDashboardLayouts } from "../../../packages/protocol/src/index.js";
import type { World } from "./world.js";
import { dialog, shell, showsWindows, WebContents, type BrowserWindow, type Computer, type OutOfSight } from "./electron.js";
import { APP, REPO, writeComponents } from "./built.js";
import { keepsMyWindows } from "./my-windows.js";
import { drawsPreviewsOf } from "./look-preview.js";
import { startLookPreviews } from "./look-previews.js";
import { overlayInPage } from "./overlay-in-page.mjs";
import { PAGES } from "./pages.mjs";
import { playsInPage } from "./plays-in-page.js";
import { PAGE_ROUTES } from "./routes.js";
import { isAboutSetup } from "./setup-pages.js";
import { Screen } from "./screen.js";
import { inPage } from "./settle.js";
import { NONE_YET } from "./steps.js";
import { pageHas } from "./sound-devices.js";
import { OVERLAY_CHAT_PICTURES_MOUNT } from "../../../packages/protocol/src/index.js";
import { getsItsScript } from "./theme-files.js";

/** "second-copy": "ShowSteward is already running", the small window of a copy that was opened while one is there. */
export type WindowName = "dashboard" | "studio" | "second-copy" | ExtraWindowKey;
/** One that the window code makes by itself: the mod view of another channel, by the address of its page. */
type AnyWindow = WindowName | `modview-window.html#${string}`;
/** What can be in front of me: a window of the app, the web deck's page on my phone or tablet (deck-page.ts), or a file in my own browser (browsed-page.ts). */
type Shown = AnyWindow | "deck" | "browser";
const FILES = { dashboard: "index.html", studio: "studio.html", extra: "extra-window.html" };
const fileOf = (name: WindowName): string => (name === "second-copy" ? "second-copy.html" : FILES[windowKind(name)]);
const sizeOf = (name: WindowName): { width: number; height: number } =>
  name === "second-copy" ? { width: 540, height: 470 } : DEFAULT_SIZES[windowKind(name)];
/** What the app's pages are at, for a browser that knows no scheme of ours. */
const SITE = "https://showsteward.test";
/** Everything takes this long at the most, in real time: only a page or browser that is stuck does. */
const STUCK_MS = 15_000;

/** What the browser says of a page that has closed, or is loading again. */
const GONE = /closed|destroyed|navigation/i;

/** Kept from before a scenario puts its own time in its place. */
const realLimit = AbortSignal.timeout.bind(AbortSignal);

/** What a page says when it asks for a window of its own. */
const A_WINDOW = "a window";
export interface Message {
  ask?: number;
  channel: string;
  args: unknown[];
}
export interface Open {
  page: Page;
  /** The window code's end of it. A page on another device has none. */
  contents: WebContents;
  /** What takes what it says, instead of the window code. */
  hears?: (message: Message) => void;
  screen: Screen;
  /** What it has said that has come in here. */
  heard: number;
  /** Files it is still loading. */
  loading: Set<unknown>;
}

let browser: Promise<Browser> | null = null;
declare module "vitest" {
  interface ProvidedContext {
    /** Where the run's one browser is (pages.mjs). */
    browser: string;
  }
}
/** Run in every page: counts the short sound of a message. Its first note is the only one of 880 Hz the pages make. */
function countChimes(): void {
  interface Oscillator {
    frequency: { value: number };
    start: (this: Oscillator, at?: number) => void;
  }
  const it = globalThis as unknown as { showstewardChimes: number; OscillatorNode: { prototype: Oscillator } };
  it.showstewardChimes = 0;
  const { prototype } = it.OscillatorNode;
  const { start } = prototype;
  prototype.start = function (at) {
    if (this.frequency.value === 880) it.showstewardChimes++;
    return start.call(this, at);
  };
}
/** What nearly all of the app's pages find out which computer they are on by (not open-folder.ts, which asks navigator.platform). */
const ON_A_MAC = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Safari/537.36";
/** Run in every page: what it copies never reaches what whoever sits at this computer has copied. */
export function ownClipboard(): void {
  let copied = "";
  const { navigator } = globalThis as unknown as { navigator: object };
  Object.defineProperty(navigator, "clipboard", {
    configurable: true,
    value: { writeText: (text: string) => Promise.resolve(void (copied = text)), readText: () => Promise.resolve(copied) },
  });
}
export const theBrowser = (): Promise<Browser> => (browser ??= chromium.connect(inject("browser")));
export const openBrowser = async (): Promise<void> => void (await theBrowser());
export async function closeBrowser(): Promise<void> {
  await (await browser)?.close();
  browser = null;
}

export class Windows implements Alongside {
  protected readonly open = new Map<Shown, Open>();
  protected context: Promise<BrowserContext> | null = null;
  /** The pages' own, once there can be a page: one for the app's windows, and one for another device's. */
  protected readonly clocks = new Set<Clock>();
  private serve!: (request: Request) => Promise<Response>;
  /** What goes to a page and hasn't got there yet. */
  private readonly giving = new Set<Promise<unknown>>();
  /** Counts everything that goes between a page and here: as long as it changes, nothing is at rest. */
  private traffic = 0;
  /** What went wrong on a page by itself: an error nothing caught, or a part of the window code that isn't started here. */
  readonly broken: string[] = [];
  /** Files a page shows nothing of yet, as the app says there: those inside a file that is looked at before it is added. */
  readonly notThereYet = new Set<string>();
  /** What the pages have asked the Core to do, or for, since what I did last. */
  readonly asked: string[] = [];
  /** The same, each with all that it was asked with. */
  readonly asks: { method: string; params: unknown }[] = [];
  /** The dashboard is the compact strip now. */
  protected compact = false;
  /** Its three tips have been read, as they have been by whoever has used ShowSteward before: they lie over what they are about. */
  tipsSeen = true;

  /** Where the build wrote what it says of itself: nothing, unless a story says what. */
  get buildDir(): string {
    return path.join(this.computer.home, "built");
  }
  /** What Windows itself is set to: how its own windows look, and whether they move. */
  private readonly look: { colorScheme: "dark" | "light"; reducedMotion: "reduce" | "no-preference" } = { colorScheme: "light", reducedMotion: "reduce" };
  async windowsIsSetTo(look: Partial<Windows["look"]>): Promise<void> {
    Object.assign(this.look, look);
    for (const { page } of this.open.values()) await page.emulateMedia(this.look);
    if (this.context) await this.world.moment();
  }
  /** How large I left a window that isn't open: it opens so. */
  readonly sizes = new Map<AnyWindow, { width: number; height: number }>();
  /** What its pages have kept for themselves since before the story began. */
  readonly remembered = new Map<string, string>();

  constructor(protected readonly world: World) {}
  get computer(): Computer {
    return this.world.computer;
  }

  // ------------------------------------------------------------ opening and closing

  /** Opens a window, or brings it forward, at a place in it ("#music") when given. */
  async show(name: WindowName, route = ""): Promise<Screen> {
    // On a new one the first window that opens by itself is setup: this is the dashboard I went to from there.
    const screen = await this.load(name, route || (this.world.isNew && name === "dashboard" && !isAboutSetup(this.world) ? "#dashboard" : ""));
    await this.world.moment();
    return screen;
  }
  /** Opens it at this size, or makes one that is open so: how a dashboard starts goes by the window it starts in. */
  async sized(name: WindowName, width: number, height: number): Promise<void> {
    this.sizes.set(name, { width, height });
    await (await this.show(name)).size(width, height);
  }
  /** Whoever had a show before the story began has its panel on the dashboard. Not where the story has laid out the dashboard itself. */
  private async putShowOnDashboard(): Promise<void> {
    const mine = await this.world.client();
    if ((await mine.request("shows.get", {})).shows.length === 0) return;
    const area = "dashboard-layout";
    const saved = parseDashboardLayouts((await mine.request("settings.get", { area })).value);
    if (saved.picked) return;
    const withPanel = (kind: "landscape" | "portrait") =>
      addPanel(saved[kind] ?? defaultLayout(kind), "running-order", { board: DEFAULT_SIZES.dashboard.width, last: 0 });
    await this.world.whileThereIsRoom(async () => {
      await mine.request("settings.set", { area, value: { ...saved, landscape: withPanel("landscape"), portrait: withPanel("portrait") } });
    });
  }
  /** The app opens one itself: nothing is at rest until it is there. */
  private appShows(name: WindowName, route?: string, behind = false, then?: () => void): void {
    const loaded = this.load(name, route, behind)
      .then(then)
      .finally(() => this.giving.delete(loaded));
    this.giving.add(loaded);
  }
  /** My own windows, which open and close with the dashboard. */
  private extras: ExtraWindows | null = null;
  private readonly myOwn = (): string[] => [...this.open.keys()].flatMap((name) => extraWindowOf(name) ?? []);
  /** Here a window is open only once its page is there: the dashboard is told then. */
  private tellsExtras(): void {
    this.open.get("dashboard")?.contents.send(BRIDGE_CHANNELS.windowsExtrasChanged, this.myOwn());
  }
  /** One of my own, by its id: with the dashboard, which is always there while one is. */
  async showMine(id: string, editing = false): Promise<Screen> {
    if (!this.open.has("dashboard")) await this.show("dashboard");
    if (!(await this.extras!.ask(id, editing))) throw new Error("It isn't one of my windows");
    await this.world.moment();
    return this.open.get(extraWindowKey(id))!.screen;
  }
  /** The files these pages are made of. */
  readonly roots = { static: path.join(APP, "static"), scripts: PAGES };
  /** A window the window process speaks to itself: its page, in the browser with the others. */
  async opensDialog(made: BrowserWindow): Promise<void> {
    const loading = this.load("second-copy").finally(() => this.giving.delete(loading));
    this.giving.add(loading);
    const { page } = await loading;
    page.on("close", () => made.close());
    made.once("closed", () => {
      if (page.isClosed()) return;
      const gone = page.close().finally(() => this.giving.delete(gone));
      this.giving.add(gone);
    });
    made.contents.runs = async (code) => {
      const done = await page.evaluate<unknown>(code);
      this.traffic++;
      return done;
    };
  }
  /** `behind`: whoever sits here goes on where they are. */
  protected async load(name: WindowName, route = "", behind = false): Promise<Screen> {
    const now = this.open.get(name);
    if (now) {
      // Last, as front() has it.
      this.open.delete(name);
      this.open.set(name, now);
      if (route) now.contents.send("showsteward:windows-route", route);
      return now.screen;
    }
    const contents = (hears: (channel: string, args: unknown[]) => void): WebContents => new WebContents(`showsteward://app/${fileOf(name)}`, hears);
    const screen = await this.opens(name, `${fileOf(name)}${route}`, sizeOf(name), contents, behind);
    if (name === "dashboard") this.extras?.dashboardOpened();
    return screen;
  }
  /** A page of the app's in a window, and what is between the two. */
  private async opens(
    name: AnyWindow,
    file: string,
    size: { width: number; height: number },
    contents: (hears: (channel: string, args: unknown[]) => void) => WebContents,
    behind = false,
  ): Promise<Screen> {
    const context = await (this.context ??= this.start());
    const page = await context.newPage();
    page.setDefaultTimeout(STUCK_MS);
    await page.setViewportSize(this.sizes.get(name) ?? size);
    const before = [...this.open].at(-1);
    const opened = this.watch(name, page, contents);
    if (behind && before) {
      this.open.delete(before[0]);
      this.open.set(...before);
    }
    await page.exposeFunction("showstewardCloses", () => {
      const gone = page.close().finally(() => this.giving.delete(gone));
      this.giving.add(gone);
    });
    await page.addInitScript(() => {
      const it = globalThis as unknown as { close(): void; showstewardCloses(): void };
      it.close = () => it.showstewardCloses();
    });
    await page.goto(`${SITE}/${file}`);
    return opened.screen;
  }
  /** Counts as one of the windows from here on: what it loads is waited for, and what goes wrong on it is told. */
  private watch(name: Shown, page: Page, contents: (hears: (channel: string, args: unknown[]) => void) => WebContents): Open {
    const opened: Open = {
      page,
      contents: contents((channel, args) => this.give(opened, "showstewardHears", [{ channel, args }])),
      screen: new Screen(page, this.world, name),
      heard: 0,
      loading: new Set(),
    };
    this.minds(name, opened);
    return opened;
  }
  /** Knows from here on when it is at rest, and what goes wrong on it. */
  private minds(name: Shown, opened: Open): void {
    const { page } = opened;
    page.on("pageerror", (err) => this.broken.push(`${name}: ${err.message}`));
    page.on("console", (line) => this.isWrong(line, name) && this.broken.push(`${name}: ${line.text()} ${line.location().url}`.trim()));
    page.on("request", (request) => opened.loading.add(request));
    for (const over of ["requestfinished", "requestfailed"] as const)
      page.on(over as "requestfinished", (request) => {
        opened.loading.delete(request);
        this.traffic++;
      });
    page.on("close", () => {
      if (this.open.get(name) === opened) this.open.delete(name);
      opened.contents.destroy();
      const mine = extraWindowOf(name);
      if (mine !== null) this.extras?.closed(mine);
      else if (name === "dashboard") this.extras?.dashboardClosed();
    });
    this.open.set(name, opened);
  }
  /** Another device's page, looked at and pressed like a window from now on (deck-page.ts). `tells` gives it something; `waits`: this isn't answered, however long I wait. */
  follow(
    page: Page,
    clock: Clock,
    hears: (message: Message) => void,
  ): { screen: Screen; says: (message: Message) => void; tells: (name: string, args: unknown[]) => void; waits: (request: unknown) => void } {
    const opened: Open = {
      page,
      contents: new WebContents("", () => undefined),
      hears,
      screen: new Screen(page, this.world, "deck"),
      heard: 0,
      loading: new Set(),
    };
    this.minds("deck", opened);
    this.clocks.add(clock);
    page.on("close", () => this.clocks.delete(clock));
    return {
      screen: opened.screen,
      says: (message) => this.hear(opened, message),
      tells: (name, args) => this.give(opened, name, args),
      waits: (request) => {
        opened.loading.delete(request);
        this.traffic++;
      },
    };
  }
  /** Something for a page is on its way: nothing is at rest until it is there. */
  until(done: Promise<unknown>): void {
    this.traffic++;
    const over = done.finally(() => this.giving.delete(over));
    this.giving.add(over);
  }
  /**
   * A web page on my disk, open in my own browser and in front (browsed-page.ts). Its clock is the scenario's too. What it saves is
   * in my Downloads. It has no internet, as nothing that ShowSteward makes needs any: asking for it goes wrong on it.
   */
  async browse(file: string): Promise<Page> {
    const context = await (
      await theBrowser()
    ).newContext({ locale: "en-GB", timezoneId: "Europe/London", reducedMotion: this.lessMotion ? "reduce" : "no-preference" });
    this.world.after(() => context.close());
    await context.route(/^(?!file:|blob:|data:)/, (route) => {
      this.broken.push(`browser: the page asked for ${route.request().url()}`);
      return route.abort();
    });
    await context.addInitScript(inPage);
    await context.clock.install({ time: this.world.time.now() - 1 });
    await context.clock.pauseAt(this.world.time.now());
    await context.addInitScript("showstewardFrames.pretend()");
    this.clocks.add(context.clock);
    this.world.after(() => this.clocks.delete(context.clock));
    const page = await context.newPage();
    page.setDefaultTimeout(STUCK_MS);
    const address = pathToFileURL(file).href;
    this.watch("browser", page, (hears) => new WebContents(address, hears));
    page.on("download", (download) => {
      const saved = this.world
        .disk()
        .then((disk) => download.saveAs(disk.real(`C:\\Users\\me\\Downloads\\${download.suggestedFilename()}`)))
        .finally(() => this.giving.delete(saved));
      this.giving.add(saved);
    });
    await page.goto(address);
    return page;
  }
  /** What ShowSteward has opened in a window that nobody sees. */
  readonly unseen: string[] = [];
  private async outOfSight(url: string, viewport: { width: number; height: number }): Promise<OutOfSight> {
    this.unseen.push(url);
    // Nothing is at rest until it has closed again.
    let closed = (): void => undefined;
    const busy = new Promise<void>((resolve) => (closed = resolve)).finally(() => this.giving.delete(busy));
    this.giving.add(busy);
    this.world.after(() => closed());
    const context = await (await theBrowser()).newContext({ viewport, locale: "en-GB", reducedMotion: "no-preference" });
    this.world.after(() => context.close());
    await context.route(/^(?!file:|blob:|data:)/, (route) => {
      this.broken.push(`out of sight: the page asked for ${route.request().url()}`);
      return route.abort();
    });
    const page = await context.newPage();
    // Whoever opened it goes on without what goes wrong in it, and says nothing.
    const says = async <T>(work: Promise<T>): Promise<T> =>
      work.catch((err: unknown) => {
        this.broken.push(`out of sight: ${String(err)}`);
        throw err;
      });
    const close = (): Promise<void> => context.close().finally(closed);
    await says(getsItsScript(fileURLToPath(url.replace(/#.*$/, ""))).then(() => page.goto(url))).catch(async (err: unknown) => {
      await close();
      throw err;
    });
    return {
      run: (code) => says(page.evaluate(code)),
      // As Electron's insertCSS: the page's own rules on styles have no say in it.
      css: (content) =>
        says(page.evaluate(`{ const more = new CSSStyleSheet(); more.replaceSync(${JSON.stringify(content)}); document.adoptedStyleSheets.push(more); }`)),
      picture: () => says(page.screenshot({ type: "jpeg", quality: 85 })),
      close,
    };
  }
  /** My computer is set to show less motion: a page of my own browser is told. The app's windows are always told so here. */
  lessMotion = false;
  /** Windows the window code makes by itself. What the relay has under the top of one is the page of a moderator (mod-browser.ts). */
  private readonly own = {
    load: async (window: BrowserWindow, url: string): Promise<void> => {
      const file = url.split("/").at(-1)! as AnyWindow;
      const [width = 0, height = 0] = window.getContentSize();
      window.once("closed", () => {
        const page = this.open.get(file)?.page;
        const gone = (page?.close() ?? Promise.resolve()).finally(() => this.giving.delete(gone));
        this.giving.add(gone);
      });
      const loaded = this.opens(file, file, { width, height }, (hears) => {
        window.to.give = hears;
        return window.webContents as WebContents;
      }).finally(() => this.giving.delete(loaded));
      this.giving.add(loaded);
      await loaded;
    },
    forward: (window: BrowserWindow): void => {
      const [name, it] = [...this.open].find(([, one]) => one.contents === window.webContents) ?? [];
      if (!name || !it) return;
      this.open.delete(name);
      this.open.set(name, it);
    },
  };
  /** The mod view of another channel, by its login; null while it isn't open. */
  modding(login: string): Screen | null {
    return this.open.get(`modview-window.html#${login}`)?.screen ?? null;
  }
  /** A window of the whole app is made another size by the system (app/app-windows.ts). Here it is only its page that is: false. */
  resizes(_name: string, _wide: number, _high: number): Promise<boolean> {
    return Promise.resolve(false);
  }
  /** Whether something a page wrote in its console is a fault of the app. */
  isWrong(line: ConsoleMessage, of?: Shown): boolean {
    if (line.type() !== "error") return false;
    const words = line.text();
    // What is put into every page can't run in a frame that shows an animation or a widget: nothing may there.
    if (words.startsWith("Blocked script execution in ")) return false;
    // My own HTML is read with a DOMParser before it is cleaned, under the page's own rules: its <style> is refused there, as it should be.
    if (words.startsWith("Applying inline style violates")) return false;
    if (!words.startsWith("Failed to load resource")) return true;
    // Another device can lose its way to my PC, and a browser says so of each thing it asks for then.
    if (of === "deck") return false;
    const { url } = line.location();
    // Twitch's emotes and badges aren't there in every story: the words stand there then, and that is no fault.
    return !url.includes(`.test/${OVERLAY_CHAT_PICTURES_MOUNT}/`) && ![...this.notThereYet].some((id) => url.includes(id));
  }
  /** To a page of the Studio by its name (routes.ts), and from there to one of what it lists. */
  async goTo(name: string, one?: string): Promise<void> {
    const route = PAGE_ROUTES[name];
    if (route === undefined) throw new Error(`Say where the page "${name}" is, in run/routes.ts`);
    const screen = await this.show("studio", route);
    if (one !== undefined) await screen.open(one);
  }
  isOpen(): boolean {
    return this.open.size > 0;
  }
  /** Nobody has opened or closed one since ShowSteward started: what is there is the one it opens by itself. */
  get untouched(): boolean {
    return this.context === null;
  }
  /** The one I am using: the last that opened or came forward. */
  front(): Screen {
    const last = [...this.open.values()].at(-1);
    if (!last) throw Object.assign(new Error("No window is open"), { name: this.context ? "Error" : NONE_YET });
    return last.screen;
  }
  /** The dashboard as the compact strip, or in full again: with its own buttons, as a person makes it so. */
  async strip(on: boolean): Promise<Screen> {
    const screen = await this.show("dashboard");
    if (on === this.compact) return screen;
    if (on) {
      await screen.press("Edit layout");
      await screen.set("Layout", "Compact");
    } else await screen.press("Back to full dashboard");
    return screen;
  }
  /** To another page of the Studio. Gives where I was. */
  async away(): Promise<string> {
    // Setup is in the dashboard's window, and has pages before and after each.
    if (!this.open.has("studio")) {
      const { page, screen } = this.open.get("dashboard")!;
      const { hash } = new URL(page.url());
      await screen.press("Back");
      return hash;
    }
    const { page, screen } = this.open.get("studio")!;
    const { hash } = new URL(page.url());
    // By the menu, as a person goes: a box they were in is left first.
    await screen.press(hash.startsWith("#home") ? "Mixer" : "Home");
    return hash;
  }
  async awayAndBack(): Promise<void> {
    const hash = await this.away();
    const { contents } = this.open.get("studio")!;
    contents.send("showsteward:windows-route", hash);
    await this.world.moment();
  }
  /** Every one that is open. */
  all(): Screen[] {
    return [...this.open.values()].map(({ screen }) => screen);
  }
  /** What Windows calls each that is open. */
  titles(): Promise<string[]> {
    return Promise.all([...this.open.values()].map(({ page }) => page.title()));
  }
  /** The window in front loads its page again, where it is. */
  async refreshes(): Promise<void> {
    const [, { page }] = [...this.open].at(-1)!;
    await page.reload();
    await this.world.moment();
  }
  /** How often the dashboard has sounded its two notes since what I did last (shell/notices.tsx). */
  async chimes(): Promise<number> {
    return this.open.get("dashboard")!.page.evaluate<number>("showstewardChimes");
  }
  async chimedNothing(): Promise<void> {
    for (const { page } of this.open.values()) await page.evaluate("globalThis.showstewardChimes = 0");
  }
  /** How many of it there are, whoever opened them. */
  async count(name: WindowName): Promise<number> {
    return ((await this.context)?.pages() ?? []).filter((page) => new URL(page.url()).pathname === `/${fileOf(name)}`).length;
  }
  /** The one that is open, or null. */
  at(name: WindowName): Screen | null {
    return this.open.get(name)?.screen ?? null;
  }
  /** The window code's end of it, or null. */
  contentsOf(name: WindowName): WebContents | null {
    return this.open.get(name)?.contents ?? null;
  }
  /** As its own cross does: a page with something in it that isn't saved is asked first, and stays or closes itself. */
  async shut(name: WindowName): Promise<void> {
    const page = this.open.get(name)?.page;
    const goes = await page?.evaluate(() => {
      const it = globalThis as unknown as { dispatchEvent(event: unknown): boolean; Event: new (type: string, init: object) => unknown };
      return it.dispatchEvent(new it.Event("beforeunload", { cancelable: true }));
    });
    if (goes) await page?.close();
    await this.world.moment();
  }

  /** Every window closes, and what is behind them: ShowSteward itself is closing. */
  async closeAll(): Promise<void> {
    if (!this.context) return;
    await this.end();
    for (const name of ["dashboard", "studio"] as const) this.open.delete(name);
    const context = await this.context;
    this.clocks.delete(context.clock);
    this.context = null;
  }
  /** Closes the browser's side and stops the window code. */
  private end: () => Promise<void> = () => Promise.resolve();

  private async start(): Promise<BrowserContext> {
    const { world } = this;
    if (this.tipsSeen) {
      const mine = await world.client();
      // I had seen them before the story, so before its disk was full too.
      await world.whileThereIsRoom(async () => {
        const { value } = await mine.request("settings.get", { area: "guidance" });
        await mine.request("settings.set", { area: "guidance", value: { ...(value as object), tipsDone: true } });
      });
    }
    await this.putShowOnDashboard();
    if (world.story.some((line) => /notices/i.test(line))) await writeComponents(this.buildDir);
    const client = await world.service.client();
    // The window process holds my hotkeys, and the Hotkeys page says how that went.
    await world.decks.keyboard.isThere();
    const grants = createFileGrants();
    const overlayPort = async (): Promise<number | null> => (await client.request("app.getStatus", {})).overlay?.port ?? null;
    drawsPreviewsOf(world);
    // Export goes to the Videos of the stand-in for this computer (electron.ts), as it does to mine.
    const exports = {};
    showsWindows(this.own);
    const modding = startModViewWindows({
      client,
      ...{ appPreload: "", pagePreload: "", devTools: false, hidden: false },
      memory: { opening: (_: string, first: object) => ({ bounds: first }), keep: () => ({ show: () => undefined }) } as unknown as Parameters<
        typeof startModViewWindows
      >[0]["memory"],
      theme: () => "dark",
      openExternal: (url) => void shell.openExternal(url),
      onChange: () => undefined,
      // That the relay's own page under it didn't come: there is none here.
      log: () => undefined,
    });
    const stops = [
      () => modding.stop(),
      () => client.close(),
      startBridgeHost(client, grants),
      startWindowsHost((target, route) => {
        this.asks.push({ method: `open ${target}`, params: { route } });
        this.appShows(target, route);
      }),
      startExtraWindowsHost({
        asks: (contents) => (this.open.get("dashboard")?.contents as unknown) === contents,
        open: (id, editing) => this.extras!.ask(id, editing),
        openNow: this.myOwn,
      }),
      startSettleHost(() => undefined),
      startTextSizeHost((contents, percent) => {
        const it = [...this.open.values()].find((one) => (one.contents as unknown) === contents);
        // "Match my screen" is how it is here: these windows are no larger than it is made for.
        if (!it || percent === "auto") return;
        const drawn = it.screen.zoom(percent / 100).finally(() => this.giving.delete(drawn));
        this.giving.add(drawn);
      }),
      startCompactHost({
        get: () => this.compact,
        set: (_, on) => {
          this.compact = on;
          const strip = this.open.get("dashboard");
          if (strip) {
            // The window process makes it as small as the strip, and as it was again.
            const sized = strip.page.setViewportSize(on ? COMPACT_SIZE : DEFAULT_SIZES.dashboard).finally(() => this.giving.delete(sized));
            this.giving.add(sized);
            strip.contents.send("showsteward:windows-compact-changed", on);
          }
          return true;
        },
      }),
      startUpdatesHost(await world.updates.controller()),
      startFilesHost(grants, async (_, { title }) => (await dialog.showOpenDialog({ title })).filePaths),
      startPackagesHost(client, createGivenPackages(grants)),
      startMusicHost(client),
      startThemesHost(client, grants, exports),
      startLooksHost(client, exports),
      startGameFilesHost(client, exports),
      // What it draws can be read; with @real-overlay it is seen as well.
      world.realOverlay.isUsed ? startLookPreviewHost({ overlayPort }) : startLookPreviews(world, overlayPort),
      startAppPagesHost(client, {
        dataRoot: path.join(await world.dir(), "data"),
        appDir: APP,
        builtInAssetsDir: path.join(REPO, "packages", "core", "built-in-assets"),
        noticesFile: path.join(APP, "packaging", "THIRD-PARTY-NOTICES.md"),
        licenceFile: path.join(REPO, "LICENSE.md"),
        electronDir: APP,
        buildDir: this.buildDir,
      }),
    ];
    const session = { protocol: { handle: (_: string, answer: Windows["serve"]) => (this.serve = answer) } };
    serveAppFiles(session as unknown as Session, this.roots, { overlayPort });

    this.computer.outOfSight = (url, size) => this.outOfSight(url, size);

    const context = await (
      await theBrowser()
    ).newContext({ locale: "en-GB", timezoneId: "Europe/London", ...(this.computer.isMac && { userAgent: ON_A_MAC }), ...this.look });
    let over = false;
    const { extras } = await keepsMyWindows(world, client, {
      open: (id, { editing, asked }) =>
        this.appShows(extraWindowKey(id), this.open.has(extraWindowKey(id)) ? "" : extraWindowRoute(id, editing), !asked, () => this.tellsExtras()),
      close: (id) => {
        const page = this.open.get(extraWindowKey(id))?.page;
        if (!page) return;
        const gone = page.close().finally(() => this.giving.delete(gone));
        this.giving.add(gone);
      },
      openNow: this.myOwn,
      dashboardOpen: () => this.open.has("dashboard"),
      leaving: () => over,
      changed: () => this.tellsExtras(),
    });
    this.extras = extras;
    this.end = async () => {
      if (over) return;
      over = true;
      this.extras = null;
      await context.close();
      for (const stop of stops) stop();
    };
    world.after(this.end);
    await context.route("**/*", async (route) => {
      const { url, method, headers } = { url: route.request().url(), method: route.request().method(), headers: route.request().headers() };
      if (!url.startsWith(SITE)) return route.abort();
      const answer = await this.serve(
        new Request(url.replace(SITE, "showsteward://app"), { method, ...(headers.range ? { headers: { range: headers.range } } : {}) }),
      );
      return route.fulfill({ status: answer.status, headers: Object.fromEntries(answer.headers), body: Buffer.from(await answer.arrayBuffer()) });
    });
    // First of all: the preload has something to say as soon as it runs.
    await context.exposeBinding("showstewardSays", ({ page }, message: Message) => {
      // Found first and heard after: a window that asks for itself moves to the end of the list, and would be come to again.
      const from = [...this.open.values()].find((open) => open.page === page);
      if (from) this.hear(from, message);
    });
    await context.addInitScript(inPage);
    await context.addInitScript(ownClipboard);
    await context.addInitScript(countChimes);
    await context.addInitScript(playsInPage);
    await context.clock.install({ time: world.time.now() - 1 });
    await context.clock.pauseAt(world.time.now());
    this.clocks.add(context.clock);
    await context.addInitScript("showstewardFrames.pretend()");
    if (world.realOverlay.isUsed) {
      await context.addInitScript(overlayInPage, { isStudio: true });
      await context.addInitScript("overlayThere.begins()");
    }
    await context.addInitScript(pageHas, [...world.sound.names]);
    await context.addInitScript({ path: path.join(PAGES, "preload.js") });
    await context.addInitScript(
      (kept) => {
        const { localStorage } = globalThis as unknown as { localStorage: { getItem(key: string): string | null; setItem(key: string, value: string): void } };
        for (const [key, value] of kept) if (localStorage.getItem(key) === null) localStorage.setItem(key, value);
      },
      [...this.remembered],
    );
    await context.addInitScript((channel) => {
      const page = globalThis as unknown as { open: (url: string) => null; showstewardSaid: number; showstewardSays: (message: Message) => void };
      page.open = (url) => {
        page.showstewardSaid++;
        page.showstewardSays({ channel, args: [url] });
        return null;
      };
      // A link to a page of its own asks for a window as well.
      interface Click {
        defaultPrevented: boolean;
        target: { closest(selector: string): { href: string } | null };
        preventDefault(): void;
      }
      (globalThis as unknown as { addEventListener: (type: string, listener: (click: Click) => void) => void }).addEventListener("click", (click) => {
        const link = click.defaultPrevented ? null : click.target.closest("a[target=_blank]");
        if (!link) return;
        click.preventDefault();
        page.open(link.href);
      });
    }, A_WINDOW);
    return context;
  }

  /** The computer's sound devices came or went. */
  async tellDevices(): Promise<void> {
    if (!this.context) return;
    const names = [...this.world.sound.names];
    await (await this.context).addInitScript(pageHas, names);
    for (const { page } of this.open.values()) await page.evaluate(pageHas, names);
  }

  /** What each open window looks like now, for whoever looks into a scenario that failed. Gives back where the pictures are. */
  async pictures(id: string): Promise<string[]> {
    const files = [];
    for (const [name, { page }] of this.open) {
      const file = path.join(REPO, "tests", "features", "output", "failed", `${id.replace("/", "-")}-${name.replace(":", "-")}.png`);
      if (await page.screenshot({ path: file, animations: "disabled", timeout: 5_000 }).catch(() => null)) files.push(file);
    }
    return [
      ...files,
      ...(await this.world.realOverlay.pictures((n) => path.join(REPO, "tests", "features", "output", "failed", `${id.replace("/", "-")}-overlay-${n}.png`))),
    ];
  }

  // ------------------------------------------------------------ between a page and the window code

  /** The answer to one thing a page asks waits until another has had its own. */
  private late: { is: (args: unknown[]) => boolean; after: (args: unknown[]) => boolean; give?: () => void } | null = null;
  answersLate(is: (args: unknown[]) => boolean, after: (args: unknown[]) => boolean): void {
    this.late = { is, after };
  }

  /** What pages are waiting to be told, while it isn't given to them. */
  private kept: (() => void)[] | null = null;
  /** Everything a page asks from here on is done; its answer waits until `answersNow`, and so does all else that is news to a page. */
  keepsAnswers(): void {
    this.kept ??= [];
  }
  /** Whether this answer is kept until then. */
  keeps(give: () => void): boolean {
    this.kept?.push(give);
    return this.kept !== null;
  }
  /** Done once nothing they asked for is still being done. */
  answersNow(): Promise<unknown> {
    const all = this.kept ?? [];
    this.kept = null;
    for (const give of all) give();
    return Promise.all(this.doing);
  }
  /** What pages have asked for and is still being done. */
  private readonly doing = new Set<Promise<void>>();

  private give(to: Open, name: string, args: unknown[]): void {
    if (this.kept) return void this.kept.push(() => this.give(to, name, args));
    this.traffic++;
    const given = to.page
      .evaluate(([called, given]) => (globalThis as unknown as Record<string, (...args: unknown[]) => void>)[called]!(...given), [name, args] as const)
      // A page that closes or loads again has nobody to give it to.
      .catch((err: unknown) => void (GONE.test(String(err)) || this.broken.push(String(err))))
      .finally(() => this.giving.delete(given));
    this.giving.add(given);
  }
  private hear(from: Open, { ask, channel, args }: Message): void {
    from.heard++;
    this.traffic++;
    if (from.hears) return from.hears({ channel, args });
    if (channel === A_WINDOW) {
      // As security.ts has it: a page opens no window, and an address goes to my own browser.
      if (isSafeExternalUrl(String(args[0]))) void shell.openExternal(String(args[0]));
      return;
    }
    if (ask === undefined) return from.contents.say(channel, args);
    if (channel === BRIDGE_CHANNELS.request) {
      this.asked.push(String(args[0]));
      this.asks.push({ method: String(args[0]), params: args[1] });
    }
    const done = from.contents.ask(channel, args).then(
      (answer) => {
        const give = (): void => this.give(from, "showstewardAnswer", [ask, this.world.donations.forAPage(answer), null]);
        if (this.late?.is(args)) return void (this.late.give = give);
        give();
        if (this.late?.after(args)) this.late.give?.();
      },
      (err: unknown) => {
        this.broken.push(String(err));
        this.give(from, "showstewardAnswer", [ask, null, String(err)]);
      },
    );
    this.doing.add(done);
    void done.finally(() => this.doing.delete(done));
  }

  // ------------------------------------------------------------ time, and rest

  /** Everything between here and the pages has come in, and each has drawn what it was told. */
  async rest(still: boolean): Promise<boolean> {
    const before = this.traffic;
    // Its clock stands and nothing has gone to it: there is nothing it could be doing.
    if (still && this.quietAt === before) return true;
    await Promise.all(this.giving);
    for (const open of [...this.open.values()]) {
      const said = await open.page
        .evaluate(() => (globalThis as unknown as { showstewardRest: () => Promise<number> }).showstewardRest())
        .catch((err: unknown) => {
          // Closed or loading again just now: looked at afresh. Anything else is a fault, and never "at rest".
          if (GONE.test(String(err))) return null;
          throw err;
        });
      if (said === null) {
        await new Promise((resolve) => setImmediate(resolve));
        return false;
      }
      for (const stuck = realLimit(STUCK_MS); open.heard < said; await new Promise((resolve) => setImmediate(resolve)))
        if (stuck.aborted) throw new Error(`The page said ${said} things and ${open.heard} came in`);
      if (open.loading.size > 0) {
        await new Promise((resolve) => setImmediate(resolve));
        return false;
      }
    }
    if (this.traffic !== before) return false;
    this.quietAt = before;
    return true;
  }
  /** What `traffic` was when everything was last at rest. */
  private quietAt = -1;
  async move(ms: number, leap = false): Promise<void> {
    await Promise.all([...this.clocks].map((clock) => (this.open.size > 0 && !leap ? clock.runFor(ms) : clock.fastForward(ms))));
  }
  step(): number {
    return this.open.size > 0 ? 250 : Infinity;
  }
}
