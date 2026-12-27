/**
 * Shared pieces for the built-in animations: sizes at 1080p, keyframes, presets applied as the
 * editor would store them, and the document wrapper that takes the id, name, group, set, length and
 * footprint from the protocol's catalogue (BUILT_IN_ANIMATIONS), so documents and catalogue agree.
 *
 * Every built-in is made only from shapes, text, ShowSteward's own particle presets and its built-in
 * fonts (Bungee, Nunito): no third-party image, video or sound file ships with it. The sound each
 * one brings is the catalogue's (BUILT_IN_ANIMATIONS `sound`), played with it by the Core.
 */
import {
  ANIMATION_FORMAT,
  ANIMATION_VERSION,
  animationDocumentSchema,
  builtInAnimation,
  EXIT_MARKER,
  leafLayerSchema,
  type AnimationDocument,
  type AnimationLayerInput,
  type BuiltInAnimation,
  type Colour,
  type Easing,
  type FontFaceRef,
  type LeafLayer,
  type ParticlePreset,
  type PresetUseInput,
  type ThemeColourRole,
} from "@showsteward/protocol";
import { applyPreset } from "../animation/presets.js";

/** 1cqw at 1920 x 1080, the unit the overlay mock-ups are drawn in. */
export const CQW = 19.2;
export const STAGE = { width: 1920, height: 1080 } as const;
export const r2 = (v: number): number => Math.round(v * 100) / 100;

/**
 * Built-in fonts (S-A03, S-A10): the same on every computer and in OBS. Built-in animations use
 * only these, never a font from the computer, so they look the same on Windows and Mac; and they
 * ask a font only for weights its files have (Bungee has one, 400). catalogue.unit.test.ts checks both.
 */
export const BUNGEE: FontFaceRef = { kind: "built-in", id: "bungee" };
export const NUNITO: FontFaceRef = { kind: "built-in", id: "nunito" };

/** Theme colours (S-A05 "Match my theme"): they follow the overlay's theme. */
export const THEME: { readonly accent: Colour; readonly accent2: Colour; readonly text: Colour; readonly card: Colour } = {
  accent: { theme: "accent" },
  accent2: { theme: "accent-2" },
  text: { theme: "text" },
  card: { theme: "card" },
};
/** A theme colour at an opacity. */
export const themeAt = (role: ThemeColourRole, alpha: number): Colour => ({ theme: role, alpha });

/** A layer that can sit inside a group (anything but a group). */
export type LeafInput = Exclude<AnimationLayerInput, { type: "group" }>;

export interface Keyframe<V> {
  t: number;
  value: V;
  easing: Easing;
}
/** A keyframe; a pair stays a pair ([x, y] for position, scale and anchor). */
export function kf(t: number, value: number, easing?: Easing): Keyframe<number>;
export function kf(t: number, value: readonly [number, number], easing?: Easing): Keyframe<[number, number]>;
export function kf(t: number, value: number | readonly [number, number], easing: Easing = "linear"): Keyframe<number | [number, number]> {
  return { t: Math.round(t), value: typeof value === "number" ? value : [value[0], value[1]], easing };
}

/** A leaf layer with presets applied, as the editor would store it. */
export function withPresets(input: AnimationLayerInput, presets: readonly PresetUseInput[]): LeafLayer {
  let layer = leafLayerSchema.parse(input);
  for (const use of presets) {
    if (layer.type === "sound") break;
    layer = applyPreset(layer, use);
  }
  return layer;
}

/** The catalogue entry for a built-in document (BUILT_IN_ANIMATIONS). */
export function entryFor(id: string): BuiltInAnimation {
  const entry = builtInAnimation(id);
  if (!entry) throw new Error(`The animation catalogue has no entry "${id}".`);
  return entry;
}

export interface DocumentParts {
  readonly layers: readonly AnimationLayerInput[];
  readonly samples: Record<string, string>;
  readonly markers?: readonly { name: string; t: number }[];
  /** When the way out starts, for animations that can stay for a set time (an "exit" marker). */
  readonly exitAt?: number;
}

/** A whole document for a catalogue entry, checked against the schema. */
export function builtInDocument(entry: BuiltInAnimation, parts: DocumentParts): AnimationDocument {
  const markers = [...(parts.markers ?? [])];
  if (entry.lengthAdjustable) {
    if (parts.exitAt === undefined) throw new Error(`"${entry.id}" can stay for a set time, so it needs an exit time.`);
    // Where it starts to go, so a play can be made shorter or longer (S-10 "Set a time").
    markers.push({ name: EXIT_MARKER, t: Math.round(parts.exitAt) });
  }
  return animationDocumentSchema.parse({
    format: ANIMATION_FORMAT,
    version: ANIMATION_VERSION,
    id: entry.id,
    name: entry.name,
    group: entry.group,
    ...(entry.set ? { set: entry.set } : {}),
    footprint: entry.footprint,
    stage: { ...STAGE },
    durationMs: entry.durationMs,
    reduceFlashing: true,
    ...(entry.untilHidden ? { untilHidden: true } : {}),
    markers,
    samples: parts.samples,
    credit: { madeBy: "ShowSteward", licence: "no-credit", note: "Made for ShowSteward from shapes, text and particles. No third-party files." },
    layers: parts.layers,
  });
}

export interface ParticleSpec {
  readonly preset: ParticlePreset;
  readonly colours: readonly Colour[];
  readonly count: number;
  readonly start: number;
  readonly end: number;
  /** The stage, or a box around a point. */
  readonly box: { x: number; y: number; width: number; height: number };
  readonly seed: number;
  readonly from?: "top" | "bottom" | "centre" | "corners";
  readonly size?: "small" | "medium" | "large";
  readonly speed?: "slow" | "medium" | "fast";
  readonly spread?: "narrow" | "medium" | "wide";
  readonly id?: string;
  readonly name?: string;
  /** Fade the whole layer out over this long before `end`, for presets whose pieces are still falling. */
  readonly fadeOutMs?: number;
}

export const FULL_STAGE = { x: 960, y: 540, width: 1920, height: 1080 } as const;

const PRESET_NAMES: Readonly<Record<ParticlePreset, string>> = {
  confetti: "Confetti",
  sparks: "Sparkles",
  hearts: "Hearts",
  snow: "Snow",
  fireworks: "Fireworks",
  streamers: "Streamers",
  finale: "Finale",
};

/** A particle layer: its canvas exists only from `start` to `end`. */
export function particles(p: ParticleSpec): AnimationLayerInput {
  return {
    type: "particles",
    id: p.id ?? "sparkles",
    name: p.name ?? PRESET_NAMES[p.preset],
    start: p.start,
    end: p.end,
    ...p.box,
    preset: p.preset,
    count: p.count,
    colours: [...p.colours],
    from: p.from ?? "top",
    ...(p.size ? { size: p.size } : {}),
    ...(p.speed ? { speed: p.speed } : {}),
    ...(p.spread ? { spread: p.spread } : {}),
    seed: p.seed,
    ...(p.fadeOutMs ? { tracks: { opacity: [kf(p.start, 1), kf(p.end - p.fadeOutMs, 1), kf(p.end, 0, "ease-in-out")] } } : {}),
  };
}

/** A soft radial light behind everything that swells and fades (S-A05's "light burst"). */
export function lightBurst(opts: {
  id?: string;
  x: number;
  y: number;
  width: number;
  height: number;
  colours: readonly [Colour, Colour, Colour];
  from?: number;
  peak?: number;
  end: number;
  scale?: readonly [number, number];
}): AnimationLayerInput {
  const from = opts.from ?? 200;
  const peak = opts.peak ?? from + 300;
  const [s0, s1] = opts.scale ?? [0.55, 1.15];
  return {
    type: "shape",
    id: opts.id ?? "light-burst",
    name: "Light burst",
    shape: "ellipse",
    start: Math.max(0, from - 200),
    end: opts.end,
    x: opts.x,
    y: opts.y,
    width: opts.width,
    height: opts.height,
    fill: {
      kind: "radial",
      stops: [
        { colour: opts.colours[0], at: 0 },
        { colour: opts.colours[1], at: 0.45 },
        { colour: opts.colours[2], at: 1 },
      ],
    },
    tracks: {
      opacity: [kf(from, 0), kf(peak, 1, "ease-out"), kf(opts.end, 0, "ease-in-out")],
      scale: [kf(from, [s0, s0]), kf(opts.end, [s1, s1], "ease-out")],
    },
  };
}

/** A colour moved `k` (0 to 1) of the way towards another: mix("#ff0000", "#ffffff", 0.5) is pink. */
export function mix(from: string, to: string, k: number): string {
  const channels = (hex: string) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
  const a = channels(from);
  const b = channels(to);
  return `#${a
    .map((v, i) =>
      Math.round(v + ((b[i] ?? v) - v) * k)
        .toString(16)
        .padStart(2, "0"),
    )
    .join("")}${from.slice(7)}`;
}

/** Opacity that fades in over `inMs` from `at`, holds, and fades out over the last `outMs` before `end`. */
export function fadeInOut(at: number, inMs: number, end: number, outMs: number, peak = 1) {
  return [kf(at, 0), kf(at + inMs, peak, "ease-out"), kf(end - outMs, peak), kf(end, 0, "ease-in-out")];
}
