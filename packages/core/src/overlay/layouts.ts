/**
 * Layouts and scenes, pure (decision records 47 and 61; S-O19 to S-O22, S-O28): which layout a scene shows,
 * giving scenes to a layout, making, copying and deleting layouts, copying one widget to others, and what
 * is the same in every layout.
 *
 * Once each layout has its own source in OBS (`perLayout`, decision 61), a scene with no layout of its
 * own has no overlay: a scene that loses its layout (unticked on another layout, or its layout deleted)
 * is given the default layout outright, and unticking a scene on the default layout leaves it with none.
 * Before that, a scene with none of its own shows the default, as the one shared source did.
 *
 * A widget's id is who it is: the same id in two layouts is one widget to the overlay page, which
 * keeps it going when the scene changes. What it shows (`SHARED_PROPS`) is therefore kept the same in
 * every layout that has it, while its place and settings are each layout's own. Goal bars set to another
 * currency, or to count something else, are goals of their own (`showsTheSame`). That goes for the layouts
 * of every group (decision 77); all else here is about the group in use, which groups.ts's `inGroup` makes
 * the one a change is for.
 */
import {
  layoutNameProblem,
  OVERLAY_LAYOUT_LIMITS,
  putBack,
  showsTheSame,
  widgetTypeOf,
  type OverlayLayoutRemoved,
  type OverlayLayoutStart,
  type PlayerLayout,
  type PlayerState,
  type PlayerWidget,
  type WidgetType,
} from "@showsteward/protocol";
import type { OverlaySettings, SavedLayout, SceneLayout } from "./area.js";
import { OverlayError } from "./errors.js";
import { justAlerts } from "./everything.js";
import { allGroups, copyNameOf, everyLayout, mapLayouts, swapTo, withGroups } from "./groups.js";
import { nextNumberOf, numberOf } from "./numbers.js";

export interface SceneRef {
  readonly name: string;
  readonly uuid: string | null;
}
/** A scene as OBS has it. */
export interface ObsSceneRef {
  readonly name: string;
  readonly uuid: string;
}

// ---------------------------------------------------------------- what is shared

/** What a widget shows, as against how: kept the same wherever the widget is. */
const SHARED_PROPS: Readonly<Record<string, readonly string[]>> = { countdown: ["endsAt", "startedAt"], goal: ["current"] } satisfies Partial<
  Record<WidgetType, string[]>
>;

const livePart = (w: PlayerWidget): Record<string, unknown> =>
  Object.fromEntries((SHARED_PROPS[w.type] ?? []).filter((key) => Object.hasOwn(w.props, key)).map((key) => [key, w.props[key]]));
const withoutLive = (w: PlayerWidget): Record<string, unknown> =>
  Object.fromEntries(Object.entries(w.props).filter(([key]) => !(SHARED_PROPS[w.type] ?? []).includes(key)));

/** `widget`, about to be put in a layout, showing what the same one in these layouts shows now. */
function inStep(layouts: readonly SavedLayout[], widget: PlayerWidget): PlayerWidget {
  if (!SHARED_PROPS[widget.type]) return widget;
  const same = layouts.flatMap((l) => l.widgets).find((w) => showsTheSame(w, widget));
  return same ? { ...widget, props: { ...withoutLive(widget), ...livePart(same) } } : widget;
}

/** A widget brought back or added shows what the same one in another layout shows now, not what it did when it was removed. */
export const inStepWith = (state: OverlaySettings, widget: PlayerWidget): PlayerWidget => inStep(everyLayout(state), widget);

/**
 * Puts a changed widget in place of the one with its id. What it shows goes to the same one everywhere
 * else. A goal bar that becomes the same goal as another layout's takes that one's amount, so nobody's
 * money is written over; one that becomes a goal of its own leaves the others theirs.
 */
export function replaceWidget(state: OverlaySettings, layout: string, widget: PlayerWidget): OverlaySettings {
  const was = layoutOf(state, layout).widgets.find((w) => w.id === widget.id);
  const joins = was !== undefined && !showsTheSame(was, widget);
  const others = everyLayout(state).filter((l) => l.id !== layout);
  const put = joins ? inStep(others, widget) : widget;
  return shareLive(
    withWidgets(state, layout, (widgets) => widgets.map((w) => (w.id === put.id ? put : w))),
    put,
  );
}

/** The overlay with what `widget` shows put into the same widget in every other layout, and in the old views. */
function shareLive(state: OverlaySettings, widget: PlayerWidget): OverlaySettings {
  if (!SHARED_PROPS[widget.type]) return state;
  const live = livePart(widget);
  const sync = (w: PlayerWidget): PlayerWidget =>
    showsTheSame(w, widget) && JSON.stringify(livePart(w)) !== JSON.stringify(live) ? { ...w, props: { ...withoutLive(w), ...live } } : w;
  return {
    ...mapLayouts(state, (l) => ({ ...l, widgets: l.widgets.map(sync) })),
    ...(state.oldViews ? { oldViews: { ...state.oldViews, views: state.oldViews.views.map((v) => ({ ...v, widgets: v.widgets.map(sync) })) } } : {}),
  };
}

// ---------------------------------------------------------------- layouts

export function layoutOf(state: OverlaySettings, id: string): SavedLayout {
  const layout = state.layouts.find((l) => l.id === id);
  if (!layout) throw new OverlayError("unknown-layout", "That layout is not there any more. It may have been deleted in another window.");
  return layout;
}

export const playerLayoutOf = (state: OverlaySettings, layout: SavedLayout): PlayerLayout => ({
  id: layout.id,
  canvas: state.canvas,
  widgets: layout.widgets,
});

/** What the page is sent: the layout showing, the sound levels, and the views whose old sources are still in OBS. */
export function playerStateOf(state: OverlaySettings, showing: string): PlayerState {
  const layout = state.layouts.find((l) => l.id === showing) ?? layoutOf(state, state.defaultLayout);
  const views = state.oldViews?.views ?? [];
  return {
    layout: playerLayoutOf(state, layout),
    ...(state.audio ? { audio: state.audio } : {}),
    ...(views.length > 0
      ? { oldViews: Object.fromEntries(views.map((v) => [v.name, { widgets: v.widgets, ...(v.region ? { region: v.region } : {}) }])) }
      : {}),
  };
}

/** Changes one layout's widgets. */
export function withWidgets(state: OverlaySettings, id: string, change: (widgets: PlayerWidget[]) => PlayerWidget[]): OverlaySettings {
  layoutOf(state, id);
  return { ...state, layouts: state.layouts.map((l) => (l.id === id ? { ...l, widgets: change(l.widgets) } : l)) };
}

const isStage = (w: PlayerWidget): boolean => w.type === "animation-stage";
const laneOf = (w: PlayerWidget): unknown => w.props.lane ?? "alerts";

/** The layout has a stage for this lane, and it shows: what the lane plays can be seen there. */
export const hasStage = (widgets: readonly PlayerWidget[], lane: string): boolean => widgets.some((w) => isStage(w) && w.visible && laneOf(w) === lane);

/** The widgets S-O02 counts: without the stages. */
export const countedWidgets = (widgets: readonly PlayerWidget[]): number => widgets.filter((w) => !isStage(w)).length;

function checkName(state: OverlaySettings, name: string, self?: string): string {
  const problem = layoutNameProblem(name, state.layouts, self);
  if (problem) throw new OverlayError("invalid", problem);
  return name.trim();
}

function room(state: OverlaySettings): void {
  if (state.layouts.length >= OVERLAY_LAYOUT_LIMITS.layouts)
    throw new OverlayError("invalid", `You can have up to ${OVERLAY_LAYOUT_LIMITS.layouts} layouts. Delete one you don't use first.`);
}

/** The next address number, and the overlay with it taken (decision 61: a number is never given twice). */
function takeNumber(state: OverlaySettings): { number: number; state: OverlaySettings } {
  const number = nextNumberOf(state);
  return { number, state: { ...state, nextNumber: number + 1 } };
}

/** S-O19: a new layout at the end of the tabs, on no scene yet, with an address of its own. `id` must be new. */
export function createLayout(state: OverlaySettings, id: string, name: string, start: OverlayLayoutStart): OverlaySettings {
  room(state);
  const named = checkName(state, name);
  const stages = justAlerts({ ...state, layouts: everyLayout(state) });
  const widgets =
    start.kind === "alerts"
      ? stages
      : start.kind === "copy"
        ? (everyLayout(state).find((l) => l.id === start.layout) ?? layoutOf(state, start.layout)).widgets
        : // Nothing on it, and no Alerts element; the stage for effects is always there (S-O02's Effects row).
          stages.filter((w) => w.props.lane === "effects");
  const { number, state: next } = takeNumber(state);
  return { ...next, layouts: [...next.layouts, { id, name: named, widgets: [...widgets], number }] };
}

/** "Breaks copy", then "Breaks copy 2", at most as long as a name may be. */
export const copyName = (state: OverlaySettings, name: string): string =>
  copyNameOf(
    name,
    state.layouts.map((l) => l.name),
    OVERLAY_LAYOUT_LIMITS.name,
  );

export function duplicateLayout(state: OverlaySettings, from: string, id: string): OverlaySettings {
  room(state);
  const source = layoutOf(state, from);
  const at = state.layouts.indexOf(source) + 1;
  const { number, state: next } = takeNumber(state);
  const copy = { id, name: copyName(state, source.name), widgets: [...source.widgets], number };
  return { ...next, layouts: [...next.layouts.slice(0, at), copy, ...next.layouts.slice(at)] };
}

export function renameLayout(state: OverlaySettings, id: string, name: string): OverlaySettings {
  layoutOf(state, id);
  const named = checkName(state, name, id);
  return { ...state, layouts: state.layouts.map((l) => (l.id === id ? { ...l, name: named } : l)) };
}

export function setDefaultLayout(state: OverlaySettings, id: string): OverlaySettings {
  return { ...state, defaultLayout: layoutOf(state, id).id };
}

export function removeLayout(state: OverlaySettings, id: string): { state: OverlaySettings; removed: OverlayLayoutRemoved } {
  const layout = layoutOf(state, id);
  if (id === state.defaultLayout) throw new OverlayError("invalid", "The default layout can't be deleted. Make another one the default first.");
  const scenes = state.scenes.filter((s) => s.layout === id).map(({ name, uuid }) => ({ name, uuid }));
  const kept = state.scenes.filter((s) => s.layout !== id);
  // With a source for each layout, its scenes get the default layout's (S-O28), so none is left with an overlay that shows nothing.
  const back = state.perLayout ? scenes.map((s) => ({ ...s, layout: state.defaultLayout })) : scenes.flatMap((s) => onDefault(s, kept));
  return {
    state: { ...state, layouts: state.layouts.filter((l) => l.id !== id), scenes: [...kept, ...back] },
    removed: { id, name: layout.name, number: numberOf(layout), widgets: layout.widgets, scenes, index: state.layouts.indexOf(layout) },
  };
}

/**
 * Undo of a delete. A scene given another layout since keeps that one, and a name used since gets " copy" after it.
 * `order`: the layouts' order with the deleted ones still in it (`createPlaces`); without it, or from before a restart,
 * the layout goes back by the place it had.
 */
export function restoreLayout(state: OverlaySettings, removed: OverlayLayoutRemoved, order: readonly string[] = []): OverlaySettings {
  if (state.layouts.some((l) => l.id === removed.id)) return state;
  room(state);
  const name = layoutNameProblem(removed.name, state.layouts) ? copyName(state, removed.name) : removed.name;
  // What was running may have changed while it was gone: the other layouts' is the latest.
  const widgets = removed.widgets.map((w) => inStepWith(state, w));
  // Its address comes back with it, unless another layout has it now.
  const own =
    removed.number !== undefined && !state.layouts.some((l) => numberOf(l) === removed.number) ? { number: removed.number, state } : takeNumber(state);
  const back: SavedLayout = { id: removed.id, name, widgets, number: own.number };
  const layouts = order.includes(back.id) ? putBack(own.state.layouts, back, order) : own.state.layouts.toSpliced(removed.index, 0, back);
  // Its scenes come back unless given another layout since: the default one given them by the delete does not count.
  const scenes = state.scenes.filter(
    (o) => !removed.scenes.some((s) => s.uuid === o.uuid) || (o.layout !== null && !(state.perLayout && o.layout === state.defaultLayout)),
  );
  const free = removed.scenes.filter((s) => !scenes.some((o) => sameScene(s, o)));
  return { ...own.state, layouts, scenes: [...scenes, ...free.map((s) => ({ ...s, layout: removed.id }))] };
}

// ---------------------------------------------------------------- scenes

/** A scene to list, and what it was given (null: nothing, so it shows the default layout). */
export interface SceneRow extends SceneRef {
  readonly given: SceneLayout | null;
  readonly inObs: boolean;
}

/**
 * What a scene was given: by its OBS UUID, which a rename keeps; else by its name, when what has that
 * name is from another PC or scene collection (its UUID is not in OBS now). What was found by name
 * belongs to that other scene: it is read, never changed or deleted for this one.
 */
function givenTo(state: OverlaySettings, scene: ObsSceneRef, present: ReadonlySet<string>): SceneLayout | null {
  return (
    state.scenes.find((s) => s.uuid === scene.uuid) ??
    state.scenes.find((s) => s.layout !== null && s.name === scene.name && (s.uuid === null || !present.has(s.uuid))) ??
    null
  );
}

/** The choice is this scene's own: made for it, or known only by its name. */
const isOwn = (given: SceneLayout, scene: SceneRef): boolean => given.uuid === null || given.uuid === scene.uuid;

/** For a scene whose own choice is gone: the default layout, said outright when a scene of the same name among `others` would lend it theirs. */
const onDefault = ({ name, uuid }: SceneRef, others: readonly SceneLayout[]): SceneLayout[] =>
  uuid !== null && others.some((o) => o.layout !== null && o.name === name && o.uuid !== uuid) ? [{ uuid, name, layout: null }] : [];

/**
 * Every scene in OBS, then those with a layout that are not in OBS. One whose name is a scene OBS has
 * is left out: it is that scene in another scene collection, kept for when the streamer goes back.
 */
export function sceneRows(state: OverlaySettings, obs: readonly ObsSceneRef[]): SceneRow[] {
  const present = new Set(obs.map((s) => s.uuid));
  const names = new Set(obs.map((s) => s.name));
  return [
    ...obs.map((s) => ({ name: s.name, uuid: s.uuid, given: givenTo(state, s, present), inObs: true })),
    ...state.scenes
      .filter((s) => s.layout !== null && !names.has(s.name) && (s.uuid === null || !present.has(s.uuid)))
      .map((s) => ({ name: s.name, uuid: s.uuid, given: s, inObs: false })),
  ];
}

/** The layout a scene shows. */
export function layoutForScene(state: OverlaySettings, scene: ObsSceneRef | null, obs: readonly ObsSceneRef[]): string {
  if (!scene) return state.defaultLayout;
  return givenTo(state, scene, new Set(obs.map((s) => s.uuid)))?.layout ?? state.defaultLayout;
}

const sameScene = (a: SceneRef, b: SceneRef): boolean => (a.uuid !== null && b.uuid !== null ? a.uuid === b.uuid : a.name === b.name);

/**
 * S-O20 Save: `layout` shows on exactly these scenes. One it takes from another layout moves; one it
 * gives up goes back to the default (decision 61: given the default outright, or no overlay when `layout` is
 * the default). Scenes the list does not show (another scene collection's) stay, also those with the name of
 * one it does show. One it gives up that is not in OBS is forgotten.
 */
export function setLayoutScenes(state: OverlaySettings, layout: string, wanted: readonly SceneRef[], obs: readonly ObsSceneRef[]): OverlaySettings {
  layoutOf(state, layout);
  const rows = sceneRows(state, obs);
  const next = new Set(state.scenes);
  const added: SceneLayout[] = [];
  for (const row of rows) {
    const want = wanted.some((s) => sameScene(s, row));
    const givesUp = !want && row.given?.layout === layout;
    if (row.given && (want || givesUp) && isOwn(row.given, row)) next.delete(row.given);
    if (want) added.push({ uuid: row.uuid, name: row.name, layout });
    // One not in OBS that is given up (S-O20's Forget it) is forgotten: it has no source to swap.
    else if (givesUp && state.perLayout && row.inObs)
      added.push({ uuid: row.uuid, name: row.name, layout: layout === state.defaultLayout ? null : state.defaultLayout });
    else if (givesUp && !state.perLayout) added.push(...onDefault(row, [...next]));
  }
  for (const s of wanted) {
    // A scene chosen a moment before it left OBS.
    if (!rows.some((row) => sameScene(s, row))) added.push({ uuid: s.uuid, name: s.name, layout });
  }
  return { ...state, scenes: [...next, ...added] };
}

/** Scenes moved to a layout without touching the others it has (S-O19, S-O22). */
export function addLayoutScenes(state: OverlaySettings, layout: string, more: readonly SceneRef[], obs: readonly ObsSceneRef[]): OverlaySettings {
  const has = sceneRows(state, obs).filter((row) => row.given?.layout === layout);
  return setLayoutScenes(state, layout, [...has, ...more], obs);
}

/**
 * The names and UUIDs kept up with OBS, in every layout group: a renamed scene's new name, and the UUID of one known only
 * by name. Null when nothing changed.
 */
export function followScenes(state: OverlaySettings, obs: readonly ObsSceneRef[]): OverlaySettings | null {
  const groups = allGroups(state);
  const followed = groups.map((g) => {
    const next = followIn(swapTo(state, g.id), obs);
    return next ? { ...g, scenes: next } : g;
  });
  return followed.some((g, i) => g !== groups[i]) ? withGroups(state, followed) : null;
}

function followIn(state: OverlaySettings, obs: readonly ObsSceneRef[]): SceneLayout[] | null {
  const present = new Set(obs.map((s) => s.uuid));
  const changes = new Map<SceneLayout, SceneLayout>();
  for (const scene of obs) {
    const given = givenTo(state, scene, present);
    if (!given || changes.has(given)) continue;
    if (given.uuid === scene.uuid ? given.name !== scene.name : given.uuid === null) changes.set(given, { ...given, uuid: scene.uuid, name: scene.name });
  }
  return changes.size > 0 ? state.scenes.map((s) => changes.get(s) ?? s) : null;
}

// ---------------------------------------------------------------- one widget, several layouts

/** The id for a new widget of this kind in a layout: another layout's, when it is one of a kind and not here yet; else null. */
export function sharedId(state: OverlaySettings, layout: string, type: string, lane?: unknown): string | null {
  if (!widgetTypeOf(type)?.oneOfAKind) return null;
  const here = new Set((everyLayout(state).find((l) => l.id === layout) ?? layoutOf(state, layout)).widgets.map((w) => w.id));
  const found = everyLayout(state)
    .filter((l) => l.id !== layout)
    .flatMap((l) => l.widgets)
    .find((w) => w.type === type && !here.has(w.id) && (type !== "animation-stage" || laneOf(w) === (lane ?? "alerts")));
  return found?.id ?? null;
}

export interface WidgetCopy {
  readonly from: string;
  readonly widget: string;
  readonly to: readonly { readonly layout: string; readonly widget: string | null }[];
  readonly settings: boolean;
  readonly place: boolean;
}

/** S-O21. `newId` makes an id for a copy whose own is taken in that layout. */
export function copyWidget(
  state: OverlaySettings,
  copy: WidgetCopy,
  newId: () => string,
): { state: OverlaySettings; changed: { layout: string; before: PlayerWidget | null; after: PlayerWidget }[] } {
  const source = layoutOf(state, copy.from).widgets.find((w) => w.id === copy.widget);
  if (!source) throw new OverlayError("unknown-widget", "That widget is not in this layout any more. It may have been removed in another window.");
  const changed: { layout: string; before: PlayerWidget | null; after: PlayerWidget }[] = [];
  let next = state;
  for (const target of copy.to) {
    if (target.layout === copy.from) continue;
    const there = layoutOf(next, target.layout).widgets;
    const before = target.widget === null ? null : there.find((w) => w.id === target.widget);
    if (before === undefined || (before && before.type !== source.type))
      throw new OverlayError("unknown-widget", `${layoutOf(next, target.layout).name} has changed since you opened this. Close it and try again.`);
    let after: PlayerWidget;
    if (!before) after = { ...source, id: there.some((w) => w.id === source.id) ? newId() : source.id };
    else {
      const { x, y, width, height, anchor } = source;
      const placed: PlayerWidget = copy.place ? { ...before, x, y, width, height } : { ...before };
      if (copy.place) {
        if (anchor) placed.anchor = anchor;
        else delete placed.anchor;
      }
      // What it is showing now (a running countdown, a goal's amount) is not a setting: it stays its own, unless it is now the same goal as another.
      after = copy.settings ? { ...placed, props: { ...withoutLive(source), ...livePart(before) } } : placed;
    }
    if (before) {
      next = replaceWidget(next, target.layout, after);
      after = layoutOf(next, target.layout).widgets.find((w) => w.id === before.id)!;
    } else next = withWidgets(next, target.layout, (widgets) => [...widgets, after]);
    changed.push({ layout: target.layout, before, after });
  }
  return { state: next, changed };
}
