/**
 * S-A05's Simple view, mapped onto the same document the timeline edits: which layers its friendly
 * controls change, what they show now, and the commands they run. Pure, so it is tested alone.
 *
 *   Text               the main text layer: the first whose words use {user}, else the biggest text,
 *                      chosen when the view opens and kept while its words change
 *   Small line above   the text layer listed just before the main one, in the same group
 *   Colours            each text layer's colour, each shape's edge and plain fill and each particle
 *                      layer's first colour, in list order; one swatch per colour, changing all its uses
 *   Sound and volume   the first sound layer
 *   Length             the animation's length; "The entrance and exit keep their speed": what comes
 *                      after the exit marker (or the first exit preset) moves with the end
 *   Where on screen    moves everything except layers that cover the whole stage, by the main
 *                      layer's box (its group, if it is in one), to one of nine places; a main text
 *                      wider than a third of the stage also has its words aligned to that side
 *   Size               scales the same layers, Small 0.75, Medium 1, Large 1.3, from the side of the main
 *                      box nearest the stage's edge in its place (its centre when it is in the middle)
 *   Entrance, Exit     the main text layer's presets (S-A08's movement, applied as keyframes)
 */
import { spell } from "@showsteward/ui";
import {
  ANIMATION_LIMITS,
  EXIT_MARKER,
  resolveColour,
  SIMPLE_VIEW_PRESETS,
  type ColourValue,
  TRACK_NAMES,
  type AnimationDocument,
  type AnimationLayer,
  type SoundLayer,
  type TextLayer,
  type VisualLayer,
} from "@showsteward/protocol";
import type { TrackFrame, Vec } from "@showsteward/player";
import { findPlace, isVisual, layerRows, multiplyScale, restBox, shiftPosition, updateLayer, valueAt } from "./editor-model.js";
import { addLayer, patchDocument, patchLayer } from "./editor-commands.js";
import type { EditorCommand } from "./editor-store.js";
import { changeSound, removeSound } from "./sound/sound-commands.js";

// ---------- which layers ----------

/** `keep`: the layer chosen before, which stays the main one whatever its words say now. */
export function mainTextLayer(doc: AnimationDocument, keep: string | null = null): TextLayer | null {
  const texts = layerRows(doc)
    .map((r) => r.layer)
    .filter((l): l is TextLayer => l.type === "text");
  const kept = texts.find((l) => l.id === keep);
  if (kept) return kept;
  return texts.find((l) => l.text.includes("{user}")) ?? [...texts].sort((a, b) => b.font.size - a.font.size)[0] ?? null;
}

export function smallLineLayer(doc: AnimationDocument, main: TextLayer | null): TextLayer | null {
  if (!main) return null;
  const place = findPlace(doc, main.id);
  if (!place) return null;
  const siblings: readonly AnimationLayer[] = place.parent ? place.parent.children : doc.layers;
  for (let i = place.index - 1; i >= 0; i--) {
    const layer = siblings[i]!;
    if (layer.type === "text") return layer;
  }
  return null;
}

/** The top-level layer that holds the main text: its group, or the layer itself. */
export function mainTopLayer(doc: AnimationDocument, keep: string | null = null): VisualLayer | null {
  const main = mainTextLayer(doc, keep);
  if (!main) return doc.layers.find(isVisual) ?? null;
  return findPlace(doc, main.id)?.parent ?? main;
}

/** Layers that cover the whole stage (full-screen particles) stay put when the rest moves or grows. */
const coversStage = (layer: VisualLayer, doc: AnimationDocument): boolean => layer.width >= doc.stage.width && layer.height >= doc.stage.height;

// ---------- colours ----------

/** One coloured part of one layer. */
export interface ColourUse {
  readonly layer: string;
  readonly part: "colour" | "stroke" | "fill" | "particles";
}

/** One of S-A05's swatches: a colour the animation uses, and every part that uses it. */
export interface ColourSlot {
  /** For the swatch's tooltip: the names of the layers that use it ("Name, Message"), with "edge" or "fill" for a shape that has both. */
  readonly label: string;
  readonly colour: string;
  readonly uses: readonly ColourUse[];
}

export const MAX_SWATCHES = 6;

/** "#ffe6b0" for a colour input, from "#ffe6b0" or "#ffe6b0cc". */
export const opaque = (colour: string): string => colour.slice(0, 7).toLowerCase();

/** Every coloured part of the animation, front to back. */
function coloursIn(doc: AnimationDocument): { label: string; colour: string; use: ColourUse }[] {
  const found: { label: string; colour: string; use: ColourUse }[] = [];
  for (const { layer } of layerRows(doc)) {
    if (layer.type === "text") found.push({ label: layer.name, colour: resolveColour(layer.colour), use: { layer: layer.id, part: "colour" } });
    else if (layer.type === "shape") {
      const both = layer.stroke !== null && layer.fill?.kind === "solid";
      if (layer.stroke)
        found.push({ label: both ? `${layer.name} edge` : layer.name, colour: resolveColour(layer.stroke.colour), use: { layer: layer.id, part: "stroke" } });
      if (layer.fill?.kind === "solid")
        found.push({ label: both ? `${layer.name} fill` : layer.name, colour: resolveColour(layer.fill.colour), use: { layer: layer.id, part: "fill" } });
    } else if (layer.type === "particles" && layer.colours[0])
      found.push({ label: layer.name, colour: resolveColour(layer.colours[0]), use: { layer: layer.id, part: "particles" } });
  }
  return found;
}

/**
 * The swatches being changed, with the colours they have now. Which layers each one changes is settled
 * when the change starts: passing through a colour another layer has must not take that layer along.
 */
export function heldSlots(doc: AnimationDocument, held: readonly ColourSlot[]): ColourSlot[] {
  const now = new Map(coloursIn(doc).map((f) => [`${f.use.layer}|${f.use.part}`, f.colour]));
  return held.map((slot) => ({ ...slot, colour: slot.uses.map((u) => now.get(`${u.layer}|${u.part}`)).find((c) => c !== undefined) ?? slot.colour }));
}

/** The animation's colours, front to back, one swatch per colour (two layers in the same white share it). */
export function colourSlots(doc: AnimationDocument): ColourSlot[] {
  const found = coloursIn(doc);
  const slots = new Map<string, { labels: string[]; colour: string; uses: ColourUse[] }>();
  for (const f of found) {
    const key = opaque(f.colour);
    const slot = slots.get(key) ?? { labels: [], colour: f.colour, uses: [] };
    slot.labels.push(f.label);
    slot.uses.push(f.use);
    slots.set(key, slot);
  }
  return [...slots.values()].slice(0, MAX_SWATCHES).map((s) => ({ label: s.labels.join(", "), colour: s.colour, uses: s.uses }));
}

/** Changes one swatch's colour everywhere it is used, keeping any see-through part each use had. */
export function setSlotColour(slot: ColourSlot, colour: string): EditorCommand {
  // A colour that followed the theme becomes the fixed colour chosen here.
  const keep = (was: ColourValue): string => {
    const old = resolveColour(was);
    return `${opaque(colour)}${old.length === 9 ? old.slice(7) : ""}`;
  };
  const recolour = (layer: AnimationLayer, part: ColourUse["part"]): AnimationLayer => {
    if (part === "colour" && layer.type === "text") return { ...layer, colour: keep(layer.colour) };
    if (part === "stroke" && layer.type === "shape" && layer.stroke) return { ...layer, stroke: { ...layer.stroke, colour: keep(layer.stroke.colour) } };
    if (part === "fill" && layer.type === "shape" && layer.fill?.kind === "solid")
      return { ...layer, fill: { ...layer.fill, colour: keep(layer.fill.colour) } };
    if (part === "particles" && layer.type === "particles") return { ...layer, colours: [keep(layer.colours[0] ?? colour), ...layer.colours.slice(1)] };
    return layer;
  };
  const key = slot.uses.map((u) => `${u.layer}:${u.part}`).join(",");
  return patchDocument(
    spell("Change colour"),
    (doc) => slot.uses.reduce((d, use) => updateLayer(d, use.layer, (layer) => recolour(layer, use.part)), doc),
    `colour:${key}`,
  );
}

// ---------- text ----------

export function setText(id: string, text: string): EditorCommand {
  return patchLayer(
    "Change text",
    id,
    (layer) => (layer.type === "text" && layer.text !== text ? { ...layer, text: text.slice(0, ANIMATION_LIMITS.maxTextLength) } : layer),
    `text:${id}`,
  );
}

// ---------- sound ----------

export const soundLayer = (doc: AnimationDocument): SoundLayer | null =>
  (layerRows(doc).find((r) => r.layer.type === "sound")?.layer as SoundLayer | undefined) ?? null;

/** S-A05 "Sound and volume": the sound it plays, or none. Changing it keeps the volume, fades and timing (S-A09's own commands). */
export function setSound(doc: AnimationDocument, asset: { id: string; name: string; durationMs?: number | null } | null): EditorCommand {
  const current = soundLayer(doc);
  if (!asset) return current ? removeSound(current.id) : patchDocument("Remove sound", () => null);
  if (current) return changeSound(current.id, asset);
  // A new sound goes at the back of the list, out of the way of the pictures.
  const command = addLayer({ type: "sound", id: "sound", name: asset.name.slice(0, 80), asset: asset.id }, null);
  return {
    name: "Add sound",
    run: (d) => {
      const out = command.run(d);
      if (!out || "layers" in out) return out;
      const added = out.doc.layers[0]!;
      return { doc: { ...out.doc, layers: [...out.doc.layers.slice(1), added] } };
    },
  };
}

export function setSoundVolume(id: string, volume: number): EditorCommand {
  const v = Math.round(Math.min(1, Math.max(0, volume)) * 100) / 100;
  return patchLayer("Change volume", id, (layer) => (layer.type === "sound" && layer.volume !== v ? { ...layer, volume: v } : layer), `volume:${id}`);
}

// ---------- length ----------

/** Where the "exit" part of the animation begins: the exit marker, else the first exit preset, else the end. */
export function exitPoint(doc: AnimationDocument): number {
  const marker = doc.markers.find((m) => m.name === EXIT_MARKER);
  if (marker) return marker.t;
  const exits = layerRows(doc).flatMap((r) => (isVisual(r.layer) ? r.layer.presets.filter((p) => p.kind === "exit").map((p) => p.at) : []));
  return exits.length > 0 ? Math.min(...exits) : doc.durationMs;
}

/**
 * Where the editor opens, rather than on an empty first frame: when the last entrance has finished;
 * without entrances, the last marker before the exit; failing that, the last keyframe before it.
 */
export function openingTime(doc: AnimationDocument): number {
  const pivot = exitPoint(doc);
  const before = (times: readonly number[]): number | null => {
    const fit = times.filter((t) => t > 0 && t < pivot);
    return fit.length > 0 ? Math.max(...fit) : null;
  };
  const rows = layerRows(doc).flatMap((r) => (isVisual(r.layer) ? [r.layer] : []));
  const entrances = rows.flatMap((l) => l.presets.filter((p) => p.kind === "entrance").map((p) => p.at + p.durationMs));
  const keys = rows.flatMap((l) => TRACK_NAMES.flatMap((name) => (l.tracks[name] ?? []).map((f) => f.t)));
  return before(entrances) ?? before(doc.markers.filter((m) => m.name !== EXIT_MARKER).map((m) => m.t)) ?? before(keys) ?? 0;
}

/** The latest moment before the exit that has to stay before it: a keyframe, marker, start or end. */
function lastBeforeExit(doc: AnimationDocument, pivot: number): number {
  let last = 0;
  const see = (t: number | undefined): void => {
    if (t !== undefined && t < pivot && t > last) last = t;
  };
  doc.markers.forEach((m) => see(m.t));
  for (const { layer } of layerRows(doc)) {
    see(layer.start);
    see(layer.end);
    if (isVisual(layer)) for (const name of TRACK_NAMES) layer.tracks[name]?.forEach((f) => see(f.t));
  }
  return last;
}

/** S-A05's Length slider: 1 to 13 seconds, never so short that the entrance and exit would overlap. */
export function lengthRange(doc: AnimationDocument): { min: number; max: number } {
  const pivot = exitPoint(doc);
  const tail = doc.durationMs - pivot;
  const min = Math.max(1000, Math.ceil((lastBeforeExit(doc, pivot) + tail + 100) / 100) * 100);
  return {
    min: Math.min(min, ANIMATION_LIMITS.maxDurationMs),
    max: Math.max(13_000, Math.min(ANIMATION_LIMITS.maxDurationMs, Math.ceil(doc.durationMs / 1000) * 1000)),
  };
}

const shiftAfter = (t: number, pivot: number, delta: number): number => (t >= pivot ? t + delta : t);

/** The document `ms` long, everything from the exit on moved with the end, so the entrance and exit keep their speed. */
export function withLength(doc: AnimationDocument, ms: number): AnimationDocument | null {
  const target = Math.round(ms);
  const { min } = lengthRange(doc);
  if (target === doc.durationMs || target < min || target > ANIMATION_LIMITS.maxDurationMs) return null;
  const pivot = exitPoint(doc);
  const delta = target - doc.durationMs;
  const move = (t: number): number => shiftAfter(t, pivot, delta);
  const timed = <L extends AnimationLayer>(layer: L): L => {
    const out = { ...layer, start: move(layer.start), ...(layer.end !== undefined ? { end: move(layer.end) } : {}) };
    if (!isVisual(out)) return out;
    const tracks = { ...out.tracks } as Record<string, TrackFrame<number | Vec>[] | undefined>;
    for (const name of TRACK_NAMES) {
      const frames = tracks[name];
      if (frames) tracks[name] = frames.map((f) => ({ ...f, t: move(f.t) }));
    }
    return { ...out, tracks, presets: out.presets.map((p) => ({ ...p, at: move(p.at) })) };
  };
  return {
    ...doc,
    durationMs: target,
    markers: doc.markers.map((m) => ({ ...m, t: move(m.t) })),
    layers: doc.layers.map((layer) => (layer.type === "group" ? { ...timed(layer), children: layer.children.map(timed) } : timed(layer))),
  };
}

export function setLength(ms: number): EditorCommand {
  return patchDocument("Change length", (doc) => withLength(doc, ms), "length");
}

// ---------- where on screen and size ----------

/** The moment everything rests: just before the exit. */
const restingTime = (doc: AnimationDocument): number => Math.max(0, exitPoint(doc) - 1);

/** The main layer's box on the stage, at rest after its entrance. */
function mainBox(doc: AnimationDocument, keep: string | null): { x: number; y: number; w: number; h: number } | null {
  const top = mainTopLayer(doc, keep);
  return top ? restBox(top, restingTime(doc), doc) : null;
}

/** How far from the stage's edges a placed box sits: 8% of the stage. */
const MARGIN = 0.08;

/** The three places along one side of the stage a box of `size` is put at: near the start, centred, near the end. */
const placesAlong = (size: number, stage: number): readonly [number, number, number] => [stage * MARGIN, (stage - size) / 2, stage * (1 - MARGIN) - size];

/** Where a text layer's words sit in its box, by column: left, middle, right. */
const ALIGNS = ["left", "centre", "right"] as const;

/**
 * Which third of one side of the stage a box is in (0, 1 or 2). A box up to a third of the stage
 * goes by its middle. A wider box cannot sit inside a third, so it goes by where its words start
 * (`wordsAt`: 0 left-aligned, 0.5 centred, 1 right-aligned) for the main text, or else by which of
 * placeOnScreen's three places it is nearest.
 */
function thirdOf(start: number, size: number, stage: number, wordsAt: number | null): number {
  const third = (at: number): number => Math.min(2, Math.max(0, Math.floor((at / stage) * 3)));
  if (size <= stage / 3) return third(start + size / 2);
  if (wordsAt !== null) return third(start + size * wordsAt);
  const places = placesAlong(size, stage);
  // The nearest place; the middle wins a tie.
  return [1, 0, 2].reduce((best, i) => (Math.abs(places[i]! - start) < Math.abs(places[best]! - start) ? i : best), 1);
}

/** The main text layer when it is placed on its own (not by a group): its alignment says where its words show. */
function placedText(doc: AnimationDocument, keep: string | null): TextLayer | null {
  const top = mainTopLayer(doc, keep);
  return top?.type === "text" ? top : null;
}

/**
 * S-A05's nine places, 0 to 8 left to right, top to bottom; null when nothing can be placed.
 * The other way round from placeOnScreen: whatever it places in a cell shows as that cell.
 */
export function screenCell(doc: AnimationDocument, keep: string | null = null): number | null {
  const box = mainBox(doc, keep);
  if (!box) return null;
  const text = placedText(doc, keep);
  const col = thirdOf(box.x, box.w, doc.stage.width, text ? ALIGNS.indexOf(text.align) / 2 : null);
  const row = thirdOf(box.y, box.h, doc.stage.height, null);
  return row * 3 + col;
}

/** The layers "Where on screen" and "Size" change: every top-level picture layer except those covering the stage. */
const placedLayers = (doc: AnimationDocument): VisualLayer[] => doc.layers.filter((l): l is VisualLayer => isVisual(l) && !coversStage(l, doc));

/**
 * Moves the layers placedLayers names so the main box sits in the cell: at a side or corner, its edge
 * 8% in from the stage's edge; in the middle, centred. A main text wider than a third of the stage
 * (Text pop's is 80% wide) also has its words aligned to that side, left, centre or right, so they
 * show in the corner chosen and not in the middle of the wide box.
 */
export function placeOnScreen(cell: number, keep: string | null = null): EditorCommand {
  return patchDocument("Move on screen", (doc) => {
    const box = mainBox(doc, keep);
    if (!box || !Number.isInteger(cell) || cell < 0 || cell > 8 || screenCell(doc, keep) === cell) return null;
    const { width: W, height: H } = doc.stage;
    const col = cell % 3;
    const row = Math.floor(cell / 3);
    const dx = Math.round(placesAlong(box.w, W)[col]! - box.x);
    const dy = Math.round(placesAlong(box.h, H)[row]! - box.y);
    const text = placedText(doc, keep);
    const align = text && box.w > W / 3 && text.align !== ALIGNS[col] ? ALIGNS[col]! : null;
    if (dx === 0 && dy === 0 && align === null) return null;
    const ids = new Set(placedLayers(doc).map((l) => l.id));
    const layers = doc.layers.map((l): AnimationLayer => {
      const moved = ids.has(l.id) && isVisual(l) ? shiftPosition(l, dx, dy) : l;
      return align && moved.type === "text" && moved.id === text?.id ? { ...moved, align } : moved;
    });
    return { ...doc, layers };
  });
}

export const SIZES = [
  { word: "Small", scale: 0.75 },
  { word: "Medium", scale: 1 },
  { word: "Large", scale: 1.3 },
] as const;

/** Which of S-A05's sizes the main layer is nearest, by its own scale (0, 1 or 2). */
export function sizeIndex(doc: AnimationDocument, keep: string | null = null): number {
  const top = mainTopLayer(doc, keep);
  const s = top ? Math.abs(top.scale[0]) : 1;
  let best = 1;
  SIZES.forEach((size, i) => {
    if (Math.abs(size.scale - s) < Math.abs(SIZES[best]!.scale - s)) best = i;
  });
  return best;
}

export function setSize(index: number, keep: string | null = null): EditorCommand {
  return patchDocument("Change size", (doc) => {
    const top = mainTopLayer(doc, keep);
    const want = SIZES[index];
    const box = mainBox(doc, keep);
    if (!top || !want || !box || sizeIndex(doc, keep) === index) return null;
    const k = want.scale / (Math.abs(top.scale[0]) || 1);
    // Grows from the side of the main box that "Where on screen" put by the stage's edge (its middle
    // when centred), so it stays in its place: each layer's place moves away from that point as it grows.
    const cell = screenCell(doc, keep) ?? 4;
    const cx = box.x + (box.w * (cell % 3)) / 2;
    const cy = box.y + (box.h * Math.floor(cell / 3)) / 2;
    const ids = new Set(placedLayers(doc).map((l) => l.id));
    return {
      ...doc,
      layers: doc.layers.map((l) => {
        if (!ids.has(l.id) || !isVisual(l)) return l;
        const grown = multiplyScale(l, k);
        // From where it is drawn, which is its keyframes' place when it has them.
        const [x, y] = valueAt(l, "position", restingTime(doc), doc);
        return shiftPosition(grown, Math.round((x - cx) * (k - 1)), Math.round((y - cy) * (k - 1)));
      }),
    };
  });
}

// ---------- entrance and exit ----------

// S-A08's preset names and commands (effects/effects-format.ts), so this view and S-A08 always agree.
export { PRESET_WORDS, presetAllowed, presetLabel, presetOf, setPreset } from "./effects/effects-format.js";
/** S-A05's lists, in its order: Entrance Pop, Slide, Fade, Bounce; Exit Fade, Slide, Pop. */
export const SIMPLE_PRESETS = SIMPLE_VIEW_PRESETS;
