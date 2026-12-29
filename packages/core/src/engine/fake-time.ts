/**
 * Test helpers for the engine: a fake clock and schedule that move only when told, and a seeded
 * random source. Not part of the public API.
 */
import type { Clock, Schedule } from "../ports/index.js";

export interface FakeTime {
  clock: Clock;
  schedule: Schedule;
  now(): number;
  /** Moves time forward, running each due timer in order and letting its promise work settle. */
  advance(ms: number): Promise<void>;
  /** Lets pending promise work settle without moving time. */
  settle(): Promise<void>;
  /** Timers still waiting. */
  pending(): number;
}

export function createFakeTime(start = Date.UTC(2026, 11, 17, 19)): FakeTime {
  let now = start;
  let order = 0;
  const timers = new Set<{ at: number; order: number; run: () => void }>();
  const settle = async (): Promise<void> => {
    for (let i = 0; i < 20; i++) await new Promise<void>((resolve) => setImmediate(resolve));
  };
  return {
    clock: { now: () => new Date(now) },
    now: () => now,
    schedule(run, ms) {
      const timer = { at: now + ms, order: order++, run };
      timers.add(timer);
      return () => void timers.delete(timer);
    },
    async advance(ms) {
      const end = now + ms;
      await settle();
      for (;;) {
        const due = [...timers].filter((t) => t.at <= end).sort((a, b) => a.at - b.at || a.order - b.order)[0];
        if (!due) break;
        timers.delete(due);
        now = due.at;
        due.run();
        await settle();
      }
      now = end;
      await settle();
    },
    settle,
    pending: () => timers.size,
  };
}

/** A small seeded generator (mulberry32), so random steps repeat exactly in tests. */
export function seededRandom(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
