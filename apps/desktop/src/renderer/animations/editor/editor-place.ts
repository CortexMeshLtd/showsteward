/**
 * A layer taken out of a group, put in one, or moved between two, kept where and how it is drawn
 * (S-A07 "Remove from group", "Group" and the drag to reorder). A group moves, scales and turns
 * everything in it, and may place a layer itself (attached to its box, or a line of text flowing in
 * it); what it has placed comes from the stage's own measurements. Pure.
 */
import { ANIMATION_LIMITS, type AnimationDocument, type AnimationLayer, type GroupLayer, type VisualLayer } from "@showsteward/protocol";
import { sampleLayer, type Rect, type TrackFrame, type Vec } from "@showsteward/player";
import { isVisual, placedByGroup } from "./editor-model.js";

/** Where the stage has laid out each layer, by id (the player's layout report). */
export type LayerBoxes = ReadonlyMap<string, Rect>;
export const NO_BOXES: LayerBoxes = new Map();

/** How a group draws what is in it at one moment: a point in its box, and the point on the stage. */
interface Space {
  readonly toStage: (p: Vec) => Vec;
  readonly toBox: (p: Vec) => Vec;
  /** The same without the place: for a distance moved. */
  readonly turnOut: (v: Vec) => Vec;
  readonly turnIn: (v: Vec) => Vec;
  readonly scale: Vec;
  readonly rotation: number;
  readonly opacity: number;
}

const STAGE: Space = {
  toStage: (p) => p,
  toBox: (p) => p,
  turnOut: (v) => v,
  turnIn: (v) => v,
  scale: [1, 1],
  rotation: 0,
  opacity: 1,
};

/** A scale to work with: at a moment the group is drawn with no size (before it pops in), its resting one. */
const usable = (now: number, rest: number): number => (Math.abs(now) > 1e-3 ? now : Math.abs(rest) > 1e-3 ? rest : 1);

function spaceOf(group: GroupLayer | null, t: number, doc: AnimationDocument, boxes: LayerBoxes): Space {
  if (!group) return STAGE;
  const f = sampleLayer(group, t, doc);
  // Only a group that fits its words is drawn at another size than its own.
  const box = group.fit ? (boxes.get(group.id) ?? group) : group;
  const at: Vec = [f.position[0] + f.offset[0], f.position[1] + f.offset[1]];
  const anchor: Vec = [f.anchor[0] * box.width, f.anchor[1] * box.height];
  const scale: Vec = [usable(f.scale[0], group.scale[0]), usable(f.scale[1], group.scale[1])];
  const a = (f.rotation * Math.PI) / 180;
  const [cos, sin] = [Math.cos(a), Math.sin(a)];
  const turnOut = ([x, y]: Vec): Vec => [x * scale[0] * cos - y * scale[1] * sin, x * scale[0] * sin + y * scale[1] * cos];
  const turnIn = ([x, y]: Vec): Vec => [(x * cos + y * sin) / scale[0], (y * cos - x * sin) / scale[1]];
  return {
    toStage: (p) => {
      const v = turnOut([p[0] - anchor[0], p[1] - anchor[1]]);
      return [at[0] + v[0], at[1] + v[1]];
    },
    toBox: (p) => {
      const v = turnIn([p[0] - at[0], p[1] - at[1]]);
      return [v[0] + anchor[0], v[1] + anchor[1]];
    },
    turnOut,
    turnIn,
    scale,
    rotation: f.rotation,
    // The group's one value: at the playhead it may be part way through fading.
    opacity: group.opacity,
  };
}

const round = (v: number, places = 2): number => Math.round(v * 10 ** places) / 10 ** places;
const within = (v: number, most: number): number => Math.min(most, Math.max(-most, v));
const point = ([x, y]: Vec): [number, number] => [round(within(x, ANIMATION_LIMITS.maxCoordinate)), round(within(y, ANIMATION_LIMITS.maxCoordinate))];

/** A layer its group placed, with the place and size it was given as its own. */
function loosened<L extends VisualLayer>(layer: L, parent: GroupLayer | null, boxes: LayerBoxes): L {
  if (layer.type === "group") return layer;
  const box = placedByGroup(layer, parent) ? boxes.get(layer.id) : undefined;
  return {
    ...layer,
    ...(box ? { x: round(box.x), y: round(box.y), width: round(box.width), height: round(box.height) } : {}),
    attach: null,
    ...(layer.type === "text" ? { flow: false } : {}),
  };
}

/**
 * The layer as it must be in `to` (null: the top of the list) to be drawn where it is drawn in
 * `from`, at time t. Its own movement comes along, scaled and turned the same way.
 */
export function rehomed(
  layer: AnimationLayer,
  from: GroupLayer | null,
  to: GroupLayer | null,
  t: number,
  doc: AnimationDocument,
  boxes: LayerBoxes = NO_BOXES,
): AnimationLayer {
  if (!isVisual(layer) || layer.type === "group") return layer;
  const out = spaceOf(from, t, doc, boxes);
  const into = spaceOf(to, t, doc, boxes);
  const own = loosened(layer, from, boxes);
  const place = (p: Vec): [number, number] => point(into.toBox(out.toStage(p)));
  const distance = (v: Vec): [number, number] => point(into.turnIn(out.turnOut(v)));
  const size = (v: Vec): [number, number] => [
    round(within((v[0] * out.scale[0]) / into.scale[0], 20), 4),
    round(within((v[1] * out.scale[1]) / into.scale[1], 20), 4),
  ];
  const turn = (v: number): number => round(v + out.rotation - into.rotation);
  const seen = (v: number): number => round(Math.min(1, Math.max(0, (v * out.opacity) / (into.opacity || 1))), 3);
  const frames = <V>(track: readonly TrackFrame<V>[] | undefined, change: (v: V) => V) => track?.map((f) => ({ ...f, value: change(f.value) }));
  const [x, y] = place([own.x, own.y]);
  const tracks = { ...own.tracks };
  if (tracks.position) tracks.position = frames<Vec>(tracks.position, place) as typeof tracks.position;
  if (tracks.offset) tracks.offset = frames<Vec>(tracks.offset, distance) as typeof tracks.offset;
  if (tracks.scale) tracks.scale = frames<Vec>(tracks.scale, size) as typeof tracks.scale;
  if (tracks.rotation) tracks.rotation = frames(tracks.rotation, turn)!;
  if (tracks.opacity) tracks.opacity = frames(tracks.opacity, seen)!;
  return { ...own, x, y, scale: size(own.scale), rotation: turn(own.rotation), opacity: seen(own.opacity), tracks };
}
