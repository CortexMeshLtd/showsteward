/**
 * The windows of the built app in a @journey scenario: its own, in Electron, hidden as in the plan suite. What a person does in them is
 * screen.ts's, as in @screen. New here is how they are opened and closed (by the app), and that the programs behind them are moved and
 * waited for with them.
 */
import type { BrowserContext, Page } from "@playwright/test";
import type { ShowSteward } from "../../../plan/support/app.js";
import { inPage } from "../settle.js";
import { Screen } from "../screen.js";
import { ownClipboard, Windows, type WindowName } from "../windows.js";
import type { AppWorld } from "./app-world.js";

const NAMES: Record<string, WindowName> = { "/index.html": "dashboard", "/studio.html": "studio" };
/** What the browser says of a page that has closed, or is loading again. */
const GONE = /closed|destroyed|navigation|crashed/i;
interface Bridge {
  request(method: string, params: unknown): Promise<unknown>;
  windows: { open(target: string, route?: string): Promise<void>; compact(): Promise<boolean> };
}
interface Its {
  page: Page;
  loading: Set<unknown>;
}

export class AppWindows extends Windows {
  private app: ShowSteward | null = null;
  /** Every page of the app: the dashboard and the Studio, and those nobody sees. */
  private readonly pages = new Map<Page, Its>();
  /** What was begun beside the scenario's own steps, and is waited for. */
  private readonly going = new Set<Promise<unknown>>();
  private failed: unknown = null;
  private came = 0;
  private get mine(): AppWorld {
    return this.world as unknown as AppWorld;
  }

  /** Before any page of it opens: a page reads its clock as it loads. */
  async follows(context: BrowserContext): Promise<void> {
    const now = this.world.time.now();
    await context.addInitScript(inPage);
    await context.addInitScript(ownClipboard);
    await context.clock.install({ time: now - 1 });
    await context.clock.pauseAt(now);
    await context.addInitScript("showstewardFrames.pretend()");
    this.clocks.add(context.clock);
    context.on("page", (page) => this.comes(page));
    context.once("close", () => this.clocks.delete(context.clock));
  }
  isOf(app: ShowSteward): void {
    this.app = app;
  }
  during(work: Promise<unknown>): void {
    const all = work.catch((err: unknown) => (this.failed = err)).finally(() => this.going.delete(all));
    this.going.add(all);
  }
  private comes(page: Page): void {
    const its: Its = { page, loading: new Set() };
    this.pages.set(page, its);
    this.came++;
    const name = (): string => this.nameOf(page) ?? "a page nobody sees";
    page.on("pageerror", (err) => this.broken.push(`${name()}: ${err.message}`));
    page.on("console", (line) => this.isWrong(line) && this.broken.push(`${name()}: ${line.text()} ${line.location().url}`.trim()));
    page.on("request", (request) => its.loading.add(request));
    for (const over of ["requestfinished", "requestfailed"] as const)
      page.on(over as "requestfinished", (request) => {
        its.loading.delete(request);
        this.came++;
      });
    page.on("close", () => {
      this.pages.delete(page);
      for (const [name, open] of this.open) if (open.page === page) this.open.delete(name);
      this.came++;
    });
  }
  private nameOf(page: Page): WindowName | undefined {
    return page.isClosed() || !URL.canParse(page.url()) ? undefined : NAMES[new URL(page.url()).pathname];
  }
  /** Those that have opened by now, by their names. */
  private finds(): void {
    for (const { page, loading } of this.pages.values()) {
      const name = this.nameOf(page);
      if (!name || this.open.get(name)?.page === page) continue;
      this.open.set(name, { page, screen: new Screen(page, this.world, name), loading, heard: 0, contents: null as never });
    }
  }

  // ------------------------------------------------------------ opening and closing

  /** As the app's own buttons do it, from a window that is open; with none, from its icon by the clock. */
  protected override async load(name: WindowName, route = ""): Promise<Screen> {
    await this.world.client();
    const from = [...this.open.values()].at(-1);
    if (from) {
      await from.page.evaluate(([target, route]) => (globalThis as unknown as { showsteward: Bridge }).showsteward.windows.open(target, route || undefined), [
        name,
        route,
      ] as const);
    } else await this.world.tray.say(name === "studio" ? "studio" : "open");
    await this.world.time.sees(() => {
      if (!this.open.has(name)) throw new Error(`The ${name} doesn't open`);
    }, 100);
    this.comesForward(name);
    return this.open.get(name)!.screen;
  }
  /** Last, as front() has it. */
  comesForward(name: string): void {
    const now = this.open.get(name as WindowName);
    if (!now) return;
    this.open.delete(name as WindowName);
    this.open.set(name as WindowName, now);
  }
  override async awayAndBack(): Promise<void> {
    const hash = await this.away();
    await this.show("studio", hash);
  }
  /** What the app itself has: the strip may be from before it was closed. */
  override async strip(on: boolean): Promise<Screen> {
    const { page } = await this.show("dashboard");
    this.compact = await page.evaluate(() => (globalThis as unknown as { showsteward: Bridge }).showsteward.windows.compact());
    return super.strip(on);
  }
  /** By its cross. */
  override async shut(name: WindowName): Promise<void> {
    if ((name === "dashboard" || name === "studio") && this.open.has(name)) await this.app!.closeWindow(name);
    await this.world.moment();
  }
  /** All at once, whatever ShowSteward is doing. */
  async closeBoth(): Promise<void> {
    await Promise.all(["studio", "dashboard"].map((name) => this.app!.closeWindow(name as "studio" | "dashboard")));
  }
  /** Those I can see, by the app itself: one it has forgotten counts too. */
  async areOpen(): Promise<string[]> {
    // The last one takes the window program with it. The Core goes on.
    if (!this.mine.doors.runs("windows")) return [];
    const pages = await this.app!.electron.evaluate(({ BrowserWindow }) =>
      BrowserWindow.getAllWindows().flatMap((win) => (win.getTitle() === "ShowSteward music" ? [] : win.webContents.getURL().replace(/^.*\/|\.html.*$/g, ""))),
    );
    return pages.map((page) => (page === "index" ? "dashboard" : page)).sort();
  }
  /** The windows nobody sees that play the music to me. */
  async players(): Promise<number> {
    if (!this.mine.doors.runs("windows")) return 0;
    return this.app!.electron.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().filter((win) => win.getTitle() === "ShowSteward music").length);
  }
  /** Whether one of them has a question open. */
  async isAsking(): Promise<boolean> {
    for (const { page } of this.open.values()) if ((await page.locator("dialog:modal").count()) > 0) return true;
    return false;
  }
  override async resizes(name: string, width: number, height: number): Promise<boolean> {
    const file = Object.entries(NAMES).find(([, one]) => one === name)![0];
    const is = await this.app!.electron.evaluate(
      ({ BrowserWindow }, { file, width, height }) => {
        const win = BrowserWindow.getAllWindows().find((one) => one.webContents.getURL().includes(file))!;
        win.setContentSize(width, height);
        return win.getContentSize();
      },
      { file, width, height },
    );
    if (is.join() !== [width, height].join()) throw new Error(`Windows makes the ${name} ${is.join(" by ")}, and not ${width} by ${height}`);
    return true;
  }
  /** Where one is on my monitor and how large; at `to` once I have dragged it there. */
  async isAt(name: WindowName, to?: { x: number; y: number; width: number; height: number }): Promise<{ x: number; y: number; width: number; height: number }> {
    const file = Object.entries(NAMES).find(([, one]) => one === name)![0];
    const now = await this.app!.electron.evaluate(
      ({ BrowserWindow }, { file, to }) => {
        const win = BrowserWindow.getAllWindows().find((one) => one.webContents.getURL().includes(file))!;
        if (to) win.setBounds(to);
        return win.getNormalBounds();
      },
      { file, to },
    );
    await this.world.moment();
    return now;
  }
  /** How the system draws one: before its page has drawn anything, its title bar as it was last told, and how large everything in it is. */
  async drawn(name: WindowName): Promise<{ before: string; title: { color: string; symbolColor: string } | undefined; zoom: number }> {
    const file = Object.entries(NAMES).find(([, one]) => one === name)![0];
    return this.app!.electron.evaluate(({ BrowserWindow }, file) => {
      const win = BrowserWindow.getAllWindows().find((one) => one.webContents.getURL().includes(file))!;
      const { showstewardTitles } = globalThis as unknown as { showstewardTitles: Map<number, { color: string; symbolColor: string }> };
      return { before: win.getBackgroundColor(), title: showstewardTitles.get(win.id), zoom: win.webContents.getZoomFactor() };
    }, file);
  }
  /** ShowSteward has ended. */
  allGone(): void {
    this.open.clear();
    this.pages.clear();
    this.app = null;
    this.clocks.clear();
  }
  /** The scenario is over: what goes wrong as everything closes is nobody's. */
  isOver(): void {
    this.over = true;
  }
  private over = false;

  // ------------------------------------------------------------ time, and rest

  /** Everything between the pages, the window program and the Core has come in, and each page has drawn what it was told. */
  override async rest(): Promise<boolean> {
    if (this.over) return true;
    // Whatever it was that failed, as it was thrown.
    // eslint-disable-next-line @typescript-eslint/only-throw-error
    if (this.failed) throw this.failed;
    if (this.going.size > 0) {
      await new Promise((resolve) => setImmediate(resolve));
      return false;
    }
    const { doors } = this.mine;
    const [came, state] = [this.came, doors.state];
    for (const its of [...this.pages.values()]) if (!(await this.isDone(its))) return false;
    if (!(await doors.rest())) return false;
    this.finds();
    return came === this.came && state === doors.state;
  }
  private async isDone({ page, loading }: Its): Promise<boolean> {
    // One of the app's own before it has its address, and what isn't ours to ask.
    if (page.isClosed() || !page.url().startsWith("showsteward:")) return true;
    const said = await page
      .evaluate(async () => {
        const it = globalThis as unknown as { showstewardRest?: () => Promise<number>; showsteward?: Bridge };
        // What the window program has sent before its answer has come in here before it.
        await it.showsteward?.request("app.ping", { atRest: true });
        await it.showstewardRest?.();
        return true;
      })
      .catch((err: unknown) => {
        if (GONE.test(String(err))) return false;
        throw err;
      });
    if (said && loading.size === 0) return true;
    await new Promise((resolve) => setImmediate(resolve));
    return false;
  }
  override async move(ms: number, leap = false): Promise<void> {
    // Together, as in a streamer's own: what one tells the other comes in at the same time.
    const moves = async (clock: BrowserContext["clock"]): Promise<void> => {
      await (leap ? clock.fastForward(ms) : clock.runFor(ms)).catch((err: unknown) => {
        // The windows that ShowSteward closes as it ends take theirs with them.
        if (!GONE.test(String(err))) throw err;
        this.clocks.delete(clock);
      });
    };
    await Promise.all([this.mine.doors.move(ms), ...[...this.clocks].map(moves)]);
  }
  override step(): number {
    return this.open.size > 0 ? 250 : Infinity;
  }
  due(longer?: number): number {
    return this.mine.doors.due(longer);
  }
}
