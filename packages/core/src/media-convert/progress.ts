/**
 * How far a conversion is, from FFmpeg's `-progress pipe:1` lines ("out_time_us=1234567",
 * "progress=continue"), and about how long is left (S-A04 "Converting · 62%", "About 40 seconds
 * left"). Pure apart from the clock it is given.
 */
import type { ConversionProgress } from "../assets/index.js";

export interface ProgressTracker {
  /** Feeds one line of FFmpeg's progress output. Returns a new reading when a block of lines ends, else null. */
  line(text: string): ConversionProgress | null;
}

/** Readings before this fraction are too early to say how long is left. */
const MIN_FRACTION_FOR_ESTIMATE = 0.03;

export function createProgressTracker(durationMs: number | null, now: () => number): ProgressTracker {
  const started = now();
  let outMs: number | null = null;
  return {
    line(text) {
      const eq = text.indexOf("=");
      if (eq < 0) return null;
      const key = text.slice(0, eq).trim();
      const value = text.slice(eq + 1).trim();
      if (key === "out_time_us" || key === "out_time_ms") {
        // Both are microseconds (out_time_ms has always been misnamed).
        const us = Number(value);
        if (Number.isFinite(us) && us >= 0) outMs = us / 1000;
        return null;
      }
      if (key !== "progress") return null;
      if (value === "end") return { fraction: 1, secondsLeft: 0 };
      if (durationMs === null || durationMs <= 0 || outMs === null) return { fraction: null, secondsLeft: null };
      const fraction = Math.min(0.99, Math.max(0, outMs / durationMs));
      const elapsed = (now() - started) / 1000;
      const secondsLeft = fraction >= MIN_FRACTION_FOR_ESTIMATE ? Math.max(0, Math.round((elapsed * (1 - fraction)) / fraction)) : null;
      return { fraction, secondsLeft };
    },
  };
}
