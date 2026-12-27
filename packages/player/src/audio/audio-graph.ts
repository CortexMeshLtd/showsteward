/**
 * The page's audio graph (Web Audio): category buses into a master.
 *
 *   source -> bus volume -> bus duck -> master -> speakers (OBS's mixer channel for this source), or the mixer (`connectOut`)
 *
 * Volumes change with a short linear glide (click-free), fixed on the audio clock by its own events. Ducks are scheduled on the audio
 * clock from the pure curve in duck-envelope.ts, so their timing needs no JS timers and is exact;
 * the Core says when (schedule-driven, not level-driven).
 *
 * Idle cost: the AudioContext is created only when something needs sound, and is suspended a few
 * seconds after the last `hold()` is released. Ducks and volumes are kept as plain data meanwhile
 * and scheduled again whenever the context starts running.
 *
 * Autoplay: OBS browser sources may start audio by themselves, but the context must still be
 * resumed by the page's own script (spike 0.7). A normal browser tab needs a click or key press
 * first, so the graph resumes on the first gesture if it could not start.
 *
 * Everything browser-specific is behind AudioContextLike, which a real AudioContext satisfies;
 * tests use a fake that records the scheduled automation.
 */
import type { Timers, TimerHandle } from "../ports.js";
import type { PlayerAudioState, PlayerDuck } from "../state/player-state.js";
import { gainAt, schedule, settlesAt, type DuckSpan } from "./duck-envelope.js";

/** The parts of AudioParam the graph uses. */
export interface AudioParamLike {
  value: number;
  setValueAtTime(value: number, time: number): unknown;
  linearRampToValueAtTime(value: number, time: number): unknown;
  setTargetAtTime(target: number, startTime: number, timeConstant: number): unknown;
  cancelScheduledValues(time: number): unknown;
}

export interface GainNodeLike {
  readonly gain: AudioParamLike;
  connect(destination: object): unknown;
}

/** The parts of AudioContext the graph uses. */
export interface AudioContextLike<G extends GainNodeLike = GainNodeLike> {
  readonly currentTime: number;
  readonly state: string;
  readonly destination: object;
  createGain(): G;
  resume(): Promise<void>;
  suspend(): Promise<void>;
  close(): Promise<void>;
  addEventListener(type: "statechange", listener: () => void): void;
}

type GainOf<C> = C extends AudioContextLike<infer G> ? G : never;

export const DEFAULT_BUSES = ["alerts", "effects", "music", "voice"] as const;
/**
 * How long a volume glide takes, in seconds. A linear ramp, not setTargetAtTime: Chrome runs no
 * automation on a gain that nothing is playing into, and a target glide then began with the next
 * sound, so the first alert after a volume change started at the old level. A ramp ends at its
 * own time whatever was rendered meanwhile.
 */
export const VOLUME_GLIDE_S = 0.05;
/** Defaults for a duck asked for by a widget, from V1's music page. */
export const DUCK_DEFAULTS = { level: 0.3, attackMs: 400, releaseMs: 1500 } as const;

export interface DuckRequest {
  readonly buses: readonly string[];
  /** Gain while ducked, 0 to 1. */
  readonly level?: number;
  /** When to start, wall-clock ms; default now. */
  readonly start?: number;
  /** How long the duck holds before its release begins. Leave out to hold until released. */
  readonly durationMs?: number;
  readonly attackMs?: number;
  readonly releaseMs?: number;
}

export interface DuckHandle {
  /** Begin the release now, or at a given wall-clock time. Releasing twice keeps the earlier end. */
  release(at?: number): void;
}

export interface AudioGraphDeps<C extends AudioContextLike> {
  /** Creates the context the first time sound is needed. */
  readonly createContext: () => C;
  readonly timers: Timers;
  /** Calls back once on the first click or key press; returns a function that stops waiting. */
  readonly onFirstGesture?: (run: () => void) => () => void;
  readonly buses?: readonly string[];
  /** Where all the page's sound leaves it (mixer-link/outlet.ts). Default: the speakers. */
  readonly connectOut?: (last: GainOf<C>, context: C) => void;
  /** How long after the last hold is released the context is suspended. */
  readonly idleSuspendMs?: number;
  readonly report?: (message: string) => void;
}

export interface AudioGraph<C extends AudioContextLike = AudioContextLike> {
  /** The context, created if needed (for decoding audio and making source nodes). */
  context(): C;
  /** Where a source for this bus connects; unknown names get a new bus. */
  input(bus: string): GainOf<C>;
  /** Claim the audio while something plays; the returned function gives it back. */
  hold(): () => void;
  /** Volume of a bus, or "master", from 0 to 1. */
  setVolume(bus: string, volume: number): void;
  volume(bus: string): number;
  /** Lower buses for a while. */
  duck(request: DuckRequest): DuckHandle;
  /** The combined duck gain a bus has at a wall-clock time (1 = not ducked). */
  duckGain(bus: string, at?: number): number;
  /** Volumes and ducks from the feed. Ducks from earlier states that are gone are released now. */
  applyState(audio: PlayerAudioState | undefined): void;
  /** Alerts are muted, as the latest state says (S-A09): sounds set to "Stay silent" are skipped. */
  alertsMuted(): boolean;
  /** Calls back when a new state mutes or unmutes alerts (D-20). Returns a function that stops it. */
  onAlertsMuted(listener: (muted: boolean) => void): () => void;
  dispose(): void;
}

interface Bus<G> {
  readonly volume: G;
  readonly duck: G;
}

interface Duck extends DuckSpan {
  readonly buses: readonly string[];
  readonly fromFeed: boolean;
  end: number | null;
}

const MASTER = "master";
const clamp01 = (v: number) => (Number.isFinite(v) ? Math.min(1, Math.max(0, v)) : 1);

export function createAudioGraph<C extends AudioContextLike>(deps: AudioGraphDeps<C>): AudioGraph<C> {
  const { timers } = deps;
  const idleSuspendMs = deps.idleSuspendMs ?? 3000;
  const report = deps.report ?? (() => {});
  const volumes = new Map<string, number>([[MASTER, 1]]);
  for (const name of deps.buses ?? DEFAULT_BUSES) volumes.set(name, 1);
  const ducks = new Map<string, Duck>();
  let nextLocalId = 1;

  let ctx: C | null = null;
  let master: GainOf<C> | null = null;
  const buses = new Map<string, Bus<GainOf<C>>>();
  let holds = 0;
  let suspendTimer: TimerHandle | null = null;
  let stopWaitingForGesture: (() => void) | null = null;
  let disposed = false;
  let alertsMuted = false;
  const mutedListeners = new Set<(muted: boolean) => void>();

  const gain = (c: C) => c.createGain() as GainOf<C>;

  const ducksFor = (bus: string) => [...ducks.values()].filter((d) => d.buses.includes(bus));

  /** Forget ducks that have fully released. */
  const prune = (now: number) => {
    for (const [id, d] of ducks) {
      const done = settlesAt([d]);
      if (done !== null && done <= now) ducks.delete(id);
    }
  };

  const scheduleDuck = (name: string) => {
    const bus = buses.get(name);
    if (!ctx || !bus || ctx.state !== "running") return;
    const now = timers.now();
    const points = schedule(ducksFor(name), now);
    const param = bus.duck.gain;
    const t0 = ctx.currentTime;
    const toAudioTime = (wall: number) => t0 + (wall - now) / 1000;
    param.cancelScheduledValues(t0);
    param.setValueAtTime(points[0]?.gain ?? 1, t0);
    for (const point of points.slice(1)) param.linearRampToValueAtTime(point.gain, toAudioTime(point.time));
  };

  const scheduleAll = () => {
    prune(timers.now());
    for (const name of buses.keys()) scheduleDuck(name);
  };

  const glide = (node: GainOf<C>, value: number) => {
    if (!ctx) return;
    const param = node.gain;
    const t = ctx.currentTime;
    // A glide cut short by a suspend would otherwise go on towards the old value after it.
    param.cancelScheduledValues(t);
    if (ctx.state === "running") {
      param.setValueAtTime(param.value, t);
      param.linearRampToValueAtTime(value, t + VOLUME_GLIDE_S);
    } else param.setValueAtTime(value, t); // nothing is sounding, so no glide is needed
  };

  const busFor = (c: C, name: string): Bus<GainOf<C>> => {
    let bus = buses.get(name);
    if (bus) return bus;
    if (!volumes.has(name)) volumes.set(name, 1);
    bus = { volume: gain(c), duck: gain(c) };
    bus.volume.gain.value = volumes.get(name) ?? 1;
    bus.duck.gain.value = gainAt(ducksFor(name), timers.now());
    bus.volume.connect(bus.duck);
    bus.duck.connect(master as object);
    buses.set(name, bus);
    scheduleDuck(name);
    return bus;
  };

  const cancelSuspend = () => {
    if (suspendTimer !== null) timers.clear(suspendTimer);
    suspendTimer = null;
  };

  const armSuspend = () => {
    cancelSuspend();
    suspendTimer = timers.set(() => {
      suspendTimer = null;
      if (!ctx || holds > 0 || ctx.state !== "running") return;
      // Until it settles the context still says "running", so a hold made meanwhile did not wake it.
      const settled = () => {
        if (holds > 0 && !disposed) resume();
      };
      ctx.suspend().then(settled, settled);
    }, idleSuspendMs);
  };

  const stopGestureWait = () => {
    stopWaitingForGesture?.();
    stopWaitingForGesture = null;
  };

  const resume = () => {
    if (!ctx || ctx.state === "running" || ctx.state === "closed") return;
    ctx.resume().catch((error: unknown) => report(`Audio could not start: ${String(error)}`));
    // A browser tab without a click keeps the context suspended (and may leave resume() pending),
    // so also wait for the first gesture. OBS starts at once and the wait is dropped on "running".
    if (ctx.state !== "running") waitForGesture();
  };

  function waitForGesture() {
    if (!deps.onFirstGesture || stopWaitingForGesture || disposed) return;
    stopWaitingForGesture = deps.onFirstGesture(() => {
      stopWaitingForGesture = null;
      if (holds > 0) resume();
    });
  }

  const ensure = (): C => {
    if (ctx) return ctx;
    if (disposed) throw new Error("the audio graph has been disposed");
    const c = deps.createContext();
    ctx = c;
    master = gain(c);
    master.gain.value = volumes.get(MASTER) ?? 1;
    if (deps.connectOut) deps.connectOut(master, c);
    else master.connect(c.destination);
    for (const name of volumes.keys()) if (name !== MASTER) busFor(c, name);
    // The audio clock stands still while suspended, so ducks are scheduled again on every start.
    c.addEventListener("statechange", () => {
      if (c.state !== "running") return;
      stopGestureWait();
      scheduleAll();
    });
    if (holds === 0) armSuspend();
    return c;
  };

  const setVolume = (name: string, value: number) => {
    const v = clamp01(value);
    // Every state repeats the volumes: one that has not changed leaves a glide under way alone.
    if (volumes.get(name) === v) return;
    volumes.set(name, v);
    if (!ctx) return;
    if (name === MASTER) {
      if (master) glide(master, v);
      return;
    }
    glide(busFor(ctx, name).volume, v);
  };

  const addDuck = (id: string, duck: Duck) => {
    prune(timers.now());
    ducks.set(id, duck);
    if (!ctx) return;
    for (const name of duck.buses) busFor(ctx, name);
    for (const name of duck.buses) scheduleDuck(name);
  };

  const endDuck = (id: string, at: number) => {
    const duck = ducks.get(id);
    if (!duck) return;
    const end = Math.max(duck.start, at);
    if (duck.end !== null && duck.end <= end) return;
    duck.end = end;
    for (const name of duck.buses) scheduleDuck(name);
  };

  return {
    context: ensure,
    input: (name) => busFor(ensure(), name).volume,

    hold() {
      ensure();
      holds++;
      cancelSuspend();
      resume();
      let released = false;
      return () => {
        if (released) return;
        released = true;
        holds--;
        if (holds === 0 && !disposed) armSuspend();
      };
    },

    setVolume,
    volume: (name) => volumes.get(name) ?? 1,

    duck(request) {
      const id = `local-${nextLocalId++}`;
      const start = request.start ?? timers.now();
      addDuck(id, {
        buses: [...request.buses],
        fromFeed: false,
        level: clamp01(request.level ?? DUCK_DEFAULTS.level),
        start,
        end: request.durationMs === undefined ? null : start + Math.max(0, request.durationMs),
        attackMs: request.attackMs ?? DUCK_DEFAULTS.attackMs,
        releaseMs: request.releaseMs ?? DUCK_DEFAULTS.releaseMs,
      });
      return { release: (at) => endDuck(id, at ?? timers.now()) };
    },

    duckGain: (name, at) => gainAt(ducksFor(name), at ?? timers.now()),
    alertsMuted: () => alertsMuted,
    onAlertsMuted(listener) {
      mutedListeners.add(listener);
      return () => void mutedListeners.delete(listener);
    },

    applyState(audio) {
      const now = timers.now();
      prune(now);
      const wasMuted = alertsMuted;
      alertsMuted = audio?.alertsMuted ?? false;
      if (audio) {
        setVolume(MASTER, audio.master);
        for (const [name, v] of Object.entries(audio.buses)) setVolume(name, v);
      }
      const incoming = new Map<string, PlayerDuck>((audio?.ducks ?? []).map((d) => [`feed-${d.id}`, d]));
      for (const [id, duck] of ducks) {
        if (duck.fromFeed && !incoming.has(id)) endDuck(id, now);
      }
      for (const [id, d] of incoming) {
        const known = ducks.get(id);
        const same =
          known &&
          known.start === d.start &&
          known.end === d.end &&
          known.level === d.level &&
          known.attackMs === d.attackMs &&
          known.releaseMs === d.releaseMs &&
          known.buses.join() === d.buses.join();
        if (same) continue;
        const duck: Duck = { buses: [...d.buses], fromFeed: true, level: d.level, start: d.start, end: d.end, attackMs: d.attackMs, releaseMs: d.releaseMs };
        const done = settlesAt([duck]);
        if (!known && done !== null && done <= now) continue; // already over (a resync after it ended)
        addDuck(id, duck); // replaces a changed one
        if (known) for (const name of known.buses) if (!duck.buses.includes(name)) scheduleDuck(name);
      }
      if (alertsMuted !== wasMuted) for (const listener of [...mutedListeners]) listener(alertsMuted);
    },

    dispose() {
      if (disposed) return;
      disposed = true;
      cancelSuspend();
      stopGestureWait();
      ducks.clear();
      mutedListeners.clear();
      ctx?.close().catch(() => {});
    },
  };
}
