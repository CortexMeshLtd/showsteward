/**
 * ShowSteward's window program, where a story has no page: what the background service starts it for, and which windows it says are
 * open. For a story about more than that it is its own code (apps/desktop/src) that opens my windows, opens a page again that has
 * crashed, and starts the background service again, put together as main.ts does. Made up are the windows themselves and the
 * programs: nothing is started or ended but the service of this scenario.
 */
import { KEEPS_STOPPING_WORDS, keepCore, type KeepCore } from "../../../apps/desktop/src/core-launch/keep-core.js";
import { FROZEN_MS, SLOW_START_WORDS, watchCore } from "../../../apps/desktop/src/core-launch/watch-core.js";
import { extraWindowKey, extraWindowOf, type ExtraWindows } from "../../../apps/desktop/src/window/extra-windows.js";
import type { AppWindowId } from "../../../apps/desktop/src/window/main-window.js";
import { createPageRescue, pageRescueWords, type PageRescue } from "../../../apps/desktop/src/window/page-rescue.js";
import type { WindowPlaces } from "../../../apps/desktop/src/window/places.js";
import { BACKGROUND_ARG, QUIT_BACKUP_ARG, STUDIO_ARG } from "../../../packages/core/src/app/shell.js";
import type { CoreDeps } from "../../../packages/core/src/app/core-deps.js";
import { keepsMyWindows } from "./my-windows.js";
import type { Question } from "./telling.js";
import type { Client, World } from "./world.js";

export type AppWindow = "dashboard" | "studio";
interface Open {
  rescue: PageRescue;
  /** Its page has gone: the window is empty. */
  crashed: boolean;
  /** How often its page was opened again. */
  again: number;
}
interface Behind {
  client: Client;
  extras: ExtraWindows;
  places: WindowPlaces;
  keeper: KeepCore;
  watcher: { stop(): void };
}
/** How often it is looked whether it wants something ended or started. */
const LOOKS_MS = 500;
const NAMES = { dashboard: "The dashboard", studio: "The Studio" } as const;

export class WindowProgram {
  /** Those that weren't open and opened, since I last did something. */
  opened: AppWindowId[] = [];
  /** Every time one was asked for, open or not: one that is open comes in front of what I am doing. */
  asked: AppWindowId[] = [];
  /** What it asks me, in a message of Windows' own. */
  question: Question | null = null;
  /** How often it has started the background service again, since I last did something. */
  startedAgain = 0;
  private telling: Promise<unknown> = Promise.resolve();
  private readonly windows = new Map<AppWindowId, Open>();
  private behind: Promise<Behind> | null = null;
  private leaving = false;
  /** Only the background service has gone: this program and its windows are still there. */
  private stays = false;
  /** What it has asked for that takes this scenario's own time to do: the service ended, or started. */
  private readonly toDo: (() => Promise<void>)[] = [];

  constructor(private readonly world: World) {}

  /** For a story about which of them are open. */
  begins(): Partial<CoreDeps> {
    const { onPages, part, story } = this.world;
    const isOneOfThem = part === "shell" || (part === "show" && story.includes("the dashboard opens"));
    if (onPages || !isOneOfThem || !story.some((words) => /\b(dashboard|Studio) (opens?|is open|isn't open)\b|ShowSteward window|the window "/.test(words)))
      return {};
    return {
      windowCommand: { command: "ShowSteward", args: [] },
      launchWindowForTests: ({ args }) => {
        if (args.includes(BACKGROUND_ARG) || args.includes(QUIT_BACKUP_ARG)) return;
        this.telling = this.open(args.includes(STUDIO_ARG) ? "studio" : "dashboard");
      },
    };
  }
  /**
   * The icon by the clock has heard nothing of the background service for a minute. Started with no window, this program asks it for
   * itself: one that says nothing to it either is ended, and another is started (core-launch/frozen-core.ts).
   */
  startedByTheIcon(args: readonly string[]): void {
    if (!args.includes(BACKGROUND_ARG)) this.telling = this.open(args.includes(STUDIO_ARG) ? "studio" : "dashboard");
    void this.world.service.client().then(async (client) => {
      const answers = await client.request("app.heartbeat", {}, { timeoutMs: FROZEN_MS }).then(
        () => true,
        () => false,
      );
      client.close();
      if (answers) return;
      this.toDo.push(async () => {
        await this.serviceIsGone();
        this.startedAgain++;
        await this.world.startShowSteward();
      });
    });
  }

  // ------------------------------------------------------------ its windows

  /** Opens it, or brings it forward. */
  async open(id: AppWindowId, asked = true): Promise<void> {
    if (asked) this.asked.push(id);
    // Known before it opens: which of mine were there with the dashboard before.
    if (id === "dashboard" && !this.windows.has(id)) await this.runs();
    if (this.windows.has(id)) return;
    this.opened.push(id);
    const it: Open = { crashed: false, again: 0, rescue: this.rescueOf(id, () => it) };
    this.windows.set(id, it);
    await this.tells();
    if (id === "dashboard") (await this.runs()).extras.dashboardOpened();
  }
  private rescueOf(id: AppWindowId, it: () => Open): PageRescue {
    return createPageRescue({
      gone: () => this.windows.get(id) !== it() || this.leaving,
      reload: () => {
        it().crashed = false;
        it().again++;
      },
      // One that hangs never does.
      answered: () => new Promise(() => undefined),
      report: () => undefined,
      ask: (about, signal) => {
        const words = pageRescueWords(id === "dashboard" || id === "studio" ? NAMES[id] : "An extra window", about);
        return this.asks({ message: words.message, detail: words.detail, buttons: [words.again, words.leave] }, signal);
      },
    });
  }
  /** Gives whether the first of its buttons was pressed. */
  private asks({ message, detail, buttons }: { message: string; detail: string; buttons: string[] }, signal?: AbortSignal): Promise<boolean> {
    return new Promise((resolve) => {
      const answer = (yes: boolean) => async (): Promise<void> => {
        if (this.question === mine) this.question = null;
        resolve(yes);
        await this.catchesUp();
      };
      const mine: Question = { asks: message, why: detail, answers: Object.fromEntries(buttons.map((words, i) => [words, answer(i === 0)])), overAll: true };
      this.question = mine;
      signal?.addEventListener("abort", () => void answer(false)());
    });
  }
  private shut(id: AppWindowId): void {
    const it = this.windows.get(id);
    if (!it) return;
    this.windows.delete(id);
    it.rescue.end();
    const extra = extraWindowOf(id);
    this.telling = this.tells().then(async () => {
      const { extras } = await this.runs();
      if (extra !== null) extras.closed(extra);
      else if (id === "dashboard") extras.dashboardClosed();
    });
  }
  async close(...ids: AppWindowId[]): Promise<void> {
    await this.rests();
    this.isAway = !this.isRunning;
    for (const id of ids) this.shut(id);
    this.opened = this.opened.filter((id) => !ids.includes(id));
    await this.rests();
    await this.tells();
  }
  /** "Windows" on the dashboard: one of mine by its id. */
  async presses(id: string): Promise<void> {
    if (!(await (await this.runs()).extras.ask(id, false))) throw new Error("It isn't one of my windows");
    await this.rests();
  }
  isThere(id: AppWindowId): boolean {
    return this.windows.has(id);
  }
  /** As ShowSteward has it. */
  async isOpen(name: AppWindow): Promise<boolean> {
    await this.rests();
    return (await (await this.world.client()).request("app.getStatus", {})).windowsOpen[name];
  }
  /** Its page goes. Opened again or not, the program has seen to it. */
  async crashes(id: AppWindowId): Promise<void> {
    const it = this.windows.get(id);
    if (!it) throw new Error(`${id} isn't open`);
    it.crashed = true;
    it.rescue.stopped("crashed");
    await this.world.moment();
  }
  /** Its page doesn't answer, or does again. */
  hangs(id: AppWindowId, on: boolean): void {
    const it = this.windows.get(id);
    if (!it) throw new Error(`${id} isn't open`);
    if (on) it.rescue.hangs();
    else it.rescue.answers();
  }
  /** How often its page has been opened again, and whether it is empty now. */
  pageOf(id: AppWindowId): { again: number; isEmpty: boolean } {
    const it = this.windows.get(id);
    if (!it) throw new Error(`${id} isn't open`);
    return { again: it.again, isEmpty: it.crashed };
  }
  /** ShowSteward was closed with its windows, and has started again since: with the dashboard, as whenever I start it. */
  private opensWithIt = false;
  /** Whatever it is doing with its windows is done. */
  async rests(): Promise<void> {
    if (this.opensWithIt && this.world.isRunning) {
      this.opensWithIt = false;
      await this.open("dashboard", false);
    }
    await this.world.time.during(this.telling);
    await this.world.time.settle();
    await this.world.time.during(this.telling);
  }
  /**
   * Says which are open. With none open it stays for the hotkeys: ShowSteward ends one that has nothing to stay for, and here that
   * would be this very program.
   */
  private async tells(): Promise<void> {
    await (
      await this.world.client()
    ).request("app.reportWindows", {
      pid: process.pid,
      dashboard: this.windows.has("dashboard"),
      studio: this.windows.has("studio"),
      extra: this.myOwn().length > 0,
      hotkeys: true,
    });
  }
  private readonly myOwn = (): string[] => [...this.windows.keys()].flatMap((id) => extraWindowOf(id) ?? []);

  // ------------------------------------------------------------ itself

  get isRunning(): boolean {
    return this.behind !== null;
  }
  /** The story begins with every window closed, so there is none of this program either. */
  private isAway = false;
  /** It is running, if it wasn't yet. */
  runs(): Promise<Behind> {
    this.isAway = false;
    return (this.behind ??= this.starts());
  }
  private async starts(): Promise<Behind> {
    const { world } = this;
    const client = await world.service.client();
    const { extras, places } = await keepsMyWindows(world, client, {
      open: (id, { asked }) => void (this.telling = this.open(extraWindowKey(id), asked)),
      close: (id) => this.shut(extraWindowKey(id)),
      openNow: this.myOwn,
      dashboardOpen: () => this.windows.has("dashboard"),
      leaving: () => this.leaving,
      changed: () => undefined,
    });
    const expected = (): boolean => this.leaving;
    const keeper = keepCore({
      client,
      expected,
      start: () =>
        new Promise((resolve) =>
          this.toDo.push(async () => {
            this.startedAgain++;
            await world.startShowSteward();
            resolve("started");
          }),
        ),
      gaveUp: () => void this.asks(KEEPS_STOPPING_WORDS).then((again) => again && keeper.again()),
      log: () => undefined,
    });
    const watcher = watchCore({
      client,
      expected,
      end: (pid) => {
        if (pid !== process.pid) throw new Error("That isn't this scenario's background service");
        this.toDo.push(() => this.serviceStops());
      },
      startingPid: () => Promise.resolve(process.pid),
      startAgain: () => this.asks(SLOW_START_WORDS),
      log: () => undefined,
    });
    client.onStateChange((state) => {
      if (state === "connected" && !this.leaving && world.isRunning) this.telling = this.tells();
    });
    return { client, extras, places, keeper, watcher };
  }
  /** Whether its windows reach the background service. */
  async connection(): Promise<Client["state"]> {
    return (await this.runs()).client.state;
  }
  /** Something that takes this scenario's own time to do, done as soon as that is there. */
  does(work: () => Promise<void>): void {
    this.toDo.push(work);
  }
  async until(work: Promise<unknown>): Promise<void> {
    let over = false;
    const done = work.finally(() => (over = true));
    await this.catchesUp();
    while (!over) {
      await this.world.time.advance(LOOKS_MS / 5);
      await this.catchesUp();
    }
    await done;
  }
  /** Windows ends it, whatever it is doing. */
  ends(): void {
    for (const { rescue } of this.windows.values()) rescue.end();
    this.windows.clear();
  }
  /** It was started again, as I start it. */
  beginsAgain(): void {
    this.telling = this.open("dashboard");
  }
  /** What it has asked for happens. */
  private async catchesUp(): Promise<void> {
    await this.world.time.settle();
    for (let next = this.toDo.shift(); next; next = this.toDo.shift()) {
      await next();
      await this.world.time.settle();
    }
  }
  /** Time passes, in which it may end the background service and start another. */
  async passes(ms: number): Promise<void> {
    if (!this.isAway) await this.runs();
    for (let left = ms; left > 0; left -= LOOKS_MS) {
      await this.world.time.advance(Math.min(LOOKS_MS, left));
      await this.catchesUp();
    }
  }
  /** The background service is gone from one moment to the next. This program isn't. */
  async serviceStops(): Promise<void> {
    await this.runs();
    await this.serviceIsGone();
  }
  private async serviceIsGone(): Promise<void> {
    this.stays = true;
    this.world.service.answersAgain();
    this.world.service.instead.delete("app.heartbeat");
    await this.world.crash();
    this.stays = false;
  }
  /** ShowSteward closes, every window of it. */
  async closes(): Promise<void> {
    if (this.stays || !this.behind) return;
    const { client, places, keeper, watcher } = await this.behind;
    await this.rests();
    this.leaving = true;
    for (const { rescue } of this.windows.values()) rescue.end();
    this.windows.clear();
    await this.world.time.during(places.settled());
    keeper.stop();
    watcher.stop();
    client.close();
    this.behind = null;
    this.opensWithIt = true;
    this.question = null;
    this.leaving = false;
  }
  marks(): void {
    this.opened = [];
    this.asked = [];
    this.startedAgain = 0;
  }
}
