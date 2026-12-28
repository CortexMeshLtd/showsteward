/**
 * Keeps a widget's own look from slowing the stream (O-34, LOOK_LIMITS.slow): while looks are on show it counts the frames
 * the page and each look really draw, for a second every few. After about 10 slow seconds, or when it has been slow again
 * and again for a large part of the last minute, it takes the looks away one at a
 * time, newest first, and counts again. The one it got better without is to blame and stays away; the others come back. If
 * nothing helps, something else is slowing the PC: all come back, and nobody is blamed. A scene that changes or a game that
 * loads may be over just as a look is taken away, so before it is blamed it is put back and has to be slow once more.
 *
 * It costs nothing on a page with no looks on show. All in ports, so the tests run it with their own clock and counts.
 */
import { LOOK_LIMITS } from "@showsteward/protocol";
import type { TimerHandle, Timers } from "../ports.js";
import type { FrameCount } from "./count-frames.js";

const { countMs, calmMs, everyMs, inARow, windowMs, often, spells, sure, share, floorFps, betterBy, restMs } = LOOK_LIMITS.slow;
/** An answer this much later than its count's end won't come: the look is stuck. */
const NO_ANSWER_MS = 1_500;
/** From taking a look away until the next count, so what taking it away cost isn't counted. */
const SETTLE_MS = 300;
/** Counts kept for the report. */
const KEPT = 12;
/** No page is asked for more than this. */
const SMOOTH_FPS = 60;

export interface WatchedLook {
  readonly look: string;
  /** When its version was put to use: the newest goes first. */
  readonly at: number;
  /** Counts the look's own frames, in every widget that has it. Null: it isn't being drawn, so it has nothing to say. */
  count(ms: number, done: (fps: number | null) => void): void;
  /** Takes it off the page, or puts it back. */
  away(on: boolean): void;
}

export interface SlowLook {
  /** Frames a second with the look, and without. */
  readonly fps: number;
  readonly smooth: number;
  readonly counts: readonly number[];
}

export interface WatchDeps {
  readonly timers: Timers;
  /** `drawing`: it changes something in every frame too, as a look did (count-frames.ts), so both are counted alike. */
  countPage(ms: number, done: (count: FrameCount) => void, drawing?: boolean): void;
  /** Whether anybody can see the page: one that is hidden is drawn slowly or not at all. */
  visible(): boolean;
  /** The looks on show now. Asked for again before each count. */
  looks(): readonly WatchedLook[];
  blame(look: string, how: SlowLook): void;
}

export interface SlowWatch {
  /** Looks came, went or changed: what was being tried starts again. */
  changed(): void;
  /**
   * Runs `then` once it is known how smooth the page is without any look: at once when it is, or while the page has only
   * just started, when a count would say nothing.
   */
  beforeFirst(then: () => void): void;
  stop(): void;
}

/** A page younger than this is still loading. */
const YOUNG_MS = 4_000;

export function createSlowWatch(deps: WatchDeps): SlowWatch {
  const { timers } = deps;
  const steady = (): number => timers.steady?.() ?? timers.now();
  const born = steady();
  let timer: TimerHandle | null = null;
  /** Goes up with everything that makes an answer still on its way out of date. */
  let turn = 0;
  let best = 0;
  /** Without looks it was no better, so this rate is this PC's own and the floor says nothing. */
  let proven = false;
  let slow: number[] = [];
  /** Every count of the last minute or so, with whether it was slow and whether the one before it was not. */
  let lately: { readonly at: number; readonly fps: number; readonly slow: boolean; readonly began: boolean }[] = [];
  const forget = (): void => {
    slow = [];
    lately = [];
  };
  /** The slow ones, where it has been slow often enough without ever being so for long. */
  const slowOften = (): number[] | null => {
    const bad = lately.filter((c) => c.slow);
    return bad.filter((c) => c.began).length >= spells && bad.length >= lately.length * often ? bad.map((c) => c.fps) : null;
  };
  /** Found to be to blame once, by a look that rests. */
  let suspect: string | null = null;
  let counts: number[] = [];
  let away: WatchedLook[] = [];
  let resting = 0;

  const after = (ms: number, run: () => void) => {
    if (timer !== null) timers.clear(timer);
    timer = timers.set(() => {
      timer = null;
      run();
    }, ms);
  };

  /** The slowest of the page and the looks on show, in frames a second; null when the page isn't being drawn. */
  const count = (looks: readonly WatchedLook[], done: (fps: number | null) => void) => {
    const mine = turn;
    let waiting = looks.length + 1;
    let lowest: number | null = null;
    let page: number | null = null;
    const finish = () => {
      if (mine !== turn) return;
      if (timer !== null) timers.clear(timer);
      timer = null;
      done(page === null || !deps.visible() ? null : Math.min(page, lowest ?? page, SMOOTH_FPS));
    };
    const answer = (fps: number | null, isPage: boolean) => {
      if (mine !== turn || waiting <= 0) return;
      if (isPage) page = fps;
      else if (fps !== null) lowest = Math.min(lowest ?? fps, fps);
      if (--waiting === 0) finish();
    };
    after(countMs + NO_ANSWER_MS, () => {
      if (mine !== turn || waiting <= 0) return;
      waiting = 0;
      // The page's own answer always comes, late or not: one missing is a look's, and it is stuck.
      lowest = 0;
      page ??= SMOOTH_FPS;
      finish();
    });
    deps.countPage(
      countMs,
      ({ frames, ms }) => {
        const fps = frames === 0 ? null : (frames * 1000) / ms;
        // The page may be smooth while a look in a process of its own isn't: this PC can do it, so the look is slow.
        if (mine === turn && fps !== null) best = Math.max(best, Math.min(SMOOTH_FPS, fps));
        answer(fps, true);
      },
      away.length > 0,
    );
    for (const look of looks) look.count(countMs, (fps) => answer(fps, false));
  };

  const isSlow = (fps: number): boolean => fps < best * share || (!proven && fps < floorFps);
  const mean = (list: readonly number[]): number => list.reduce((a, b) => a + b, 0) / Math.max(1, list.length);
  const tidy = (fps: number): number => Math.round(fps * 10) / 10;

  const again = (ms: number) => after(ms, look);

  function look(): void {
    const looks = deps.looks();
    if (looks.length === 0) return;
    if (!deps.visible() || steady() < resting) {
      slow = [];
      return again(calmMs);
    }
    count(looks, (fps) => {
      if (fps === null) {
        slow = [];
        return again(calmMs);
      }
      const at = steady();
      lately = [...lately.filter((c) => at - c.at < windowMs), { at, fps, slow: isSlow(fps), began: !(lately.at(-1)?.slow ?? false) }];
      counts = [...counts, tidy(fps)].slice(-KEPT);
      if (!isSlow(fps)) {
        best = Math.max(best, fps);
        slow = [];
        return again(calmMs - countMs);
      }
      slow.push(fps);
      const restless = slowOften();
      const rates = restless ?? (slow.length >= inARow ? slow : null);
      if (!rates) return again(everyMs - countMs);
      tryWithout(
        [...looks].sort((a, b) => b.at - a.at),
        mean(rates),
        restless !== null,
      );
    });
  }

  /**
   * `rests`: they aren't slow all the time, so one good count without a look says nothing. It takes `sure` of them, longer
   * than such a look rests; and then it has to be slow once more when it is back, as a game that loads is over by then.
   */
  function tryWithout(left: readonly WatchedLook[], rate: number, rests: boolean, good = 1): void {
    if (good > 1) return without(left[0]!, left.slice(1), rate, rests, good);
    const [next, ...rest] = left;
    if (!next) {
      // Not theirs.
      putBack();
      if (!rests) {
        best = rate;
        proven = true;
      }
      suspect = null;
      forget();
      resting = steady() + restMs;
      return again(calmMs);
    }
    away.push(next);
    next.away(true);
    without(next, rest, rate, rests, good);
  }

  function without(next: WatchedLook, rest: readonly WatchedLook[], rate: number, rests: boolean, good: number): void {
    after(good > 1 ? everyMs - countMs : SETTLE_MS, () =>
      count(rest, (fps) => {
        if (fps === null) {
          // Nobody is looking any more: this says nothing.
          putBack();
          forget();
          return again(calmMs);
        }
        if (fps < Math.max(rate * betterBy, best > 0 ? Math.min(floorFps, best * share) : floorFps)) return tryWithout(rest, rate, rests);
        if (rests && good < sure) return tryWithout([next, ...rest], rate, rests, good + 1);
        if (!rests) return onceMore(next, rest, rate, fps);
        if (suspect !== next.look) {
          suspect = next.look;
          putBack();
          forget();
          return again(calmMs);
        }
        toBlame(next, rest, rate, fps);
      }),
    );
  }

  /** It was quicker without it, by `fps` to `rate`: with it again it has to be slow again. */
  function onceMore(next: WatchedLook, rest: readonly WatchedLook[], rate: number, fps: number): void {
    next.away(false);
    after(SETTLE_MS, () =>
      count([next, ...rest], (back) => {
        if (back === null || back >= fps / betterBy) {
          // Over by itself. What was counted stays, so one that does this again and again is found as one that rests.
          away = away.filter((l) => l !== next);
          putBack();
          slow = [];
          return again(calmMs);
        }
        next.away(true);
        toBlame(next, rest, rate, fps);
      }),
    );
  }

  function toBlame(next: WatchedLook, rest: readonly WatchedLook[], rate: number, fps: number): void {
    const how = { fps: tidy(rate), smooth: tidy(fps), counts };
    best = Math.max(best, fps);
    if (fps >= SMOOTH_FPS * share) return found(next, how);
    // Better, and still not smooth: the others may be slow as well. Without any, the page says what it can do, so the
    // next of them is found next time.
    for (const other of rest) other.away(true);
    away.push(...rest);
    after(SETTLE_MS, () =>
      count([], (clean) => {
        best = Math.max(best, clean ?? 0);
        found(next, how);
      }),
    );
  }

  function found(slowOne: WatchedLook, how: SlowLook): void {
    away = away.filter((l) => l !== slowOne);
    putBack();
    forget();
    suspect = null;
    counts = [];
    again(calmMs);
    // Last: it changes what is on show.
    deps.blame(slowOne.look, how);
  }

  const putBack = () => {
    const back = away;
    away = [];
    for (const l of back) l.away(false);
  };

  const reset = () => {
    turn++;
    if (timer !== null) timers.clear(timer);
    timer = null;
    putBack();
    forget();
  };

  return {
    changed() {
      reset();
      resting = 0;
      if (deps.looks().length > 0) again(calmMs - countMs);
    },
    beforeFirst(then) {
      if (best > 0 || !deps.visible() || steady() - born < YOUNG_MS) return then();
      deps.countPage(countMs, ({ frames, ms }) => {
        best = Math.max(best, Math.min(SMOOTH_FPS, (frames * 1000) / ms));
        then();
      });
    },
    stop: reset,
  };
}
