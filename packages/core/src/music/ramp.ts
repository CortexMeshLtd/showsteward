/**
 * A level that moves a little at a time, so the music fades instead of jumping. Where it has got to goes by the clock, never by how many
 * steps there have been: on a busy computer each step comes late, and a fade of 3 seconds took over 4.
 */
import type { Schedule } from "../ports/index.js";

/** How often a moving level is sent out. */
export const RAMP_STEP_MS = 100;

export interface Ramp {
  /** Moves from `from` to `to` over `seconds`, calling `apply` at each step and `done` after the last. Replaces a move under way. */
  run(from: number, to: number, seconds: number, apply: (level: number) => void, done?: () => void): void;
  /** Stops where it is. */
  cancel(): void;
  readonly moving: boolean;
}

/** `steady`: milliseconds that only go forward (steadyNow). */
export function createRamp(schedule: Schedule, steady: () => number): Ramp {
  let stop: (() => void) | null = null;
  const cancel = (): void => {
    stop?.();
    stop = null;
  };
  return {
    cancel,
    get moving() {
      return stop !== null;
    },
    run(from, to, seconds, apply, done) {
      cancel();
      const length = seconds * 1000;
      const began = steady();
      const next = (left: number): void => {
        stop = schedule(step, Math.min(RAMP_STEP_MS, left));
      };
      const step = (): void => {
        stop = null;
        const gone = steady() - began;
        if (gone < length) {
          next(length - gone);
          apply(from + ((to - from) * gone) / length);
          return;
        }
        apply(to);
        done?.();
      };
      if (length <= 0) step();
      else next(length);
    },
  };
}
