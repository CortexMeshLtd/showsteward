/**
 * Intermission V1's pages, as layouts (decision record 59; W-27, S-49). V1 showed four pages as
 * browser sources in OBS: events, commands, chat and music. Each scene that showed them gets a layout
 * with ShowSteward's widgets at the same places and sizes: Events becomes the alerts' stage, Commands
 * the effects' stage (no name tag, as in V1), Chat ShowSteward's chat with V1's settings (16 lines,
 * never fades, shows commands, names in each viewer's colour), and Music "Now playing". Scenes with the
 * same pages in the same places share one layout, named after the first. Pure: the importer reads OBS
 * and saves.
 */
import { OVERLAY_LAYOUT_LIMITS, layoutNameProblem, type PlayerWidget, type V1Page } from "@showsteward/protocol";
import type { OverlaySettings, SceneLayout } from "./area.js";
import { addLayoutScenes, createLayout, layoutOf, sceneRows, sharedId, withWidgets, type ObsSceneRef, type SceneRef } from "./layouts.js";

export interface V1Box {
  page: V1Page;
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface V1SceneBoxes extends SceneRef {
  readonly uuid: string;
  /** On the overlay's canvas. */
  boxes: readonly V1Box[];
  /** What the widgets can't copy in this scene. */
  notes: readonly string[];
}

export interface V1PlaceGroup {
  key: string;
  /** The first scene's name. */
  name: string;
  scenes: { name: string; uuid: string }[];
  boxes: V1Box[];
  notes: string[];
}

const PAGE_ORDER: readonly V1Page[] = ["events", "commands", "chat", "music"];
const round = (n: number): number => Math.round(n);
const keyOf = (boxes: readonly V1Box[]): string =>
  [...boxes]
    .sort((a, b) => PAGE_ORDER.indexOf(a.page) - PAGE_ORDER.indexOf(b.page) || a.x - b.x || a.y - b.y)
    .map((b) => `${b.page}:${round(b.x)},${round(b.y)},${round(b.width)}x${round(b.height)}`)
    .join("|");

/** Scenes with the same pages in the same places, together, in the order given (OBS's, top first). */
export function groupV1Scenes(scenes: readonly V1SceneBoxes[]): V1PlaceGroup[] {
  const groups = new Map<string, V1PlaceGroup>();
  for (const scene of scenes) {
    if (scene.boxes.length === 0) continue;
    const key = keyOf(scene.boxes);
    const group = groups.get(key);
    if (group) {
      group.scenes.push({ name: scene.name, uuid: scene.uuid });
      for (const note of scene.notes) if (!group.notes.includes(note)) group.notes.push(note);
    } else
      groups.set(key, {
        key: `g${groups.size + 1}`,
        name: scene.name,
        scenes: [{ name: scene.name, uuid: scene.uuid }],
        boxes: scene.boxes.map((b) => ({ ...b, x: round(b.x), y: round(b.y), width: round(b.width), height: round(b.height) })),
        notes: [...scene.notes],
      });
  }
  return [...groups.values()];
}

/** The box covers the whole canvas (give or take a pixel or two). */
export const wholeCanvas = (box: Pick<V1Box, "x" | "y" | "width" | "height">, canvas: { width: number; height: number }): boolean =>
  Math.abs(box.x) <= 2 && Math.abs(box.y) <= 2 && Math.abs(box.width - canvas.width) <= 4 && Math.abs(box.height - canvas.height) <= 4;

/** A free layout name: the scene's, else with " (V1)" after it, else numbered. */
export function freeV1LayoutName(state: Pick<OverlaySettings, "layouts">, name: string, given: readonly string[] = []): string {
  const taken = (n: string): boolean => layoutNameProblem(n, state.layouts) !== null || given.some((g) => g.trim().toLowerCase() === n.trim().toLowerCase());
  const max = OVERLAY_LAYOUT_LIMITS.name;
  const plain = name.trim().slice(0, max) || "V1";
  if (!taken(plain)) return plain;
  const v1 = `${plain.slice(0, max - 5).trimEnd()} (V1)`;
  if (!taken(v1)) return v1;
  for (let n = 2; ; n++) {
    const end = ` (V1 ${n})`;
    const next = `${plain.slice(0, max - end.length).trimEnd()}${end}`;
    if (!taken(next)) return next;
  }
}

/** The widgets for one layout: only what V1 had there. A scene without V1's commands page shows no effects (the stage is there, hidden). */
export function v1Widgets(state: OverlaySettings, layout: string, boxes: readonly V1Box[]): PlayerWidget[] {
  const canvas = state.canvas;
  const at = (b: V1Box | undefined) =>
    b ? { x: round(b.x), y: round(b.y), width: Math.max(1, round(b.width)), height: Math.max(1, round(b.height)) } : { x: 0, y: 0, ...canvas };
  const box = (page: V1Page): V1Box | undefined => boxes.find((b) => b.page === page);
  const id = (type: string, fallback: string, lane?: string): string => sharedId(state, layout, type, lane) ?? fallback;
  const out: PlayerWidget[] = [];
  const events = box("events");
  if (events)
    out.push({
      id: id("animation-stage", "alert-animations", "alerts"),
      type: "animation-stage",
      ...at(events),
      layer: 10,
      visible: true,
      props: { lane: "alerts" },
    });
  const commands = box("commands");
  out.push({
    id: id("animation-stage", "effect-animations", "effects"),
    type: "animation-stage",
    ...at(commands),
    layer: 11,
    visible: commands !== undefined,
    props: { lane: "effects", nameTag: false },
  });
  const chat = box("chat");
  if (chat)
    out.push({
      id: id("chat", "chat"),
      type: "chat",
      ...at(chat),
      layer: 5,
      visible: true,
      props: { maxLines: 16, fadeAfterSeconds: 0, hideCommands: false, nameColours: "viewer" },
    });
  const music = box("music");
  if (music) out.push({ id: id("now-playing", "now-playing"), type: "now-playing", ...at(music), layer: 3, visible: true, props: {} });
  return out;
}

export interface V1LayoutToMake {
  id: string;
  name: string;
  boxes: readonly V1Box[];
  scenes: readonly SceneRef[];
}

/** Each layout made, with its widgets, and its scenes moved to it. */
export function placeV1Layouts(state: OverlaySettings, layouts: readonly V1LayoutToMake[], obs: readonly ObsSceneRef[]): OverlaySettings {
  let next = state;
  for (const l of layouts) {
    next = createLayout(next, l.id, l.name, { kind: "empty" });
    const widgets = v1Widgets(next, l.id, l.boxes);
    next = withWidgets(next, l.id, () => widgets);
    if (l.scenes.length > 0) next = addLayoutScenes(next, l.id, l.scenes, obs);
  }
  return next;
}

/** The layout each of these scenes shows now: its own, or null for the default. */
export function sceneLayoutNow(state: OverlaySettings, scene: SceneRef, obs: readonly ObsSceneRef[]): string | null {
  const row = sceneRows(state, obs).find((r) => (scene.uuid !== null && r.uuid !== null ? r.uuid === scene.uuid : r.name === scene.name));
  const id = row?.given?.layout ?? null;
  return id !== null && state.layouts.some((l) => l.id === id) ? id : null;
}

/**
 * Takes the layouts out again, and puts each scene the import moved back on the layout it showed
 * before (S-30-v1-out), when that layout is still there and the scene still shows the import's.
 * A layout changed since (`keep`) stays, with its scenes.
 */
export function unplaceV1Layouts(
  state: OverlaySettings,
  made: readonly string[],
  before: readonly { scene: SceneRef; layout: string | null }[],
  keep: ReadonlySet<string>,
): OverlaySettings {
  const going = new Set(made.filter((id) => !keep.has(id) && state.layouts.some((l) => l.id === id)));
  if (going.size === 0) return state;
  const back = new Map<string, SceneLayout>();
  for (const { scene, layout } of before) {
    const now = state.scenes.find((s) => (scene.uuid !== null && s.uuid !== null ? s.uuid === scene.uuid : s.name === scene.name));
    // The first "before" of a scene is the earliest: one from a later import that placed it again is the import's own (IMP5-3).
    if (!now || now.layout === null || !going.has(now.layout) || back.has(now.uuid ?? now.name)) continue;
    const there = layout !== null && state.layouts.some((l) => l.id === layout) && !going.has(layout) ? layout : null;
    back.set(now.uuid ?? now.name, { uuid: now.uuid, name: now.name, layout: there });
  }
  const scenes = state.scenes.flatMap((s): SceneLayout[] => {
    const moved = back.get(s.uuid ?? s.name);
    if (moved) return moved.layout === null ? [] : [moved];
    return s.layout !== null && going.has(s.layout) ? [] : [s];
  });
  const layouts = state.layouts.filter((l) => !going.has(l.id));
  const defaultLayout = going.has(state.defaultLayout) ? (layouts[0]?.id ?? state.defaultLayout) : state.defaultLayout;
  return { ...state, layouts, scenes, defaultLayout };
}

/** A mark of a layout as the import left it: its name and widgets. */
export function layoutPrint(state: OverlaySettings, id: string): string | null {
  if (!state.layouts.some((l) => l.id === id)) return null;
  const l = layoutOf(state, id);
  return JSON.stringify([l.name, l.widgets]);
}
