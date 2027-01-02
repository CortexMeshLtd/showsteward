/**
 * Opening ShowSteward while something of it is there already: a copy whose window program is stuck, or a background service of this
 * version or an older one. What the new copy does about it is the app's own code (apps/desktop/src). Made up are the other copy
 * and the programs: none is started or ended, whatever that code asks for.
 */
import { mkdir, writeFile } from "node:fs/promises";
import net from "node:net";
import path from "node:path";
import { openCore, type CoreClient } from "../../../apps/desktop/src/core-launch/connect.js";
import { ensureCore, readCoreHint, type EnsureCoreResult } from "../../../apps/desktop/src/core-launch/ensure-core.js";
import { FROZEN_MS } from "../../../apps/desktop/src/core-launch/watch-core.js";
import { staleCoreSteps } from "../../../apps/desktop/src/core-launch/stale-core.js";
import { SECOND_COPY_PAGE_GLOBAL, windowEndpoint, type SecondCopyChoice, type SecondCopyPageState } from "../../../apps/desktop/src/window/second-copy.js";
import { runSecondCopy } from "../../../apps/desktop/src/window/second-copy-window.js";
import { ipcEndpoint, ipcKeyFile } from "../../../packages/core/src/ipc/index.js";
import { app, type BrowserWindow } from "./electron.js";
import type { World } from "./world.js";

/** The stuck copy's process. Windows gives a program no odd number, so there is none, whoever is asked to end it. */
const STUCK = 999_999_999;
/** How long Windows takes to end it. */
const ENDS_IN = 300;

/** What the other ShowSteward was like that ran in the background. */
export type Running = "nothing" | "the same version" | "an older version" | "an older version that won't stop";

export class OpenedTwice {
  /** The copy that is open answers nothing. */
  private stuck = false;
  /** Windows won't end it. */
  staysWhateverIDo = false;
  /** What asked it something, and waits. */
  private readonly asking = new Set<net.Socket>();
  private answers = false;
  private alive = true;
  /** The new copy's small window: what it shows, where there is no page. */
  private shown: SecondCopyPageState | null = null;
  private window: BrowserWindow | null = null;
  private choose: ((choice: SecondCopyChoice) => void) | null = null;
  /** The new copy started the window program again, or left. */
  startedAgain = false;
  left = false;
  private running: Running | null = null;
  /** How the background service was found, and how many were started. */
  how: EnsureCoreResult<unknown>["how"] | null = null;

  constructor(private readonly world: World) {}

  /** "I start ShowSteward" is about this. */
  get isSpokenOf(): boolean {
    return this.stuck || this.running !== null;
  }
  starts(): Promise<void> {
    return this.stuck ? this.secondCopyStarts() : this.windowStarts();
  }

  // ------------------------------------------------------------ a copy that is stuck

  private async places(): Promise<{ dataRoot: string; endpoint: string; hintFile: string }> {
    const dataRoot = path.join(await this.world.dir(), "data");
    return { dataRoot, endpoint: windowEndpoint(ipcEndpoint({ dataRoot })), hintFile: path.join(dataRoot, "window.json") };
  }
  /** The copy that is open is there, and says nothing to anybody. */
  async isStuck(): Promise<void> {
    this.stuck = true;
    const { dataRoot, endpoint, hintFile } = await this.places();
    await mkdir(dataRoot, { recursive: true });
    await writeFile(hintFile, JSON.stringify({ pid: STUCK, endpoint }));
    const server = net.createServer((socket) => {
      socket.on("error", () => socket.destroy());
      socket.on("close", () => this.asking.delete(socket));
      socket.on("data", () => (this.answers ? this.answer(socket) : this.asking.add(socket)));
    });
    await new Promise<void>((resolve, reject) => server.once("error", reject).listen(endpoint, resolve));
    this.world.after(() => {
      for (const socket of this.asking) socket.destroy();
      server.close();
    });
    this.endsNothing();
  }
  private answer(socket: net.Socket): void {
    socket.end(`${JSON.stringify({ pid: STUCK })}\n`);
  }
  /** It comes to: whatever it was asked meanwhile is answered now. */
  answersAfterAll(): void {
    this.answers = true;
    for (const socket of this.asking) this.answer(socket);
  }
  /** What the new copy asks Windows about the stuck one is answered here. Any other program is let be. */
  private endsNothing(): void {
    const kill = process.kill.bind(process);
    const { kill: asItWas } = Object.getOwnPropertyDescriptors(process);
    this.world.after(() => Object.defineProperty(process, "kill", asItWas));
    process.kill = (pid, signal) => {
      if (pid !== STUCK) return kill(pid, signal);
      if (!this.alive) throw Object.assign(new Error("ESRCH"), { code: "ESRCH" });
      if (signal === 0) return true;
      if (this.staysWhateverIDo) throw Object.assign(new Error("EPERM"), { code: "EPERM" });
      this.world.time.schedule(() => {
        this.alive = false;
        this.world.program.ends();
      }, ENDS_IN);
      return true;
    };
  }
  /** Another ShowSteward is started: Windows has told the first of it already, which did nothing. */
  private async secondCopyStarts(): Promise<void> {
    this.world.computer.makesWindow = (made) => this.makes(made);
    const roots = this.world.windows.roots;
    runSecondCopy({
      ...(await this.places()),
      pageRoots: roots,
      hidden: false,
      devTools: false,
      restart: () => {
        this.startedAgain = true;
        this.world.program.beginsAgain();
      },
      exit: () => {
        this.left = true;
        this.window?.close();
      },
      log: (message) => {
        if (!/EPERM/.test(message)) throw new Error(message);
      },
    });
    this.world.after(() => app.removeAllListeners("window-all-closed"));
    // As long as the other copy may take to answer, and a little over.
    await this.world.time.advance(3_500);
  }
  private makes(made: BrowserWindow): Promise<void> {
    this.window = made;
    made.once("closed", () => (this.shown = this.window = null));
    if (this.world.onPages) return this.world.windows.opensDialog(made);
    made.contents.runs = (code) => {
      const [, state] = new RegExp(`^${SECOND_COPY_PAGE_GLOBAL}\\.show\\((.*)\\)$`, "s").exec(code) ?? [];
      if (state !== undefined) this.shown = JSON.parse(state) as SecondCopyPageState;
      return state === undefined ? new Promise((resolve) => (this.choose = resolve)) : Promise.resolve();
    };
    return Promise.resolve();
  }
  get isAsking(): boolean {
    return this.window !== null && (this.world.onPages || this.shown !== null);
  }
  /** A button of the small window. "Restart ShowSteward" is there once I have said that the other one isn't responding. */
  async press(choice: SecondCopyChoice): Promise<void> {
    if (choice === "restart" && this.shown?.view !== "stuck") await this.press("not-responding");
    const { choose } = this;
    if (!choose) throw new Error("ShowSteward doesn't ask about another copy");
    this.choose = null;
    choose(choice);
    await this.world.time.settle();
  }

  // ------------------------------------------------------------ a background service that is there

  async runsInTheBackground(what: Running): Promise<void> {
    this.running = what;
    const { world } = this;
    if (what === "nothing") return;
    if (what !== "the same version") world.options.app = { version: "0.0.0-before" };
    world.onQuit = () => {
      if (what !== "an older version that won't stop") world.program.does(() => world.closeShowSteward());
    };
    await world.core();
    delete world.options.app;
  }
  /** As main.ts puts it together: the window program finds the service, or starts it. */
  private async windowStarts(): Promise<void> {
    const { world } = this;
    const dataRoot = path.join(await world.dir(), "data");
    const endpoint = ipcEndpoint({ dataRoot });
    const steps = staleCoreSteps({
      dataRoot,
      packaged: true,
      appVersion: world.computer?.version ?? "0.0.0-test",
      build: () => Promise.resolve(null),
      isAlive: () => world.isRunning,
    });
    const launch = async (): Promise<{ kind: "ready"; endpoint: string; pid: number }> => {
      await world.beginsRunning();
      return { kind: "ready", endpoint, pid: process.pid };
    };
    const found = ensureCore<CoreClient>({
      endpoint,
      readHint: () => readCoreHint(path.join(dataRoot, "core.json")),
      connect: (at) => openCore(at, ipcKeyFile(dataRoot), FROZEN_MS),
      examine: steps.examine,
      stop: steps.stop,
      launch: () => new Promise((resolve, reject) => world.program.does(() => launch().then(resolve, reject))),
    }).then(
      ({ connection, how }) => {
        connection.close();
        this.how = how;
      },
      (err: Error) => void (world.answered = [err.message]),
    );
    await world.program.until(found);
  }
}
