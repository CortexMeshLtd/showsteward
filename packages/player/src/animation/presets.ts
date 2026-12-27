/**
 * Movement presets (architecture: "Presets (entrance, emphasis, exit) are stored as data that
 * expands to keyframes, so they stay editable"; mock-ups S-A05 and S-A08; roadmap 8.3).
 *
 * Each preset is a recipe of keyframes relative to the layer's resting state: where it is, its
 * size, turn and opacity when no preset is acting on it. Applying a preset writes ordinary
 * keyframes into the layer's tracks (replacing any keyframes inside the preset's time span) and
 * records the use on the layer, so the editor can show "Entrance: Pop · 0.4 s" and the keyframes
 * can still be changed one by one.
 *
 * Feel (S-A08): springy overshoots and settles, smooth eases out, sharp moves at an even speed.
 *
 * On a layer its group places, the movement (Slide, Bounce) goes in the offset track instead of
 * the position, so the layer moves from wherever the group puts it (movementTrack).
 *
 * S-A08 offers all six presets under Entrance, Emphasis and Exit. An entrance ends at rest, an
 * exit starts at rest and ends unseen, an emphasis starts and ends at rest. Glow uses the glow
 * track: the layer's glowStyle comes up and goes down again.
 */
import { presetUseSchema, type Easing, type PresetUse, type PresetUseInput, type TrackName, type VisualLayer } from "@showsteward/protocol";
import { sampleTrack, type TrackFrame, type Vec } from "./sample.js";

type Frames = {
  position?: TrackFrame<Vec>[];
  scale?: TrackFrame<Vec>[];
  rotation?: TrackFrame<number>[];
  opacity?: TrackFrame<number>[];
  glow?: TrackFrame<number>[];
};

/** The layer at rest, where a preset starts from or settles to. */
export interface RestState {
  readonly position: Vec;
  readonly scale: Vec;
  readonly rotation: number;
  readonly opacity: number;
  /** Glow strength (0 when it has no glow track). */
  readonly glow?: number;
}

const DIRECTIONS: Readonly<Record<PresetUse["from"], Vec>> = { left: [-1, 0], right: [1, 0], top: [0, -1], centre: [0, 0] };

const key = <V>(t: number, value: V, easing: Easing = "linear"): TrackFrame<V> => ({ t: Math.round(t), value, easing });
const times = (v: Vec, k: number): Vec => [v[0] * k, v[1] * k];
const plus = (v: Vec, d: Vec, k: number): Vec => [v[0] + d[0] * k, v[1] + d[1] * k];

/** The keyframes a preset makes, for a layer resting at `rest`. */
export function expandPreset(rest: RestState, raw: PresetUseInput): Frames {
  const use = presetUseSchema.parse(raw);
  const { at, durationMs: d, feel, distance } = use;
  const end = at + d;
  const tAt = (k: number) => at + d * k;
  const settle: Easing = feel === "sharp" ? "linear" : "ease-out";
  const along = DIRECTIONS[use.from];
  const s = rest.scale;
  const o = rest.opacity;
  const p = rest.position;
  const g = rest.glow ?? 0;
  const r = rest.rotation;
  const ease: Easing = feel === "sharp" ? "linear" : "ease-in-out";
  /** Shake: swings around the rest turn between the fractions a and b of the span. */
  const shake = (a: number, b: number) => {
    const k = feel === "springy" ? 1.5 : feel === "sharp" ? 0.7 : 1;
    const swings = [6, -6, 4, -4, 2];
    return [key(tAt(a), r), ...swings.map((deg, i) => key(tAt(a + ((b - a) * (i + 1)) / 6), r + deg * k, "ease-in-out")), key(tAt(b), r, "ease-in-out")];
  };
  /** Glow: up to full strength at the peak, back to rest by the end. */
  const peak = feel === "springy" ? 0.3 : feel === "sharp" ? 0.5 : 0.4;

  if (use.kind === "entrance") {
    switch (use.preset) {
      case "pop": {
        const scale =
          feel === "springy"
            ? [key(at, times(s, 0)), key(tAt(0.5), times(s, 1.15), "ease-out"), key(end, s, "ease-in-out")]
            : [key(at, times(s, feel === "smooth" ? 0.6 : 0.8)), key(end, s, settle)];
        return { scale, opacity: [key(at, 0), key(tAt(feel === "sharp" ? 0.4 : 0.6), o)] };
      }
      case "slide": {
        const position =
          feel === "springy"
            ? [key(at, plus(p, along, distance)), key(tAt(0.7), plus(p, along, -distance * 0.08), "ease-out"), key(end, p, "ease-in-out")]
            : [key(at, plus(p, along, distance)), key(end, p, settle)];
        return { position, opacity: [key(at, 0), key(tAt(0.4), o)] };
      }
      case "fade":
        return { opacity: [key(at, 0), key(end, o, feel === "smooth" ? "ease-in-out" : settle)] };
      case "bounce": {
        const from = use.from === "centre" ? DIRECTIONS.top : along;
        return { position: [key(at, plus(p, from, distance)), key(end, p, "bounce")], opacity: [key(at, 0), key(tAt(0.25), o)] };
      }
      case "shake":
        return { rotation: shake(0, 1), opacity: [key(at, 0), key(tAt(0.2), o, settle)] };
      case "glow":
        return { glow: [key(at, 0), key(tAt(0.5), 1, "ease-out"), key(end, g, ease)], opacity: [key(at, 0), key(tAt(0.5), o, settle)] };
    }
  }

  if (use.kind === "emphasis") {
    switch (use.preset) {
      case "pop":
        return { scale: [key(at, s), key(tAt(0.4), times(s, 1.12), "ease-out"), key(end, s, feel === "springy" ? "elastic" : "ease-in-out")] };
      case "bounce":
        return { position: [key(at, p), key(tAt(0.35), plus(p, DIRECTIONS.top, distance * 0.25), "ease-out"), key(end, p, "bounce")] };
      case "shake":
        return { rotation: shake(0, 1) };
      case "glow":
        return { glow: [key(at, g), key(tAt(peak), 1, "ease-out"), key(end, g, ease)] };
      case "slide": {
        // A nudge towards "from" and back (sideways from the centre).
        const towards = use.from === "centre" ? DIRECTIONS.right : along;
        return { position: [key(at, p), key(tAt(0.4), plus(p, towards, distance * 0.25), "ease-out"), key(end, p, feel === "springy" ? "elastic" : ease)] };
      }
      case "fade":
        // A dip: down to a third and back.
        return { opacity: [key(at, o), key(tAt(0.5), o * 0.35, ease), key(end, o, ease)] };
    }
  }

  switch (use.preset) {
    case "pop":
      return {
        scale: [key(at, s), key(tAt(0.3), times(s, 1.1), "ease-out"), key(end, times(s, 0), feel === "sharp" ? "linear" : "ease-in-out")],
        opacity: [key(tAt(0.3), o), key(end, 0)],
      };
    case "slide":
      return {
        position: [key(at, p), key(end, plus(p, along, distance), feel === "sharp" ? "linear" : "ease-in-out")],
        opacity: [key(tAt(0.6), o), key(end, 0)],
      };
    case "fade":
      return { opacity: [key(at, o), key(end, 0, feel === "sharp" ? "linear" : "ease-in-out")] };
    case "bounce": {
      // A small dip the other way, then away towards "from" (up from the centre), fading out.
      const away = use.from === "centre" ? DIRECTIONS.top : along;
      return {
        position: [key(at, p), key(tAt(0.3), plus(p, away, -distance * 0.15), "ease-out"), key(end, plus(p, away, distance), ease)],
        opacity: [key(tAt(0.6), o), key(end, 0, ease)],
      };
    }
    case "shake":
      return { rotation: shake(0, 0.7), opacity: [key(tAt(0.7), o), key(end, 0, ease)] };
    case "glow":
      return { glow: [key(at, g), key(tAt(0.5), 1, "ease-out")], opacity: [key(tAt(0.5), o), key(end, 0, ease)] };
  }
}

/**
 * Where a preset's movement (Slide, Bounce) goes on this layer: its position track, or, on a layer
 * its group places (attached to the group's box, or a line of text flowing in a group that fits its
 * words), the offset track, which moves it from where the group puts it.
 */
export function movementTrack(layer: VisualLayer): "position" | "offset" {
  return (layer.type !== "group" && layer.attach !== null) || (layer.type === "text" && layer.flow) ? "offset" : "position";
}

/** The tracks a preset writes on this layer. */
export function presetTracks(layer: VisualLayer, raw: PresetUseInput): TrackName[] {
  const rest: RestState = { position: [0, 0], scale: [1, 1], rotation: 0, opacity: 1 };
  return (Object.keys(expandPreset(rest, raw)) as (keyof Frames)[]).map((name) => (name === "position" ? movementTrack(layer) : name));
}

function restOf(layer: VisualLayer, at: number): RestState {
  const t = layer.tracks;
  const offset = movementTrack(layer) === "offset";
  return {
    position: offset ? (t.offset ? sampleTrack<Vec>(t.offset, at) : [0, 0]) : t.position ? sampleTrack<Vec>(t.position, at) : [layer.x, layer.y],
    scale: t.scale ? sampleTrack<Vec>(t.scale, at) : layer.scale,
    rotation: t.rotation ? sampleTrack(t.rotation, at) : layer.rotation,
    opacity: t.opacity ? sampleTrack(t.opacity, at) : layer.opacity,
    glow: t.glow ? sampleTrack(t.glow, at) : 0,
  };
}

/**
 * The layer with the preset applied: its keyframes written into the tracks, replacing keyframes
 * inside the preset's span, and the use recorded (replacing an earlier preset of the same kind).
 * `rest` gives the resting values that are known (from the preset this one replaces); the others are
 * read from the layer.
 */
export function applyPreset<L extends VisualLayer>(layer: L, raw: PresetUseInput, rest: Partial<RestState> = {}): L {
  const use = presetUseSchema.parse(raw);
  const end = use.at + use.durationMs;
  const outside = <V>(frames: readonly TrackFrame<V>[] | undefined) => (frames ?? []).filter((f) => f.t < use.at || f.t > end);
  // Rest is taken from what the layer does outside the preset's span: where an entrance lands,
  // where an exit or emphasis starts.
  const trimmed = { ...layer, tracks: { ...layer.tracks } };
  const made = expandPreset({ ...restOf(layer, use.kind === "entrance" ? end : use.at), ...rest }, use);
  for (const name of Object.keys(made) as (keyof Frames)[]) {
    // A layer its group places moves by its offset instead of its position.
    const into: TrackName = name === "position" ? movementTrack(layer) : name;
    const kept = outside(layer.tracks[into] as TrackFrame<number | Vec>[] | undefined);
    (trimmed.tracks as Record<TrackName, unknown>)[into] = [...kept, ...(made[name] as TrackFrame<number | Vec>[])].sort((a, b) => a.t - b.t);
  }
  trimmed.presets = [...layer.presets.filter((p) => p.kind !== use.kind), use];
  return trimmed;
}
