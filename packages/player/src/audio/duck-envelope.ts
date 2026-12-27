/**
 * Ducking maths, pure. Times are wall-clock milliseconds; gains are multipliers (1 = unchanged).
 *
 * One duck's envelope: 1 until `start`; a straight ramp down to `level` over `attackMs`; `level`
 * until `end`; a straight ramp back up to 1 over `releaseMs`, so the bus is fully restored at
 * exactly `end + releaseMs`. A duck that ends during its attack releases from wherever it got to.
 * `end` null holds the duck until it is given an end.
 *
 * Overlapping ducks on one bus combine by taking the lowest gain at each moment (the deepest duck
 * wins; they do not multiply), and when the last one has released the gain is exactly 1 again.
 *
 * `schedule` returns that combined curve as straight-line segments, exact at every corner
 * (including where two ducks' ramps cross), for an AudioParam to follow with linear ramps.
 */

/** Shortest ramp used, so a duck never steps the gain (a step clicks). */
export const MIN_RAMP_MS = 10;

export interface DuckSpan {
  readonly level: number;
  readonly start: number;
  readonly end: number | null;
  readonly attackMs: number;
  readonly releaseMs: number;
}

export interface GainPoint {
  readonly time: number;
  readonly gain: number;
}

const clampGain = (gain: number) => Math.min(1, Math.max(0, gain));

function shape(duck: DuckSpan) {
  const attack = Math.max(MIN_RAMP_MS, duck.attackMs);
  const release = Math.max(MIN_RAMP_MS, duck.releaseMs);
  const level = clampGain(duck.level);
  const end = duck.end === null ? null : Math.max(duck.start, duck.end);
  return { start: duck.start, attack, release, level, end };
}

function attackGain(s: ReturnType<typeof shape>, time: number): number {
  if (time <= s.start) return 1;
  if (time >= s.start + s.attack) return s.level;
  return 1 + ((s.level - 1) * (time - s.start)) / s.attack;
}

/** One duck's gain at a moment. */
export function duckGainAt(duck: DuckSpan, time: number): number {
  const s = shape(duck);
  if (s.end === null || time <= s.end) return attackGain(s, time);
  if (time >= s.end + s.release) return 1;
  const from = attackGain(s, s.end);
  return from + ((1 - from) * (time - s.end)) / s.release;
}

/** The times at which one duck's envelope changes slope. */
function corners(duck: DuckSpan): number[] {
  const s = shape(duck);
  if (s.end === null) return [s.start, s.start + s.attack];
  const out = [s.start];
  if (s.start + s.attack < s.end) out.push(s.start + s.attack);
  out.push(s.end, s.end + s.release);
  return out;
}

/** The combined gain of several ducks at a moment. */
export function gainAt(ducks: readonly DuckSpan[], time: number): number {
  let gain = 1;
  for (const duck of ducks) gain = Math.min(gain, duckGainAt(duck, time));
  return gain;
}

/** When the combined gain is back to 1 for good, or null if a duck has no end yet. */
export function settlesAt(ducks: readonly DuckSpan[]): number | null {
  let latest = -Infinity;
  for (const duck of ducks) {
    const s = shape(duck);
    if (s.end === null) return null;
    latest = Math.max(latest, s.end + s.release);
  }
  return latest;
}

/**
 * The combined curve from `from` onwards: the first point is the gain at `from`; the gain after
 * the last point stays at the last point's value.
 */
export function schedule(ducks: readonly DuckSpan[], from: number): GainPoint[] {
  const times = new Set<number>([from]);
  for (const duck of ducks) for (const t of corners(duck)) if (t > from) times.add(t);
  const sorted = [...times].sort((a, b) => a - b);

  // Between neighbouring corners every envelope is straight, so the lowest of them can only bend
  // where two of them cross.
  const all: number[] = [];
  for (let i = 0; i < sorted.length; i++) {
    const a = sorted[i] as number;
    all.push(a);
    const b = sorted[i + 1];
    if (b === undefined) break;
    const crossings: number[] = [];
    for (let p = 0; p < ducks.length; p++) {
      for (let q = p + 1; q < ducks.length; q++) {
        const dp = ducks[p] as DuckSpan;
        const dq = ducks[q] as DuckSpan;
        const da = duckGainAt(dp, a) - duckGainAt(dq, a);
        const db = duckGainAt(dp, b) - duckGainAt(dq, b);
        if (da * db < 0) crossings.push(a + ((b - a) * da) / (da - db));
      }
    }
    all.push(...crossings.sort((x, y) => x - y));
  }

  const points: GainPoint[] = [];
  for (const time of all) {
    const point = { time, gain: gainAt(ducks, time) };
    const prev = points[points.length - 1];
    if (prev && prev.time === time) continue;
    // Drop a middle point that lies on the line through its neighbours.
    const before = points[points.length - 2];
    if (before && prev && onLine(before, prev, point)) points.pop();
    points.push(point);
  }
  return points;
}

function onLine(a: GainPoint, b: GainPoint, c: GainPoint): boolean {
  const cross = (b.time - a.time) * (c.gain - a.gain) - (b.gain - a.gain) * (c.time - a.time);
  return Math.abs(cross) < 1e-9 * Math.max(1, c.time - a.time);
}
