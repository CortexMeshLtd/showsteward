/**
 * Test helper: a stand-in for apps/mixer-engine that speaks its real protocol over a real WebSocket on 127.0.0.1, with no
 * microphone, no programs and no sound. It keeps the engine's own rules about who may connect, and its exit codes; every message
 * is read, and written, through the contract. The tests start it inside themselves (`fakeEngines`), and the plan suite as a
 * program (fake-engine-main.ts).
 */
import { createHmac, randomBytes } from "node:crypto";
import { createServer, type Server } from "node:http";
import {
  engineCommandSchema,
  engineKnockSchema,
  engineMessageSchema,
  engineProofText,
  MIXER_ENGINE_ENV,
  MIXER_ENGINE_VERSION,
  type EngineAnswer,
  type EngineCommand,
  type EngineMessage,
  type MixerChoices,
} from "@showsteward/protocol";
import { WebSocket, WebSocketServer } from "ws";
import type { EngineProcess, RestoreProcess, SpawnEngine, SpawnRestore } from "./engine-link.js";

type EngineSet = Extract<EngineCommand, { kind: "set" }>;
type Status = Extract<EngineMessage, { kind: "status" }>;

/** The PC it pretends to be on. Shared by one engine and the one after it. */
export interface FakePc {
  /** Programs that are open, each with Windows' slider on the scale of `ears01`. */
  open: Map<string, number>;
  /** Microphones, capture cards, headphones and programs to choose from. */
  choices: MixerChoices;
  /** The program file of an engine started now. */
  build?: string;
  /** How loud a program ("javaw.exe") or the microphone ("mic") is now, 0 to 1, before its volume. Left out: as loud as can be. */
  loudness?: (of: string) => number;
  /** Somebody talks into the microphone now. */
  talking?: () => boolean;
  /** Microphones and capture cards that aren't plugged in, by name. */
  unplugged?: ReadonlySet<string>;
}
export const fakePc = (): FakePc => ({
  open: new Map(),
  choices: {
    devices: [
      { id: "{mic-1}", name: "Shure MV7+" },
      { id: "{card-1}", name: "Elgato HD60 X" },
    ],
    outputs: [{ id: "{out-1}", name: "Headphones (Arctis Nova)" }],
    apps: [
      { exe: "javaw.exe", name: "Minecraft", playing: true },
      { exe: "spotify.exe", name: "Spotify", playing: true },
      { exe: "obs64.exe", name: "OBS", playing: false },
    ],
  },
});

export interface FakeEngine {
  readonly port: number;
  /** The newest `set`. */
  set(): EngineSet | null;
  readonly commands: readonly EngineCommand[];
  /** Called with each command as it arrives, before it is done. */
  onCommand: ((command: EngineCommand) => void) | null;
  /** OBS loads /mix with this address, and opens its socket; or closes it. False: the engine let nobody in. */
  openPage(address: string): Promise<boolean>;
  closePages(): void;
  /** How many of its pages are open: the mix's, or those that send it their sound. */
  pages(of?: "mix" | "alerts" | "music"): number;
  /** The streamer moves a program's slider in Windows. */
  moveSlider(exe: string, ears01: number): void;
  /** The control socket drops, with the engine still there. `refuse`: and nobody gets back in until `takeControl`. */
  dropControl(refuse?: boolean): void;
  /** The next Core that asks may come in again. */
  takeControl(): void;
  /** Ends as if it was killed. */
  kill(): void;
  /** `say`: the status again (a program opened or closed). */
  tell(): void;
  /** What is recorded now plays, or what plays is over: with `sampleMs` null neither ends by itself. */
  sampleOver(): void;
  readonly ended: boolean;
}

interface Options {
  env: Readonly<Record<string, string | undefined>>;
  pc: FakePc;
  version?: number;
  /** One from before engines proved themselves: it wants the control key in the address. */
  old?: boolean;
  /** How long a recording is, and its playing; null: each until `sampleOver`. */
  sampleMs?: number | null | ((what: "mic" | "mix") => number);
  onExit: (code: number) => void;
  onListening?: (engine: FakeEngine) => void;
}

export function startFakeEngine({ env, pc, version = MIXER_ENGINE_VERSION, old = false, sampleMs = 60, onExit, onListening }: Options): { kill(): void } {
  // Read once, as the real one does: the file may be another by the time it is asked.
  const build = pc.build ?? "";
  const port = Number(env[MIXER_ENGINE_ENV.port]);
  const keys = { mix: env[MIXER_ENGINE_ENV.mixKey] ?? "", input: env[MIXER_ENGINE_ENV.inputKey] ?? "", control: env[MIXER_ENGINE_ENV.controlKey] ?? "" };
  let ended = false;
  let refusing = false;
  let set: EngineSet | null = null;
  const commands: EngineCommand[] = [];
  const cores = new Set<WebSocket>();
  const pages = { mix: new Set<WebSocket>(), alerts: new Set<WebSocket>(), music: new Set<WebSocket>() };
  const browsers = new Set<WebSocket>();
  /** The loudest sample the overlay's and the music's pages have sent since the last levels. */
  const loudest = { alerts: 0, music: 0 };
  /** Windows' sliders before it moved them. */
  const before = new Map<string, number>();
  let levels: ReturnType<typeof setInterval> | null = null;
  let sampling: ReturnType<typeof setTimeout> | null = null;
  /** What comes after the recording, or the playing, that goes on now. */
  let next: (() => void) | null = null;
  /** A recording of the microphone is there to be played again. */
  let kept = false;

  const http: Server = createServer((request, response) => {
    const { path, key } = asked(request.url);
    response.statusCode = path === "/mix" && key === keys.mix ? 200 : 404;
    response.end("<!doctype html>");
  });
  const sockets = new WebSocketServer({ noServer: true });

  /** A page's key may come as the subprotocol instead (contract). */
  const asked = (url: string | undefined, protocol?: string): { path: string; key: string } => {
    const at = new URL(url ?? "/", "http://127.0.0.1");
    return { path: at.pathname, key: at.searchParams.get("key") ?? protocol ?? "" };
  };

  function end(code: number): void {
    if (ended) return;
    ended = true;
    if (levels) clearInterval(levels);
    then(null);
    for (const socket of [...cores, ...pages.mix, ...pages.alerts, ...pages.music, ...browsers]) socket.terminate();
    http.closeAllConnections();
    http.close();
    onExit(code);
  }

  const say = (message: EngineMessage, to: Iterable<WebSocket> = cores): void => {
    const text = JSON.stringify(engineMessageSchema.parse(message));
    for (const core of to) core.send(text);
  };
  function status(): Status {
    const channels: Status["channels"] = {};
    for (const channel of set?.channels ?? []) {
      const open = channel.kind === "rest" ? [] : channel.apps.filter((exe) => pc.open.has(exe));
      const sliders = open.map((exe) => pc.open.get(exe)!);
      const same = sliders.length > 0 && sliders.every((value) => value === sliders[0]);
      const page = channel.kind === "alerts" ? pages.alerts.size > 0 : channel.kind === "music" ? pages.music.size > 0 : false;
      const input = channel.kind === "mic" || channel.device !== null;
      const missing = pc.unplugged?.has(channel.device?.name ?? "") === true;
      channels[channel.id] = {
        state: missing ? "missing" : page || input || open.length > 0 ? "ok" : "waiting",
        why: null,
        open,
        ears01: same ? sliders[0]! : null,
      };
    }
    return {
      kind: "status",
      channels,
      headphonesMissing: set?.headphones ? !pc.choices.outputs.some((o) => o.name === set!.headphones!.name) : false,
      earsBefore: Object.fromEntries(before),
      pages: { mix: pages.mix.size, alerts: pages.alerts.size, music: pages.music.size },
    };
  }
  const tell = (): void => {
    if (set && !ended) say(status());
  };

  function onSet(next: EngineSet): void {
    for (const channel of next.channels) {
      const was = set?.channels.find((c) => c.id === channel.id)?.ears01;
      if (was === undefined || was === channel.ears01) continue;
      for (const exe of channel.apps) {
        const now = pc.open.get(exe);
        if (now === undefined) continue;
        if (!before.has(exe)) before.set(exe, now);
        pc.open.set(exe, channel.ears01);
      }
    }
    if (!set) for (const [exe, value] of Object.entries(next.earsBefore)) if (!before.has(exe)) before.set(exe, value);
    set = next;
    if (!next.mixing) for (const page of pages.mix) page.terminate();
    if (levels) clearInterval(levels);
    levels = next.levels ? setInterval(() => say(measured(next)), 80) : null;
    tell();
  }
  /** As viewers get it: whatever is there is as loud as can be, but for the pages, which are as loud as what they send. */
  function measured({ channels, mixing }: EngineSet): Extract<EngineMessage, { kind: "levels" }> {
    const sound = ({ kind, apps, device }: EngineSet["channels"][number]): number => {
      if (kind === "alerts") return loudest.alerts;
      const programs = Math.max(0, ...apps.filter((exe) => pc.open.has(exe)).map((exe) => pc.loudness?.(exe) ?? 1));
      if (kind === "music") return programs || loudest.music;
      if (kind === "mic") return pc.loudness?.("mic") ?? 1;
      return kind === "rest" || device !== null ? 1 : programs;
    };
    const levels = Object.fromEntries(channels.map((c) => [c.id, c.heard || !mixing ? Math.min(1, sound(c) * c.volume01 ** 2) : 0]));
    const inputs = Object.fromEntries(channels.map((c) => [c.id, sound(c)]));
    loudest.alerts = 0;
    loudest.music = 0;
    return { kind: "levels", levels, inputs, talking: pc.talking?.() ?? false };
  }
  function then(run: (() => void) | null, of: "mic" | "mix" = "mic"): void {
    if (sampling) clearTimeout(sampling);
    next = run;
    sampling = run && sampleMs !== null ? setTimeout(sampleOver, typeof sampleMs === "number" ? sampleMs : sampleMs(of)) : null;
  }
  function sampleOver(): void {
    const run = next;
    then(null);
    run?.();
  }
  /** A recording, and its playing for as long. */
  function onSample(what: Extract<EngineCommand, { kind: "sample" }>["what"]): void {
    then(null);
    const of = what === "mix" ? "mix" : "mic";
    const now = (state: "recording" | "playing" | "done" | "failed"): void => say({ kind: "sample", what: of, state, kept });
    if (what === "stop") return now("done");
    if (what === "again" && !kept) return now("failed");
    const play = (): void => {
      if (what === "mic") kept = true;
      now("playing");
      then(() => now("done"), of);
    };
    if (what === "again") return play();
    if (what === "mic") kept = false;
    now("recording");
    then(play, of);
  }
  function onCommand(command: EngineCommand): void {
    commands.push(command);
    engine.onCommand?.(command);
    switch (command.kind) {
      case "set":
        return onSet(command);
      case "choices":
        return say({ kind: "choices", ...pc.choices });
      case "sample":
        return onSample(command.what);
      case "stop":
        for (const [exe, value] of before) if (pc.open.has(exe)) pc.open.set(exe, value);
        return end(0);
    }
  }

  /** The Core asks for a proof, gets it, and gives its own. */
  function knock(ws: WebSocket, letIn: () => void): void {
    const prove = (end: "core" | "engine", nonces: [string, string]): string =>
      createHmac("sha256", keys.control)
        .update(engineProofText(end, port, ...nonces))
        .digest("hex");
    const mine = randomBytes(32).toString("hex");
    let theirs: string | null = null;
    const onMessage = (data: unknown): void => {
      const said = engineKnockSchema.safeParse(JSON.parse((data as Buffer).toString("utf8"))).data;
      if (said?.kind === "prove" && theirs === null) {
        theirs = said.nonce;
        return ws.send(JSON.stringify({ kind: "proof", nonce: mine, proof: prove("engine", [theirs, mine]) } satisfies EngineAnswer));
      }
      if (said?.kind !== "proof" || theirs === null || said.proof !== prove("core", [theirs, mine])) return ws.terminate();
      ws.off("message", onMessage);
      letIn();
    };
    ws.on("message", onMessage);
  }

  http.on("upgrade", (request, socket, head) => {
    const { path, key } = asked(request.url, request.headers["sec-websocket-protocol"]);
    const { host, origin } = request.headers;
    const from = (p: number): boolean => origin === `http://127.0.0.1:${p}` || origin === `http://localhost:${p}`;
    const page = path === "/sound/in/alerts" ? "alerts" : path === "/sound/in/music" ? "music" : null;
    const core = path === "/control" && origin === undefined && !refusing && (!old || key === keys.control);
    const mix = path === "/sound/mix" && from(port) && key === keys.mix && (old || set?.mixing === true);
    const sends = page !== null && set !== null && from(set.overlayPort) && key === keys.input;
    if (host !== `127.0.0.1:${port}` || !(core || mix || sends)) return void socket.destroy();
    const join = (ws: WebSocket): void => {
      const group = core ? cores : mix ? pages.mix : pages[page!];
      group.add(ws);
      ws.once("close", () => {
        group.delete(ws);
        if (!core) tell();
      });
      if (page !== null) ws.on("message", (block) => (loudest[page] = loudestOf(block as Buffer, loudest[page])));
      if (!core) return tell();
      say({ kind: "hello", version, pid: process.pid, build }, [ws]);
      tell();
      ws.on("message", (data) => onCommand(engineCommandSchema.parse(JSON.parse((data as Buffer).toString("utf8")))));
    };
    sockets.handleUpgrade(request, socket, head, (ws) => {
      ws.on("error", () => undefined);
      if (core && !old) return knock(ws, () => join(ws));
      join(ws);
    });
  });
  http.once("error", () => {
    ended = true;
    onExit(3);
  });
  if ([keys.mix, keys.input, keys.control].some((key) => key.length < 32) || !Number.isInteger(port)) {
    ended = true;
    setImmediate(() => onExit(2));
    return { kill: () => undefined };
  }

  const engine: FakeEngine = {
    port,
    set: () => set,
    commands,
    onCommand: null,
    async openPage(address) {
      const url = new URL(address);
      const socket = new WebSocket(`ws://${url.host}/sound/mix${url.search}`, { origin: url.origin });
      browsers.add(socket);
      const opened = await new Promise<boolean>((resolve) => {
        socket.once("open", () => resolve(true));
        socket.once("error", () => resolve(false));
      });
      socket.on("error", () => undefined);
      return opened;
    },
    closePages() {
      for (const socket of browsers) socket.terminate();
      browsers.clear();
    },
    pages: (of = "mix") => pages[of].size,
    moveSlider(exe, ears01) {
      pc.open.set(exe, ears01);
      tell();
    },
    dropControl(refuse = false) {
      refusing = refuse;
      for (const core of cores) core.terminate();
    },
    takeControl: () => void (refusing = false),
    kill: () => end(1),
    tell,
    sampleOver,
    get ended() {
      return ended;
    },
  };
  http.listen(port, "127.0.0.1", () => onListening?.(engine));
  return { kill: () => end(1) };
}

/** The loudest of a page's 32-bit samples, or `than` where that is louder. */
function loudestOf(block: Buffer, than: number): number {
  let most = than;
  for (let at = 0; at + 4 <= block.length; at += 4) most = Math.max(most, Math.abs(block.readFloatLE(at)));
  return most;
}

/** Puts these sliders back as each program is open, as the engine does with MIXER_ENGINE_ENV.restore. */
export function startFakeRestore(text: string, pc: FakePc, onLine: (exe: string) => void, onExit: (code: number) => void): { look(): void; end(): void } {
  const left = new Map(Object.entries(JSON.parse(text) as Record<string, number>));
  let ended = false;
  const end = (): void => {
    if (ended) return;
    ended = true;
    clearInterval(timer);
    onExit(0);
  };
  const look = (): void => {
    for (const [exe, value] of [...left]) {
      if (ended || !pc.open.has(exe)) continue;
      pc.open.set(exe, value);
      left.delete(exe);
      onLine(exe);
    }
    if (left.size === 0) end();
  };
  const timer = setInterval(look, 20);
  return { look, end };
}

export interface FakeEngines {
  readonly pc: FakePc;
  readonly spawn: SpawnEngine;
  readonly spawnRestore: SpawnRestore;
  /** The one listening now. */
  now(): FakeEngine | null;
  /** Each one started, in order. */
  readonly all: readonly FakeEngine[];
  /** How many were started, those that ended at once included. */
  started: number;
  /** What `spawnRestore` was given, in order; and whether one is still at it. */
  readonly restores: Record<string, number>[];
  readonly restoring: boolean;
  /** The next ones end at once with this code. Null: they work. */
  fail: number | null;
  version: number;
  /** Told of each one as it listens, before any Core has found it. */
  onEngine: ((engine: FakeEngine) => void) | null;
  /** An engine from before this Core, with keys it knows or not. `old`: from before engines proved themselves. */
  before(env: Readonly<Record<string, string>>, old?: boolean): Promise<FakeEngine>;
  end(): void;
}

/** For the tests: `spawn` runs a fake engine inside the test. */
export function fakeEngines(pc: FakePc = fakePc(), { sampleMs }: Pick<Options, "sampleMs"> = {}): FakeEngines {
  const all: FakeEngine[] = [];
  const running = new Set<{ kill(): void }>();
  let restoring = 0;
  const spawn: SpawnEngine = (_command, env): EngineProcess => {
    self.started++;
    const listeners: ((code: number | null) => void)[] = [];
    let code: number | null = null;
    const onExit = (ended: number): void => {
      code = ended;
      for (const listener of listeners.splice(0)) listener(ended);
    };
    if (self.fail !== null) {
      const failed = self.fail;
      setImmediate(() => onExit(failed));
      return { onExit: (listener) => void listeners.push(listener), kill: () => undefined };
    }
    const onListening = (engine: FakeEngine): void => {
      all.push(engine);
      self.onEngine?.(engine);
    };
    const one = startFakeEngine({ env, pc, version: self.version, sampleMs, onExit, onListening });
    running.add(one);
    return { onExit: (listener) => (code === null ? void listeners.push(listener) : listener(code)), kill: () => one.kill() };
  };
  const self: FakeEngines = {
    pc,
    spawn,
    spawnRestore(_command, env): RestoreProcess {
      if (all.some((engine) => !engine.ended)) throw new Error("the sliders were put back beside a running engine");
      const text = env[MIXER_ENGINE_ENV.restore]!;
      self.restores.push(JSON.parse(text) as Record<string, number>);
      restoring++;
      const lines: ((exe: string) => void)[] = [];
      const exits: ((code: number | null) => void)[] = [];
      const one = startFakeRestore(
        text,
        pc,
        (exe) => lines.forEach((listener) => listener(exe)),
        (code) => {
          restoring--;
          exits.forEach((listener) => listener(code));
        },
      );
      const end = (): void => one.end();
      running.add({ kill: end });
      return { onLine: (listener) => void lines.push(listener), onExit: (listener) => void exits.push(listener), closeInput: end, kill: end };
    },
    now: () => all.findLast((engine) => !engine.ended) ?? null,
    all,
    started: 0,
    restores: [],
    get restoring() {
      return restoring > 0;
    },
    fail: null,
    version: MIXER_ENGINE_VERSION,
    onEngine: null,
    before: (env, old = false) =>
      new Promise((resolve, reject) => {
        running.add(
          startFakeEngine({
            env,
            pc,
            version: self.version,
            old,
            onExit: (code) => reject(new Error(`the fake engine ended with ${code}`)),
            onListening(engine) {
              all.push(engine);
              resolve(engine);
            },
          }),
        );
      }),
    end: () => running.forEach((one) => one.kill()),
  };
  return self;
}
