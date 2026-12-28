/**
 * Keeps an alert's own look from slowing the stream (O-35, S-O71). watch.ts, which does this for widgets, takes about ten
 * seconds and most alerts are over in six, so this one counts second after second for as long as a look is on show. After
 * three slow seconds, counted on over alerts of the same look, the built-in card takes over, and the frames are
 * counted again without the look. A good second in between takes half a slow one off, so a look can't stay slow by resting
 * now and then; but one that does is only to blame when it is found so twice. Only one it got better without is to blame, and stays away. If it got no better, the
 * animation or the PC is slow: the look is back for the next alert, and isn't asked again for a while. An alert that is
 * over before that is known says nothing, and the next one with the look has less to go through.
 *
 * It costs nothing while no look is on show. All in ports, like watch.ts.
 */
import { LOOK_LIMITS } from "@showsteward/protocol";
import type { TimerHandle, Timers } from "../ports.js";
import type { FrameCount } from "./count-frames.js";
import type { SlowLook } from "./watch.js";

const { countMs, share, floorFps, betterBy, restMs } = LOOK_LIMITS.slow;
const SLOW_MS = LOOK_LIMITS.alerts.slowSeconds * 1_000;
/** A frame that hasn't answered this long after its count's end is stuck. */
const NO_ANSWER_MS = 500;
/** From taking the look away until the next count: the built-in card has faded in by then. */
const SETTLE_MS = LOOK_LIMITS.alerts.takeOverMs + 50;
/** A page younger than this is still loading, so a count of it says nothing. */
const YOUNG_MS = 4_000;
const SMOOTH_FPS = 60;
const KEPT = 12;

/** One look playing one alert. */
export interface WatchedCard {
  /** The look and its version. */
  readonly key: string;
  /** When the version was put to use: of several as slow as each other, the newest is to blame. */
  readonly at: number;
  /** Its own frames. Null: it isn't being drawn. */
  count(ms: number, done: (count: FrameCount | null) => void): void;
  /** The built-in card takes over now. */
  away(): void;
  /** What came of it, once that is known or never will be. `smooth`: how it was without the look. */
  after(how: Omit<SlowLook, "smooth"> & { readonly smooth?: number }): void;
}

export interface AlertWatchDeps {
  readonly timers: Timers;
  /** `drawing`: it changes something in every frame too, as a look did (count-frames.ts), so both are counted alike. */
  countPage(ms: number, done: (count: FrameCount) => void, drawing?: boolean): void;
  visible(): boolean;
  /** Better without it: it stays away until it is changed or tried again. */
  blame(key: string, how: SlowLook): void;
}

export interface AlertWatch {
  /** There are looks on this page, so it finds out how smooth the page is while nothing plays. */
  warm(): void;
  begin(card: WatchedCard): void;
  end(card: WatchedCard): void;
  /** Changed, or to be tried again: it starts afresh. */
  forget(key: string): void;
  stop(): void;
}

export function createAlertWatch(deps: AlertWatchDeps): AlertWatch {
  const { timers } = deps;
  const steady = (): number => timers.steady?.() ?? timers.now();
  const born = steady();
  const playing = new Set<WatchedCard>();
  /** Slow time by look, and whether there was a good second in it. */
  const slow = new Map<string, { readonly ms: number; readonly counts: readonly number[]; readonly bad: readonly number[]; readonly rested: boolean }>();
  /** Looks that rest, found to be slow once. */
  const suspects = new Set<string>();
  /** The best this page has drawn, and whether that is known to be what this PC can do with the looks away. */
  let best = 0;
  let proven = false;
  let resting = 0;
  let timer: TimerHandle | null = null;
  let warming: TimerHandle | null = null;
  /** Makes an answer still on its way out of date. */
  let turn = 0;
  /** The second being counted: a look whose alert is over has no more to say in it. */
  let counting: { readonly without: (card: WatchedCard) => void } | null = null;
  /** The looks taken away, while it is counted without them. */
  let tried: { readonly cards: readonly WatchedCard[]; readonly fps: ReadonlyMap<string, number> } | null = null;

  const tidy = (fps: number): number => Math.round(fps * 10) / 10;
  const mean = (list: readonly number[]): number => list.reduce((a, b) => a + b, 0) / Math.max(1, list.length);
  const rate = ({ frames, ms }: FrameCount): number => Math.min(SMOOTH_FPS, (frames * 1_000) / Math.max(1, ms));
  const isSlow = (fps: number): boolean => fps < best * share || (!proven && fps < floorFps);

  const stopTimer = (): void => {
    if (timer !== null) timers.clear(timer);
    timer = null;
  };

  const abandon = (): void => {
    turn++;
    counting = null;
    stopTimer();
  };

  /** One second of the page and each look on show; null when nobody can see the page. */
  function count(cards: readonly WatchedCard[], done: (page: number | null, looks: ReadonlyMap<string, number>, tookMs: number) => void): void {
    const mine = ++turn;
    const from = steady();
    const looks = new Map<string, number>();
    let page: number | null | undefined;
    let waiting = cards.length + 1;
    const lower = (key: string, fps: number): void => void looks.set(key, Math.min(looks.get(key) ?? fps, fps));
    const answered = (): void => {
      if (--waiting > 0) return;
      stopTimer();
      counting = null;
      turn++;
      done(page ?? null, looks, steady() - from);
    };
    const silent = new Set(cards);
    counting = {
      without: (card) => {
        if (silent.delete(card)) answered();
      },
    };
    stopTimer();
    timer = timers.set(() => {
      if (mine !== turn) return;
      timer = null;
      counting = null;
      for (const card of silent) lower(card.key, 0);
      turn++;
      done(page === undefined ? SMOOTH_FPS : page, looks, steady() - from);
    }, countMs + NO_ANSWER_MS);
    deps.countPage(
      countMs,
      (counted) => {
        if (mine !== turn) return;
        page = counted.frames === 0 || !deps.visible() ? null : rate(counted);
        answered();
      },
      tried !== null,
    );
    for (const card of cards)
      card.count(countMs, (counted) => {
        if (mine !== turn || !silent.delete(card)) return;
        if (counted && counted.frames > 0) lower(card.key, rate(counted));
        answered();
      });
  }

  function look(): void {
    const cards = [...playing];
    if (cards.length === 0 || tried || counting || steady() < resting) return;
    count(cards, (page, looks, tookMs) => {
      if (page === null) {
        slow.clear();
        timer = timers.set(() => {
          timer = null;
          look();
        }, countMs);
        return;
      }
      // The page may be smooth while a look drawn by a process of its own isn't: this PC can do it, so the look is slow.
      best = Math.max(best, page);
      const fps = new Map(cards.map((c) => [c.key, Math.min(page, looks.get(c.key) ?? page)] as const));
      let over = false;
      for (const [key, now] of fps) {
        const was = slow.get(key) ?? { ms: 0, counts: [], bad: [], rested: false };
        const counts = [...was.counts, tidy(now)].slice(-KEPT);
        if (!isSlow(now)) {
          const left = was.ms - tookMs / 2;
          if (left <= countMs / 10) slow.delete(key);
          else slow.set(key, { ...was, ms: left, counts, rested: true });
          continue;
        }
        const next = { ...was, ms: was.ms + tookMs, counts, bad: [...was.bad, now].slice(-LOOK_LIMITS.alerts.slowSeconds) };
        slow.set(key, next);
        // Counts of a second take a few ms more or less.
        over ||= next.ms >= SLOW_MS - countMs / 10;
      }
      const slowNow = cards.filter((c) => playing.has(c) && slow.has(c.key) && isSlow(fps.get(c.key)!));
      if (over && slowNow.length > 0) tryWithout(slowNow);
      else look();
    });
  }

  const how = (key: string): Omit<SlowLook, "smooth"> => {
    const { counts, bad } = slow.get(key) ?? { counts: [], bad: [] };
    return { fps: tidy(mean(bad)), counts };
  };

  function tryWithout(cards: readonly WatchedCard[]): void {
    tried = { cards, fps: new Map(cards.map((c) => [c.key, how(c.key).fps])) };
    for (const card of cards) {
      playing.delete(card);
      card.away();
    }
    abandon();
    const mine = turn;
    timer = timers.set(() => {
      if (mine !== turn) return;
      timer = null;
      // A look that came meanwhile was in what was counted.
      count([], (page) => (page === null || playing.size > 0 ? unknown() : found(page)));
    }, SETTLE_MS);
  }

  /** The alert was over, or out of sight, before it was known. One more slow second of the next, and it is tried again. */
  function unknown(): void {
    const { cards = [] } = tried ?? {};
    tried = null;
    abandon();
    for (const card of cards) {
      card.after(how(card.key));
      const was = slow.get(card.key);
      if (was) slow.set(card.key, { ...was, ms: SLOW_MS - countMs });
    }
    look();
  }

  function found(smooth: number): void {
    const { cards, fps } = tried!;
    tried = null;
    const [worst] = [...cards].sort((a, b) => fps.get(a.key)! - fps.get(b.key)! || b.at - a.at);
    const slowest = fps.get(worst!.key)!;
    const better = smooth >= Math.max(slowest * betterBy, best > 0 ? Math.min(floorFps, best * share) : floorFps);
    const rests = slow.get(worst!.key)?.rested === true && !suspects.has(worst!.key);
    const verdict = new Map(cards.map((c) => [c.key, { ...how(c.key), smooth: tidy(smooth) }] as const));
    for (const card of cards) card.after(verdict.get(card.key)!);
    for (const key of verdict.keys()) slow.delete(key);
    if (better && rests) {
      best = Math.max(best, smooth);
      suspects.add(worst!.key);
    } else if (better) {
      best = Math.max(best, smooth);
      suspects.delete(worst!.key);
      deps.blame(worst!.key, verdict.get(worst!.key)!);
    } else {
      best = Math.max(smooth, slowest);
      proven = true;
      resting = steady() + restMs;
    }
    look();
  }

  function warm(): void {
    if (best > 0 || warming !== null) return;
    warming = timers.set(
      () => {
        warming = null;
        if (playing.size > 0 || tried || !deps.visible()) return warm();
        const mine = turn;
        deps.countPage(countMs, (counted) => {
          // An alert began meanwhile: what it cost isn't the page's own.
          if (mine !== turn || counted.frames === 0) return warm();
          best = Math.max(best, rate(counted));
        });
      },
      Math.max(countMs, born + YOUNG_MS - steady()),
    );
  }

  return {
    warm,
    begin(card) {
      playing.add(card);
      if (timer === null) look();
    },
    end(card) {
      if (tried?.cards.includes(card)) return unknown();
      if (!playing.delete(card)) return;
      if (playing.size === 0) abandon();
      else counting?.without(card);
    },
    forget(key) {
      slow.delete(key);
      suspects.delete(key);
    },
    stop() {
      abandon();
      if (warming !== null) timers.clear(warming);
      warming = null;
      playing.clear();
      tried = null;
    },
  };
}
