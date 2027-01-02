/**
 * The scenario's end of what is between it and the programs of the built app (in-program.cjs): their stand-ins are asked here, their
 * time is moved from here, and from here it is seen when all of them have finished. One connection to each, in lines of JSON.
 */
import { randomUUID } from "node:crypto";
import { createServer, type AddressInfo, type Server, type Socket } from "node:net";
import type { CoreDeps } from "../../../../packages/core/src/app/core-deps.js";
import { betweenUs, endsNow, leaveOut, overNow, type EndNow } from "../../../../packages/core/src/ports/testing/network.js";

/** With nothing new for so long, in real time, nothing more will come. */
const STUCK_MS = 20_000;
/** Kept from before a scenario puts its own time in its place. */
const realNow = performance.now.bind(performance);
const turn = (): Promise<void> => new Promise((resolve) => setImmediate(resolve));

interface Look {
  busy: string | null;
  /** Of what its threads and programs do, how much has been done, ever. */
  done: number;
  /** How many programs of the app it has started. */
  begun: number;
  /** What pages have said to it and it to them. */
  pages: { said: number; told: number };
  ends: EndNow[];
  /** How long each of its timers still waits, and how long a wait it is. */
  timers: [left: number, ms: number][];
}
type Order = "rest" | "move" | "run" | "go";
type Said =
  | { hello: "core" | "windows"; pid: number; key: string }
  | { done: number; answer?: unknown; wrong?: string }
  | { ask: number; of: string; what: string; args: unknown[] }
  | { opens: number; of: string; args: unknown[] }
  | { tells: number; what: string; args: unknown[] }
  | { says: string; args: unknown[] };

/** One program of the app that runs now. */
class Program {
  look: Look | null = null;
  private made = 0;
  private readonly orders = new Map<number, { resolve: (answer: unknown) => void; reject: (err: Error) => void }>();
  /** What it has opened of a stand-in's, by its number for it. */
  readonly opened = new Map<number, Record<string, (...args: never[]) => unknown>>();
  constructor(
    readonly name: "core" | "windows",
    readonly pid: number,
    private readonly socket: Socket,
  ) {}
  say(what: object): void {
    if (this.socket.writable) this.socket.write(`${JSON.stringify(what)}\n`);
  }
  /** Null when it has gone, before or meanwhile. */
  order<T>(order: Order, about: object = {}): Promise<T | null> {
    if (!this.socket.writable) return Promise.resolve(null);
    return new Promise((resolve, reject) => {
      this.orders.set(++this.made, { resolve: resolve as (answer: unknown) => void, reject });
      this.say({ order, id: this.made, ...about });
    });
  }
  did({ done, answer, wrong }: { done: number; answer?: unknown; wrong?: string }): void {
    const order = this.orders.get(done)!;
    this.orders.delete(done);
    if (wrong === undefined) order.resolve(answer);
    else order.reject(new Error(`The ${this.name === "core" ? "Core" : "window program"}: ${wrong}`));
  }
  ends(): void {
    for (const { resolve } of this.orders.values()) resolve(null);
    this.orders.clear();
  }
}

/** What crosses in the doors' own ways; all else of the Core's is written down as it is. */
const DOORS = [
  "http",
  "discordHttp",
  "fetchPicture",
  "secrets",
  "connectWebSocket",
  "obsSocketForTests",
  "spawnTrayHelper",
  "tts",
  "rulesForTests",
  "programs",
] as const satisfies readonly (keyof CoreDeps)[];
type Door = (typeof DOORS)[number];
/** The built app has its own of these: its folders, its version, how it starts its windows and quits, and what chance picks. */
const ITS_OWN: readonly (keyof CoreDeps)[] = [
  "dataRoot",
  "app",
  "onQuitRequested",
  "musicPageDir",
  "overlayPageDir",
  "chanceForTests",
  "obsComputer",
  "converterForTests",
  "windowCommand",
  "launchWindowForTests",
  "pairingCheckForTests",
  // No story of a whole app has a picture of a wishlist gift. With a pretend internet and not this, the Core asks for none.
  "askPicture",
];

/** As JSON gives it back, or an error for what would be lost on the way. */
function plain(name: string, value: unknown): unknown {
  const text = JSON.stringify(value, (key, one: unknown) => {
    if (typeof one === "function")
      throw new Error(`A journey's Core can't be given "${name}"${key ? ` (${key})` : ""} yet: it needs a door of its own (run/app/doors.ts)`);
    return one;
  });
  return text === undefined ? undefined : (JSON.parse(text) as unknown);
}

export class Doors {
  private readonly key = randomUUID();
  private server: Server | null = null;
  private port = 0;
  private readonly programs = new Set<Program>();
  private deps: Partial<CoreDeps> = {};
  /** Told what the spoken words are, the pages' questions, and that the Core wants a window. */
  readonly hears: Record<string, (...args: never[]) => void> = {};
  /** What isn't the Core's: this computer, for the window program. */
  readonly beside: Record<string, object> = { core: { mayStart: () => this.mayStart } };
  private mayStart = Promise.resolve();
  /** The next Core begins, and gets no further until it is let go: what happens before it is back happens every time, however quick this computer is. */
  holdsCore(): () => void {
    let go = (): void => undefined;
    this.mayStart = new Promise((resolve) => (go = resolve));
    return go;
  }
  /** Said hello, ever, and started from here. */
  private greeted = 0;
  private startedHere = 0;
  private begunByGone = 0;
  /** How many Cores there have been: a restore, or a fault, starts another. */
  cores = 0;
  private over: string[] = [];
  /** Everything as it was at the last look, and since when nothing has changed. */
  state = "";
  private since = 0;

  async opens(): Promise<void> {
    if (this.server) return;
    const server = createServer((socket) => this.answers(socket));
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    this.port = (server.address() as AddressInfo).port;
    leaveOut(this.port);
    this.server = server;
  }
  closes(): void {
    this.server?.close();
    this.server = null;
  }
  get env(): Record<string, string> {
    return { SHOWSTEWARD_FEATURE_DOOR: `${this.port}:${this.key}` };
  }
  /** The Core's stand-ins from now on. Gives what is to be written down for it. */
  standIn(deps: Partial<CoreDeps>): string {
    this.deps = deps;
    const doors = DOORS.filter((name) => deps[name] !== undefined);
    const rest = Object.entries(deps).filter(([name]) => !(DOORS as readonly string[]).includes(name) && !(ITS_OWN as readonly string[]).includes(name));
    return JSON.stringify({ doors, values: Object.fromEntries(rest.map(([name, value]) => [name, plain(name, value)])) });
  }
  /** A program of the app is about to be started from here. */
  begins(): void {
    this.startedHere++;
    this.since = realNow();
  }
  /** It never got there. */
  neverBegan(): void {
    this.startedHere--;
  }
  get isRunning(): boolean {
    return this.programs.size > 0;
  }
  runs(name: "core" | "windows"): boolean {
    return [...this.programs].some((one) => one.name === name);
  }

  private answers(socket: Socket): void {
    socket.setNoDelay(true);
    socket.setEncoding("utf8");
    let program: Program | null = null;
    let text = "";
    socket.on("data", (part: string) => {
      text += part;
      const lines = text.split("\n");
      text = lines.pop()!;
      for (const line of lines) {
        const said = JSON.parse(line) as Said;
        if (!("hello" in said)) {
          if (program) this.hear(program, said);
          continue;
        }
        if (said.key !== this.key) return void socket.destroy();
        program = new Program(said.hello, said.pid, socket);
        this.programs.add(program);
        this.greeted++;
        if (said.hello === "core") this.cores++;
      }
    });
    // A program that ends cuts it off.
    socket.on("error", () => undefined);
    socket.on("close", () => {
      if (!program) return;
      this.programs.delete(program);
      this.begunByGone += program.look?.begun ?? 0;
      // Whoever was at the other end hears that it has gone.
      for (const it of program.opened.values()) (it.close ?? it.kill)?.();
      program.ends();
    });
  }
  private hear(from: Program, said: Exclude<Said, { hello: unknown }>): void {
    if ("done" in said) return from.did(said);
    if ("ask" in said) {
      const { ask, of, what, args } = said;
      const it = (this.beside[of] ?? this.deps[of as Door]) as unknown as Record<string, (...args: unknown[]) => Promise<unknown>>;
      const does = typeof it === "function" ? (it as (...args: unknown[]) => Promise<unknown>)(...args) : it[what]!(...args);
      void Promise.resolve(does).then(
        (answer) => from.say({ answers: ask, answer }),
        (err: Error) => from.say({ answers: ask, wrong: { ...err, name: err.name, message: err.message } }),
      );
    } else if ("opens" in said) {
      const { opens, args } = said;
      const tells =
        (what: string) =>
        (...args: unknown[]): void =>
          from.say({ tell: opens, what, args });
      const events = (names: readonly string[]): never => Object.fromEntries(names.map((name) => [name, tells(name)])) as never;
      let it: object;
      if (said.of === "connectWebSocket") it = this.deps.connectWebSocket!(args[0] as string, events(["onOpen", "onMessage", "onClose"]));
      else if (said.of === "obsSocketForTests") it = this.deps.obsSocketForTests!(args[0] as string, events(["open", "message", "close"]));
      else {
        const helper = this.deps.spawnTrayHelper!(args[0] as string, args[1] as string[]);
        helper.onLine(tells("onLine"));
        helper.onExit((code) => tells("onExit")(code));
        it = helper;
      }
      from.opened.set(opens, it as never);
    } else if ("tells" in said) (from.opened.get(said.tells)![said.what] as (...args: unknown[]) => unknown)(...said.args);
    else if (said.says === "rulesForTests") this.deps.rulesForTests?.(said.args[0] as never);
    else if (said.says === "programs") this.deps.programs?.(said.args[0] as string, said.args[1] as string[], {});
    else (this.hears[said.says] as ((...args: unknown[]) => void) | undefined)?.(...said.args);
  }

  /** Each does this, and it has been done. */
  async all(order: Order, about: object = {}): Promise<void> {
    await Promise.all([...this.programs].map((one) => one.order(order, about)));
  }

  /**
   * Whether all of them had finished what they were doing at this look and nothing had changed since the one before. A program that was
   * started and hasn't said hello is waited for, in real time.
   */
  async rest(): Promise<boolean> {
    if (this.programs.size === 0 && this.greeted === this.startedHere + this.begunByGone) return true;
    const programs = [...this.programs];
    await Promise.all(
      programs.map(async (one) => {
        one.look = (await one.order<Look>("rest", { over: this.over })) ?? one.look;
      }),
    );
    const looks = programs.flatMap(({ look }) => (look ? [look] : []));
    const mine = endsNow(this.over);
    const ends = [...mine, ...looks.flatMap((look) => look.ends)];
    this.over = overNow(ends);
    const begun = this.startedHere + this.begunByGone + looks.reduce((sum, look) => sum + look.begun, 0);
    const starting = begun > this.greeted ? "a program of the app that was started" : null;
    const what = starting ?? looks.find(({ busy }) => busy)?.busy ?? betweenUs(ends);
    const state = JSON.stringify([begun, this.greeted, looks.map(({ busy, done, pages, ends }) => [busy, done, pages, ends]), mine]);
    const isSame = state === this.state;
    this.state = state;
    if (!isSame) this.since = realNow();
    if (isSame && what === null && programs.every((one) => this.programs.has(one))) return true;
    if (what !== null && realNow() - this.since > STUCK_MS) throw new Error(`The app never came to rest: ${what}`);
    await turn();
    return false;
  }
  async move(ms: number): Promise<void> {
    for (const { look } of this.programs) if (look) look.timers = look.timers.map(([left, wait]) => [Math.max(0, left - ms), wait]);
    await this.all("move", { ms });
  }
  due(longer = 0): number {
    return Math.min(Infinity, ...[...this.programs].flatMap(({ look }) => (look?.timers ?? []).filter(([, ms]) => ms >= longer).map(([left]) => left)));
  }
}
