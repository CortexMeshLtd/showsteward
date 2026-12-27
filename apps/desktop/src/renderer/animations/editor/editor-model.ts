/**
 * The animation editor's view of a document (mock-ups S-A05 and S-A07): finding layers in the
 * tree, the list the layer panels and the timeline show, the 40-layer limit, and the one rule for
 * changing a property, which the stage, the inspector and the keyboard all use:
 *
 *   A property with keyframes (a track) gets a keyframe at the playhead holding the new value
 *   (S-A05 "A keyframe remembers these values at this moment"); a property without keyframes has
 *   its one value changed, which holds for the whole animation.
 *
 * Pure: documents are never changed in place; every function returns a new document.
 */
import {
  ANIMATION_LIMITS,
  TRACK_NAMES,
  type AnimationDocument,
  type AnimationLayer,
  type Easing,
  type GroupLayer,
  type LeafLayer,
  type PresetUse,
  type VisualLayer,
} from "@showsteward/protocol";
import { presetTracks, sampleLayer, type TrackFrame, type Vec } from "@showsteward/player";
import type { CommandNote } from "./editor-store.js";

export const MAX_LAYERS = ANIMATION_LIMITS.maxLayers;

/** Where a layer is: in a group (one level deep) or at the top, and its index there (0 is in front). */
export interface LayerPlace {
  readonly layer: AnimationLayer;
  readonly parent: GroupLayer | null;
  readonly index: number;
}

export function findPlace(doc: Pick<AnimationDocument, "layers">, id: string): LayerPlace | null {
  for (let i = 0; i < doc.layers.length; i++) {
    const layer = doc.layers[i]!;
    if (layer.id === id) return { layer, parent: null, index: i };
    if (layer.type === "group") {
      const at = layer.children.findIndex((c) => c.id === id);
      if (at >= 0) return { layer: layer.children[at]!, parent: layer, index: at };
    }
  }
  return null;
}

export const findLayer = (doc: Pick<AnimationDocument, "layers">, id: string): AnimationLayer | null => findPlace(doc, id)?.layer ?? null;

/** One line of the layer list and one row of the timeline, front to back; a group's children follow it. */
export interface LayerRow {
  readonly layer: AnimationLayer;
  readonly parent: GroupLayer | null;
}

export function layerRows(doc: Pick<AnimationDocument, "layers">): LayerRow[] {
  return doc.layers.flatMap<LayerRow>((layer) =>
    layer.type === "group" ? [{ layer, parent: null }, ...layer.children.map((child) => ({ layer: child, parent: layer }))] : [{ layer, parent: null }],
  );
}

/** Layers counted as the schema counts them: groups and the layers inside them. */
export const layerCount = (doc: Pick<AnimationDocument, "layers">): number => layerRows(doc).length;

/** Whether `more` layers can be added (S-A07: up to 40 layers per animation). */
export const roomFor = (doc: Pick<AnimationDocument, "layers">, more = 1): boolean => layerCount(doc) + more <= MAX_LAYERS;

export const isVisual = (layer: AnimationLayer): layer is VisualLayer => layer.type !== "sound";

/**
 * When the earliest movement preset (an entrance, exit or other) that differs between two versions
 * of a document starts, ms: one added, taken off or changed, on any layer. Null when they all match.
 */
export function presetChangeStart(before: Pick<AnimationDocument, "layers">, after: Pick<AnimationDocument, "layers">): number | null {
  type Presets = VisualLayer["presets"];
  const presetsOf = (doc: Pick<AnimationDocument, "layers">): Map<string, Presets> =>
    new Map(layerRows(doc).flatMap(({ layer }) => (isVisual(layer) ? [[layer.id, layer.presets] as const] : [])));
  const old = presetsOf(before);
  const now = presetsOf(after);
  const key = (p: Presets[number]): string => JSON.stringify(p);
  let earliest: number | null = null;
  for (const id of new Set([...old.keys(), ...now.keys()])) {
    const a = old.get(id) ?? [];
    const b = now.get(id) ?? [];
    if (a === b) continue;
    const inA = new Set(a.map(key));
    const inB = new Set(b.map(key));
    for (const p of [...a.filter((p) => !inB.has(key(p))), ...b.filter((p) => !inA.has(key(p)))])
      earliest = earliest === null ? p.at : Math.min(earliest, p.at);
  }
  return earliest;
}

/**
 * Whether a layer's position is set by its group rather than by itself: attached to the group's
 * box, or a line of text that flows in a group that fits its words. Such a layer cannot be moved
 * on its own; moving it moves the group (S-A07 "Moving a group moves everything inside it together").
 */
export function placedByGroup(layer: AnimationLayer, parent: GroupLayer | null): boolean {
  if (!parent || layer.type === "group" || layer.type === "sound") return false;
  return layer.attach !== null || (layer.type === "text" && layer.flow);
}

// ---------- changing the tree ----------

/** The document with one layer replaced by `change(layer)`; the same document if there is no such layer. */
export function updateLayer(
  doc: AnimationDocument,
  id: string,
  change: (layer: AnimationLayer, parent: GroupLayer | null) => AnimationLayer,
): AnimationDocument {
  const place = findPlace(doc, id);
  if (!place) return doc;
  const next = change(place.layer, place.parent);
  if (next === place.layer) return doc;
  if (!place.parent) return { ...doc, layers: doc.layers.map((l, i) => (i === place.index ? next : l)) };
  const group = place.parent;
  const children = group.children.map((c, i) => (i === place.index ? (next as LeafLayer) : c));
  return { ...doc, layers: doc.layers.map((l) => (l === group ? { ...group, children } : l)) };
}

/** The document without the given layers (a group's children go with it). Empty groups are removed. */
export function withoutLayers(doc: AnimationDocument, ids: ReadonlySet<string>): AnimationDocument {
  const layers: AnimationLayer[] = [];
  for (const layer of doc.layers) {
    if (ids.has(layer.id)) continue;
    if (layer.type === "group") {
      const children = layer.children.filter((c) => !ids.has(c.id));
      if (children.length === 0 && layer.children.length > 0) continue;
      layers.push(children.length === layer.children.length ? layer : { ...layer, children });
    } else layers.push(layer);
  }
  return { ...doc, layers };
}

/** The document with `layer` put at `index` (0 is in front) at the top, or in the group `parentId`. */
export function insertLayer(doc: AnimationDocument, layer: AnimationLayer, parentId: string | null, index: number): AnimationDocument {
  if (parentId === null) {
    const layers = [...doc.layers];
    layers.splice(Math.max(0, Math.min(index, layers.length)), 0, layer);
    return { ...doc, layers };
  }
  if (layer.type === "group") return doc;
  return {
    ...doc,
    layers: doc.layers.map((l) => {
      if (l.id !== parentId || l.type !== "group") return l;
      const children = [...l.children];
      children.splice(Math.max(0, Math.min(index, children.length)), 0, layer);
      return { ...l, children };
    }),
  };
}

/** A layer id not used in the document, from a word ("text" -> "text", "text-2", ...). */
export function freshLayerId(doc: Pick<AnimationDocument, "layers">, base: string, taken: ReadonlySet<string> = new Set()): string {
  const used = new Set([...layerRows(doc).map((r) => r.layer.id), ...taken]);
  const stem =
    base
      .toLowerCase()
      .replace(/[^a-z0-9_-]+/g, "-")
      .replace(/^[^a-z0-9]+/, "")
      .slice(0, 32) || "layer";
  if (!used.has(stem)) return stem;
  for (let n = 2; ; n++) {
    const id = `${stem}-${n}`;
    if (!used.has(id)) return id;
  }
}

// ---------- properties and keyframes ----------

/** The properties the stage's handles and the inspector change. */
export type Prop = "position" | "scale" | "rotation" | "opacity";
export const PROPS: readonly Prop[] = ["position", "scale", "rotation", "opacity"];
export type PropValue<P extends Prop> = P extends "position" | "scale" ? Vec : number;

type Timeline = Pick<AnimationDocument, "durationMs" | "reduceFlashing">;

/** A property's value at time t: its track's, or its one value. */
export function valueAt<P extends Prop>(layer: VisualLayer, prop: P, t: number, doc: Timeline): PropValue<P> {
  const frame = sampleLayer(layer, t, doc);
  return frame[prop] as PropValue<P>;
}

/** Whether a property can be changed on this layer (a group places some of its layers itself). */
export const propFixed = (prop: Prop, layer: AnimationLayer, parent: GroupLayer | null): boolean => prop === "position" && placedByGroup(layer, parent);

const round = (v: number, places = 2): number => Math.round(v * 10 ** places) / 10 ** places;
const roundValue = <V extends number | Vec>(value: V): V => (typeof value === "number" ? round(value) : ([round(value[0]), round(value[1])] as const)) as V;

type TrackName = (typeof TRACK_NAMES)[number];

const keyframeCount = (doc: Pick<AnimationDocument, "layers">): number =>
  layerRows(doc).reduce((n, { layer }) => n + (isVisual(layer) ? TRACK_NAMES.reduce((m, name) => m + (layer.tracks[name]?.length ?? 0), 0) : 0), 0);

/** How many more keyframes the whole animation can have. */
export const keyframesLeft = (doc: Pick<AnimationDocument, "layers">): number => ANIMATION_LIMITS.maxKeyframes - keyframeCount(doc);

/** A command's note for "no room for another keyframe", when that is why nothing changed on a layer. */
export const keyframesFull =
  (...ids: readonly string[]) =>
  (before: AnimationDocument, after: AnimationDocument | null): CommandNote | null => {
    if (after) return null;
    const fullRow = ids.some((id) => {
      const layer = findLayer(before, id);
      return layer !== null && isVisual(layer) && TRACK_NAMES.some((name) => (layer.tracks[name]?.length ?? 0) >= ANIMATION_LIMITS.maxKeyframesPerTrack);
    });
    if (!fullRow && keyframesLeft(before) >= PROPS.length) return null;
    return {
      title: "No room for another keyframe",
      text: `A row can have up to ${ANIMATION_LIMITS.maxKeyframesPerTrack} keyframes, and an animation up to ${ANIMATION_LIMITS.maxKeyframes}. Remove some you don't need first.`,
    };
  };

/** A value kept within what the format allows, so typing or dragging too far never makes an animation that cannot be saved. */
export function withinLimits<V extends number | Vec>(prop: TrackName, value: V): V {
  const [lo, hi] =
    prop === "position" || prop === "offset"
      ? [-ANIMATION_LIMITS.maxCoordinate, ANIMATION_LIMITS.maxCoordinate]
      : prop === "scale"
        ? [-20, 20]
        : prop === "rotation"
          ? [-36_000, 36_000]
          : prop === "anchor"
            ? [-1, 2]
            : [0, 1];
  const keep = (v: number): number => Math.min(hi, Math.max(lo, v));
  return (typeof value === "number" ? keep(value) : ([keep(value[0]), keep(value[1])] as const)) as V;
}

/** Whether a time is inside a preset's: its keyframes are found by that. */
export const inPreset = (use: Pick<PresetUse, "at" | "durationMs">, t: number): boolean => t >= use.at && t <= use.at + use.durationMs;

/** The keyframe at which a preset leaves the layer as it rests: an entrance's last, an exit's or emphasis's first. */
export function presetRest<V extends number | Vec>(frames: readonly TrackFrame<V>[] | undefined, use: PresetUse): TrackFrame<V> | undefined {
  const made = frames?.filter((f) => inPreset(use, f.t)) ?? [];
  return use.kind === "entrance" ? made.at(-1) : made[0];
}

/** A track with `value` at time t: the keyframe there changed, or a new one put in order. The same track when it is full. */
export function withKeyframe<V extends number | Vec>(frames: readonly TrackFrame<V>[], t: number, value: V, easing?: Easing): TrackFrame<V>[] {
  const at = Math.round(t);
  const same = frames.findIndex((f) => f.t === at);
  if (same >= 0) return frames.map((f, i) => (i === same ? { ...f, value, ...(easing ? { easing } : {}) } : f));
  if (frames.length >= ANIMATION_LIMITS.maxKeyframesPerTrack) return frames as TrackFrame<V>[];
  const after = frames.findIndex((f) => f.t > at);
  // A new keyframe keeps the feel of the move it splits; after the last one it arrives evenly.
  const feel = easing ?? (after >= 0 ? frames[after]!.easing : "linear");
  const next = [...frames];
  next.splice(after < 0 ? frames.length : after, 0, { t: at, value, easing: feel });
  return next;
}

/**
 * A row whose keyframe at `t` is where a preset leaves the layer at rest, with that resting value
 * changed: the preset's other keyframes go along, so it still comes from as far away and as small.
 * When presets made the whole row, all of it goes along: the layer has one resting value. Null when
 * the keyframe at `t` is not such a one.
 */
function withRestChanged(layer: VisualLayer, prop: Prop, frames: readonly TrackFrame<number | Vec>[], t: number, value: number | Vec) {
  const uses = layer.presets.filter((use) => presetTracks(layer, use).includes(prop));
  const use = uses.find((u) => presetRest(frames, u)?.t === t);
  if (!use) return null;
  const old = presetRest(frames, use)!.value;
  const presetsOnly = frames.every((f) => uses.some((u) => inPreset(u, f.t)));
  /** Places and turns move by as much; sizes and opacity keep their proportion. */
  const along = (v: number, from: number, to: number): number =>
    prop === "position" || prop === "rotation" ? v + to - from : from === 0 ? v : (v * to) / from;
  return frames.map((f) => {
    if (f.t === t) return { ...f, value };
    if (!presetsOnly && !inPreset(use, f.t)) return f;
    const moved =
      typeof f.value === "number"
        ? along(f.value, old as number, value as number)
        : ([along(f.value[0], (old as Vec)[0], (value as Vec)[0]), along(f.value[1], (old as Vec)[1], (value as Vec)[1])] as const);
    return { ...f, value: withinLimits(prop, roundValue(moved)) };
  });
}

/**
 * The layer with a property set at time t, by the editor's one rule (see the top of this file). A
 * change to where a preset leaves the layer changes its one value too, so making the preset again
 * (another length, feel or kind) keeps it. The same layer when there is no room for a keyframe
 * (`left`: how many more the animation can have).
 */
export function setPropAt<L extends VisualLayer, P extends Prop>(layer: L, prop: P, value: PropValue<P>, t: number, left = Infinity): L {
  const v = withinLimits(prop, roundValue(value) as number | Vec);
  const frames = layer.tracks[prop] as TrackFrame<number | Vec>[] | undefined;
  if (frames) {
    const rested = withRestChanged(layer, prop, frames, Math.round(t), v);
    if (rested) return { ...withOneValue(layer, prop, v), tracks: { ...layer.tracks, [prop]: rested } };
    const next = left > 0 || frames.some((f) => f.t === Math.round(t)) ? withKeyframe(frames, t, v) : frames;
    return next === frames ? layer : { ...layer, tracks: { ...layer.tracks, [prop]: next } };
  }
  return withOneValue(layer, prop, v);
}

/** The layer holding `value` as its one value for a property (the track is gone). */
export function withOneValue<L extends VisualLayer>(layer: L, track: TrackName, value: number | Vec): L {
  switch (track) {
    case "position": {
      const [x, y] = value as Vec;
      return { ...layer, x, y };
    }
    case "scale":
      return { ...layer, scale: [...(value as Vec)] as [number, number] };
    case "rotation":
      return { ...layer, rotation: value as number };
    case "opacity":
      return { ...layer, opacity: value as number };
    case "anchor":
      return { ...layer, anchor: [...(value as Vec)] as [number, number] };
    default:
      return layer;
  }
}

/**
 * S-A05 "Keyframe at 0.60 s": every property the layer can move gets a keyframe at t holding what
 * it shows there. A property without keyframes gets its first one, from its one value. All of them
 * or none: the same layer when one has no room (`left`: how many more the animation can have).
 */
export function keyframeAllAt<L extends VisualLayer>(layer: L, parent: GroupLayer | null, t: number, doc: Timeline, left = Infinity): L {
  let next = layer;
  let room = left;
  const at = Math.round(t);
  for (const prop of PROPS) {
    if (propFixed(prop, layer, parent)) continue;
    const value = roundValue(valueAt(layer, prop, t, doc));
    const frames = (next.tracks[prop] as TrackFrame<number | Vec>[] | undefined) ?? [];
    if (!frames.some((f) => f.t === at) && room-- <= 0) return layer;
    const added = withKeyframe(frames, t, value);
    if (added === frames) return layer;
    next = { ...next, tracks: { ...next.tracks, [prop]: added } };
  }
  return next;
}

/** The keyframe times of a layer, all tracks together, in order (the timeline's diamonds). */
export function keyTimes(layer: AnimationLayer): number[] {
  if (layer.type === "sound") return [];
  const times = new Set<number>();
  for (const name of TRACK_NAMES) for (const frame of layer.tracks[name] ?? []) times.add(frame.t);
  return [...times].sort((a, b) => a - b);
}

/** The easing of the keyframes at exactly t, if the layer has any there ("Easing into this point"). */
export function easingAt(layer: AnimationLayer, t: number): Easing | null {
  if (layer.type === "sound") return null;
  for (const name of TRACK_NAMES) {
    const frame = layer.tracks[name]?.find((f) => f.t === Math.round(t));
    if (frame) return frame.easing;
  }
  return null;
}

/** The layer with every keyframe at exactly t arriving with `easing`. */
export function withEasingAt<L extends VisualLayer>(layer: L, t: number, easing: Easing): L {
  const at = Math.round(t);
  const tracks = { ...layer.tracks } as Record<string, TrackFrame<number | Vec>[] | undefined>;
  let changed = false;
  for (const name of TRACK_NAMES) {
    const frames = tracks[name];
    if (!frames?.some((f) => f.t === at)) continue;
    tracks[name] = frames.map((f) => (f.t === at ? { ...f, easing } : f));
    changed = true;
  }
  return changed ? { ...layer, tracks } : layer;
}

/** Moves a whole track (or the one value) by [dx, dy], keeping its shape: "Where on screen". */
export function shiftPosition<L extends VisualLayer>(layer: L, dx: number, dy: number): L {
  const frames = layer.tracks.position;
  const moved = { ...layer, x: round(layer.x + dx), y: round(layer.y + dy) };
  if (!frames) return moved;
  return {
    ...moved,
    tracks: { ...layer.tracks, position: frames.map((f) => ({ ...f, value: [round(f.value[0] + dx), round(f.value[1] + dy)] as [number, number] })) },
  };
}

/** The layer's scale (track and one value) times k: "Size". */
export function multiplyScale<L extends VisualLayer>(layer: L, k: number): L {
  const frames = layer.tracks.scale;
  const scaled = { ...layer, scale: [round(layer.scale[0] * k, 4), round(layer.scale[1] * k, 4)] as [number, number] };
  if (!frames) return scaled;
  return {
    ...scaled,
    tracks: { ...layer.tracks, scale: frames.map((f) => ({ ...f, value: [round(f.value[0] * k, 4), round(f.value[1] * k, 4)] as [number, number] })) },
  };
}

/** The layer's box on the stage at rest, ignoring turn: [left, top, width, height] in stage px (top-level layers). */
export function restBox(layer: VisualLayer, t: number, doc: Timeline): { x: number; y: number; w: number; h: number } {
  const frame = sampleLayer(layer, t, doc);
  const w = layer.width * Math.abs(frame.scale[0]);
  const h = layer.height * Math.abs(frame.scale[1]);
  return { x: frame.position[0] - frame.anchor[0] * w, y: frame.position[1] - frame.anchor[1] * h, w, h };
}

/**
 * The middle of a layer placed by itself (not by a group) at time t, stage px, from the document:
 * its anchor's position, plus the way from the anchor to the box's middle (scaled and turned with
 * it), plus its offset. As the player draws it (render.ts), without measuring the page, so a move
 * that snaps to the centre lands on it exactly.
 */
export function layerMiddle(layer: VisualLayer, t: number, doc: Timeline): Vec {
  const f = sampleLayer(layer, t, doc);
  const vx = (0.5 - f.anchor[0]) * layer.width * f.scale[0];
  const vy = (0.5 - f.anchor[1]) * layer.height * f.scale[1];
  const a = (f.rotation * Math.PI) / 180;
  return [f.position[0] + vx * Math.cos(a) - vy * Math.sin(a) + f.offset[0], f.position[1] + vx * Math.sin(a) + vy * Math.cos(a) + f.offset[1]];
}
