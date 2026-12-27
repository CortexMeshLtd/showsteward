/**
 * Closing in time (REL-07). The process is ended STOP_TIMEOUT_MS after it is asked to stop (app/main.ts), and Windows
 * may give it less, so the steps of closing share one deadline: each gets what is left of CLOSING_MS, and no more. One
 * that is still going then is left to finish by itself while the next one starts, so a light bridge that doesn't answer
 * or a wheel that waits for a refund can't use up the time of what comes after it. The last saves are not cut short.
 */
import type { Steps } from "./steps.js";

/** What the steps of closing may take together. The rest of the 5 s is for the last saves. */
export const CLOSING_MS = 3_500;
/** Lights to put back, and OBS, at the same time: neither may use it all. What the lights couldn't do waits for the next start. */
export const PUT_BACK_MS = 2_000;

export interface Closing {
  /** One step, for at most what is left (or `maxMs`, when that is less). Never throws. */
  step: (what: string, fn: () => unknown, maxMs?: number) => Promise<void>;
  /** What is left, ms. */
  left(): number;
}

export function createClosing(steps: Pick<Steps, "stop">, late: (what: string) => void, budgetMs = CLOSING_MS): Closing {
  const until = performance.now() + budgetMs;
  const left = (): number => Math.max(0, until - performance.now());
  return {
    left,
    async step(what, fn, maxMs = Infinity) {
      let timer: ReturnType<typeof setTimeout> | undefined;
      const enough = new Promise<"late">((resolve) => (timer = setTimeout(() => resolve("late"), Math.min(maxMs, left()))));
      if ((await Promise.race([steps.stop(what, fn), enough])) === "late") late(what);
      clearTimeout(timer);
    },
  };
}
