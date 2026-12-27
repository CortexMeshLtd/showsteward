/**
 * The pure timeline: what every layer looks like at time t. The DOM renderer hands the same
 * keyframes to the browser's Web Animations engine; this module is the reference for tests,
 * previews that need numbers (the Studio inspector) and anything drawn by hand.
 *
 * Rules:
 * - Before a track's first keyframe the first value holds; after the last, the last value holds.
 * - A keyframe's easing shapes the move *into* it from the keyframe before (mock-up S-A06,
 *   "How it arrives here").
 * - A layer shows from `start` up to (not including) `end`; a layer that ends with the animation
 *   stays on the final frame.
 * - Reduce flashing (S-A08): with the document's switch on, an opacity or glow "hold" step that
 *   comes less than FLASH_HOLD_MS after the keyframe before it is blended (linear) instead of cut.
 *   It softens a flash; it does not slow one down, so flashing.ts still checks what is drawn.
 */
import type { AnimationDocument, Easing, VisualLayer } from "@showsteward/protocol";
import { ease } from "./easing.js";

export type Vec = readonly [number, number];

export interface TrackFrame<V> {
  readonly t: number;
  readonly value: V;
  readonly easing: Easing;
}

/** Three flashes a second is the usual limit; a hold shorter than this counts as a flash. */
export const FLASH_HOLD_MS = 334;

/** The easing used to arrive at frames[i] (the first keyframe has none: "linear"). */
export function arrivalEasing<V>(frames: readonly TrackFrame<V>[], i: number, softenHolds: boolean): Easing {
  const frame = frames[i];
  const before = frames[i - 1];
  if (!frame || !before) return "linear";
  if (softenHolds && frame.easing === "hold" && frame.t - before.t < FLASH_HOLD_MS) return "linear";
  return frame.easing;
}

function mix<V extends number | Vec>(a: V, b: V, k: number): V {
  if (typeof a === "number") return (a + ((b as number) - a) * k) as V;
  const bv = b as Vec;
  return [a[0] + (bv[0] - a[0]) * k, a[1] + (bv[1] - a[1]) * k] as const as unknown as V;
}

/** A track's value at time t (ms). */
export function sampleTrack<V extends number | Vec>(frames: readonly TrackFrame<V>[], t: number, softenHolds = false): V {
  const first = frames[0];
  if (!first) throw new Error("a track needs at least one keyframe");
  if (t <= first.t) return first.value;
  for (let i = 1; i < frames.length; i++) {
    const frame = frames[i] as TrackFrame<V>;
    if (t < frame.t) {
      const before = frames[i - 1] as TrackFrame<V>;
      const p = (t - before.t) / (frame.t - before.t);
      return mix(before.value, frame.value, ease(arrivalEasing(frames, i, softenHolds), p));
    }
  }
  return (frames[frames.length - 1] as TrackFrame<V>).value;
}

export interface LayerWindow {
  readonly start: number;
  readonly end: number;
}

export function layerWindow(layer: { start: number; end?: number | undefined }, durationMs: number): LayerWindow {
  return { start: layer.start, end: layer.end ?? durationMs };
}

/** Whether a layer is on show at time t. */
export function shownAt(layer: { start: number; end?: number | undefined }, t: number, durationMs: number): boolean {
  const { start, end } = layerWindow(layer, durationMs);
  return t >= start && (t < end || (end >= durationMs && t >= durationMs));
}

/** Everything about a layer's placement at one moment. */
export interface LayerFrame {
  readonly visible: boolean;
  /** Stage position of the anchor point (inside a group: position in the group's box). */
  readonly position: Vec;
  readonly scale: Vec;
  readonly rotation: number;
  readonly opacity: number;
  readonly anchor: Vec;
  /** Glow strength, 0 to 1 (0 without a glow track). */
  readonly glow: number;
  /** How far the layer is moved from where it is placed, px, on top of its position ([0, 0] without an offset track). */
  readonly offset: Vec;
}

type Timeline = Pick<AnimationDocument, "durationMs" | "reduceFlashing">;

/** A layer's frame at time t. Hidden layers are never visible. */
export function sampleLayer(layer: VisualLayer, t: number, doc: Timeline): LayerFrame {
  const tracks = layer.tracks;
  return {
    visible: !layer.hidden && shownAt(layer, t, doc.durationMs),
    position: tracks.position ? sampleTrack<Vec>(tracks.position, t) : [layer.x, layer.y],
    scale: tracks.scale ? sampleTrack<Vec>(tracks.scale, t) : layer.scale,
    rotation: tracks.rotation ? sampleTrack(tracks.rotation, t) : layer.rotation,
    opacity: tracks.opacity ? sampleTrack(tracks.opacity, t, doc.reduceFlashing) : layer.opacity,
    anchor: tracks.anchor ? sampleTrack<Vec>(tracks.anchor, t) : layer.anchor,
    glow: tracks.glow ? sampleTrack(tracks.glow, t, doc.reduceFlashing) : 0,
    offset: tracks.offset ? sampleTrack<Vec>(tracks.offset, t) : [0, 0],
  };
}
