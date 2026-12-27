/**
 * What laying out an animation found, layer by layer (mock-ups S-A10 "Shrunk to 62% to fit the
 * box", S-A12's checks "The name fits its box" and "Everything stays inside the vertical safe
 * area"). The player measures once (render.ts layout()); this module turns those measurements and
 * the timeline into a report an editor can read. It reads only: rendering is not changed.
 *
 * Pure (no DOM): the reach of each layer is worked out from the same timeline the page plays
 * (sample.ts), at every keyframe and every REACH_STEP_MS while the layer shows.
 */
import type { AnimationDocument, GroupLayer, VisualLayer } from "@showsteward/protocol";
import type { Measured, Rect } from "./render.js";
import { layerWindow, sampleLayer, type Vec } from "./sample.js";

/** How often the reach is sampled between keyframes, ms. */
export const REACH_STEP_MS = 40;
/** A layer fainter than this (its own opacity times its group's) does not count as showing. */
const SEEN = 0.01;

export interface LayerReport {
  readonly id: string;
  readonly name: string;
  readonly type: VisualLayer["type"];
  /** The group it is in, or null. */
  readonly group: string | null;
  /** Its box at rest: x and y are where its anchor point sits (inside a group, in the group's box). */
  readonly box: Rect;
  /** Text: its words' size against the font size, 1 when not shrunk (S-A10 "Shrunk to 62%": 0.62). Null for other layers. */
  readonly shrink: number | null;
  /** Text: still did not fit, even shrunk, cut with "…", or with lines left out. */
  readonly overflowed: boolean;
  /** Text that wraps: lines left out after its most lines. */
  readonly clippedLines: number;
  /** Text: the most width its words may have, and the width they need on one line, both at full size, px (TextFit). */
  readonly room?: number;
  readonly needed?: number;
  /** The stage area it reaches while it shows, moves, size changes and turns included; null if it never shows. */
  readonly reach: Rect | null;
  /** Part of it shows outside the safe area at some moment; null when there is no safe area to check. */
  readonly outsideSafeArea: boolean | null;
}

export interface LayoutReport {
  /** Front to back, groups before the layers inside them. Layers that are hidden, or left out because their words are blank, are not listed. */
  readonly layers: readonly LayerReport[];
  /** The area checked, stage px, or null. */
  readonly safeArea: Rect | null;
}

/**
 * S-A12's "Vertical safe area (9:16)" on a landscape stage: the middle column a phone crop keeps,
 * full width of a 9:16 frame as tall as the stage, inset 2% top and bottom as the mock-up draws
 * it. Null on a stage that is not wider than 9:16.
 */
export function verticalSafeArea(stage: { width: number; height: number }): Rect | null {
  const width = (stage.height * 9) / 16;
  if (width >= stage.width) return null;
  return { x: (stage.width - width) / 2, y: stage.height * 0.02, width, height: stage.height * 0.96 };
}

type Affine = (p: Vec) => Vec;

/** A layer's transform at one moment: box point -> its parent's space (the stage, or its group's box). */
function placeAt(layer: VisualLayer, box: Rect, t: number, doc: AnimationDocument): { map: Affine; opacity: number; visible: boolean } {
  const f = sampleLayer(layer, t, doc);
  const [x0, y0] = layer.tracks.position ? f.position : [box.x, box.y];
  // The offset track moves it from there (Slide and Bounce on a layer its group places).
  const px = x0 + f.offset[0];
  const py = y0 + f.offset[1];
  const [ax, ay] = layer.tracks.anchor ? f.anchor : layer.anchor;
  const rad = (f.rotation * Math.PI) / 180;
  const cos = Math.cos(rad);
  const sin = Math.sin(rad);
  const [sx, sy] = f.scale;
  const map: Affine = ([x, y]) => {
    const vx = (x - ax * box.width) * sx;
    const vy = (y - ay * box.height) * sy;
    return [px + vx * cos - vy * sin, py + vx * sin + vy * cos];
  };
  return { map, opacity: f.opacity, visible: f.visible };
}

function keyTimes(layer: VisualLayer): number[] {
  return Object.values(layer.tracks).flatMap((frames) => (frames ?? []).map((k: { t: number }) => k.t));
}

/** The stage area a layer reaches while it shows. */
function reachOf(layer: VisualLayer, box: Rect, group: { layer: GroupLayer; box: Rect } | null, doc: AnimationDocument): Rect | null {
  const own = layerWindow(layer, doc.durationMs);
  const outer = group ? layerWindow(group.layer, doc.durationMs) : own;
  const start = Math.max(own.start, outer.start);
  const end = Math.min(own.end, outer.end);
  if (end <= start) return null;
  const times = new Set<number>([start, Math.max(start, end - 1)]);
  for (let t = start; t < end; t += REACH_STEP_MS) times.add(t);
  for (const t of [...keyTimes(layer), ...(group ? keyTimes(group.layer) : [])]) if (t >= start && t < end) times.add(t);
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  const corners: Vec[] = [
    [0, 0],
    [box.width, 0],
    [0, box.height],
    [box.width, box.height],
  ];
  for (const t of times) {
    const self = placeAt(layer, box, t, doc);
    const parent = group ? placeAt(group.layer, group.box, t, doc) : null;
    if (!self.visible || (parent && !parent.visible) || self.opacity * (parent?.opacity ?? 1) <= SEEN) continue;
    for (const corner of corners) {
      const local = self.map(corner);
      const [x, y] = parent ? parent.map(local) : local;
      minX = Math.min(minX, x);
      minY = Math.min(minY, y);
      maxX = Math.max(maxX, x);
      maxY = Math.max(maxY, y);
    }
  }
  if (!Number.isFinite(minX)) return null;
  const r = (v: number) => Math.round(v * 10) / 10;
  return { x: r(minX), y: r(minY), width: r(maxX - minX), height: r(maxY - minY) };
}

const inside = (a: Rect, b: Rect) => a.x >= b.x - 0.5 && a.y >= b.y - 0.5 && a.x + a.width <= b.x + b.width + 0.5 && a.y + a.height <= b.y + b.height + 0.5;

/** The report for a laid-out document. `safeArea` null: no safe-area check. */
export function layoutReport(doc: AnimationDocument, measured: Measured, safeArea: Rect | null): LayoutReport {
  const layers: LayerReport[] = [];
  const add = (layer: VisualLayer, group: GroupLayer | null) => {
    const box = measured.boxes.get(layer.id);
    if (!box) return;
    const groupBox = group ? measured.boxes.get(group.id) : undefined;
    const reach = reachOf(layer, box, group && groupBox ? { layer: group, box: groupBox } : null, doc);
    const fit = layer.type === "text" ? measured.texts.get(layer.id) : undefined;
    layers.push({
      id: layer.id,
      name: layer.name,
      type: layer.type,
      group: group?.id ?? null,
      box,
      shrink: layer.type === "text" ? (fit?.shrink ?? 1) : null,
      overflowed: fit?.overflowed ?? false,
      clippedLines: fit?.clippedLines ?? 0,
      ...(fit?.room !== undefined && fit.needed !== undefined ? { room: fit.room, needed: fit.needed } : {}),
      reach,
      outsideSafeArea: safeArea && reach ? !inside(reach, safeArea) : safeArea ? false : null,
    });
  };
  for (const layer of doc.layers) {
    if (layer.type === "sound") continue;
    add(layer, null);
    if (layer.type === "group") for (const child of layer.children) if (child.type !== "sound") add(child, layer);
  }
  return { layers, safeArea };
}
