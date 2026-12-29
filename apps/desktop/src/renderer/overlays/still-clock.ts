/**
 * The clock of a picture of the overlay (preview-player.ts mountStill, decision 93). It stands still, so nothing in the
 * picture runs out, fades or goes on to its next line. While it runs, for the alerts "Play" shows, what is asked for comes
 * in its time; what was asked for before that never does.
 */
import type { PlayerDeps } from "@showsteward/player";

type Timers = PlayerDeps["timers"];

export interface StillClock extends Timers {
  steady(): number;
  /** The time of day it stands at: that of the samples on show. */
  readonly setNow: (at: number) => void;
  readonly run: (on: boolean) => void;
}

export function stillClock(real: Timers): StillClock {
  const never = {};
  let now = 0;
  /** How long it has run, but for the run that is going on. */
  let gone = 0;
  let since: number | null = null;
  const steady = (): number => real.steady?.() ?? real.now();
  return {
    now: () => now,
    steady: () => gone + (since === null ? 0 : steady() - since),
    set: (run, ms) => (since === null ? never : real.set(run, ms)),
    clear: (handle) => {
      if (handle !== never) real.clear(handle);
    },
    setNow: (at) => void (now = at),
    run: (on) => {
      if (on === (since !== null)) return;
      if (since !== null) gone += steady() - since;
      since = on ? steady() : null;
    },
  };
}
