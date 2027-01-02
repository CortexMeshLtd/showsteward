/**
 * The whole built app, for a @journey scenario: ShowSteward as `pnpm build` makes it, in its own programs (the window program and the
 * Core), with everything outside it stood in for. How it works, in short (TESTING.md has it for whoever writes one):
 *
 *   - **Run** with `pnpm test:journeys`, after a build; `pnpm check` has a part of its own for them. Each scenario starts an app of
 *     its own, with a data folder made for it, so nothing is shared between two. Within a scenario ShowSteward can be quit and
 *     started again on that folder: what it kept is all there is.
 *   - **The same sentences** as @core and @screen, with their code as it is. That code talks to a `World`, and this is one: its pretend
 *     Twitch, OBS and donation services are in this process as always, the built Core asks for them here (doors.ts), and its windows are
 *     the app's own (app-windows.ts). A sentence that has to be done otherwise in a whole app is written `at("journey").When(…)`.
 *   - **Time** is the scenario's too. Both programs, the pages and the overlay have a clock that stands still. A step moves them all on
 *     together, no further than the next timer of any of them, and goes on only when all have finished: nothing is on its way between any
 *     two, no file is being read, and each page has drawn what it was told. So nothing sleeps or looks again for a while.
 *   - **When one fails** its sentence and line come first, then a picture of every window and of the overlay, what went wrong on a page
 *     by itself, and the end of what the Core wrote down.
 *   - **Safe beside the real one:** started by the plan suite's `ShowSteward.launch`, with all that it switches off (its app.ts), and with
 *     no sound, clipboard, hotkey or address of this computer's.
 */
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { ipcEndpoint, ipcKeyFile, createIpcClient } from "../../../../packages/core/src/ipc/index.js";
import type { Core } from "../../../../packages/core/src/app/core.js";
import { STUDIO_ARG } from "../../../../packages/core/src/app/shell.js";
import { patient } from "../../../../packages/core/src/ports/testing.js";
import { appContract } from "../../../../packages/protocol/src/index.js";
import { ShowSteward, type Sandbox } from "../../../plan/support/app.js";
import type { PretendClock } from "../../../plan/support/clock.js";
import { within } from "../../../plan/support/limits.js";
import { OVERLAY_PAGE_DIR } from "../../../plan/support/paths.js";
import type { Disk } from "../disk.js";
import type { Windows } from "../windows.js";
import { World, type Client } from "../world.js";
import { AppWindows } from "./app-windows.js";
import { Doors } from "./doors.js";

const IN_PROGRAM = path.join(import.meta.dirname, "in-program.cjs");
/** How long the programs have to be gone once ShowSteward has closed, in real time: only one that is stuck takes it. */
const GONE_MS = 20_000;

export class AppWorld extends World {
  readonly doors = new Doors();
  app: ShowSteward | null = null;

  constructor() {
    super(true);
    this.realOverlay.isUsed = true;
  }
  protected override makesWindows(): Windows {
    return new AppWindows(this);
  }
  override get isApart(): boolean {
    return true;
  }
  /** Of its windows, which see to the programs' time and rest as well: what goes on in one goes on in the other. */
  get appWindows(): AppWindows {
    return this.windows as AppWindows;
  }

  /** The app's own programs have this computer's real disk, so none that is slow or full: a story about one would pass whatever happens. */
  override async disk(): Promise<Disk> {
    const disk = await super.disk();
    const refused = (): never => {
      throw new Error("A journey's disk is a real one, and can't be slow or full: such a story is @core or @screen");
    };
    disk.waitsAt = refused;
    Object.defineProperty(disk.under, "full", { get: () => false, set: (full: boolean) => full && refused(), configurable: true });
    return disk;
  }
  /** A file by the name a story has for it ("Videos\ShowSteward\…"), in the folders this ShowSteward takes for mine. */
  inMyFolders(name: string): string {
    return path.join(this.box!.home, ...name.split("\\"));
  }
  private async sandbox(root: string): Promise<Sandbox> {
    const home = path.join(root, "home");
    const box: Sandbox = {
      root,
      home,
      data: path.join(root, "data"),
      appData: path.join(home, "AppData", "Roaming"),
      videos: path.join(home, "Videos"),
      files: path.join(root, "files"),
      overlayPage: OVERLAY_PAGE_DIR,
      faults: path.join(root, "window-faults.jsonl"),
      limits: path.join(root, "limits.json"),
      faultsRead: 0,
    };
    for (const dir of [path.join(box.data, "settings"), box.appData, box.videos, box.files, path.join(home, "Documents"), path.join(home, "Desktop")])
      await mkdir(dir, { recursive: true });
    return box;
  }
  /** As whoever has used it before left it: its three tips have been read. */
  private async tipsRead(box: Sandbox): Promise<void> {
    const file = path.join(box.data, "settings", "guidance.json");
    if (!this.windows.tipsSeen || existsSync(file)) return;
    await writeFile(file, JSON.stringify({ schemaVersion: 1, data: { tipsDone: true, lastVersion: null } }));
  }

  protected override async start(): Promise<{ core: Core; client: Client }> {
    // Another computer (`options.dataRoot`) is a folder of its own, with nothing in it of this one's.
    const root = this.options.dataRoot ?? (await this.dir());
    const box = this.boxes.get(root) ?? (await this.sandbox(root));
    this.boxes.set(root, box);
    this.box = box;
    await this.doors.opens();
    this.after(() => this.doors.closes());
    const parts = await this.parts();
    const written = path.join(box.root, "stand-ins.json");
    await writeFile(written, this.doors.standIn(parts));
    await this.tipsRead(box);
    this.overlay.starts();
    this.doors.hears.asked = (method: string, params: unknown) => {
      this.windows.asked.push(method);
      this.windows.asks.push({ method, params });
    };
    this.doors.hears["in front"] = (name: string) => this.appWindows.comesForward(name);
    const { computer } = this.windows;
    this.doors.beside.computer = { ask: (title: string) => computer.ask(title), opens: (what: string) => void computer.opened.push(what) };
    // Its icon's "Open ShowSteward" and the like: a window program is started, as the Core would have.
    this.doors.hears["the window program"] = (args: string[]) => void this.appWindows.during(this.opens(args, box, written));
    await this.opens([], box, written);
    const [endpoint, keyFile] = [ipcEndpoint({ dataRoot: box.data }), ipcKeyFile(box.data)];
    await this.time.sees(() => {
      if (!this.doors.runs("core") || !existsSync(path.join(box.data, "core.json"))) throw new Error("ShowSteward's Core doesn't start");
    }, 100);
    const client: Client = createIpcClient({ contract: appContract, endpoint, keyFile, ...patient });
    this.after(() => client.close());
    await this.time.sees(() => {
      if (!this.appWindows.at("dashboard")) throw new Error("ShowSteward's dashboard doesn't open");
    }, 100);
    this.music.isServedBy(client);
    this.notices.starts(client);
    this.after(() => (this.overlay.stops(), this.music.stops()));
    const core = { endpoint, keyFile } as Core;
    this.coresBefore = this.doors.cores;
    return { core, client };
  }
  /** How many there had been when the story last started ShowSteward: one that starts again by itself makes one more. */
  coresBefore = 0;
  /** The one whose ShowSteward runs, or ran last. */
  private box: Sandbox | null = null;
  private readonly boxes = new Map<string, Sandbox>();

  /** Starts the window program, as a click on ShowSteward does: it starts the Core if there is none. */
  private async opens(args: readonly string[], box: Sandbox, written: string): Promise<void> {
    if (this.app && this.doors.runs("windows")) {
      // It hands over to the one that runs, and ends.
      await this.app.startAgain(args);
      this.appWindows.comesForward(args.includes(STUDIO_ARG) ? "studio" : "dashboard");
      return;
    }
    this.doors.begins();
    const clock = {
      env: { ...this.doors.env, SHOWSTEWARD_FEATURE_NOW: String(this.time.now()), SHOWSTEWARD_FEATURE_DEPS: written },
      args: ["-r", IN_PROGRAM],
      follow: (context: Parameters<PretendClock["follow"]>[0]) => this.appWindows.follows(context),
    } as unknown as PretendClock;
    const app = await ShowSteward.launch({ headed: false, sandbox: box, clock, args: [...args, "--mute-audio"] }).catch((err: unknown) => {
      this.doors.neverBegan();
      throw err;
    });
    this.app = app;
    this.after(() => this.goes(app));
    this.appWindows.isOf(app);
    await this.doors.all("go");
  }
  /** With one open, or only its Core running, it is one click more. */
  override async beginsRunning(): Promise<void> {
    if (!this.started || this.wasClosed) return super.beginsRunning();
    await this.started;
    (this.doors.hears["the window program"] as (args: string[]) => void)([]);
    await this.time.sees(() => {
      if (!this.appWindows.at("dashboard")) throw new Error("ShowSteward's dashboard doesn't open");
    }, 100);
    await this.moment();
  }
  /** After the scenario, or once it has quit: whatever still runs of it is asked to quit, and ended if it doesn't. */
  private async goes(app: ShowSteward): Promise<void> {
    if (this.gone.has(app)) return;
    this.gone.add(app);
    await this.doors.all("run");
    await app.quit();
    if (this.app === app) this.app = null;
  }
  private readonly gone = new Set<ShowSteward>();

  /** By "Quit" at its icon, as a streamer does it: every program of it ends by itself, unless it has something to ask me first. */
  override async closeShowSteward(): Promise<void> {
    const { client } = await this.core();
    void client.request("app.quit", {}).catch(() => undefined);
    await this.time.settle();
    if (this.doors.runs("core") && (await this.appWindows.isAsking())) return;
    await this.endsByItself();
  }
  /** It is closing, or has closed, without my waiting for it. */
  async endsByItself(): Promise<void> {
    if (this.wasClosed) return;
    const { client } = await this.core();
    this.overlay.stops();
    this.music.stops();
    await this.hasEnded(this.app, client);
  }
  private async hasEnded(app: ShowSteward | null, client: Client): Promise<void> {
    // What it still does before it ends takes as long as it takes, by its own clock.
    await this.time.sees(
      () => {
        if (this.doors.runs("core")) throw new Error("ShowSteward's Core doesn't end");
      },
      100,
      30_000,
    );
    client.close();
    await this.time.sees(
      () => {
        if (this.doors.runs("windows")) throw new Error("ShowSteward's window program doesn't end");
      },
      100,
      30_000,
    );
    if (
      app &&
      (await within(
        GONE_MS,
        this.goes(app).then(() => true),
        false,
      )) === false
    )
      throw new Error("ShowSteward's programs are still there");
    this.appWindows.allGone();
    this.started = null;
    this.wasClosed = true;
  }

  /** What it said of itself, for whoever looks into a scenario that failed. */
  override said(): string[] {
    const faults = ShowSteward.takeFaults().map(({ name, message, stack }) => `the window program: ${stack ?? `${name}: ${message}`}`);
    const logs = this.box ? path.join(this.box.data, "logs") : "";
    const last = existsSync(logs) ? readdirSync(logs).sort().at(-1) : undefined;
    const lines = last ? readFileSync(path.join(logs, last), "utf8").trim().split("\n") : [];
    const wrong = lines.filter((line) => /"level":"(warn|error)"/.test(line)).slice(-10);
    return [
      ...faults,
      ...wrong.map((line) => `the Core's log: ${line}`),
      ...(this.app?.said.slice(-5).map((line) => `the window program said: ${line}`) ?? []),
    ];
  }

  override async close(): Promise<void> {
    this.appWindows.isOver();
    await super.close();
  }
}
