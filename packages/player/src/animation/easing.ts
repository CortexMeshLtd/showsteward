/**
 * Keyframe easings (mock-up S-A06: Linear, Ease out, Ease in and out, Bounce, Elastic, Hold).
 *
 * Each easing exists twice, and the two agree: as a function of progress (used by the pure
 * sampler, the tests and the particle canvas) and as a Web Animations easing string (used by the
 * browser for layers). Bounce and elastic have no CSS keyword, so both forms use the same
 * piecewise-linear curve through SAMPLES points: CSS `linear(...)` in the browser, and linear
 * interpolation between the same points here. That way a frame computed here is the frame the
 * browser draws.
 */
import type { Easing } from "@showsteward/protocol";

/** Points used for bounce and elastic. 48 keeps the curve smooth at 1080p. */
export const EASING_SAMPLES = 48;

/** CSS cubic-bezier(x1, y1, x2, y2) as a function, solved the way browsers do (Newton, then bisection). */
export function cubicBezier(x1: number, y1: number, x2: number, y2: number): (p: number) => number {
  const cx = 3 * x1;
  const bx = 3 * (x2 - x1) - cx;
  const ax = 1 - cx - bx;
  const cy = 3 * y1;
  const by = 3 * (y2 - y1) - cy;
  const ay = 1 - cy - by;
  const sampleX = (t: number) => ((ax * t + bx) * t + cx) * t;
  const sampleY = (t: number) => ((ay * t + by) * t + cy) * t;
  const slopeX = (t: number) => (3 * ax * t + 2 * bx) * t + cx;
  const solve = (x: number): number => {
    let t = x;
    for (let i = 0; i < 8; i++) {
      const error = sampleX(t) - x;
      if (Math.abs(error) < 1e-7) return t;
      const slope = slopeX(t);
      if (Math.abs(slope) < 1e-6) break;
      t -= error / slope;
    }
    let lo = 0;
    let hi = 1;
    t = x;
    while (lo < hi) {
      const value = sampleX(t);
      if (Math.abs(value - x) < 1e-7) return t;
      if (x > value) lo = t;
      else hi = t;
      t = (lo + hi) / 2;
      if (hi - lo < 1e-9) break;
    }
    return t;
  };
  return (p) => (p <= 0 ? 0 : p >= 1 ? 1 : sampleY(solve(p)));
}

const easeOut = cubicBezier(0, 0, 0.58, 1);
const easeInOut = cubicBezier(0.42, 0, 0.58, 1);

/** Robert Penner's bounce-out. */
function bounceCurve(p: number): number {
  const n = 7.5625;
  const d = 2.75;
  if (p < 1 / d) return n * p * p;
  if (p < 2 / d) return n * (p -= 1.5 / d) * p + 0.75;
  if (p < 2.5 / d) return n * (p -= 2.25 / d) * p + 0.9375;
  return n * (p -= 2.625 / d) * p + 0.984375;
}

/** Elastic-out: overshoots and settles. */
function elasticCurve(p: number): number {
  if (p <= 0) return 0;
  if (p >= 1) return 1;
  return Math.pow(2, -10 * p) * Math.sin((p * 10 - 0.75) * ((2 * Math.PI) / 3)) + 1;
}

const round = (v: number) => Math.round(v * 10_000) / 10_000;
const sampled = (curve: (p: number) => number) => Array.from({ length: EASING_SAMPLES + 1 }, (_, i) => round(curve(i / EASING_SAMPLES)));
const BOUNCE_POINTS = sampled(bounceCurve);
const ELASTIC_POINTS = sampled(elasticCurve);

function piecewise(points: readonly number[]): (p: number) => number {
  const last = points.length - 1;
  return (p) => {
    if (p <= 0) return points[0] ?? 0;
    if (p >= 1) return points[last] ?? 1;
    const x = p * last;
    const i = Math.floor(x);
    const a = points[i] ?? 0;
    const b = points[i + 1] ?? a;
    return a + (b - a) * (x - i);
  };
}

const FUNCTIONS: Readonly<Record<Easing, (p: number) => number>> = {
  linear: (p) => Math.min(1, Math.max(0, p)),
  "ease-out": easeOut,
  "ease-in-out": easeInOut,
  bounce: piecewise(BOUNCE_POINTS),
  elastic: piecewise(ELASTIC_POINTS),
  // Holds the previous value until the keyframe is reached, then jumps.
  hold: (p) => (p >= 1 ? 1 : 0),
};

const CSS: Readonly<Record<Easing, string>> = {
  linear: "linear",
  "ease-out": "cubic-bezier(0, 0, 0.58, 1)",
  "ease-in-out": "cubic-bezier(0.42, 0, 0.58, 1)",
  bounce: `linear(${BOUNCE_POINTS.join(", ")})`,
  elastic: `linear(${ELASTIC_POINTS.join(", ")})`,
  hold: "steps(1, jump-end)",
};

/** Eased progress (0 to 1, elastic overshoots) for progress p through a segment. */
export function ease(easing: Easing, p: number): number {
  return FUNCTIONS[easing](p);
}

/** The same easing as a Web Animations / CSS easing string. */
export function cssEasing(easing: Easing): string {
  return CSS[easing];
}
