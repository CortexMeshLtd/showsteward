/**
 * ShowSteward's icon by the clock, stood in for: the program that draws it (apps/tray-helper) speaks in lines
 * (packages/core/src/tray/protocol.ts), and this keeps the last of each. It runs in every scenario, as it does for a streamer.
 */
import type { HelperProcess, SpawnHelper } from "../../../packages/core/src/tray/index.js";
import type { World } from "./world.js";

/**
 * How it looks whether ShowSteward's background service is still there (apps/tray-helper/src/watch.rs): the service says so every
 * few seconds, and after a minute of silence it starts the window program, though never in its own first five minutes, nor twice in five.
 */
const LOOKS_MS = 5_000;
const SILENT_MS = 60_000;
const NOT_BEFORE_MS = 5 * 60_000;

export class TrayIcon {
  private now: { lines: Map<string, string>; line: (line: string) => void; exit: (code: number | null) => void } | null = null;
  /** Told of every line it is sent: what another part stands in for (the players of other apps). */
  readonly heard: ((line: string) => void)[] = [];
  /** What it has said in messages of the computer's own since I last did something. */
  messages: string[] = [];
  /** The titles of those Windows still has in its notification centre. */
  centre: string[] = [];
  /** The last one a story looked for: "the message". */
  theMessage: string | null = null;
  /** How many of those there have been since the story began. */
  told = 0;
  /** "ShowSteward's tray icon isn't running". */
  missing = false;

  constructor(private readonly world: World) {}

  readonly spawn: SpawnHelper = (_command, [first, ...program]): HelperProcess => {
    const watch = first === "watch" ? this.watches(program.slice(1)) : null;
    const lines = new Map<string, string>();
    const listeners: ((line: string) => void)[] = [];
    const exits: ((code: number | null, error?: Error) => void)[] = [];
    const it = {
      lines,
      line: (line: string) => listeners.forEach((listener) => listener(line)),
      exit: (code: number | null) => {
        watch?.ends();
        if (this.now === it) this.now = null;
        exits.splice(0).forEach((listener) => listener(code));
      },
    };
    if (this.missing) queueMicrotask(() => it.exit(1));
    else {
      this.now = it;
      queueMicrotask(() => it.line("ready"));
    }
    return {
      pid: 1,
      send: (text) => {
        // One that is frozen says nothing.
        if (this.world.service.isFrozen) return;
        for (const line of text.split("\n").filter(Boolean)) {
          watch?.hears(line);
          const [what = ""] = line.split(" ");
          lines.set(what, line.slice(what.length + 1));
          // "sound Your recap is ready<tab>3 h, 14 new followers"
          if (what === "notify") {
            this.told++;
            const [title = "", text = ""] = line.replace(/^notify \w+ /, "").split("\t");
            this.messages.push(title, text);
            this.centre.push(title);
          }
          if (what === "notify-gone") this.centre = this.centre.filter((title) => title !== line.slice(what.length + 1));
          for (const listener of this.heard) listener(line);
          // Asked what other apps play, it says at once that nothing does, unless another part stands in for them.
          if (what === "media" && line !== "media off" && this.heard.length === 0) queueMicrotask(() => it.line("media"));
        }
      },
      closeInput: () => queueMicrotask(() => it.exit(0)),
      kill: () => queueMicrotask(() => it.exit(null)),
      onLine: (listener) => listeners.push(listener),
      onExit: (listener) => exits.push(listener),
    };
  };
  /** `args`: what it starts the window program with. */
  private watches(args: readonly string[]): { hears(line: string): void; ends(): void } {
    const { time, program } = this.world;
    let notBefore = time.now() + NOT_BEFORE_MS;
    let off = (): void => undefined;
    const looks = (last: number, silent: number): void => {
      off = time.schedule(() => {
        const passed = time.now() - last;
        // The PC slept: nothing could be heard.
        const now = passed > 2.5 * LOOKS_MS ? 0 : silent + passed;
        looks(time.now(), now);
        if (now < SILENT_MS || time.now() < notBefore) return;
        notBefore = time.now() + NOT_BEFORE_MS;
        program.startedByTheIcon(args);
      }, LOOKS_MS);
    };
    return {
      hears: (line) => {
        if (line !== "alive" && line !== "stopping") return;
        off();
        if (line === "alive") looks(time.now(), 0);
      },
      ends: () => off(),
    };
  }
  /** What it was last told of this ("music", "alerts"). */
  says(what: string): string | undefined {
    if (!this.now) throw new Error("ShowSteward's tray icon isn't running");
    return this.now.lines.get(what);
  }
  /** Says this line, or nothing while it isn't running. Gives whether it did. */
  line(line: string): boolean {
    this.now?.line(line);
    return this.now !== null;
  }
  /** A choice in its menu, or what it reports, as the program says it. */
  async say(line: string): Promise<void> {
    if (!this.line(line)) throw new Error("ShowSteward's tray icon isn't running");
    await this.world.time.settle();
  }
  /** Whether it is there now. */
  get isRunning(): boolean {
    return this.now !== null;
  }
  /** It stops by itself. */
  async stops(): Promise<void> {
    if (!this.now) throw new Error("ShowSteward's tray icon isn't running");
    this.now.exit(1);
    await this.world.time.settle();
  }
  /** It isn't there, from now on: it stops if it was running, and can't be started. */
  async goesAway(): Promise<void> {
    this.missing = true;
    await this.world.core();
    this.now?.exit(1);
    await this.world.time.settle();
  }
  /** It stops, and ShowSteward starts it again a second later. */
  async startsAgain(): Promise<void> {
    await this.world.core();
    this.now?.exit(1);
    await this.world.time.sees(() => {
      if (!this.now?.lines.has("music")) throw new Error("ShowSteward's tray icon doesn't start again");
    });
  }
}
