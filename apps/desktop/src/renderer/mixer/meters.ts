/**
 * The level bars of the mixer (S-64, D-59). `mixer.levels` comes about 12 times a second, and is followed only while a bar is on screen. The
 * bars are drawn from it in one requestAnimationFrame, straight onto their elements, never through React. Nothing here touches the page, so
 * it is tested alone: mixer-meter.tsx has the elements.
 */
import type { MixerLevels } from "@showsteward/protocol";

/** Levels older than this are no longer true (the mixer stopped, the connection went): the bars fall. */
export const METER_STALE_MS = 600;
/** With less movement, a bar is drawn this often, without gliding. */
export const METER_STILL_MS = 250;
/** How fast a bar rises and falls: the time to cover about two thirds of the way. */
const RISE_MS = 25;
const FALL_MS = 130;
const CLOSE = 0.003;

export interface Meters {
  /** A bar on screen; `draw` is given 0 to 1. Returns how to take it off. */
  add: (id: string, draw: (level01: number) => void) => () => void;
  /** The window shows (true) or is hidden. */
  shown: (on: boolean) => void;
  talking: () => boolean;
  onTalking: (listener: () => void) => () => void;
}

export interface MeterDeps {
  follow: (take: (levels: MixerLevels) => void) => () => void;
  now: () => number;
  frame: (draw: () => void) => () => void;
  later: (run: () => void, ms: number) => () => void;
  /** Less movement was asked for. */
  still: () => boolean;
}

interface Bar {
  id: string;
  draw: (level01: number) => void;
  shown: number;
}

export function createMeters(deps: MeterDeps): Meters {
  const bars = new Set<Bar>();
  const listeners = new Set<() => void>();
  let levels: Readonly<Record<string, number>> = {};
  let talks = false;
  let visible = true;
  let unfollow: (() => void) | null = null;
  let endFrame: (() => void) | null = null;
  let endStale: (() => void) | null = null;
  let drawnAt = 0;

  const setTalks = (on: boolean): void => {
    if (on === talks) return;
    talks = on;
    for (const listener of [...listeners]) listener();
  };

  const tick = (): void => {
    endFrame = null;
    const now = deps.now();
    const still = deps.still();
    if (still && now - drawnAt < METER_STILL_MS) {
      next();
      return;
    }
    // After a rest, the first step is one frame's.
    const passed = Math.min(50, Math.max(8, now - drawnAt));
    drawnAt = now;
    let moving = false;
    for (const bar of bars) {
      const target = levels[bar.id] ?? 0;
      const gap = target - bar.shown;
      if (gap === 0) continue;
      const shown = still || Math.abs(gap) < CLOSE ? target : bar.shown + gap * (1 - Math.exp(-passed / (gap > 0 ? RISE_MS : FALL_MS)));
      if (shown !== target) moving = true;
      bar.shown = shown;
      bar.draw(shown);
    }
    if (moving) next();
  };
  const next = (): void => {
    if (!endFrame) endFrame = deps.frame(tick);
  };

  const silent = (): void => {
    levels = {};
    setTalks(false);
    next();
  };
  const take = (heard: MixerLevels): void => {
    levels = heard.levels;
    setTalks(heard.talking);
    endStale?.();
    endStale = deps.later(silent, METER_STALE_MS);
    next();
  };

  const look = (): void => {
    const wanted = visible && bars.size > 0;
    if (wanted && !unfollow) unfollow = deps.follow(take);
    else if (!wanted && unfollow) {
      unfollow();
      unfollow = null;
      endStale?.();
      endStale = null;
      endFrame?.();
      endFrame = null;
      levels = {};
      setTalks(false);
      for (const bar of bars) {
        bar.shown = 0;
        bar.draw(0);
      }
    }
  };

  return {
    add(id, draw) {
      const bar: Bar = { id, draw, shown: 0 };
      draw(0);
      bars.add(bar);
      look();
      if ((levels[id] ?? 0) > 0) next();
      return () => {
        bars.delete(bar);
        look();
      };
    },
    shown(on) {
      visible = on;
      look();
    },
    talking: () => talks,
    onTalking(listener) {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },
  };
}
