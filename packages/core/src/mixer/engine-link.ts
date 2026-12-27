/**
 * The Core's end of the mixer's engine (apps/mixer-engine): finds one that is running, starts one when there is none, keeps the
 * control socket, and starts it again when it goes.
 *
 * - The engine is a program of its own and goes on when the Core stops. So a Core that starts looks for one on the saved port first,
 *   and takes it over; one of another version, or started before an update, is told to stop, and this one's is started.
 * - Its port may be taken (it exits with 3 then): the next one up is tried, and the one that worked is saved.
 * - Its three keys are new each time one is started, and kept in the secret store for the next Core. They reach it by its environment,
 *   never its command line, and nothing here writes one in a log.
 * - Any program can have the port while no engine runs. So what answers there first proves that it has the control key (mixer.ts in the
 *   contract), and until it has, it is told nothing but a random number.
 * - The socket gone while it is wanted: "lost". It is tried again for a while, unless it is plain that nothing listens there any
 *   more; then the engine is started again, a few times in a minute at most; then "stopped".
 */
import { spawn as nodeSpawn } from "node:child_process";
import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import { statSync } from "node:fs";
import path from "node:path";
import { createInterface } from "node:readline";
import {
  engineAnswerSchema,
  engineMessageSchema,
  engineProofText,
  MIXER_ENGINE_ENV,
  MIXER_ENGINE_PORT,
  MIXER_ENGINE_VERSION,
  type EngineCommand,
  type EngineKnock,
  type EngineMessage,
} from "@showsteward/protocol";
import { WebSocket } from "ws";
import type { Clock, Logger, Schedule, SecretStore } from "../ports/index.js";
import type { HelperCommand } from "../tray/index.js";

export const MIXER_KEYS_SECRET = "mixer.keys";

export interface EngineKeys {
  mix: string;
  input: string;
  control: string;
}

/** A started engine, as much of it as is needed here. Tests pass a fake. */
export interface EngineProcess {
  /** Called once: it ended, or could not be started (null). */
  onExit(listener: (code: number | null) => void): void;
  kill(): void;
}
export type SpawnEngine = (command: HelperCommand, env: Readonly<Record<string, string>>) => EngineProcess;

/** Detached, and with nothing of the Core's: it outlives it. */
export const spawnEngine: SpawnEngine = (command, env) => {
  const child = nodeSpawn(command.command, [...(command.args ?? [])], { detached: true, stdio: "ignore", windowsHide: true, env: { ...process.env, ...env } });
  child.unref();
  const listeners: ((code: number | null) => void)[] = [];
  let ended: { code: number | null } | null = null;
  const end = (code: number | null): void => {
    if (ended) return;
    ended = { code };
    for (const listener of listeners.splice(0)) listener(code);
  };
  child.once("error", () => end(null));
  child.once("exit", (code) => end(code));
  return { onExit: (listener) => (ended ? listener(ended.code) : void listeners.push(listener)), kill: () => void child.kill() };
};

/** The engine run only to put Windows' sliders back: an ordinary child, which ends when its input closes. */
export interface RestoreProcess {
  /** The program it has just put back, by `exe`. */
  onLine(listener: (exe: string) => void): void;
  onExit(listener: (code: number | null) => void): void;
  closeInput(): void;
  kill(): void;
}
export type SpawnRestore = (command: HelperCommand, env: Readonly<Record<string, string>>) => RestoreProcess;

export const spawnRestore: SpawnRestore = (command, env) => {
  const child = nodeSpawn(command.command, [...(command.args ?? [])], {
    stdio: ["pipe", "pipe", "ignore"],
    windowsHide: true,
    env: { ...process.env, ...env },
  });
  child.stdin.on("error", () => undefined); // it has gone; its exit says so
  const lines = createInterface({ input: child.stdout });
  return {
    onLine: (listener) => void lines.on("line", listener),
    onExit(listener) {
      let told = false;
      const once = (code: number | null): void => {
        if (!told) listener(code);
        told = true;
      };
      child.once("error", () => once(null));
      child.once("close", once);
    },
    closeInput: () => void child.stdin.end(),
    kill: () => void child.kill(),
  };
};

/** In milliseconds. Tests of the whole mixer shorten them. */
export interface LinkTimes {
  /** For one try at the socket. */
  connect: number;
  /** For an engine that was started to answer. */
  start: number;
  /** Between tries. */
  poll: number;
  /** How long a lost socket is tried again before the engine counts as stopped. */
  reconnect: number;
  /** An engine told to stop gets this long. */
  stop: number;
}
export const LINK_TIMES: LinkTimes = { connect: 1_500, start: 10_000, poll: 100, reconnect: 5_000, stop: 1_200 };
/** Started again at most this often in RESTART_WINDOW_MS. */
export const MAX_RESTARTS = 3;
export const RESTART_WINDOW_MS = 60_000;
const MAX_PORTS = 20;
const PORT_TAKEN = 3;

export type LinkState =
  /** Not wanted, or not started yet. */
  | "off"
  | "starting"
  | "up"
  /** Was up; the socket has gone and is being tried again, or the engine is being started again. */
  | "lost"
  /** Given up. `why` says why. */
  | "stopped";

/**
 * What the engine says of its own program file (`hello.build`, apps/mixer-engine/src/server.rs): its size and when it was made. Null for
 * a stand-in, which is run by Node, and for a file that isn't there.
 */
function engineBuild(command: string): string | null {
  if (path.basename(command).toLowerCase() !== "showsteward-mixer.exe") return null;
  const file = statSync(command, { throwIfNoEntry: false });
  return file ? `${file.size}-${Math.floor(file.mtimeMs / 1000)}` : null;
}

export interface EngineLinkDeps {
  /** For tests: what the program file is now. */
  build?: (command: string) => string | null;
  /** The engine's program. */
  command: HelperCommand;
  secrets: Pick<SecretStore, "get" | "set">;
  registerSecret: (value: string) => void;
  port: { get(): number | null; set(port: number): void };
  /** The overlay server's: never tried for the engine. */
  notPort: () => number | null;
  /** The folder its log goes in. */
  logs: string;
  onMessage: (message: EngineMessage) => void;
  onState: (state: LinkState) => void;
  spawn?: SpawnEngine;
  spawnRestore?: SpawnRestore;
  times?: Partial<LinkTimes>;
  clock: Clock;
  schedule: Schedule;
  logger: Logger;
}

export interface EngineLink {
  /** Finds or starts it. Null: it is there. Else why not, for the streamer. */
  up(): Promise<string | null>;
  state(): LinkState;
  /** Nothing is listening where it was: it won't come back by itself. */
  gone(): boolean;
  /** For the streamer, once it has stopped. */
  why(): string | null;
  send(command: EngineCommand): void;
  port(): number | null;
  /** Of the engine that is there, or was last. Null until one has been up. */
  keys(): EngineKeys | null;
  /** The one that is up was running before this Core, and mixes as it was last told to. */
  tookOver(): boolean;
  /** Tells it to stop, and waits for it to go. What `restore` runs ends too. */
  stop(): Promise<void>;
  /**
   * With no engine there: puts Windows' sliders back to these, by program, as each is open. `up` ends it first, as the two must
   * never run together. Nothing happens while one is at it.
   */
  restore(before: Readonly<Record<string, number>>, done: (exe: string) => void): void;
}

/** An open control socket. What it says before anybody listens is kept: the engine sends its status straight after hello. */
interface Line {
  readonly ws: WebSocket;
  listen(onMessage: (message: EngineMessage) => void): void;
}
type Tried = { kind: "up"; line: Line; version: number; build: string } | { kind: "refused" } | { kind: "other" };

const NOT_STARTED = "The mixer couldn't start. The details are in ShowSteward's log.";
const NO_KEYS = "Your computer's password store couldn't be opened, and the mixer keeps its keys there. Unlock it, then start the mixer again.";
export const KEEPS_STOPPING = "The mixer keeps stopping. The details are in ShowSteward's logs folder.";

const isKey = (value: unknown): value is string => typeof value === "string" && value.length >= 32;
/** How they are saved. Those of version 1 were the same for every engine, and were said to it in the address. */
const KEYS_VERSION = 2;
interface SavedKeys {
  keys: EngineKeys;
  old: boolean;
}
function keysFrom(text: string | null): SavedKeys | null {
  if (text === null) return null;
  try {
    const { mix, input, control, v } = JSON.parse(text) as Partial<Record<keyof EngineKeys | "v", unknown>>;
    return isKey(mix) && isKey(input) && isKey(control) ? { keys: { mix, input, control }, old: v !== KEYS_VERSION } : null;
  } catch {
    return null;
  }
}

function proves(said: string, control: string, text: string): boolean {
  const [a, b] = [Buffer.from(said, "hex"), createHmac("sha256", control).update(text).digest()];
  return a.length === b.length && timingSafeEqual(a, b);
}

export function createEngineLink(deps: EngineLinkDeps): EngineLink {
  const log = deps.logger.child("mixer");
  const times: LinkTimes = { ...LINK_TIMES, ...deps.times };
  const start = deps.spawn ?? spawnEngine;
  const now = (): number => deps.clock.now().getTime();
  const wait = (ms: number): Promise<void> => new Promise((resolve) => void deps.schedule(resolve, ms));

  let state: LinkState = "off";
  let why: string | null = null;
  let nothingThere = false;
  let keys: EngineKeys | null = null;
  let tookOver = false;
  let port: number | null = null;
  let socket: WebSocket | null = null;
  let child: { process: EngineProcess; exited: boolean; code: number | null } | null = null;
  let wanted = false;
  /** Bumped whenever what is under way is no longer wanted (lesson 18). */
  let turn = 0;
  let bringing: { turn: number; done: Promise<string | null> } | null = null;
  let restarts: number[] = [];
  let restoring: { process: RestoreProcess; ended: Promise<void> } | null = null;

  function set(next: LinkState): void {
    if (state === next) return;
    state = next;
    deps.onState(next);
  }

  /** Of the engine that was started last, by this Core or the one before. */
  async function savedKeys(): Promise<SavedKeys | null> {
    const found = keysFrom(await deps.secrets.get(MIXER_KEYS_SECRET));
    if (found) Object.values(found.keys).forEach(deps.registerSecret);
    return found;
  }
  /** For the engine that is started now. Kept before it is, so a Core that starts after a crash can take it over. */
  async function newKeys(): Promise<EngineKeys> {
    const made = (): string => randomBytes(32).toString("base64url");
    const next: EngineKeys = { mix: made(), input: made(), control: made() };
    Object.values(next).forEach(deps.registerSecret);
    await deps.secrets.set(MIXER_KEYS_SECRET, JSON.stringify({ v: KEYS_VERSION, ...next }));
    return next;
  }

  /**
   * One try: up once it has proved that it has the key, and said hello. `old`: one from before engines did, which wants the key in the
   * address. Only ever used to tell it to stop, and with keys that are thrown away straight after: whatever else has the port by then
   * learns the key of an engine that isn't there.
   */
  function tryAt(at: number, control: string, old = false): Promise<Tried> {
    return new Promise((resolve) => {
      let done = false;
      const nonce = randomBytes(32).toString("hex");
      const say = (knock: EngineKnock): void => ws.send(JSON.stringify(knock));
      const ws = new WebSocket(`ws://127.0.0.1:${at}/control${old ? `?key=${control}` : ""}`, {
        perMessageDeflate: false,
        maxPayload: 1024 * 1024,
        handshakeTimeout: times.connect,
      });
      const finish = (result: Tried): void => {
        if (done) return;
        done = true;
        cancel();
        if (result.kind !== "up") ws.terminate();
        resolve(result);
      };
      const cancel = deps.schedule(() => finish({ kind: "other" }), times.connect);
      // Never logged: an error of ws can name the address, which an old one has the key in.
      ws.on("error", (err: NodeJS.ErrnoException) => finish({ kind: err.code === "ECONNREFUSED" ? "refused" : "other" }));
      ws.once("close", () => finish({ kind: "other" }));
      if (!old) ws.once("open", () => say({ kind: "prove", nonce }));
      let proved = old;
      let greeted = false;
      let listener: ((message: EngineMessage) => void) | null = null;
      const early: EngineMessage[] = [];
      const line: Line = {
        ws,
        listen(onMessage) {
          listener = onMessage;
          for (const message of early.splice(0)) onMessage(message);
        },
      };
      ws.on("message", (data, binary) => {
        if (done && !greeted) return;
        if (!proved) {
          const answer = binary ? null : answerIn(data as Buffer);
          if (!answer || !proves(answer.proof, control, engineProofText("engine", at, nonce, answer.nonce))) {
            log.warn("What answers on the mixer's port could not prove that it is the mixer's engine: it is left alone", { port: at });
            return finish({ kind: "other" });
          }
          proved = true;
          const proof = createHmac("sha256", control)
            .update(engineProofText("core", at, nonce, answer.nonce))
            .digest("hex");
          return say({ kind: "proof", proof });
        }
        const message = binary ? null : read(data as Buffer);
        if (!greeted) {
          if (message?.kind !== "hello") return finish({ kind: "other" });
          greeted = true;
          return finish({ kind: "up", line, version: message.version, build: message.build });
        }
        if (!message) return;
        if (listener) listener(message);
        else early.push(message);
      });
    });
  }

  function answerIn(data: Buffer): { nonce: string; proof: string } | null {
    try {
      return engineAnswerSchema.safeParse(JSON.parse(data.toString("utf8"))).data ?? null;
    } catch {
      return null;
    }
  }
  function read(data: Buffer): EngineMessage | null {
    try {
      const parsed = engineMessageSchema.safeParse(JSON.parse(data.toString("utf8")));
      if (parsed.success) return parsed.data;
    } catch {
      // Not JSON: said below.
    }
    log.warn("The mixer's engine said something that isn't in the contract");
    return null;
  }

  function adopt(line: Line, at: number, of: EngineKeys, found: boolean): void {
    const { ws } = line;
    socket = ws;
    keys = of;
    tookOver = found;
    nothingThere = false;
    why = null;
    if (port !== at) port = at;
    if (deps.port.get() !== at) deps.port.set(at);
    ws.once("close", () => {
      if (socket !== ws) return;
      socket = null;
      if (wanted) void lost();
    });
    set("up");
    line.listen((message) => {
      if (socket === ws) deps.onMessage(message);
    });
    // It went between saying hello and now.
    if (ws.readyState !== WebSocket.OPEN) {
      socket = null;
      void lost();
    }
  }

  const NEXT = Symbol("the port is taken");
  /** Starts one at this port. Null: up. */
  async function startAt(at: number, k: EngineKeys, mine: number): Promise<string | null | typeof NEXT> {
    let process_: EngineProcess;
    try {
      process_ = start(deps.command, {
        [MIXER_ENGINE_ENV.port]: String(at),
        [MIXER_ENGINE_ENV.mixKey]: k.mix,
        [MIXER_ENGINE_ENV.inputKey]: k.input,
        [MIXER_ENGINE_ENV.controlKey]: k.control,
        [MIXER_ENGINE_ENV.logs]: deps.logs,
      });
    } catch (err) {
      log.error("The mixer's engine could not be started", { error: err });
      return NOT_STARTED;
    }
    const one = { process: process_, exited: false, code: null as number | null };
    child = one;
    process_.onExit((code) => {
      one.exited = true;
      one.code = code;
      if (child === one && state !== "starting") log.warn("The mixer's engine ended", { code });
    });
    const until = now() + times.start;
    while (mine === turn) {
      const tried = await tryAt(at, k.control);
      if (tried.kind === "up") {
        if (mine !== turn) {
          tried.line.ws.terminate();
          break;
        }
        log.info("The mixer's engine is running", { port: at, version: tried.version });
        adopt(tried.line, at, k, false);
        return null;
      }
      if (one.exited) {
        if (one.code === PORT_TAKEN) return NEXT;
        log.error("The mixer's engine ended as it started", { code: one.code });
        return NOT_STARTED;
      }
      if (now() >= until) {
        log.error("The mixer's engine did not answer in time");
        one.process.kill();
        return NOT_STARTED;
      }
      await wait(times.poll);
    }
    one.process.kill();
    return NOT_STARTED;
  }

  /** Finds or starts it. */
  async function bring(mine: number): Promise<string | null> {
    const noKeys = (err: unknown): string => {
      log.error("The mixer's keys could not be read or made", { error: err });
      return NO_KEYS;
    };
    let saved: SavedKeys | null;
    try {
      saved = await savedKeys();
    } catch (err) {
      return noKeys(err);
    }
    await endRestore();
    if (mine !== turn) return NOT_STARTED;
    let at = deps.port.get() ?? MIXER_ENGINE_PORT;
    // With no keys there is none to take over.
    let found: Tried = saved ? await tryAt(at, saved.keys.control) : { kind: "refused" };
    if (saved?.old && found.kind === "other" && mine === turn) found = await tryAt(at, saved.keys.control, true);
    if (mine !== turn) {
      if (found.kind === "up") found.line.ws.terminate();
      return NOT_STARTED;
    }
    const ours = (deps.build ?? engineBuild)(deps.command.command);
    if (saved && found.kind === "up" && found.version === MIXER_ENGINE_VERSION && (ours === null || found.build === ours)) {
      log.info("Took over the mixer's engine that was running", { port: at });
      adopt(found.line, at, saved.keys, true);
      return null;
    }
    if (found.kind === "up") {
      log.info("A mixer's engine of another version was running: it is told to stop", { version: found.version, build: found.build });
      await endOne(found.line.ws);
    }
    if (mine !== turn) return NOT_STARTED;
    let k: EngineKeys;
    try {
      k = await newKeys();
    } catch (err) {
      return noKeys(err);
    }
    for (let i = 0; i < MAX_PORTS && mine === turn; i++) {
      if (at === deps.notPort()) at = after(at);
      const said = await startAt(at, k, mine);
      if (said !== NEXT) return said;
      at = after(at);
    }
    return mine === turn ? "The mixer couldn't find a free port on this computer." : NOT_STARTED;
  }
  const after = (at: number): number => (at >= 65_000 ? MIXER_ENGINE_PORT : at + 1);

  /** Says stop on this socket, and waits for it to close. */
  async function endOne(ws: WebSocket): Promise<void> {
    if (ws.readyState !== WebSocket.OPEN) return ws.terminate();
    const closed = new Promise<void>((resolve) => ws.once("close", () => resolve()));
    ws.send(JSON.stringify({ kind: "stop" } satisfies EngineCommand));
    await Promise.race([closed, wait(times.stop)]);
    ws.terminate();
  }

  async function endRestore(): Promise<void> {
    const one = restoring;
    if (!one) return;
    one.process.closeInput();
    await Promise.race([one.ended, wait(times.stop)]);
    if (restoring === one) {
      one.process.kill();
      restoring = null;
    }
  }

  /** The socket went while it was wanted. */
  async function lost(): Promise<void> {
    const mine = ++turn;
    set("lost");
    const at = port!;
    const until = now() + times.reconnect;
    const k = keys!;
    log.warn("The mixer's engine stopped answering");
    while (mine === turn && now() < until && !child?.exited) {
      const tried = await tryAt(at, k.control);
      if (mine !== turn) {
        if (tried.kind === "up") tried.line.ws.terminate();
        return;
      }
      if (tried.kind === "up") {
        log.info("The mixer's engine is back");
        return adopt(tried.line, at, k, tookOver);
      }
      if (tried.kind === "refused") break;
      await wait(times.poll);
    }
    if (mine !== turn) return;
    nothingThere = true;
    deps.onState(state); // nothing to wait for any more
    let said: string | null = KEEPS_STOPPING;
    for (;;) {
      if (mine !== turn) return;
      restarts = restarts.filter((t) => now() - t < RESTART_WINDOW_MS && t <= now());
      if (restarts.length >= MAX_RESTARTS) break;
      restarts.push(now());
      // One that hangs keeps the port and the microphone.
      if (child && !child.exited) child.process.kill();
      said = await bring(mine);
      if (said === null || mine !== turn) return;
      await wait(times.poll * 5);
    }
    why = said ?? KEEPS_STOPPING;
    log.error("The mixer's engine is not started again", { restarts: restarts.length });
    set("stopped");
  }

  return {
    up() {
      if (state === "up") return Promise.resolve(null);
      // Pressed, or a Core that starts: what stopped before is forgotten.
      if (bringing?.turn === turn) return bringing.done;
      wanted = true;
      restarts = [];
      const mine = ++turn;
      set("starting");
      const done = bring(mine).then((said) => {
        if (bringing?.turn === mine) bringing = null;
        if (said !== null && mine === turn) {
          why = said;
          nothingThere = true;
          set("stopped");
        }
        return said;
      });
      bringing = { turn: mine, done };
      return done;
    },
    state: () => state,
    gone: () => nothingThere || state === "stopped" || state === "off",
    why: () => why,
    send(command) {
      if (socket?.readyState === WebSocket.OPEN) socket.send(JSON.stringify(command));
    },
    port: () => port,
    keys: () => keys,
    tookOver: () => tookOver,
    async stop() {
      wanted = false;
      turn++;
      const ws = socket;
      socket = null;
      const one = child;
      child = null;
      await Promise.all([ws ? endOne(ws) : null, endRestore()]);
      // One that didn't go when told, or that was only just starting.
      if (one && !one.exited) one.process.kill();
      nothingThere = false;
      why = null;
      set("off");
    },
    restore(before, done) {
      if (restoring || state === "up" || state === "starting" || state === "lost") return;
      let process_: RestoreProcess;
      try {
        process_ = (deps.spawnRestore ?? spawnRestore)(deps.command, { [MIXER_ENGINE_ENV.restore]: JSON.stringify(before) });
      } catch (err) {
        return log.warn("The mixer's engine could not be run to put Windows' sliders back", { error: err });
      }
      const ended = new Promise<void>((resolve) =>
        process_.onExit((code) => {
          if (restoring?.process === process_) restoring = null;
          if (code !== 0) log.info("Not every slider in Windows was put back yet", { code });
          resolve();
        }),
      );
      restoring = { process: process_, ended };
      process_.onLine((line) => done(line.trim()));
    },
  };
}
