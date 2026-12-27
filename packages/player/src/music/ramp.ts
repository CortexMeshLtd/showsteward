/**
 * Straight-line volume ramps on an AudioParam. The browser runs them, so they keep their timing while
 * the page's own timers are slow (a browser source OBS is not showing). A new ramp starts from where
 * the last one has got to, so nothing ever jumps: that jump is a click.
 */

/** The parts of an AudioParam a ramp uses. */
export interface RampParam {
  cancelScheduledValues(startTime: number): unknown;
  setValueAtTime(value: number, startTime: number): unknown;
  linearRampToValueAtTime(value: number, endTime: number): unknown;
}

export interface Ramp {
  /** Goes to `value` in a straight line over `seconds`, from `at` (default: now). */
  to(value: number, seconds: number, at?: number): void;
  /** Where it is (or will be) at `at`, default now. */
  value(at?: number): number;
  /** Where it is going. */
  target(): number;
}

/** `now`: the audio clock, in seconds. */
export function createRamp(param: RampParam, now: () => number, initial: number): Ramp {
  let line = { from: initial, to: initial, start: 0, end: 0 };
  param.setValueAtTime(initial, 0);
  const value = (at = now()): number => {
    if (at >= line.end) return line.to;
    if (at <= line.start) return line.from;
    return line.from + ((line.to - line.from) * (at - line.start)) / (line.end - line.start);
  };
  return {
    to(next, seconds, at) {
      const start = Math.max(at ?? 0, now());
      const from = value(start);
      const end = start + Math.max(0, seconds);
      param.cancelScheduledValues(now());
      // The old line is cut off now and its value held until the new one starts.
      param.setValueAtTime(value(), now());
      if (start > now()) param.linearRampToValueAtTime(from, start);
      else param.setValueAtTime(from, start);
      if (end > start) param.linearRampToValueAtTime(next, end);
      else param.setValueAtTime(next, start);
      line = { from, to: next, start, end };
    },
    value,
    target: () => line.to,
  };
}
