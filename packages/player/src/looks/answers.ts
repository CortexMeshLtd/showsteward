/**
 * Finds the look that keeps a browser busy for good (decision 72). A page can't stop its frames, but it can see that one no
 * longer answers: each is asked before and after anything it is told, and now and then while an alert plays in it.
 *
 * In OBS every look's frame shares one process, apart from the page's: when one hangs, none of the others answers either. So
 * the one to blame is the one that was at work when all of them fell silent, which is the last that had said it was about to
 * change. Where that can't be told, nobody is blamed the first time: they are all closed and opened again, and a look that
 * was playing an alert is only blamed when it happens once more.
 *
 * Time is counted in the page's own short waits, a late one as one, so a PC that stands still for a moment is no silent
 * frame. It costs a message or two each time something is told, and nothing in between. In ports, like watch.ts.
 */
import { LOOK_LIMITS } from "@showsteward/protocol";
import type { TimerHandle, Timers } from "../ports.js";

const { everyMs, lateMs, stuckMs, messages } = LOOK_LIMITS.answer;
const TICK_MS = 100;

export interface AskedFrame {
  /** Which look it is, the same in every frame that has it. */
  readonly look: string;
  ask(id: number): void;
  /** It hasn't answered for a while, and then it has after all. */
  late(on: boolean): void;
  /** `stuck`: it never will, and it is to blame. `beside`: another look has stopped it. Closed by whoever has it. */
  silent(how: "stuck" | "beside"): void;
}

export interface Asking {
  /** Tells it something, which it is asked about before and after. */
  tell(run: () => void): void;
  /** An alert plays in it, so what moves in it may hang it at any time. */
  playing(on: boolean): void;
  /** The same for being timed over many changes in a row, which may take a while. */
  time(run: () => void): void;
  /** What it says for this. False: it has said far more than there is to say. */
  heard(message: { readonly kind: string; readonly id?: unknown; readonly on?: unknown }): boolean;
  end(): void;
}

export interface Answers {
  watch(frame: AskedFrame): Asking;
  /** A frame opened now may be put in the process that is still being closed, and then it never loads. */
  shaken(): boolean;
}

/** Being timed may take this many times as long: 50 changes, where one is 12 ms at most on a PC that isn't slow. */
const LONG = 4;
/** How long after frames were closed for silence a new one may still not load. */
const SHAKEN_MS = 30_000;

export function createAnswers(timers: Timers): Answers {
  const steady = (): number => timers.steady?.() ?? timers.now();
  interface Open {
    readonly frame: AskedFrame;
    /** Asked and not answered. `after`: about something it was told. `long`: which may take a while. */
    pending: { readonly id: number; readonly after: boolean; readonly long: boolean }[];
    waited: number;
    late: boolean;
    playing: boolean;
    /** It is at work: when it said so, in the order of everything that was said. */
    working: number | null;
    sinceAsked: number;
    /** What it has said this second beside its answers. */
    said: number;
    saidFrom: number;
  }
  const open = new Set<Open>();
  /** Looks that were playing when something hung, and nobody could be blamed. */
  const suspects = new Set<string>();
  let ids = 0;
  let order = 0;
  let timer: TimerHandle | null = null;
  let shakenAt = -Infinity;

  const ask = (o: Open, after: boolean, long = false): void => {
    const id = ++ids;
    o.pending.push({ id, after, long });
    o.sinceAsked = 0;
    o.frame.ask(id);
    start();
  };

  function start(): void {
    if (timer !== null || ![...open].some((o) => o.pending.length > 0 || o.playing)) return;
    // Late or not, one wait is one: see above.
    timer = timers.set(() => {
      timer = null;
      tick();
      start();
    }, TICK_MS);
  }

  function tick(): void {
    for (const o of [...open]) {
      o.sinceAsked += TICK_MS;
      if (o.pending.length === 0) {
        if (o.playing && o.sinceAsked >= everyMs) ask(o, false);
        continue;
      }
      o.waited += o.pending[0]!.long ? TICK_MS / LONG : TICK_MS;
      if (o.waited >= lateMs && !o.late) {
        o.late = true;
        // Whether the others still answer says who to close.
        for (const other of open) if (other !== o && other.pending.length === 0) ask(other, false);
        o.frame.late(true);
      }
    }
    if ([...open].some((o) => o.waited >= stuckMs)) hung();
  }

  function hung(): void {
    const silent = [...open].filter((o) => o.late);
    const working = silent.filter((o) => o.working !== null).sort((a, b) => b.working! - a.working!)[0];
    const [only] = open.size === 1 ? silent : [];
    const again = silent.find((o) => o.playing && suspects.has(o.frame.look));
    const toBlame = working ?? only ?? again;
    if (!toBlame) for (const o of silent) if (o.playing) suspects.add(o.frame.look);
    shakenAt = steady();
    for (const o of silent) open.delete(o);
    if (toBlame) toBlame.frame.silent("stuck");
    for (const o of silent) if (o !== toBlame) o.frame.silent("beside");
  }

  return {
    watch(frame) {
      const o: Open = {
        frame,
        pending: [],
        waited: 0,
        late: false,
        playing: false,
        working: null,
        sinceAsked: 0,
        said: 0,
        saidFrom: 0,
      };
      open.add(o);
      const told = (run: () => void, long: boolean): void => {
        if (!open.has(o)) return run();
        // The last question it still has to answer comes before this.
        if (o.pending.length === 0) ask(o, false);
        run();
        ask(o, true, long);
      };
      return {
        tell: (run) => told(run, false),
        playing(on) {
          o.playing = on;
          start();
        },
        time: (run) => told(run, true),
        heard({ kind, id, on }) {
          if (kind === "here") {
            const at = o.pending.findIndex((p) => p.id === id);
            if (at >= 0) {
              o.pending = o.pending.slice(at + 1);
              // What it was told comes between two questions, and is done with at the second.
              o.working = o.pending[0]?.after ? ++order : null;
              o.waited = 0;
              if (o.pending.length > 0) return true;
              if (o.late) {
                o.late = false;
                frame.late(false);
              }
              return true;
            }
          }
          if (kind === "busy") o.working = on === true ? ++order : null;
          const now = steady();
          if (now - o.saidFrom >= 1_000) {
            o.saidFrom = now;
            o.said = 0;
          }
          return ++o.said <= messages;
        },
        end: () => void open.delete(o),
      };
    },
    shaken: () => steady() - shakenAt < SHAKEN_MS,
  };
}
