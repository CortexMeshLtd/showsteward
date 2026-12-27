/**
 * Where an alert's preview is on its time line (S-O64 to S-O71, decision 72). The pictures come from the overlay's own page,
 * which keeps the time by itself once it is told where to be: `command` is that, and it changes only when somebody plays,
 * stops or drags. The time line's own hand runs beside it, so moving it costs the page nothing.
 *
 * Several pictures can follow one clock, as both cards of a suggestion do (S-O69). No React in here, so it is tested alone.
 */

/** When an alert's moments are: how long it is, and its way in and out. */
export interface AlertTimes {
  readonly lengthMs: number;
  readonly inMs: number;
  readonly outMs: number;
}

/** What the pictures are told: go to `at`, and on from there or not. Another `turn` is another command. */
export interface ClockCommand {
  readonly at: number;
  readonly playing: boolean;
  readonly turn: number;
}

export interface ClockNow {
  readonly times: AlertTimes;
  readonly at: number;
  readonly playing: boolean;
  readonly loop: boolean;
}

export interface AlertClock {
  readonly subscribe: (listener: () => void) => () => void;
  readonly command: () => ClockCommand;
  readonly now: () => ClockNow;
  /** Another alert or another animation: resting, it rests at that one's middle. */
  setTimes(times: AlertTimes): void;
  play(): void;
  pause(): void;
  toggle(): void;
  /** Stops at a moment. */
  go(at: number): void;
  /** From the start, whatever it was doing. */
  again(): void;
  /** Back to the still in the middle. */
  rest(): void;
  setLoop(loop: boolean): void;
  stop(): void;
}

export interface ClockDeps {
  readonly now: () => number;
  readonly frame: (run: () => void) => () => void;
  readonly later: (run: () => void, ms: number) => () => void;
}

const page: ClockDeps = {
  now: () => performance.now(),
  frame: (run) => {
    const id = requestAnimationFrame(run);
    return () => cancelAnimationFrame(id);
  },
  later: (run, ms) => {
    const id = setTimeout(run, ms);
    return () => clearTimeout(id);
  },
};

/** The still: once everything has landed, and before anything leaves. */
export const restAt = (lengthMs: number): number => Math.min(2_700, Math.round(lengthMs * 0.62));
/** Until the preview has said how long the alert is. */
const FIRST: AlertTimes = { lengthMs: 6_000, inMs: 600, outMs: 600 };
/** At the end: before it starts again, and before it goes back to the still. */
const LOOP_GAP_MS = 700;
const REST_GAP_MS = 500;

/** For the whole window: two commands never have the same number, whichever clock they come from. */
let turns = 0;

export function createAlertClock(deps: ClockDeps = page): AlertClock {
  const listeners = new Set<() => void>();
  let command: ClockCommand = { at: restAt(FIRST.lengthMs), playing: false, turn: ++turns };
  let now: ClockNow = { times: FIRST, at: command.at, playing: false, loop: false };
  let resting = true;
  let from = 0;
  let stopFrame = (): void => undefined;
  let stopWait = (): void => undefined;

  const say = (change: Partial<ClockNow>): void => {
    now = { ...now, ...change };
    for (const listener of [...listeners]) listener();
  };
  const halt = (): void => {
    stopFrame();
    stopWait();
  };
  const put = (at: number, playing: boolean, rests = false): void => {
    halt();
    resting = rests;
    command = { at: Math.round(Math.max(0, Math.min(now.times.lengthMs, at))), playing, turn: ++turns };
    from = deps.now();
    say({ at: command.at, playing });
    if (playing) stopFrame = deps.frame(step);
  };
  function step(): void {
    const { lengthMs } = now.times;
    const at = command.at + deps.now() - from;
    if (at < lengthMs) {
      say({ at });
      stopFrame = deps.frame(step);
      return;
    }
    say({ at: lengthMs, playing: now.loop });
    stopWait = deps.later(() => (now.loop && now.playing ? put(0, true) : clock.rest()), now.loop ? LOOP_GAP_MS : REST_GAP_MS);
  }

  const clock: AlertClock = {
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    command: () => command,
    now: () => now,
    setTimes(times) {
      const { lengthMs, inMs, outMs } = now.times;
      if (times.lengthMs === lengthMs && times.inMs === inMs && times.outMs === outMs) return;
      say({ times: { lengthMs: times.lengthMs, inMs: times.inMs, outMs: times.outMs } });
      if (resting) {
        if (command.at !== restAt(times.lengthMs)) clock.rest();
      } else if (!now.playing && now.at > times.lengthMs) put(times.lengthMs, false);
    },
    play() {
      if (now.playing) return;
      put(resting || now.at >= now.times.lengthMs - 50 ? 0 : now.at, true);
    },
    pause: () => now.playing && put(now.at, false),
    toggle: () => (now.playing ? clock.pause() : clock.play()),
    go: (at) => put(at, false),
    again: () => put(0, true),
    rest: () => put(restAt(now.times.lengthMs), false, true),
    setLoop: (loop) => say({ loop }),
    stop: halt,
  };
  return clock;
}

export type Moment = "coming-in" | "on-show" | "going-out";
export const MOMENTS: readonly { readonly id: Moment; readonly label: string }[] = [
  { id: "coming-in", label: "Coming in" },
  { id: "on-show", label: "On show" },
  { id: "going-out", label: "Going out" },
];
/** How long each moment is, in their order. */
export const momentLengths = ({ lengthMs, inMs, outMs }: AlertTimes): readonly [number, number, number] => [inMs, Math.max(0, lengthMs - inMs - outMs), outMs];
export const momentAt = ({ lengthMs, inMs, outMs }: AlertTimes, at: number): Moment =>
  at < inMs ? "coming-in" : at < lengthMs - outMs ? "on-show" : "going-out";
/** "6.0". */
export const tenths = (ms: number): string => (ms / 1_000).toFixed(1);

/** Where a key on the time line goes; null for any other key. */
export function keyTo(key: string, { at, times: { lengthMs } }: Pick<ClockNow, "at" | "times">): number | null {
  const by: Readonly<Record<string, number>> = { ArrowRight: 100, ArrowUp: 100, ArrowLeft: -100, ArrowDown: -100, PageUp: 1_000, PageDown: -1_000 };
  if (key === "Home") return 0;
  if (key === "End") return lengthMs;
  return Object.hasOwn(by, key) ? Math.max(0, Math.min(lengthMs, at + by[key]!)) : null;
}
