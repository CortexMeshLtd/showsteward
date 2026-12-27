/**
 * Particle presets: a small first-party canvas renderer (architecture section 5; no third-party
 * library).
 *
 * Fireworks, streamers and finale are ported from V1's alert overlay (public/events.js):
 * the same launch pattern, physics per 60 Hz frame and drawing, at the same 1080p scale. Confetti,
 * sparks, hearts and snow are the four presets of mock-up S-A08.
 *
 * Deterministic: random choices come from a generator seeded by the layer's `seed`, and the
 * simulation advances in fixed 1/60 s steps of its own clock, so time t always gives the same
 * picture (the player seeks by stepping from the start). Nothing here touches the DOM; the player
 * owns the canvas, which exists only while the layer is on show.
 *
 * Settings (S-A08): `count` is the most pieces on screen at once (and scales V1's "power"), never
 * more than MAX_ALIVE; size scales pieces; speed runs the preset's clock faster or slower; spread
 * narrows the area pieces come from; `from` picks where confetti and hearts start (fireworks,
 * streamers and finale launch as V1 did).
 */
import type { ParticleLayer, ParticlePreset } from "@showsteward/protocol";

export const PARTICLE_STEP_MS = 1000 / 60;
/** S-A08: "Particles stop at 400 pieces so OBS stays smooth". */
export const MAX_ALIVE = 400;
/** The count each preset was tuned for; V1's own numbers come out at this count. */
export const DEFAULT_COUNTS: Readonly<Record<ParticlePreset, number>> = {
  fireworks: 300,
  streamers: 120,
  finale: 300,
  confetti: 150,
  sparks: 24,
  hearts: 40,
  snow: 120,
};

const SIZE = { small: 0.7, medium: 1, large: 1.4 } as const;
const SPEED = { slow: 0.75, medium: 1, fast: 1.3 } as const;
const SPREAD = { narrow: 0.45, medium: 0.7, wide: 1 } as const;
/** Sparks twinkle on this cycle (the mock-ups' `.spark` loop: 1.6 s each way). */
const TWINKLE_MS = 1600;

/** The parts of CanvasRenderingContext2D the renderer uses. */
export interface Canvas2D {
  globalAlpha: number;
  fillStyle: string | CanvasGradient | CanvasPattern;
  strokeStyle: string | CanvasGradient | CanvasPattern;
  lineWidth: number;
  lineCap: CanvasLineCap;
  setTransform(a: number, b: number, c: number, d: number, e: number, f: number): void;
  clearRect(x: number, y: number, w: number, h: number): void;
  fillRect(x: number, y: number, w: number, h: number): void;
  beginPath(): void;
  closePath(): void;
  moveTo(x: number, y: number): void;
  lineTo(x: number, y: number): void;
  bezierCurveTo(a: number, b: number, c: number, d: number, e: number, f: number): void;
  arc(x: number, y: number, r: number, start: number, end: number): void;
  fill(): void;
  stroke(): void;
  save(): void;
  restore(): void;
  translate(x: number, y: number): void;
  rotate(angle: number): void;
}

export interface ParticleSystem {
  /** Advance (or rewind) to `localMs` after the layer's start. */
  stepTo(localMs: number): void;
  draw(ctx: Canvas2D, pxScale: number): void;
  /** Pieces on screen now. */
  alive(): number;
}

/** A particle layer's settings, with its colours written out (theme colours resolved by the player). */
type Settings = Pick<ParticleLayer, "preset" | "count" | "size" | "speed" | "spread" | "from" | "seed"> & { readonly colours: readonly string[] };

interface Point {
  x: number;
  y: number;
}

type Piece =
  | { kind: "rocket"; x: number; y: number; vx: number; vy: number; targetY: number; colour: string }
  | { kind: "spark"; x: number; y: number; vx: number; vy: number; life: number; decay: number; colour: string; size: number }
  | { kind: "streamer"; x: number; y: number; vx: number; vy: number; life: number; colour: string; trail: Point[]; width: number }
  | { kind: "confetti"; x: number; y: number; vx: number; vy: number; w: number; h: number; rot: number; spin: number; colour: string; life: number }
  | {
      kind: "faller";
      shape: "rect" | "heart" | "dot";
      rising: boolean;
      x: number;
      y: number;
      vx: number;
      vy: number;
      gravity: number;
      maxSpeed: number;
      w: number;
      h: number;
      rot: number;
      spin: number;
      sway: number;
      phase: number;
      colour: string;
    };

interface Twinkle {
  x: number;
  y: number;
  r: number;
  phase: number;
  colour: string;
}

/** Mulberry32: small, fast, and the same everywhere. */
function generator(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const easeInOut = (p: number) => (p < 0.5 ? 2 * p * p : 1 - Math.pow(-2 * p + 2, 2) / 2);

/**
 * A particle layer's simulation. `box` is the layer's size in stage px; `windowMs` how long the
 * layer is on show (sparks fade in and out at its edges; snow keeps falling for most of it).
 */
export function createParticleSystem(settings: Settings, box: { width: number; height: number }, windowMs: number): ParticleSystem {
  const w = Math.max(1, box.width);
  const h = Math.max(1, box.height);
  const s = h / 1080;
  const sizeK = SIZE[settings.size];
  const speedK = SPEED[settings.speed];
  const spreadK = SPREAD[settings.spread];
  const power = settings.count / DEFAULT_COUNTS[settings.preset];
  const colours = settings.colours.length > 0 ? settings.colours : ["#ffffff"];
  const windowSim = windowMs * speedK;

  let rng = generator(settings.seed);
  let pieces: Piece[] = [];
  let twinkles: Twinkle[] = [];
  let spawns: { at: number; run: () => void }[] = [];
  let steps = 0;

  /** Pieces that may still be added this step without going over MAX_ALIVE. */
  let room = MAX_ALIVE;
  let nextSpawn = 0;
  const pick = () => colours[Math.floor(rng() * colours.length)] ?? "#ffffff";
  const add = (piece: Piece) => {
    if (room <= 0) return;
    room--;
    pieces.push(piece);
  };
  const later = (at: number, run: () => void) => spawns.push({ at, run });
  /** An x across the spread: the middle `span` of the box. */
  const across = (k: number, span = 0.88) => w * (0.5 - (span * spreadK) / 2 + k * span * spreadK);

  // ---- V1: fireworks, streamers, finale ----

  const launchRocket = (x: number, targetY: number, colour: string) =>
    add({ kind: "rocket", x, y: h + 8, vx: (rng() - 0.5) * 6 * s, vy: -(34 + rng() * 16) * s, targetY, colour });

  const explode = (x: number, y: number, colour: string, count: number) => {
    for (let i = 0; i < count; i++) {
      const angle = (Math.PI * 2 * i) / count + rng() * 0.2;
      const speed = (10 + rng() * 16) * s;
      add({
        kind: "spark",
        x,
        y,
        vx: Math.cos(angle) * speed,
        vy: Math.sin(angle) * speed,
        life: 1,
        decay: 0.02 + rng() * 0.012,
        colour,
        size: (4 + rng() * 4) * Math.max(s, 0.9) * sizeK,
      });
    }
  };

  const shootStreamer = (x: number, y: number, vx: number, vy: number, colour: string) =>
    add({ kind: "streamer", x, y, vx, vy, colour, life: 1, trail: [{ x, y }], width: 7 * sizeK });

  const tossConfetti = (x: number, y: number, count: number, up: readonly [number, number] = [0.15, 0.7]) => {
    for (let i = 0; i < count; i++) {
      const angle = -Math.PI * (up[0] + rng() * up[1]);
      const speed = (18 + rng() * 22) * s;
      add({
        kind: "confetti",
        x,
        y,
        vx: Math.cos(angle) * speed * (rng() < 0.5 ? -1 : 1),
        vy: Math.sin(angle) * speed,
        w: (6 + rng() * 7) * sizeK,
        h: (3 + rng() * 4) * sizeK,
        rot: rng() * Math.PI,
        spin: (rng() - 0.5) * 0.3,
        colour: pick(),
        life: 1,
      });
    }
  };

  const armV1 = (show: "fireworks" | "streamers" | "finale") => {
    const shells = Math.max(1, Math.round((show === "fireworks" ? 14 : show === "finale" ? 9 : 3) * power));
    for (let i = 0; i < shells; i++) {
      const x = across((i + 0.5) / shells + (rng() - 0.5) * 0.04);
      const targetY = h * (0.1 + (i % 3) * 0.09 + rng() * 0.05);
      const colour = pick();
      later(20 + (i % 2) * 40 + Math.floor(i / 2) * 70, () => launchRocket(x, targetY, colour));
    }
    if (show === "streamers" || show === "finale") {
      const ribbons = Math.round((show === "streamers" ? 34 : 20) * power);
      for (let i = 0; i < ribbons; i++) {
        const lane = i % 3;
        let x: number;
        let vx: number;
        if (lane === 0) {
          x = w * (0.02 + rng() * 0.16);
          vx = (16 + rng() * 22) * s;
        } else if (lane === 1) {
          x = w * (0.82 + rng() * 0.16);
          vx = -(16 + rng() * 22) * s;
        } else {
          x = across(rng(), 0.76);
          vx = (rng() - 0.5) * 18 * s;
        }
        const vy = -(26 + rng() * 20) * s;
        const y = lane === 2 ? h * (0.86 + rng() * 0.1) : h * (0.62 + rng() * 0.28);
        const colour = pick();
        later((i % 10) * 35, () => shootStreamer(x, y, vx, vy, colour));
      }
    }
    if (show === "finale") {
      later(40, () => tossConfetti(w * 0.5, h * 0.38, Math.round(110 * power)));
      later(180, () => tossConfetti(w * 0.28, h * 0.48, Math.round(70 * power)));
      later(300, () => tossConfetti(w * 0.72, h * 0.48, Math.round(70 * power)));
    }
  };

  // ---- S-A08: confetti, hearts, snow (fallers), sparks (twinkles) ----

  const faller = (shape: "rect" | "heart" | "dot", rising: boolean): Piece => {
    const heart = shape === "heart";
    const dot = shape === "dot";
    const size = (heart ? 18 + rng() * 14 : dot ? 3 + rng() * 4 : 8 + rng() * 8) * sizeK * Math.max(s, 0.5);
    const fall = (heart ? 1.6 + rng() * 1.6 : dot ? 0.8 + rng() * 1.2 : 2 + rng() * 3) * s;
    return {
      kind: "faller",
      shape,
      rising,
      x: across(rng(), 1),
      y: rising ? h + size : -size,
      vx: (rng() - 0.5) * 1.5 * s,
      vy: rising ? -fall : fall,
      gravity: (dot ? 0 : heart ? 0.02 : 0.05) * s * (rising ? -1 : 1),
      maxSpeed: (heart ? 4 : dot ? 2.5 : 6) * s,
      w: size,
      h: dot || heart ? size : size * 0.5,
      rot: rng() * Math.PI,
      spin: shape === "rect" ? (rng() - 0.5) * 0.25 : (rng() - 0.5) * 0.02,
      sway: (dot ? 0.6 : 0.9) * s,
      phase: rng() * Math.PI * 2,
      colour: pick(),
    };
  };

  const rain = (shape: "rect" | "heart" | "dot", rising: boolean, overMs: number) => {
    const n = settings.count;
    for (let i = 0; i < n; i++) {
      const at = rng() * overMs;
      later(at, () => add(faller(shape, rising)));
    }
  };

  const arm = () => {
    switch (settings.preset) {
      case "fireworks":
      case "streamers":
      case "finale":
        return armV1(settings.preset);
      case "confetti": {
        if (settings.from === "top") return rain("rect", false, Math.min(1500, windowSim * 0.5));
        const n = settings.count;
        if (settings.from === "bottom") return later(30, () => tossConfetti(w * 0.5, h + 10, n, [0.3, 0.4]));
        if (settings.from === "centre") return later(30, () => tossConfetti(w * 0.5, h * 0.4, n));
        later(30, () => tossConfetti(w * 0.02, h + 10, Math.ceil(n / 2), [0.3, 0.15]));
        later(90, () => tossConfetti(w * 0.98, h + 10, Math.floor(n / 2), [0.55, 0.15]));
        return;
      }
      case "hearts":
        return rain("heart", settings.from !== "top", Math.max(0, windowSim * 0.6));
      case "snow":
        return rain("dot", false, Math.max(0, windowSim * 0.7));
      case "sparks":
        twinkles = Array.from({ length: Math.min(settings.count, MAX_ALIVE) }, () => ({
          x: across(rng(), 1),
          y: h * (0.04 + rng() * 0.92),
          r: (5 + rng() * 4) * sizeK * Math.max(s, 0.5),
          phase: rng() * TWINKLE_MS * 2,
          colour: pick(),
        }));
        return;
    }
  };

  const reset = () => {
    rng = generator(settings.seed);
    pieces = [];
    twinkles = [];
    spawns = [];
    steps = 0;
    nextSpawn = 0;
    room = MAX_ALIVE;
    arm();
    // Stable sort: spawns due at the same moment keep the order they were planned in.
    spawns.sort((a, b) => a.at - b.at);
  };

  const step = () => {
    const now = steps * PARTICLE_STEP_MS;
    room = MAX_ALIVE - pieces.length;
    while (nextSpawn < spawns.length && (spawns[nextSpawn]?.at ?? Infinity) <= now) spawns[nextSpawn++]?.run();
    // Pieces born while the others move (explosions) join the next generation directly.
    const current = pieces;
    const kept: Piece[] = [];
    pieces = kept;
    room = MAX_ALIVE - current.length;
    for (const p of current) {
      switch (p.kind) {
        case "rocket":
          p.x += p.vx;
          p.y += p.vy;
          p.vy += 0.42 * s;
          if (p.y <= p.targetY || p.vy >= 0) {
            explode(p.x, p.y, p.colour, 46);
            continue;
          }
          break;
        case "spark":
          p.x += p.vx;
          p.y += p.vy;
          p.vy += 0.22 * s;
          p.vx *= 0.985;
          p.life -= p.decay;
          if (p.life <= 0) continue;
          break;
        case "streamer": {
          p.vy += 0.72 * s;
          p.vx *= 0.985;
          p.x += p.vx;
          p.y += p.vy;
          p.trail.push({ x: p.x, y: p.y });
          if (p.trail.length > 26) p.trail.shift();
          const bottom = h * 0.78;
          p.life = p.y < bottom ? 1 : Math.max(0, (h + 24 - p.y) / (h - bottom));
          if (p.y > h + 24) continue;
          break;
        }
        case "confetti":
          p.x += p.vx;
          p.y += p.vy;
          p.vy += 0.55 * s;
          p.vx *= 0.99;
          p.rot += p.spin;
          p.life -= 0.008;
          if (p.life <= 0 || p.y > h + 30) continue;
          break;
        case "faller":
          p.vy = Math.max(-p.maxSpeed, Math.min(p.maxSpeed, p.vy + p.gravity));
          p.phase += 0.05;
          p.x += p.vx + Math.sin(p.phase) * p.sway;
          p.y += p.vy;
          p.rot += p.spin;
          if (p.rising ? p.y < -p.w * 2 : p.y > h + p.w * 2) continue;
          break;
      }
      kept.push(p);
    }
    steps++;
  };

  const stepTo = (localMs: number) => {
    const target = Math.max(0, localMs) * speedK;
    if (target < steps * PARTICLE_STEP_MS - PARTICLE_STEP_MS / 2) reset();
    // One step per 1/60 s already passed; spawns due at or before a step run at its start.
    while ((steps + 1) * PARTICLE_STEP_MS <= target + 1e-6) step();
  };

  const heartPath = (ctx: Canvas2D, size: number) => {
    const k = size / 2;
    ctx.beginPath();
    ctx.moveTo(0, k * 0.9);
    ctx.bezierCurveTo(-k * 1.2, 0, -k * 0.9, -k * 1.05, 0, -k * 0.45);
    ctx.bezierCurveTo(k * 0.9, -k * 1.05, k * 1.2, 0, 0, k * 0.9);
    ctx.closePath();
  };

  const draw = (ctx: Canvas2D, pxScale: number) => {
    ctx.setTransform(pxScale, 0, 0, pxScale, 0, 0);
    ctx.clearRect(0, 0, w, h);
    ctx.globalAlpha = 1;
    if (settings.preset === "sparks") {
      const now = steps * PARTICLE_STEP_MS;
      const fade = Math.min(1, now / 300, Math.max(0, (windowSim - now) / 400));
      for (const t of twinkles) {
        const cycle = ((now + t.phase) % (TWINKLE_MS * 2)) / TWINKLE_MS;
        const p = easeInOut(cycle <= 1 ? cycle : 2 - cycle);
        const alpha = (0.25 + 0.75 * p) * fade;
        const r = t.r * (0.6 + 0.6 * p);
        ctx.fillStyle = t.colour;
        ctx.globalAlpha = alpha * 0.3;
        ctx.beginPath();
        ctx.arc(t.x, t.y, r * 2.6, 0, Math.PI * 2);
        ctx.fill();
        ctx.globalAlpha = alpha;
        ctx.beginPath();
        ctx.arc(t.x, t.y, r, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.globalAlpha = 1;
      return;
    }
    for (const p of pieces) {
      switch (p.kind) {
        case "rocket":
          ctx.globalAlpha = 1;
          ctx.fillStyle = p.colour;
          ctx.fillRect(p.x - 1.5, p.y - 1.5, 3, 8);
          break;
        case "spark":
          ctx.fillStyle = p.colour;
          ctx.globalAlpha = Math.max(p.life, 0) * 0.35;
          ctx.beginPath();
          ctx.arc(p.x, p.y, p.size * 3.4, 0, Math.PI * 2);
          ctx.fill();
          ctx.globalAlpha = Math.max(p.life, 0);
          ctx.beginPath();
          ctx.arc(p.x, p.y, p.size, 0, Math.PI * 2);
          ctx.fill();
          break;
        case "streamer": {
          const [first, ...rest] = p.trail;
          if (!first || rest.length === 0) break;
          ctx.strokeStyle = p.colour;
          ctx.lineWidth = p.width;
          ctx.lineCap = "round";
          ctx.beginPath();
          ctx.moveTo(first.x, first.y);
          for (const point of rest) ctx.lineTo(point.x, point.y);
          ctx.globalAlpha = Math.max(p.life, 0);
          ctx.stroke();
          break;
        }
        case "confetti":
          ctx.save();
          ctx.translate(p.x, p.y);
          ctx.rotate(p.rot);
          ctx.globalAlpha = Math.max(p.life, 0);
          ctx.fillStyle = p.colour;
          ctx.fillRect(-p.w / 2, -p.h / 2, p.w, p.h);
          ctx.restore();
          break;
        case "faller":
          ctx.save();
          ctx.translate(p.x, p.y);
          ctx.rotate(p.rot);
          ctx.globalAlpha = 1;
          ctx.fillStyle = p.colour;
          if (p.shape === "heart") {
            heartPath(ctx, p.w);
            ctx.fill();
          } else if (p.shape === "dot") {
            ctx.globalAlpha = 0.9;
            ctx.beginPath();
            ctx.arc(0, 0, p.w / 2, 0, Math.PI * 2);
            ctx.fill();
          } else ctx.fillRect(-p.w / 2, -p.h / 2, p.w, p.h);
          ctx.restore();
          break;
      }
    }
    ctx.globalAlpha = 1;
  };

  reset();
  return {
    stepTo,
    draw,
    alive: () => (settings.preset === "sparks" ? twinkles.length : pieces.length),
  };
}
