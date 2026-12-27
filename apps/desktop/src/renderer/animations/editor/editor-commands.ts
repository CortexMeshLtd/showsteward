/**
 * The animation editor's named commands. Every change to a document goes through one of these and
 * the store (editor-store.ts), so it can be undone, and so the panels that come later (S-A06 to
 * S-A12) change documents the same way. Each is a plain function returning an EditorCommand.
 *
 * Layers (S-A07): add, rename, duplicate, delete, hide, lock, group, remove from group, reorder,
 * bring to front, send to back, all within the 40-layer limit. Movement (S-A05): set a property at
 * the playhead, nudge, move/scale/turn from the stage's handles, add a keyframe, set the easing
 * into a keyframe. Anything else: `patchLayer` with a name of its own.
 */
import {
  leafLayerSchema,
  type AnimationDocument,
  type AnimationLayer,
  type AnimationLayerInput,
  type Asset,
  type Easing,
  type GroupLayer,
  type LeafLayer,
  type VisualLayer,
} from "@showsteward/protocol";
import type { Vec } from "@showsteward/player";
import {
  findPlace,
  freshLayerId,
  insertLayer,
  isVisual,
  keyframeAllAt,
  keyframesFull,
  keyframesLeft,
  placedByGroup,
  restBox,
  roomFor,
  setPropAt,
  shiftPosition,
  updateLayer,
  valueAt,
  withEasingAt,
  withoutLayers,
  type Prop,
  type PropValue,
} from "./editor-model.js";
import { NO_BOXES, rehomed, type LayerBoxes } from "./editor-place.js";
import type { CommandResult, EditorCommand } from "./editor-store.js";

const command = (name: string, run: EditorCommand["run"], coalesce?: string): EditorCommand =>
  coalesce === undefined ? { name, run } : { name, run, coalesce };

/** A change to one layer, by a function of the layer (and its group). The general-purpose command. */
export function patchLayer(
  name: string,
  id: string,
  change: (layer: AnimationLayer, parent: GroupLayer | null) => AnimationLayer,
  coalesce?: string,
): EditorCommand {
  return command(name, (doc) => updateLayer(doc, id, change), coalesce);
}

/** A change to the document's own fields (length, markers, samples...). */
export function patchDocument(name: string, change: (doc: AnimationDocument) => AnimationDocument | null, coalesce?: string): EditorCommand {
  return command(name, change, coalesce);
}

// ---------- layers (S-A07) ----------

export function renameLayer(id: string, name: string): EditorCommand {
  const clean = name.replace(/\s+/g, " ").trim().slice(0, 80);
  return patchLayer("Rename layer", id, (layer) => (clean === "" || clean === layer.name ? layer : { ...layer, name: clean }));
}

export function setHidden(id: string, hidden: boolean): EditorCommand {
  return patchLayer(hidden ? "Hide layer" : "Show layer", id, (layer) => (layer.hidden === hidden ? layer : { ...layer, hidden }));
}

export function setLocked(id: string, locked: boolean): EditorCommand {
  return patchLayer(locked ? "Lock layer" : "Unlock layer", id, (layer) => (layer.locked === locked ? layer : { ...layer, locked }));
}

/** Where a new layer goes: in front of the layer the inspector shows, in its group; or at the very front. */
function insertionPoint(doc: AnimationDocument, near: string | null): { parent: string | null; index: number } {
  const place = near ? findPlace(doc, near) : null;
  if (!place) return { parent: null, index: 0 };
  return { parent: place.parent?.id ?? null, index: place.index };
}

/**
 * Adds a layer (made by one of the `new...Layer` functions) in front of `near`; it becomes the
 * selection. Its position is on the stage: going into a group, it is measured from the group's box as
 * it rests at `t` (the playhead), so it lands where it was placed.
 */
export function addLayer(input: AnimationLayerInput, near: string | null, t = 0, boxes: LayerBoxes = NO_BOXES): EditorCommand {
  return command(`Add ${input.type === "particles" ? "particles" : input.type} layer`, (doc): CommandResult | null => {
    if (!roomFor(doc)) return null;
    const made = leafLayerSchema.parse({ ...input, id: freshLayerId(doc, input.id) });
    const at = insertionPoint(doc, near);
    const group = at.parent ? findPlace(doc, at.parent)?.layer : undefined;
    const layer = group?.type === "group" ? rehomed(made, null, group, t, doc, boxes) : made;
    const next = insertLayer(doc, layer, at.parent, at.index);
    return { doc: next, select: [layer.id] };
  });
}

const PARTY = ["#ff5fa8", "#6fd8ee", "#f2b84b", "#5fd38d"];

/** S-A07 "Add a layer": Text. Centred on the stage. */
export const newTextLayer = (doc: AnimationDocument): Extract<AnimationLayerInput, { type: "text" }> => ({
  type: "text",
  id: "text",
  name: "Text",
  x: doc.stage.width / 2,
  y: doc.stage.height / 2,
  width: Math.round(doc.stage.width * 0.42),
  height: 120,
  text: "New text",
});

/** S-A07 "Add a layer": Shape (a box; S-A08 and later panels change it to a circle or line). */
export const newShapeLayer = (doc: AnimationDocument): AnimationLayerInput => ({
  type: "shape",
  id: "shape",
  name: "Shape",
  shape: "rect",
  x: doc.stage.width / 2,
  y: doc.stage.height / 2,
  width: 400,
  height: 240,
  radius: 12,
  fill: { kind: "solid", colour: PARTY[0]! },
});

/** S-A07 "Add a layer": Particles. Confetti over the whole stage (S-A08's first choice, 150 pieces). */
export const newParticleLayer = (doc: AnimationDocument): AnimationLayerInput => ({
  type: "particles",
  id: "particles",
  name: "Confetti",
  x: doc.stage.width / 2,
  y: doc.stage.height / 2,
  width: doc.stage.width,
  height: doc.stage.height,
  preset: "confetti",
  count: 150,
  colours: PARTY,
});

/** S-A07 "Add a layer": Image, Video or Sound, from an asset chosen in the asset browser (S-A03). */
export function newAssetLayer(doc: AnimationDocument, asset: Pick<Asset, "id" | "name" | "kind" | "width" | "height">): AnimationLayerInput {
  if (asset.kind === "sound") return { type: "sound", id: "sound", name: asset.name, asset: asset.id };
  const w = asset.width ?? doc.stage.width / 3;
  const h = asset.height ?? doc.stage.height / 3;
  // As large as it is, but no more than 60% of the stage either way.
  const k = Math.min(1, (doc.stage.width * 0.6) / w, (doc.stage.height * 0.6) / h);
  const box = { x: doc.stage.width / 2, y: doc.stage.height / 2, width: Math.round(w * k), height: Math.round(h * k) };
  if (asset.kind === "video") return { type: "video", id: "video", name: asset.name, asset: asset.id, ...box };
  const moving = asset.kind === "animated-image";
  return { type: moving ? "animated-image" : "image", id: moving ? "moving-image" : "image", name: asset.name, asset: asset.id, ...box };
}

/** A copy of a layer under new ids (a group's layers too), named "... (copy)". */
function copyOf(layer: AnimationLayer, doc: AnimationDocument, taken: Set<string>): AnimationLayer {
  const id = freshLayerId(doc, layer.id.replace(/-copy(-\d+)?$/, "") + "-copy", taken);
  taken.add(id);
  const name = `${layer.name.replace(/ \(copy\)$/, "")} (copy)`.slice(0, 80);
  if (layer.type !== "group") return { ...layer, id, name };
  return { ...layer, id, name, children: layer.children.map((child) => copyOf(child, doc, taken) as LeafLayer) };
}

const size = (layer: AnimationLayer): number => (layer.type === "group" ? 1 + layer.children.length : 1);

/** S-A07 "Duplicate" (Ctrl D): each copy goes in front of its layer; the copies become the selection. */
export function duplicateLayers(ids: readonly string[]): EditorCommand {
  return command(ids.length > 1 ? "Duplicate layers" : "Duplicate layer", (doc): CommandResult | null => {
    // A layer inside a group that is also being copied goes with its group.
    const places = ids.map((id) => findPlace(doc, id)).filter((p) => p !== null && !(p.parent && ids.includes(p.parent.id)));
    if (places.length === 0) return null;
    if (
      !roomFor(
        doc,
        places.reduce((n, p) => n + size(p!.layer), 0),
      )
    )
      return null;
    const taken = new Set<string>();
    let next = doc;
    const select: string[] = [];
    for (const place of places) {
      const copy = copyOf(place!.layer, doc, taken);
      const now = findPlace(next, place!.layer.id)!;
      next = insertLayer(next, copy, now.parent?.id ?? null, now.index);
      select.push(copy.id);
    }
    return { doc: next, select };
  });
}

/** S-A07 "Delete" (Delete key). A group goes with everything in it. */
export function removeLayers(ids: readonly string[]): EditorCommand {
  return command(ids.length > 1 ? "Delete layers" : "Delete layer", (doc): CommandResult | null => {
    const next = withoutLayers(doc, new Set(ids));
    return next.layers.length === doc.layers.length && ids.every((id) => !findPlace(doc, id)) ? null : { doc: next, select: [] };
  });
}

/**
 * S-A07 "Group" (Ctrl G): puts the selected layers in a new group, in front where the frontmost
 * was, with a box around them all. Groups are one level deep, so a group cannot be put in one.
 */
export function groupLayers(ids: readonly string[], t: number, boxes: LayerBoxes = NO_BOXES): EditorCommand {
  return command("Group layers", (doc): CommandResult | null => {
    const places = ids.map((id) => findPlace(doc, id)).filter((p) => p !== null);
    if (places.length === 0 || places.some((p) => p.layer.type === "group") || !roomFor(doc)) return null;
    // List order, front to back.
    const order = (p: (typeof places)[number]): number => (p.parent ? doc.layers.indexOf(p.parent) + (p.index + 1) / 1000 : p.index);
    places.sort((a, b) => order(a) - order(b));
    /** Each as it is drawn on the stage. */
    const drawn = places.map((p) => rehomed(p.layer, p.parent, null, t, doc, boxes) as LeafLayer);
    let area: { left: number; top: number; right: number; bottom: number } | null = null;
    for (const layer of drawn) {
      if (!isVisual(layer)) continue;
      const b = restBox(layer, t, doc);
      const [left, top, right, bottom] = [b.x, b.y, b.x + b.w, b.y + b.h];
      area = area
        ? { left: Math.min(area.left, left), top: Math.min(area.top, top), right: Math.max(area.right, right), bottom: Math.max(area.bottom, bottom) }
        : { left, top, right, bottom };
    }
    // Only sounds: a box in the middle of the stage.
    area ??= { left: doc.stage.width / 4, top: doc.stage.height / 4, right: (doc.stage.width * 3) / 4, bottom: (doc.stage.height * 3) / 4 };
    const [left, top] = [area.left, area.top];
    const children = drawn.map((layer) => (isVisual(layer) ? shiftPosition(layer, -left, -top) : layer));
    const first = places[0]!;
    const index = first.parent ? doc.layers.indexOf(first.parent) : first.index;
    const id = freshLayerId(doc, "group");
    const groups = doc.layers.filter((l) => l.type === "group").length;
    const group = {
      type: "group",
      id,
      name: groups === 0 ? "Group" : `Group ${groups + 1}`,
      hidden: false,
      locked: false,
      start: 0,
      x: Math.round((area.left + area.right) / 2),
      y: Math.round((area.top + area.bottom) / 2),
      width: Math.round(area.right - area.left),
      height: Math.round(area.bottom - area.top),
      anchor: [0.5, 0.5],
      rotation: 0,
      scale: [1, 1],
      opacity: 1,
      tracks: {},
      presets: [],
      glowStyle: { colour: { theme: "accent" }, size: 24 },
      fit: null,
      // Positions inside the group are measured from its box's top-left corner.
      children,
    } satisfies GroupLayer;
    const without = withoutLayers(doc, new Set(ids));
    // The group goes where the frontmost layer was, counting only what is left in front of it.
    const before = doc.layers.slice(0, index).filter((l) => without.layers.some((w) => w.id === l.id)).length;
    return { doc: insertLayer(without, group, null, before), select: [id] };
  });
}

/**
 * S-A07 "Remove from group": the layer goes in front of its group, where it was on screen. On a
 * group, everything comes out of it (ungroup) and the group goes.
 */
export function removeFromGroup(id: string, t: number, boxes: LayerBoxes = NO_BOXES): EditorCommand {
  return command("Remove from group", (doc): CommandResult | null => {
    const place = findPlace(doc, id);
    if (!place) return null;
    if (place.layer.type === "group") {
      const group = place.layer;
      const out = group.children.map((c) => rehomed(c, group, null, t, doc, boxes));
      const layers = [...doc.layers];
      layers.splice(place.index, 1, ...out);
      return { doc: { ...doc, layers }, select: out.map((l) => l.id) };
    }
    if (!place.parent) return null;
    const out = rehomed(place.layer, place.parent, null, t, doc, boxes);
    const at = doc.layers.indexOf(place.parent);
    const without = withoutLayers(doc, new Set([id]));
    return { doc: insertLayer(without, out, null, at), select: [id] };
  });
}

/**
 * S-A07's drag to reorder: puts a layer at `index` (counted without it) at the top or in a group,
 * keeping it where it is on screen. A group cannot go into a group.
 */
export function moveLayer(id: string, parentId: string | null, index: number, t: number, boxes: LayerBoxes = NO_BOXES): EditorCommand {
  return command("Move layer", (doc): CommandResult | null => {
    const place = findPlace(doc, id);
    if (!place) return null;
    const target = parentId === null ? null : findPlace(doc, parentId);
    if (parentId !== null && (!target || target.layer.type !== "group" || place.layer.type === "group" || target.layer.id === id)) return null;
    const into = target?.layer.type === "group" ? target.layer : null;
    const sameParent = (place.parent?.id ?? null) === parentId;
    const layer = sameParent ? place.layer : rehomed(place.layer, place.parent, into, t, doc, boxes);
    const without = withoutLayers(doc, new Set([id]));
    // Taking the layer out may have removed its emptied group; a target group that is gone cannot take it.
    if (parentId !== null && !findPlace(without, parentId)) return null;
    const next = insertLayer(without, layer, parentId, index);
    if (sameParent && findPlace(next, id)?.index === place.index) return null;
    return { doc: next, select: [id] };
  });
}

/** S-A07 "Bring to front": first in its group or at the top. */
export function bringToFront(id: string, t: number): EditorCommand {
  return { ...moveWithin(id, "front", t), name: "Bring to front" };
}

/** S-A07 "Send to back": last in its group or at the top. */
export function sendToBack(id: string, t: number): EditorCommand {
  return { ...moveWithin(id, "back", t), name: "Send to back" };
}

/** One step forward or back in its list (the keyboard's Alt + arrow, the drag's one-row move). */
export function moveStep(id: string, step: -1 | 1, t: number): EditorCommand {
  return { ...moveWithin(id, step, t), name: "Move layer" };
}

function moveWithin(id: string, where: "front" | "back" | -1 | 1, t: number): EditorCommand {
  return command("Move layer", (doc) => {
    const place = findPlace(doc, id);
    if (!place) return null;
    const length = place.parent ? place.parent.children.length : doc.layers.length;
    const index = where === "front" ? 0 : where === "back" ? length - 1 : Math.max(0, Math.min(length - 1, place.index + where));
    if (index === place.index) return null;
    return moveLayer(id, place.parent?.id ?? null, index, t).run(doc);
  });
}

// ---------- movement (S-A05) ----------

/** Sets one property at the playhead by the editor's rule (a keyframe if it has keyframes). Typing and sliders coalesce. */
export function setProp<P extends Prop>(id: string, prop: P, value: PropValue<P>, t: number): EditorCommand {
  const words: Record<Prop, string> = { position: "Move", scale: "Resize", rotation: "Turn", opacity: "Change opacity" };
  return {
    ...command(
      words[prop],
      (doc) => updateLayer(doc, id, (layer) => (isVisual(layer) ? setPropAt(layer, prop, value, t, keyframesLeft(doc)) : layer)),
      `${prop}:${id}`,
    ),
    note: keyframesFull(id),
  };
}

/** The layers that move when these are moved: a layer its group places moves its group instead; locked layers stay. */
function movers(doc: AnimationDocument, ids: readonly string[]): string[] {
  const out: string[] = [];
  for (const id of ids) {
    const place = findPlace(doc, id);
    if (!place || !isVisual(place.layer)) continue;
    const target = placedByGroup(place.layer, place.parent) && place.parent ? place.parent : place.layer;
    if (target.locked || out.includes(target.id)) continue;
    out.push(target.id);
  }
  return out;
}

/**
 * What the stage's handles do, and the arrow keys: move by [dx, dy] stage px, scale by k, turn by
 * degrees, at the playhead. One undo step per drag; arrow presses in a row coalesce.
 */
export function transformLayers(ids: readonly string[], change: { move?: Vec; scale?: number; rotate?: number }, t: number, coalesce?: string): EditorCommand {
  const name = change.rotate !== undefined ? "Turn" : change.scale !== undefined ? "Resize" : "Move";
  const run = command(
    name,
    (doc) => {
      let next = doc;
      for (const id of movers(doc, ids)) {
        const left = keyframesLeft(next);
        next = updateLayer(next, id, (layer) => {
          if (!isVisual(layer)) return layer;
          let out: VisualLayer = layer;
          if (change.move && (change.move[0] !== 0 || change.move[1] !== 0)) {
            const p = valueAt(layer, "position", t, doc);
            out = setPropAt(out, "position", [p[0] + change.move[0], p[1] + change.move[1]], t, left);
          }
          if (change.scale !== undefined && change.scale !== 1) {
            const s = valueAt(layer, "scale", t, doc);
            out = setPropAt(out, "scale", [s[0] * change.scale, s[1] * change.scale], t, left);
          }
          if (change.rotate !== undefined && change.rotate !== 0) {
            out = setPropAt(out, "rotation", valueAt(layer, "rotation", t, doc) + change.rotate, t, left);
          }
          return out;
        });
      }
      return next;
    },
    coalesce,
  );
  return { ...run, note: (before, after) => keyframesFull(...movers(before, ids))(before, after) };
}

/** S-A05 "Keyframe at 0.60 s" (and S-A06's K key): every property gets a keyframe at t. */
export function addKeyframe(id: string, t: number): EditorCommand {
  return {
    ...command("Add keyframe", (doc) =>
      updateLayer(doc, id, (layer, parent) => (isVisual(layer) ? keyframeAllAt(layer, parent, t, doc, keyframesLeft(doc)) : layer)),
    ),
    note: keyframesFull(id),
  };
}

/** S-A05 "Easing into this point": how the layer arrives at its keyframes at t. */
export function setEasing(id: string, t: number, easing: Easing): EditorCommand {
  return patchLayer("Change easing", id, (layer) => (isVisual(layer) ? withEasingAt(layer, t, easing) : layer));
}
