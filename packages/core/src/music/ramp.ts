/** A level that moves a little at a time, so the music fades instead of jumping. */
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

export function createRamp(schedule: Schedule): Ramp {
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
      const steps = Math.max(1, Math.round((seconds * 1000) / RAMP_STEP_MS));
      const step = (n: number): void => {
        stop = null;
        if (n < steps) {
          stop = schedule(() => step(n + 1), RAMP_STEP_MS);
          apply(from + ((to - from) * n) / steps);
          return;
        }
        apply(to);
        done?.();
      };
      if (seconds <= 0) step(steps);
      else stop = schedule(() => step(1), RAMP_STEP_MS);
    },
  };
}
