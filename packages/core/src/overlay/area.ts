/**
 * The overlay's saved state, in the `overlay-layout` settings area: the canvas, every layout
 * (decision record 47) with its widgets and their settings, which scenes show which, and the audio
 * levels. (The `overlay` area is the overlay server's port.) Ducks are live, not settings: they are
 * never saved.
 *
 * Version 2 added the two animation stages (alerts and effects lanes), covering the whole canvas,
 * which alerts and command reactions play on. A layout saved by version 1 gains them.
 *
 * Version 3 is one overlay with a layout for each scene. The one layout there was becomes "Main", the
 * default, unchanged. Its views (S-O05) are kept in `oldViews` until their OBS sources are swapped
 * (S-O22): a view's page goes on showing what it showed.
 *
 * Version 4 (decision 61) gives each layout an address number, `/overlay/<number>`, which a rename keeps
 * and no other layout is ever given (`nextNumber`). An overlay from before keeps the one shared source
 * (`perLayout` false) until the streamer says yes to the swap (S-O22); a new install has a source for each
 * layout from the start, and its first layout has just Alerts.
 *
 * Decision 77 added layout groups and games, all optional, so version 4 stays: a file without them is Default, with no
 * game. A group or game that can't be read is left out, and costs nothing else (`readable`).
 *
 * A widget of a kind that has gone (GONE_TYPE) is left out as any version is read, so the rest of the file opens.
 */
import {
  DEFAULT_LAYOUT_GROUP,
  DEFAULT_LAYOUT_GROUP_NAME,
  GAME_LAYOUT_LIMITS,
  parseOverlaySaved,
  savedGameLayoutSchema,
  savedGroupInUseSchema,
  savedLayoutGroupSchema,
  unfitSettings,
  type OverlaySaved,
  type PlayerWidget,
  type SavedGameLayout,
  type SavedLayoutGroup,
} from "@showsteward/protocol";
import { defineArea } from "../settings/index.js";
import { justAlerts } from "./everything.js";
import { allGroups, everyLayout, mapLayouts, settled, withGroups } from "./groups.js";
import { numbered } from "./numbers.js";

const CANVAS = { width: 1920, height: 1080 };

/** The first layout's id. */
export const MAIN_LAYOUT = "main";

export type OverlaySettings = OverlaySaved;
export type SavedLayout = OverlaySettings["layouts"][number];
export type SceneLayout = OverlaySettings["scenes"][number];
export type OldViews = NonNullable<OverlaySettings["oldViews"]>;

/** The animation stages every layout starts with: whole canvas, alerts behind effects, both above chat. */
export const ANIMATION_STAGE_WIDGETS: readonly PlayerWidget[] = [
  { id: "alert-animations", type: "animation-stage", x: 0, y: 0, ...CANVAS, layer: 10, visible: true, props: { lane: "alerts" } },
  { id: "effect-animations", type: "animation-stage", x: 0, y: 0, ...CANVAS, layer: 11, visible: true, props: { lane: "effects" } },
];

const AUDIO = { master: 1, buses: { alerts: 1, effects: 1, music: 1, voice: 1 }, ducks: [] };

const oneLayout = (widgets: PlayerWidget[], perLayout: boolean): OverlaySettings => ({
  canvas: CANVAS,
  layouts: [{ id: MAIN_LAYOUT, name: "Main", widgets, number: 1 }],
  defaultLayout: MAIN_LAYOUT,
  scenes: [],
  audio: AUDIO,
  nextNumber: 2,
  perLayout,
});

/** The first layout on a new install: just Alerts (decision 61), with a source of its own in OBS. */
export const DEFAULT_OVERLAY_SETTINGS: OverlaySettings = oneLayout(justAlerts({ canvas: CANVAS, layouts: [], defaultLayout: MAIN_LAYOUT }), true);

/** What an overlay nobody had changed held before that: alerts and effects across the canvas, and chat bottom left. */
export const FORMER_OVERLAY_SETTINGS: OverlaySettings = oneLayout(
  [...ANIMATION_STAGE_WIDGETS, { id: "chat", type: "chat", x: 48, y: 486, width: 900, height: 540, layer: 5, visible: true, props: {} }],
  false,
);

/** Text alerts, the plain text cards from before alerts had animations: removed 2026-12-24 (decision 72). Only a file from before has one. */
const GONE_TYPE = "alert-stage";

/** What was left out of a widget as the overlay was read: a setting, by name and never what it held, or (null) the whole widget. */
export interface WidgetLeftOut {
  readonly widget: string;
  readonly type: string;
  readonly setting: string | null;
}
/** Decision 77: a layout group or a game that can't be read, by its id. */
export interface GroupLeftOut {
  readonly what: "layout group" | "game";
  readonly id: string;
}
export type LeftOut = WidgetLeftOut | GroupLeftOut;
const leftOutListeners = new Set<(left: LeftOut) => void>();
/** Hears of everything left out, from any file that is read (the saved overlay, a set-up, a profile). The area itself has nowhere to log. */
export function onLeftOut(listener: (left: LeftOut) => void): () => void {
  leftOutListeners.add(listener);
  return () => void leftOutListeners.delete(listener);
}
const tell = (left: LeftOut): void => {
  for (const listener of leftOutListeners) listener(left);
};
const tellLeftOut = ({ id: widget, type }: PlayerWidget, setting: string | null): void => tell({ widget, type, setting });

/**
 * The widget without the settings its type can't use, which go back to their defaults: one wrong value must cost
 * neither the widget nor the layout. The same widget when all of them fit.
 */
function fitted(widget: PlayerWidget): PlayerWidget {
  const unfit = unfitSettings(widget.type, widget.props);
  if (unfit.length === 0) return widget;
  for (const setting of unfit) tellLeftOut(widget, setting);
  return { ...widget, props: Object.fromEntries(Object.entries(widget.props).filter(([key]) => !unfit.includes(key))) };
}

/** The widgets that can be used, each with the settings that can. */
const usable = (widgets: readonly PlayerWidget[]): PlayerWidget[] =>
  widgets.flatMap((widget) => {
    if (widget.type !== GONE_TYPE) return [fitted(widget)];
    tellLeftOut(widget, null);
    return [];
  });

type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj => typeof v === "object" && v !== null && !Array.isArray(v);
const idIn = (v: unknown): string => (isObj(v) && typeof v.id === "string" ? v.id.slice(0, 40) : "?");

/**
 * The file with only the layout groups and games in it that can be read (decision 77): one that can't is left out and
 * said, and never costs the overlay. The layouts in use are always kept: with no Default beside them, they are Default.
 */
function readable(data: unknown): unknown {
  if (!isObj(data)) return data;
  const { group, groups, games, game, themeWithoutGame, ...rest } = data;
  const list = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);
  const layoutIds = new Set(list(rest.layouts).map(idIn));
  const kept = new Map<string, SavedLayoutGroup>();
  for (const one of list(groups)) {
    const read = savedLayoutGroupSchema.safeParse(one);
    if (!read.success || kept.has(read.data.id) || kept.size >= GAME_LAYOUT_LIMITS.groups || read.data.layouts.some((l) => layoutIds.has(l.id))) {
      tell({ what: "layout group", id: idIn(one) });
      continue;
    }
    for (const l of read.data.layouts) layoutIds.add(l.id);
    kept.set(read.data.id, read.data.id === DEFAULT_LAYOUT_GROUP ? { ...read.data, name: DEFAULT_LAYOUT_GROUP_NAME } : read.data);
  }
  let inUse: { id: string; name: string } | null = null;
  if (kept.has(DEFAULT_LAYOUT_GROUP)) {
    const read = savedGroupInUseSchema.safeParse(group);
    // Named by nothing, or by another's name: kept all the same, under a name of its own.
    inUse = read.success && !kept.has(read.data.id) ? read.data : { id: "g-unnamed", name: "Unnamed layouts" };
    if (!read.success) tell({ what: "layout group", id: idIn(group) });
  }
  const known = new Map<string, SavedGameLayout>();
  for (const one of list(games)) {
    const read = savedGameLayoutSchema.safeParse(one);
    if (!read.success || known.has(read.data.id) || known.size >= GAME_LAYOUT_LIMITS.games) tell({ what: "game", id: idIn(one) });
    else known.set(read.data.id, read.data.group === DEFAULT_LAYOUT_GROUP ? { ...read.data, group: null } : read.data);
  }
  const picked = typeof game === "string" && known.has(game);
  return {
    ...rest,
    ...(inUse ? { group: inUse } : {}),
    ...(kept.size > 0 ? { groups: [...kept.values()] } : {}),
    ...(known.size > 0 ? { games: [...known.values()] } : {}),
    ...(picked ? { game } : {}),
    ...(picked && typeof themeWithoutGame === "string" && THEME_ID.test(themeWithoutGame) ? { themeWithoutGame } : {}),
  };
}
const THEME_ID = /^[a-z0-9][a-z0-9-]{0,39}$/;

/** A group whose default layout and scenes are about layouts it has, and whose widgets can be used. */
function wholeGroup(group: SavedLayoutGroup): SavedLayoutGroup {
  const ids = new Set(group.layouts.map((l) => l.id));
  return {
    ...group,
    layouts: group.layouts.map((l) => ({ ...l, widgets: usable(l.widgets) })),
    defaultLayout: ids.has(group.defaultLayout) ? group.defaultLayout : group.layouts[0]!.id,
    scenes: group.scenes.filter((s) => s.layout === null || ids.has(s.layout)),
  };
}

/**
 * Checks the saved overlay, drops anything live (ducks), scenes whose layout has gone, and widgets and their settings
 * that can't be used; puts the layouts of the game in use on top, and gives every layout its address number. Throws with a plain reason.
 */
export function parseOverlaySettings(data: unknown): OverlaySettings {
  const parsed = parseOverlaySaved(readable(data));
  if (!parsed.ok) throw new Error(parsed.error);
  const { oldViews } = parsed.value;
  const state: OverlaySaved = {
    ...parsed.value,
    ...(oldViews ? { oldViews: { ...oldViews, views: oldViews.views.map((v) => ({ ...v, widgets: usable(v.widgets) })) } } : {}),
    ...(parsed.value.audio ? { audio: { ...parsed.value.audio, ducks: [] } } : {}),
  };
  return numbered(settled(withGroups(state, allGroups(state).map(wholeGroup))));
}

/** Why a change to the saved overlay can't be kept; null when it can. Reading leaves out a group that is wrong: a change that would make one is refused. */
export function changeProblem(next: OverlaySettings): string | null {
  const parsed = parseOverlaySaved(next);
  if (!parsed.ok) return parsed.error;
  const ids = everyLayout(next).map((l) => l.id);
  if (new Set(ids).size !== ids.length) return "two layouts have the same id";
  const groups = allGroups(next).map((g) => g.id);
  return new Set(groups).size === groups.length && groups.includes(DEFAULT_LAYOUT_GROUP) ? null : "two layout groups have the same id";
}

/**
 * Version 1 to 2: adds an animation stage for each lane the layout has none for, sized to its
 * canvas, and puts the alerts one in the "alerts" view. Nothing already there changes.
 */
export function addAnimationStages(data: unknown): unknown {
  if (!isObj(data) || !isObj(data.layout) || !Array.isArray(data.layout.widgets)) return data;
  const layout = data.layout;
  const widgets = layout.widgets as unknown[];
  const canvas = isObj(layout.canvas) ? layout.canvas : CANVAS;
  const ids = new Set(widgets.map((w) => (isObj(w) ? w.id : undefined)));
  const hasLane = (lane: string) =>
    widgets.some((w) => isObj(w) && w.type === "animation-stage" && ((isObj(w.props) ? w.props.lane : undefined) ?? "alerts") === lane);
  const added: Obj[] = [];
  for (const stage of ANIMATION_STAGE_WIDGETS) {
    const lane = stage.props.lane as string;
    if (hasLane(lane)) continue;
    let id = stage.id;
    for (let n = 2; ids.has(id); n++) id = `${stage.id}-${n}`;
    ids.add(id);
    added.push({ ...stage, id, width: canvas.width ?? CANVAS.width, height: canvas.height ?? CANVAS.height });
  }
  const views = isObj(layout.views) ? { ...layout.views } : layout.views;
  const alertsStage = added.find((w) => isObj(w.props) && w.props.lane === "alerts");
  if (alertsStage && isObj(views) && isObj(views.alerts) && Array.isArray(views.alerts.widgets)) {
    views.alerts = { ...views.alerts, widgets: [...(views.alerts.widgets as unknown[]), alertsStage.id] };
  }
  return { ...data, layout: { ...layout, widgets: [...widgets, ...added], views } };
}

const STARTER_TYPES: Readonly<Record<string, readonly unknown[]>> = { alerts: ["animation-stage", GONE_TYPE], chat: ["chat"] };

/** Version 2 to 3: the one layout becomes "Main", the default, as it is; its views are set aside, each with the widgets it showed. */
export function layoutsFromOne(data: unknown): unknown {
  if (!isObj(data) || !isObj(data.layout) || !Array.isArray(data.layout.widgets)) return data;
  const { layout, audio } = data;
  const widgets = (layout.widgets as unknown[]).filter(isObj);
  const views = Object.entries(isObj(layout.views) ? layout.views : {}).flatMap(([name, view]) => {
    if (!isObj(view) || !Array.isArray(view.widgets)) return [];
    const ids = view.widgets as unknown[];
    const shown = widgets.filter((w) => ids.includes(w.id));
    const starter = Object.hasOwn(STARTER_TYPES, name) && shown.every((w) => STARTER_TYPES[name]!.includes(w.type));
    return [{ name, widgets: shown, ...(view.region !== undefined ? { region: view.region } : {}), ...(starter ? { starter: true } : {}) }];
  });
  return {
    canvas: layout.canvas ?? CANVAS,
    layouts: [{ id: MAIN_LAYOUT, name: "Main", widgets: layout.widgets }],
    defaultLayout: MAIN_LAYOUT,
    scenes: [],
    ...(audio !== undefined ? { audio } : {}),
    ...(views.length > 0 ? { oldViews: { views } } : {}),
  };
}

/**
 * An overlay from a file or a backup, to take the place of this one: a countdown in it runs only if it is
 * running now, and old views are swapped in OBS by themselves only if that is waited for now.
 */
export function withoutStarting(next: OverlaySettings, now: OverlaySettings): OverlaySettings {
  const ends = new Map(everyLayout(now).flatMap((l) => l.widgets.filter((w) => w.type === "countdown").map((w) => [w.id, w.props] as const)));
  const asNow = (w: PlayerWidget): PlayerWidget => {
    const { endsAt = null, startedAt = null } = ends.get(w.id) ?? {};
    return w.type !== "countdown" || (w.props.endsAt ?? null) === endsAt ? w : { ...w, props: { ...w.props, endsAt, startedAt } };
  };
  const { oldViews } = next;
  // Whether OBS has a source for each layout is about the OBS on this PC, not the file's.
  const { swap } = now;
  return {
    ...mapLayouts(next, (l) => ({ ...l, widgets: l.widgets.map(asNow) })),
    ...(oldViews?.waiting && !now.oldViews?.waiting ? { oldViews: { ...oldViews, waiting: false } } : {}),
    perLayout: now.perLayout,
    ...(swap ? { swap } : {}),
  };
}

export const overlayLayoutArea = defineArea<OverlaySettings>({
  name: "overlay-layout",
  version: 4,
  defaults: DEFAULT_OVERLAY_SETTINGS,
  parse: parseOverlaySettings,
  migrations: [
    { from: 1, migrate: addAnimationStages },
    { from: 2, migrate: layoutsFromOne },
    // Numbers are given as it is read; an overlay from before keeps the one shared source until the swap.
    { from: 3, migrate: (data) => (isObj(data) ? { ...data, perLayout: false } : data) },
  ],
  keepRunning: withoutStarting,
});
