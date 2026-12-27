/**
 * How long something has been silent, counted only while this process was running too. Told every
 * `everyMs`; one that comes late means the PC slept or this process was held up, when an answer could
 * not have been heard, so the count starts again.
 */
export interface Silence {
  /** Another `everyMs` has gone by. Returns the silence so far, in milliseconds. */
  pass(): number;
  heard(): void;
}

export function createSilence(everyMs: number, now: () => number = Date.now): Silence {
  let last = now();
  let silent = 0;
  return {
    pass() {
      const at = now();
      const passed = at - last;
      last = at;
      silent = passed < 0 || passed > 2.5 * everyMs ? 0 : silent + passed;
      return silent;
    },
    heard() {
      silent = 0;
    },
  };
}
