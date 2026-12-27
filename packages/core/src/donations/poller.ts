/**
 * Asks a service again and again: `run` does one round and says how long to wait for the next.
 *
 * - One round at a time. `now()` during a round has another follow it at once.
 * - A wait is checked at least every 30 seconds against the clock, so after the computer has slept
 *   the next round comes at once, however long the wait was.
 * - Setting the computer's clock back does not make a wait longer.
 */
import { steadyNow, type Clock, type Schedule } from "../ports/index.js";

const LOOK_EVERY_MS = 30_000;
/** This much more time gone than was waited for: the computer slept. */
const SLEPT_MS = 60_000;
const AFTER_A_FAULT_MS = 60_000;

export interface Poller {
  start(): void;
  /** Nothing runs after this; a round already under way ends by itself. */
  stop(): void;
  /** The next round now, instead of when it is due. */
  now(): void;
}

export interface PollerDeps {
  clock: Clock;
  schedule: Schedule;
  run: () => Promise<number>;
  /** The computer slept: a round follows. */
  onWake?: () => void;
  onFault: (err: unknown) => void;
}

export function createPoller(deps: PollerDeps): Poller {
  const steady = steadyNow(deps.clock);
  const wall = (): number => deps.clock.now().getTime();
  let life = 0;
  let alive = false;
  let running = false;
  let again = false;
  let dueAt = 0;
  let cancel: (() => void) | null = null;

  function arm(): void {
    cancel?.();
    const wait = Math.min(Math.max(dueAt - steady(), 0), LOOK_EVERY_MS);
    const expected = wall() + wait;
    cancel = deps.schedule(() => {
      cancel = null;
      if (wall() - expected > SLEPT_MS) {
        deps.onWake?.();
        dueAt = steady();
      }
      if (steady() < dueAt) arm();
      else go();
    }, wait);
  }

  function go(): void {
    if (running) {
      again = true;
      return;
    }
    running = true;
    const mine = life;
    const after = (ms: number): void => {
      running = false;
      const next = again ? 0 : ms;
      again = false;
      if (!alive) return;
      // Stopped and started again during the round: the new life has its own round to do.
      dueAt = steady() + (mine === life ? next : 0);
      arm();
    };
    deps.run().then(after, (err: unknown) => {
      deps.onFault(err);
      after(AFTER_A_FAULT_MS);
    });
  }

  return {
    start() {
      if (alive) return;
      alive = true;
      life++;
      if (!running) {
        dueAt = steady();
        arm();
      }
    },
    stop() {
      alive = false;
      again = false;
      cancel?.();
      cancel = null;
    },
    now() {
      if (!alive) return;
      if (running) {
        again = true;
        return;
      }
      dueAt = steady();
      arm();
    },
  };
}

/** Waits after failures in a row: 15 seconds, then twice as long each time up to 5 minutes. */
export const backoffMs = (failures: number): number => Math.min(15_000 * 2 ** Math.max(failures - 1, 0), 5 * 60_000);
