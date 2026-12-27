/**
 * What the detailed timeline (mock-up S-A06) does to a document, as pure functions, and the named
 * commands that run them through the editor's store (one undo step each):
 *
 *   Keyframes   move (a whole selection, by one amount; a keyframe moved onto another in its row
 *               takes its place), remove, copy and paste, the easing "how it arrives here", the
 *               value it holds, and a keyframe for one property at the playhead.
 *   Clips       a layer's bar: move it in time (its keyframes and presets go with it) or trim its
 *               start or end. Trimming the start of a sound or video keeps what plays where it was,
 *               as editors do; a sound whose start lands on a marker is lined up with it.
 *   Markers     add, rename, move, remove. A marker called "exit" is the way out (EXIT_MARKER);
 *               sounds lined up with a marker move with it, and are let go when it is removed.
 *   Snapping    the times a drag clicks onto, and the snapped time with what it snapped to.
 *   Ruler       the label step for a zoom, "Showing 0 to 4.7 s".
 *
 * Times are whole milliseconds (S-A06: "kept in thousandths of a second").
 */
import {
  ANIMATION_LIMITS,
  EXIT_MARKER,
  TRACK_NAMES,
  type AnimationDocument,
  type AnimationLayer,
  type Easing,
  type GroupLayer,
  type VisualLayer,
} from "@showsteward/protocol";
import { ease, presetTracks, sampleLayer, type TrackFrame, type Vec } from "@showsteward/player";
import { patchDocument } from "../editor-commands.js";
import {
  findLayer,
  findPlace,
  inPreset,
  isVisual,
  keyframesFull,
  keyframesLeft,
  layerRows,
  placedByGroup,
  updateLayer,
  withinLimits,
  withKeyframe,
  withOneValue,
} from "../editor-model.js";
import type { CommandNote, EditorCommand } from "../editor-store.js";
import type { SnapSettings } from "./snap-settings.js";

export type TrackName = (typeof TRACK_NAMES)[number];

/** One keyframe: a layer, one of its tracks, and the time. */
export interface KeyRef {
  readonly layer: string;
  readonly track: TrackName;
  readonly t: number;
}

export const keyId = (k: KeyRef): string => `${k.layer}|${k.track}|${k.t}`;

/** S-A06's row names ("Size" is the scale track). */
export const TRACK_WORDS: Readonly<Record<TrackName, string>> = {
  position: "Position",
  scale: "Size",
  opacity: "Opacity",
  rotation: "Rotation",
  anchor: "Anchor point",
  glow: "Glow",
  // Slide and Bounce on a layer its group places: how far it is moved from where the group puts it.
  offset: "Movement",
};

/** The rows an opened layer shows, in S-A06's order; anchor, glow and movement only when they have keyframes. */
export const MAIN_TRACKS: readonly TrackName[] = ["position", "scale", "opacity", "rotation"];

type AnyFrame = TrackFrame<number | Vec>;
const framesOf = (layer: VisualLayer, track: TrackName): readonly AnyFrame[] | undefined => layer.tracks[track];

/** Whether a track cannot have keyframes on this layer (the schema's rule: its group places it). */
export function trackFixed(track: TrackName, layer: AnimationLayer, parent: GroupLayer | null): boolean {
  if (!isVisual(layer)) return true;
  if ((track === "position" || track === "anchor") && placedByGroup(layer, parent)) return true;
  return track === "anchor" && layer.type === "group" && layer.fit !== null;
}

/** The property rows an opened layer shows. */
export function trackRows(layer: VisualLayer): TrackName[] {
  return [...MAIN_TRACKS, ...TRACK_NAMES.filter((t) => !MAIN_TRACKS.includes(t) && framesOf(layer, t) !== undefined)];
}

/** Every keyframe of a layer, track by track. */
export function layerKeys(layer: AnimationLayer): KeyRef[] {
  if (!isVisual(layer)) return [];
  return TRACK_NAMES.flatMap((track) => (framesOf(layer, track) ?? []).map((f) => ({ layer: layer.id, track, t: f.t })));
}

export const allKeys = (doc: Pick<AnimationDocument, "layers">): KeyRef[] => layerRows(doc).flatMap((r) => layerKeys(r.layer));

/** The keyframe a ref names, if it is there. */
export function frameOf(doc: Pick<AnimationDocument, "layers">, ref: KeyRef): AnyFrame | null {
  const layer = findLayer(doc, ref.layer);
  if (!layer || !isVisual(layer)) return null;
  return framesOf(layer, ref.track)?.find((f) => f.t === ref.t) ?? null;
}

/** Whether the keyframe is its track's first (its easing does nothing: nothing comes before it). */
export function isFirstKey(doc: Pick<AnimationDocument, "layers">, ref: KeyRef): boolean {
  const layer = findLayer(doc, ref.layer);
  if (!layer || !isVisual(layer)) return false;
  return framesOf(layer, ref.track)?.[0]?.t === ref.t;
}

const clampMs = (t: number, doc: Pick<AnimationDocument, "durationMs">): number =>
  Math.min(doc.durationMs, Math.max(0, Math.round(Number.isFinite(t) ? t : 0)));

/** Groups refs as layer -> track -> times. */
function byLayer(keys: readonly KeyRef[]): Map<string, Map<TrackName, Set<number>>> {
  const out = new Map<string, Map<TrackName, Set<number>>>();
  for (const k of keys) {
    const tracks = out.get(k.layer) ?? new Map<TrackName, Set<number>>();
    out.set(k.layer, tracks);
    const times = tracks.get(k.track) ?? new Set<number>();
    tracks.set(k.track, times);
    times.add(k.t);
  }
  return out;
}

// ---------- keyframes ----------

/** How far a set of keyframes can move and stay inside the animation. */
export function keyDeltaRange(doc: Pick<AnimationDocument, "durationMs">, keys: readonly KeyRef[]): { min: number; max: number } {
  if (keys.length === 0) return { min: 0, max: 0 };
  const times = keys.map((k) => k.t);
  return { min: -Math.min(...times), max: doc.durationMs - Math.max(...times) };
}

/**
 * The layer's presets after some of its keyframes moved by `d`. A preset is found again by its time,
 * so one whose keyframes all move goes with them. One that loses some of its keyframes to the move,
 * or comes to lie over another preset, is a preset no more: its keyframes stay as ordinary ones.
 */
function presetsAfterMove(layer: VisualLayer, tracks: ReadonlyMap<TrackName, ReadonlySet<number>>, d: number): VisualLayer["presets"] {
  let changed = false;
  const next = layer.presets.flatMap((use) => {
    const made = presetTracks(layer, use).flatMap((track) => (framesOf(layer, track) ?? []).filter((f) => inPreset(use, f.t)).map((f) => ({ track, t: f.t })));
    const moving = made.filter((k) => tracks.get(k.track)?.has(k.t));
    if (moving.length === 0) return [use];
    if (moving.length === made.length) {
      changed = true;
      return [{ ...use, at: use.at + d }];
    }
    // A keyframe nudged inside the preset's own time is still found with it.
    if (moving.every((k) => inPreset(use, k.t + d))) return [use];
    changed = true;
    return [];
  });
  if (!changed) return layer.presets;
  const moved = new Set(next.filter((use) => !layer.presets.includes(use)));
  const over = (a: (typeof next)[number], b: (typeof next)[number]): boolean => a !== b && a.at <= b.at + b.durationMs && b.at <= a.at + a.durationMs;
  return next.filter((use) => !moved.has(use) || !next.some((other) => over(use, other)));
}

/** Moves keyframes by `delta` ms (kept inside the animation). One landing on another in its row replaces it. */
export function moveKeys(doc: AnimationDocument, keys: readonly KeyRef[], delta: number): AnimationDocument {
  const range = keyDeltaRange(doc, keys);
  const d = Math.round(Math.min(range.max, Math.max(range.min, delta)));
  if (d === 0) return doc;
  let next = doc;
  for (const [id, tracks] of byLayer(keys)) {
    next = updateLayer(next, id, (layer) => {
      if (!isVisual(layer)) return layer;
      const out = { ...layer.tracks } as Record<string, AnyFrame[] | undefined>;
      let changed = false;
      for (const [track, times] of tracks) {
        const frames = framesOf(layer, track);
        if (!frames) continue;
        const moved = frames.filter((f) => times.has(f.t)).map((f) => ({ ...f, t: clampMs(f.t + d, doc) }));
        if (moved.length === 0) continue;
        const landing = new Set(moved.map((f) => f.t));
        const kept = frames.filter((f) => !times.has(f.t) && !landing.has(f.t));
        out[track] = [...kept, ...moved].sort((a, b) => a.t - b.t);
        changed = true;
      }
      return changed ? { ...layer, tracks: out, presets: presetsAfterMove(layer, tracks, d) } : layer;
    });
  }
  return next;
}

export const movedKeys = (doc: Pick<AnimationDocument, "durationMs">, keys: readonly KeyRef[], delta: number): KeyRef[] => {
  const range = keyDeltaRange(doc, keys);
  const d = Math.round(Math.min(range.max, Math.max(range.min, delta)));
  return keys.map((k) => ({ ...k, t: k.t + d }));
};

/**
 * Removes keyframes. A row left with none loses its track, and the property keeps the value its
 * last keyframe had, so the layer stays where it was shown at rest.
 */
export function removeKeys(doc: AnimationDocument, keys: readonly KeyRef[]): AnimationDocument {
  let next = doc;
  for (const [id, tracks] of byLayer(keys)) {
    next = updateLayer(next, id, (layer) => {
      if (!isVisual(layer)) return layer;
      let out: VisualLayer = layer;
      for (const [track, times] of tracks) {
        const frames = framesOf(out, track);
        if (!frames) continue;
        const left = frames.filter((f) => !times.has(f.t));
        if (left.length === frames.length) continue;
        const rest = { ...out.tracks } as Record<string, AnyFrame[] | undefined>;
        if (left.length > 0) {
          rest[track] = left;
          out = { ...out, tracks: rest };
        } else {
          delete rest[track];
          out = withOneValue({ ...out, tracks: rest }, track, frames.at(-1)!.value);
        }
      }
      // A preset with none of its keyframes left has gone.
      const left = out.presets.filter((use) => presetTracks(out, use).some((track) => framesOf(out, track)?.some((f) => inPreset(use, f.t))));
      return left.length === out.presets.length ? out : { ...out, presets: left };
    });
  }
  return next;
}

/** Every keyframe named arrives with `easing`. */
export function setKeysEasing(doc: AnimationDocument, keys: readonly KeyRef[], easing: Easing): AnimationDocument {
  let next = doc;
  for (const [id, tracks] of byLayer(keys)) {
    next = updateLayer(next, id, (layer) => {
      if (!isVisual(layer)) return layer;
      const out = { ...layer.tracks } as Record<string, AnyFrame[] | undefined>;
      let changed = false;
      for (const [track, times] of tracks) {
        const frames = framesOf(layer, track);
        if (!frames?.some((f) => times.has(f.t) && f.easing !== easing)) continue;
        out[track] = frames.map((f) => (times.has(f.t) ? { ...f, easing } : f));
        changed = true;
      }
      return changed ? { ...layer, tracks: out } : layer;
    });
  }
  return next;
}

/** The value a keyframe holds. */
export function setKeyValue(doc: AnimationDocument, ref: KeyRef, given: number | Vec): AnimationDocument {
  const value = withinLimits(ref.track, given);
  return updateLayer(doc, ref.layer, (layer) => {
    if (!isVisual(layer)) return layer;
    const frames = framesOf(layer, ref.track);
    const at = frames?.findIndex((f) => f.t === ref.t) ?? -1;
    if (!frames || at < 0) return layer;
    const old = frames[at]!.value;
    if (typeof old === "number" ? old === value : typeof value !== "number" && old[0] === value[0] && old[1] === value[1]) return layer;
    const out = frames.map((f, i) => (i === at ? { ...f, value } : f));
    return { ...layer, tracks: { ...layer.tracks, [ref.track]: out } };
  });
}

/** What a property shows at time t. */
export function trackValueAt(layer: VisualLayer, track: TrackName, t: number, doc: Pick<AnimationDocument, "durationMs" | "reduceFlashing">): number | Vec {
  const frame = sampleLayer(layer, t, doc);
  return frame[track];
}

/** S-A06's "+" on a property row: a keyframe for that one property at t, holding what it shows there. */
export function addTrackKey(doc: AnimationDocument, layerId: string, track: TrackName, t: number): AnimationDocument {
  const place = findPlace(doc, layerId);
  if (!place || !isVisual(place.layer) || trackFixed(track, place.layer, place.parent)) return doc;
  const at = clampMs(t, doc);
  const frames = framesOf(place.layer, track) ?? [];
  if (frames.some((f) => f.t === at)) return doc;
  if (keyframesLeft(doc) <= 0) return doc;
  const raw = trackValueAt(place.layer, track, at, doc);
  const value = typeof raw === "number" ? Math.round(raw * 1000) / 1000 : ([Math.round(raw[0] * 1000) / 1000, Math.round(raw[1] * 1000) / 1000] as Vec);
  const next = withKeyframe(frames, at, value);
  if (next === frames) return doc;
  return updateLayer(doc, layerId, (layer) => (isVisual(layer) ? { ...layer, tracks: { ...layer.tracks, [track]: next } } : layer));
}

/** Copied keyframes: each with its time from the first one copied. */
export interface KeyClip {
  readonly items: readonly { readonly layer: string; readonly track: TrackName; readonly dt: number; readonly value: number | Vec; readonly easing: Easing }[];
}

export function copyKeys(doc: Pick<AnimationDocument, "layers">, keys: readonly KeyRef[]): KeyClip | null {
  const found = keys.map((k) => ({ k, f: frameOf(doc, k) })).filter((x) => x.f !== null);
  if (found.length === 0) return null;
  const first = Math.min(...found.map((x) => x.k.t));
  return { items: found.map(({ k, f }) => ({ layer: k.layer, track: k.track, dt: k.t - first, value: f!.value, easing: f!.easing })) };
}

/**
 * Pastes copied keyframes from time `at`. Keyframes copied from one layer go to `into` when it is
 * given (the selected layer); otherwise each goes back to its own layer. A pasted keyframe replaces
 * one at the same time; rows it cannot go in (gone, or placed by a group) are skipped.
 */
export function pasteKeys(doc: AnimationDocument, clip: KeyClip, at: number, into: string | null): { doc: AnimationDocument; keys: KeyRef[] } {
  const layers = new Set(clip.items.map((i) => i.layer));
  const target = (layer: string): string => (into !== null && layers.size === 1 ? into : layer);
  let next = doc;
  const keys: KeyRef[] = [];
  let left = keyframesLeft(doc);
  for (const item of clip.items) {
    const t = Math.round(at + item.dt);
    if (t < 0 || t > doc.durationMs) continue;
    const id = target(item.layer);
    const place = findPlace(next, id);
    if (!place || !isVisual(place.layer) || trackFixed(item.track, place.layer, place.parent)) continue;
    const frames = framesOf(place.layer, item.track) ?? [];
    const replaces = frames.some((f) => f.t === t);
    if (!replaces && left <= 0) continue;
    const out = withKeyframe(frames, t, item.value, item.easing);
    if (out === frames) continue;
    if (!replaces) left--;
    next = updateLayer(next, id, (layer) => (isVisual(layer) ? { ...layer, tracks: { ...layer.tracks, [item.track]: out } } : layer));
    keys.push({ layer: id, track: item.track, t });
  }
  return { doc: next, keys };
}

// ---------- clips: a layer's time on show ----------

/** The shortest a layer can be on show, ms. */
export const MIN_CLIP_MS = 10;

export const clipWindow = (layer: Pick<AnimationLayer, "start" | "end">, durationMs: number): { start: number; end: number } => ({
  start: layer.start,
  end: layer.end ?? durationMs,
});

/** The layer and, for a group, the layers inside it. */
const withChildren = (layer: AnimationLayer): AnimationLayer[] => (layer.type === "group" ? [layer, ...layer.children] : [layer]);

/** How far a layer's bar can move: its window, and the keyframes that go with it, stay inside the animation. */
export function clipDeltaRange(doc: AnimationDocument, id: string): { min: number; max: number } {
  const layer = findLayer(doc, id);
  if (!layer) return { min: 0, max: 0 };
  const all = withChildren(layer);
  const lows = all.flatMap((l) => [l.start, ...layerKeys(l).map((k) => k.t)]);
  const highs = all.flatMap((l) => [clipWindow(l, doc.durationMs).end, ...layerKeys(l).map((k) => k.t)]);
  return { min: -Math.min(...lows), max: doc.durationMs - Math.max(...highs) };
}

function shiftLayer<L extends AnimationLayer>(layer: L, d: number, doc: AnimationDocument): L {
  const { end } = clipWindow(layer, doc.durationMs);
  const newEnd = clampMs(end + d, doc);
  const moved = { ...layer, start: clampMs(layer.start + d, doc), end: newEnd >= doc.durationMs ? undefined : newEnd };
  if (moved.end === undefined) delete (moved as { end?: number }).end;
  if (!isVisual(layer)) return moved;
  const v = moved as VisualLayer;
  const tracks = Object.fromEntries(
    Object.entries(v.tracks).map(([name, frames]) => [name, (frames as AnyFrame[] | undefined)?.map((f) => ({ ...f, t: clampMs(f.t + d, doc) }))]),
  );
  const presets = v.presets.map((p) => ({ ...p, at: clampMs(p.at + d, doc) }));
  return { ...v, tracks, presets } as L;
}

/**
 * Moves a layer in time by `delta` (kept inside the animation): its start and end, its keyframes
 * and presets, and for a group everything in it. A sound's start lands on `marker` if it was
 * snapped to one (it is lined up with it), and is let go of its marker otherwise.
 */
export function moveClip(doc: AnimationDocument, id: string, delta: number, marker: string | null = null): AnimationDocument {
  const range = clipDeltaRange(doc, id);
  const d = Math.round(Math.min(range.max, Math.max(range.min, delta)));
  if (d === 0) return doc;
  return updateLayer(doc, id, (layer) => {
    let out = shiftLayer(layer, d, doc);
    if (out.type === "group") out = { ...out, children: out.children.map((c) => shiftLayer(c, d, doc)) };
    if (out.type === "sound") out = { ...out, startMarker: marker };
    return out;
  });
}

/** The earliest a layer's start can be trimmed back to: a sound or video cannot start before its file does. */
export function earliestStart(layer: AnimationLayer): number {
  if (layer.type === "sound") return Math.max(0, layer.start - layer.trimStartMs);
  if (layer.type === "video") return Math.max(0, layer.start - layer.clipStartMs);
  return 0;
}

/** The latest a layer's start can be trimmed to. */
export function latestStart(layer: AnimationLayer, durationMs: number): number {
  const { start, end } = clipWindow(layer, durationMs);
  let latest = end - MIN_CLIP_MS;
  if (layer.type === "sound" && layer.trimEndMs !== null) latest = Math.min(latest, start + (layer.trimEndMs - layer.trimStartMs) - MIN_CLIP_MS);
  return Math.max(0, latest);
}

/**
 * Trims a layer's start or end to time t (S-A06: drag the bar's edges). Trimming a sound's or a
 * video's start moves where in its file it begins by the same amount, so what plays stays where it
 * was. An end at the end of the animation becomes "to the end", so it follows a change of length.
 */
export function trimClip(doc: AnimationDocument, id: string, edge: "start" | "end", t: number, marker: string | null = null): AnimationDocument {
  return updateLayer(doc, id, (layer) => {
    const { start } = clipWindow(layer, doc.durationMs);
    if (edge === "end") {
      const end = Math.min(doc.durationMs, Math.max(start + MIN_CLIP_MS, Math.round(t)));
      if (end >= doc.durationMs) {
        if (layer.end === undefined) return layer;
        const out = { ...layer };
        delete (out as { end?: number }).end;
        return out;
      }
      return end === layer.end ? layer : { ...layer, end };
    }
    const lo = earliestStart(layer);
    const hi = latestStart(layer, doc.durationMs);
    const next = Math.min(hi, Math.max(lo, Math.round(t)));
    const d = next - start;
    if (layer.type === "sound") {
      if (d === 0 && layer.startMarker === marker) return layer;
      return { ...layer, start: next, trimStartMs: Math.max(0, layer.trimStartMs + d), startMarker: marker };
    }
    if (d === 0) return layer;
    if (layer.type === "video") return { ...layer, start: next, clipStartMs: Math.max(0, layer.clipStartMs + d) };
    return { ...layer, start: next };
  });
}

// ---------- markers ----------

export type Marker = AnimationDocument["markers"][number];
export const MARKER_NAME_MAX = 32;

/** S-A06's marker kinds: an ordinary named moment, or the way out ("exit"). */
export const markerKind = (name: string): "moment" | "exit" => (name === EXIT_MARKER ? "exit" : "moment");

const sortMarkers = (markers: readonly Marker[]): Marker[] => [...markers].sort((a, b) => a.t - b.t || a.name.localeCompare(b.name));

/** A marker name not used yet: "marker", "marker 2", ... */
export function freshMarkerName(doc: Pick<AnimationDocument, "markers">, base = "marker"): string {
  const used = new Set(doc.markers.map((m) => m.name));
  if (!used.has(base)) return base;
  for (let n = 2; ; n++) if (!used.has(`${base} ${n}`)) return `${base} ${n}`;
}

/** What is wrong with a new name for a marker, or null. */
export function markerNameProblem(doc: Pick<AnimationDocument, "markers">, from: string, to: string): string | null {
  const name = to.replace(/\s+/g, " ").trim();
  if (name === "") return "A marker needs a name.";
  if (name.length > MARKER_NAME_MAX) return `A marker's name can be at most ${MARKER_NAME_MAX} characters.`;
  if (name !== from && doc.markers.some((m) => m.name === name)) return `There is already a marker called "${name}".`;
  return null;
}

export function addMarker(doc: AnimationDocument, t: number, name = freshMarkerName(doc)): AnimationDocument {
  if (doc.markers.length >= ANIMATION_LIMITS.maxMarkers || markerNameProblem(doc, "", name)) return doc;
  return { ...doc, markers: sortMarkers([...doc.markers, { name: name.replace(/\s+/g, " ").trim(), t: clampMs(t, doc) }]) };
}

/** Every sound layer, wherever it is, changed by `change`. */
function mapSounds(doc: AnimationDocument, change: (layer: Extract<AnimationLayer, { type: "sound" }>) => AnimationLayer): AnimationDocument {
  let next = doc;
  for (const { layer } of layerRows(doc)) if (layer.type === "sound") next = updateLayer(next, layer.id, (l) => (l.type === "sound" ? change(l) : l));
  return next;
}

/** Renames a marker; sounds lined up with it keep it. */
export function renameMarker(doc: AnimationDocument, from: string, to: string): AnimationDocument {
  const name = to.replace(/\s+/g, " ").trim();
  if (name === from || markerNameProblem(doc, from, name) || !doc.markers.some((m) => m.name === from)) return doc;
  const next = { ...doc, markers: doc.markers.map((m) => (m.name === from ? { ...m, name } : m)) };
  return mapSounds(next, (l) => (l.startMarker === from ? { ...l, startMarker: name } : l));
}

/** How long each sound lined up with a marker plays, by layer id: for a move made in steps, which keeps them all the way. */
export const linedUpLengths = (doc: AnimationDocument, name: string): ReadonlyMap<string, number> =>
  new Map(
    linedUp(doc, name).map((l) => {
      const { start, end } = clipWindow(l, doc.durationMs);
      return [l.id, end - start];
    }),
  );

/**
 * Moves a marker to t; sounds lined up with it move with it, as long as they are now, or as
 * `lengths` says (linedUpLengths before the first step: a step past the end would cut one short for good).
 */
export function moveMarker(doc: AnimationDocument, name: string, t: number, lengths?: ReadonlyMap<string, number>): AnimationDocument {
  const marker = doc.markers.find((m) => m.name === name);
  const at = clampMs(t, doc);
  if (!marker || marker.t === at) return doc;
  const next = { ...doc, markers: sortMarkers(doc.markers.map((m) => (m.name === name ? { ...m, t: at } : m))) };
  return mapSounds(next, (l) => {
    if (l.startMarker !== name) return l;
    const { start, end } = clipWindow(l, doc.durationMs);
    const length = lengths?.get(l.id) ?? end - start;
    const out = { ...l, start: at, end: at + length };
    if (out.end >= doc.durationMs) delete (out as { end?: number }).end;
    return out;
  });
}

/** Removes a marker; sounds lined up with it stay where they are. */
export function removeMarker(doc: AnimationDocument, name: string): AnimationDocument {
  if (!doc.markers.some((m) => m.name === name)) return doc;
  const next = { ...doc, markers: doc.markers.filter((m) => m.name !== name) };
  return mapSounds(next, (l) => (l.startMarker === name ? { ...l, startMarker: null } : l));
}

/** The sound layers lined up with a marker (S-A06: "line sounds and movement up with it"). */
export const linedUp = (doc: Pick<AnimationDocument, "layers">, name: string): AnimationLayer[] =>
  layerRows(doc).flatMap((r) => (r.layer.type === "sound" && r.layer.startMarker === name ? [r.layer] : []));

// ---------- snapping ----------

export interface SnapTarget {
  readonly t: number;
  /** For "Snapped to ...": `"name lands"`, "the playhead", "a keyframe of Name". */
  readonly label: string;
  /** Set when the target is a marker. */
  readonly marker?: string;
}

/** How close, in screen pixels, a drag has to come to something to click onto it. */
export const SNAP_PX = 8;

export interface TargetOptions {
  readonly playhead: number;
  /** Keyframes being dragged (keyId), which are not targets. */
  readonly skipKeys?: ReadonlySet<string>;
  /** A layer whose edges are being dragged. */
  readonly skipLayer?: string;
  readonly skipMarker?: string;
  /** Leave the playhead out (dragging the playhead itself). */
  readonly skipPlayhead?: boolean;
}

/** What a drag can click onto: markers, keyframes, layers' starts and ends, the playhead, the animation's start and end. */
export function snapTargets(doc: AnimationDocument, options: TargetOptions): SnapTarget[] {
  const out: SnapTarget[] = [
    { t: 0, label: "the start" },
    { t: doc.durationMs, label: "the end" },
  ];
  for (const m of doc.markers) if (m.name !== options.skipMarker) out.push({ t: m.t, label: `"${m.name}"`, marker: m.name });
  if (!options.skipPlayhead) out.push({ t: options.playhead, label: "the playhead" });
  for (const { layer } of layerRows(doc)) {
    if (layer.id !== options.skipLayer) {
      const { start, end } = clipWindow(layer, doc.durationMs);
      out.push({ t: start, label: `the start of ${layer.name}` }, { t: end, label: `the end of ${layer.name}` });
    }
    for (const k of layerKeys(layer)) if (!options.skipKeys?.has(keyId(k))) out.push({ t: k.t, label: `a keyframe of ${layer.name}` });
  }
  return out;
}

export const frameMs = (fps: number): number => 1000 / fps;

/** The nearest whole frame to t, in ms. */
export const nearestFrame = (t: number, fps: number): number => Math.round(Math.round(t / frameMs(fps)) * frameMs(fps));

/** One frame on from t (or back): by frame number, so 30 a second steps 0, 33, 67, 100... */
export const stepFrames = (t: number, frames: number, fps: number): number => Math.round((Math.round(t / frameMs(fps)) + frames) * frameMs(fps));

export interface Snapped {
  readonly delta: number;
  readonly target: SnapTarget | null;
}

/**
 * Snaps a drag. `refs` are the times being dragged (the grabbed one first: a set of keyframes, a
 * layer's two edges); `delta` how far the pointer has taken them. Markers-and-keyframes mode clicks
 * the nearest of them onto the nearest target within SNAP_PX; Frames puts the grabbed one on a whole
 * frame; Off, or Alt held (`free`), moves to the millisecond.
 */
export function snapDelta(
  refs: readonly number[],
  delta: number,
  targets: readonly SnapTarget[],
  settings: Pick<SnapSettings, "mode" | "fps">,
  pxPerMs: number,
  free: boolean,
): Snapped {
  const raw = Math.round(delta);
  if (free || settings.mode === "off" || refs.length === 0) return { delta: raw, target: null };
  if (settings.mode === "frames") return { delta: nearestFrame(refs[0]! + delta, settings.fps) - refs[0]!, target: null };
  const reach = SNAP_PX / Math.max(pxPerMs, 1e-6);
  let best: { adjust: number; target: SnapTarget } | null = null;
  for (const ref of refs) {
    const at = ref + delta;
    for (const target of targets) {
      const adjust = target.t - at;
      if (Math.abs(adjust) <= reach && (!best || Math.abs(adjust) < Math.abs(best.adjust))) best = { adjust, target };
    }
  }
  return best ? { delta: Math.round(delta + best.adjust), target: best.target } : { delta: raw, target: null };
}

// ---------- the ruler and zoom ----------

/** Zoom: pixels per second. S-A06 is drawn at 240. */
export const DETAIL_ZOOM = { min: 10, max: 1200, start: 240 } as const;

/** The zoom slider runs on a log scale, 0 to 1000, so each step feels the same. */
export const zoomToSlider = (pps: number): number => Math.round((Math.log(pps / DETAIL_ZOOM.min) / Math.log(DETAIL_ZOOM.max / DETAIL_ZOOM.min)) * 1000);
export const sliderToZoom = (v: number): number =>
  Math.round(DETAIL_ZOOM.min * Math.pow(DETAIL_ZOOM.max / DETAIL_ZOOM.min, Math.min(1000, Math.max(0, v)) / 1000));
export const clampZoom = (pps: number): number => Math.min(DETAIL_ZOOM.max, Math.max(DETAIL_ZOOM.min, pps));

const LABEL_STEPS = [100, 200, 500, 1000, 2000, 5000, 10_000, 15_000, 30_000];

/** The ruler at a zoom: a label every `label` ms (at least 150 px apart, S-A06: every second at 240), a line every `minor`. */
export function rulerStep(pps: number): { label: number; minor: number } {
  const label = LABEL_STEPS.find((s) => (s / 1000) * pps >= 150) ?? LABEL_STEPS.at(-1)!;
  return { label, minor: label / 4 };
}

/** The labelled times between `from` and `to` (only those in view are drawn at long lengths). */
export function rulerTicks(durationMs: number, pps: number, from = 0, to = durationMs): number[] {
  const { label } = rulerStep(pps);
  const out: number[] = [];
  for (let t = Math.max(0, Math.floor(from / label) * label); t <= Math.min(durationMs, to) + 1; t += label) out.push(t);
  return out;
}

const seconds = (ms: number): string => (ms <= 0 ? "0" : (ms / 1000).toFixed(1));

/** S-A06's ruler labels: "0", "1.0 s". */
export const tickLabel = (ms: number): string => (ms <= 0 ? "0" : `${seconds(ms)} s`);

/** S-A06: "Showing 0 to 4.7 s". */
export const showingText = (from: number, to: number): string => `Showing ${seconds(from)} to ${seconds(to)} s`;

// ---------- easing ----------

/** S-A06's easing choices, in its order, with what each does. */
export const EASING_TEXT: readonly { readonly easing: Easing; readonly label: string; readonly about: string }[] = [
  { easing: "linear", label: "Linear", about: "Linear: moves at one steady speed the whole way." },
  { easing: "ease-out", label: "Ease out", about: "Ease out: starts quickly and settles gently. Good for things landing." },
  {
    easing: "ease-in-out",
    label: "Ease in and out",
    about: "Ease in and out: starts gently, speeds up, then slows to a stop. Good for moving across the screen.",
  },
  { easing: "bounce", label: "Bounce", about: "Bounce: arrives and bounces a few times before it settles, like a dropped ball." },
  { easing: "elastic", label: "Elastic", about: "Elastic: shoots past, springs back and settles. Good for a lively pop." },
  { easing: "hold", label: "Hold", about: "Hold: stays as it was, then jumps here at this moment. Good for blinking lights." },
];

/** The curve S-A06 draws for an easing, as an SVG path in a w × h box (elastic's overshoot fits inside). */
export function easingPath(easing: Easing, w = 260, h = 60, pad = 8): string {
  const n = 48;
  const ys = Array.from({ length: n + 1 }, (_, i) => ease(easing, i / n));
  const lo = Math.min(0, ...ys);
  const hi = Math.max(1, ...ys);
  const x = (p: number): number => Math.round((pad + p * (w - 2 * pad)) * 10) / 10;
  const y = (v: number): number => Math.round((h - pad - ((v - lo) / (hi - lo)) * (h - 2 * pad)) * 10) / 10;
  if (easing === "hold") return `M${x(0)} ${y(0)} L${x(1)} ${y(0)} L${x(1)} ${y(1)}`;
  return ys.map((v, i) => `${i === 0 ? "M" : "L"}${x(i / n)} ${y(v)}`).join(" ");
}

/** The straight line from start to end the curve is drawn against. */
export function easingBaseline(w = 260, h = 60, pad = 8, easing: Easing = "linear"): string {
  const ys = Array.from({ length: 49 }, (_, i) => ease(easing, i / 48));
  const lo = Math.min(0, ...ys);
  const hi = Math.max(1, ...ys);
  const y = (v: number): number => Math.round((h - pad - ((v - lo) / (hi - lo)) * (h - 2 * pad)) * 10) / 10;
  return `M${pad} ${y(0)} L${w - pad} ${y(1)}`;
}

// ---------- commands (one undo step each) ----------

const plural = (n: number, one: string, many: string): string => (n === 1 ? one : many);

/** What to say when a move left a preset as ordinary keyframes, or null. */
function presetsLost(before: AnimationDocument, after: AnimationDocument | null): CommandNote | null {
  if (!after) return null;
  const kinds = (doc: AnimationDocument): string[] =>
    layerRows(doc).flatMap(({ layer }) => (isVisual(layer) ? layer.presets.map((p) => `${layer.id}|${p.kind}`) : []));
  const left = new Set(kinds(after));
  const gone = kinds(before).find((k) => !left.has(k));
  if (!gone) return null;
  const kind = gone.slice(gone.indexOf("|") + 1);
  return {
    title: `The ${kind} is now your own keyframes`,
    text: `They no longer move as one, so they can't be changed as ${kind === "entrance" ? "an entrance" : kind === "exit" ? "an exit" : "an emphasis"}. Undo puts it back.`,
  };
}

export function moveKeysCommand(keys: readonly KeyRef[], delta: number, coalesce?: string): EditorCommand {
  return {
    ...patchDocument(plural(keys.length, "Move keyframe", "Move keyframes"), (doc) => moveKeys(doc, keys, delta), coalesce),
    note: presetsLost,
  };
}

export const removeKeysCommand = (keys: readonly KeyRef[]): EditorCommand =>
  patchDocument(plural(keys.length, "Remove keyframe", "Remove keyframes"), (doc) => removeKeys(doc, keys));

export const easingCommand = (keys: readonly KeyRef[], easing: Easing): EditorCommand =>
  patchDocument("Change easing", (doc) => setKeysEasing(doc, keys, easing));

export const keyValueCommand = (ref: KeyRef, value: number | Vec): EditorCommand =>
  patchDocument("Change keyframe", (doc) => setKeyValue(doc, ref, value), `key-value:${keyId(ref)}`);

export const addTrackKeyCommand = (layer: string, track: TrackName, t: number): EditorCommand => ({
  ...patchDocument("Add keyframe", (doc) => addTrackKey(doc, layer, track, t)),
  note: keyframesFull(layer),
});

export const moveClipCommand = (id: string, delta: number, marker: string | null = null, coalesce?: string): EditorCommand =>
  patchDocument("Move in time", (doc) => moveClip(doc, id, delta, marker), coalesce);

export const trimClipCommand = (id: string, edge: "start" | "end", t: number, marker: string | null = null, coalesce?: string): EditorCommand =>
  patchDocument(edge === "start" ? "Change when it starts" : "Change when it ends", (doc) => trimClip(doc, id, edge, t, marker), coalesce);

export const renameMarkerCommand = (from: string, to: string): EditorCommand => patchDocument("Rename marker", (doc) => renameMarker(doc, from, to));
export const moveMarkerCommand = (name: string, t: number, coalesce?: string, lengths?: ReadonlyMap<string, number>): EditorCommand =>
  patchDocument("Move marker", (doc) => moveMarker(doc, name, t, lengths), coalesce);
export const removeMarkerCommand = (name: string): EditorCommand => patchDocument("Remove marker", (doc) => removeMarker(doc, name));

// ---------- drags: shown while they happen, one command when they end ----------

export type TimelineDrag =
  | { readonly kind: "keys"; readonly keys: readonly KeyRef[]; readonly delta: number }
  | { readonly kind: "clip"; readonly layer: string; readonly delta: number; readonly marker: string | null }
  | { readonly kind: "trim"; readonly layer: string; readonly edge: "start" | "end"; readonly t: number; readonly marker: string | null }
  | { readonly kind: "marker"; readonly name: string; readonly t: number };

/** The document as it would be if the drag ended now (drawn while dragging). */
export function applyDrag(doc: AnimationDocument, drag: TimelineDrag): AnimationDocument {
  switch (drag.kind) {
    case "keys":
      return moveKeys(doc, drag.keys, drag.delta);
    case "clip":
      return moveClip(doc, drag.layer, drag.delta, drag.marker);
    case "trim":
      return trimClip(doc, drag.layer, drag.edge, drag.t, drag.marker);
    case "marker":
      return moveMarker(doc, drag.name, drag.t);
  }
}

/** The one command a finished drag runs. */
export function dragCommand(drag: TimelineDrag): EditorCommand {
  switch (drag.kind) {
    case "keys":
      return moveKeysCommand(drag.keys, drag.delta);
    case "clip":
      return moveClipCommand(drag.layer, drag.delta, drag.marker);
    case "trim":
      return trimClipCommand(drag.layer, drag.edge, drag.t, drag.marker);
    case "marker":
      return moveMarkerCommand(drag.name, drag.t);
  }
}

// ---------- marker rows (UX-080) ----------

/** The gap kept between one marker's name and the next on the same row, px. */
export const MARKER_GAP = 6;
/** How many rows marker names may take before a name is cut short. */
export const MARKER_ROWS = 2;

export interface MarkerPlace {
  readonly name: string;
  /** 0 for the first marker row, 1 for the second. */
  readonly lane: number;
  /** How wide its name may be, px, before it is cut with an ellipsis; null when it has room. */
  readonly max: number | null;
}

/**
 * Where each marker's name goes (UX-080): on the first marker row, or the second when it would
 * touch the one before; a name that still has no room is cut short where the next one on its row
 * starts (shown whole on hover and in the marker's box). `x` is where a time is, px; `width` how
 * wide a name is drawn, px.
 */
export function markerLanes(markers: readonly { name: string; t: number }[], x: (ms: number) => number, width: (name: string) => number): MarkerPlace[] {
  const order = [...markers].sort((a, b) => a.t - b.t || a.name.localeCompare(b.name));
  const ends: number[] = Array.from({ length: MARKER_ROWS }, () => -Infinity);
  const last: ({ i: number; left: number } | null)[] = Array.from({ length: MARKER_ROWS }, () => null);
  const placed: { name: string; lane: number; max: number | null }[] = [];
  for (const m of order) {
    const left = x(m.t);
    let lane = ends.findIndex((end) => end + MARKER_GAP <= left);
    if (lane < 0) lane = ends.indexOf(Math.min(...ends));
    const before = last[lane];
    if (before && ends[lane]! + MARKER_GAP > left) placed[before.i]!.max = Math.max(0, left - before.left - MARKER_GAP);
    placed.push({ name: m.name, lane, max: null });
    ends[lane] = left + width(m.name);
    last[lane] = { i: placed.length - 1, left };
  }
  return placed;
}

/** How many marker rows the names need: one, or two when two names would touch. */
export const markerRowCount = (places: readonly MarkerPlace[]): number => Math.max(1, ...places.map((p) => p.lane + 1));
