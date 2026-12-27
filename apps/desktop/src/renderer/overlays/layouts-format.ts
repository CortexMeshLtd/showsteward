/**
 * The words and sums of a layout for each scene (decision records 47 and 61; S-O02 to S-O04, S-O19
 * to S-O21), pure so they are tested alone: what each tab says, when a layout shows, the rows of the
 * scene and copy dialogs, what they send, and the routes into the editor. What a layout's own source
 * in OBS says (S-O02's In OBS line, S-O22, S-O27, S-O28) is in layout-obs-format.ts.
 *
 * Before the one-time swap (`perLayout` false) a scene with no layout of its own shows the default
 * through the old shared source, as decision 47 drew it. After it, such a scene has no overlay, and
 * a layout's scenes are the ones that hold its source (or show it through a nested scene).
 */
import {
  groupLayoutName,
  layoutNameProblem,
  layoutSourceName,
  OVERLAY_LAYOUT_LIMITS,
  showsTheSame,
  widgetTypeOf,
  type GameLayoutsState,
  type OverlayLayoutInfo,
  type OverlayLayoutsState,
  type OverlayScene,
  type PlayerWidget,
} from "@showsteward/protocol";

/**
 * The layouts of one group (decision 77), as useGroupLayouts gives them. `offStream`: the group isn't
 * in use, so none of them shows, whatever scene is on air. `groupName`: set for any group but Default.
 */
export type GroupLayoutsState = OverlayLayoutsState & { readonly offStream?: boolean; readonly groupName?: string };
type State = GroupLayoutsState;

/**
 * A group's layouts with what `gameLayouts.state` says of the group. The Core notices a source taken out in OBS only for
 * the group in use, so for another the scenes say it: one given a layout whose source it neither holds nor shows.
 */
export function asGroup(now: OverlayLayoutsState, all: GameLayoutsState | null, offStream: boolean): GroupLayoutsState {
  const of = now.group ?? null;
  const name = of === null ? undefined : all?.groups.find((g) => g.id === of)?.name;
  const named = name === undefined ? {} : { groupName: name };
  if (!offStream) return name === undefined ? now : { ...now, ...named };
  const layouts = now.layouts.map((l) => {
    if (!now.obsOpen || !now.perLayout || !l.obs || l.obs.source === null) return l;
    const known = new Set(l.obs.takenOut.map((t) => t.uuid));
    const lost = now.scenes.flatMap((s) =>
      s.layout === l.id && s.inObs && s.uuid && !known.has(s.uuid) && !s.holds.includes(l.id) && s.through?.layout !== l.id
        ? [{ name: s.name, uuid: s.uuid, since: null }]
        : [],
    );
    return lost.length > 0 ? { ...l, obs: { ...l.obs, takenOut: [...l.obs.takenOut, ...lost] } } : l;
  });
  return { ...now, layouts, offStream, ...named };
}

/** What ShowSteward calls a layout's own source in OBS: "ShowSteward Overlay: Gameplay"; "ShowSteward Overlay: Minecraft: Talk" in a group. */
export const sourceNameIn = (state: Pick<State, "groupName">, layout: string): string =>
  layoutSourceName(state.groupName === undefined ? layout : groupLayoutName(state.groupName, layout));

const join = (names: readonly string[], word: "and" | "or"): string =>
  names.length < 2 ? (names[0] ?? "") : `${names.slice(0, -1).join(", ")} ${word} ${names.at(-1)}`;
/** "BRB", "BRB and Ending", "BRB, Ending and Credits". */
export const andWords = (names: readonly string[]): string => join(names, "and");
/** "BRB or Ending". */
export const orWords = (names: readonly string[]): string => join(names, "or");
export const some = (names: readonly string[], most: number): string[] =>
  names.length > most ? [...names.slice(0, most), `${names.length - most} more`] : [...names];
export const count = (n: number, one: string, many = `${one}s`): string => `${n} ${n === 1 ? one : many}`;
/** "Breaks'", "Gameplay's". */
export const possessive = (name: string): string => (name.endsWith("s") ? `${name}'` : `${name}'s`);

// ---------------------------------------------------------------- the layouts

export const layoutInfo = (state: State, id: string | null): OverlayLayoutInfo | null => state.layouts.find((l) => l.id === id) ?? null;
export const layoutName = (state: State, id: string): string => layoutInfo(state, id)?.name ?? "";

/** The layout open in the editor: the one chosen; the one showing to begin with; the default when the one chosen has gone. */
export const openLayout = (state: State, chosen: string | null): string =>
  chosen === null ? state.showing : layoutInfo(state, chosen) ? chosen : state.defaultLayout;

/** The layout viewers see now; null while OBS is closed, when the scene on air does not have the overlay, or when its group isn't in use. */
export const showingNow = (state: State): string | null =>
  !state.offStream && state.obsOpen && !state.scenes.some((s) => s.onAir && s.hasOverlay === false) ? state.showing : null;

/** It shows this layout through a scene nested in it, with no source of its own (after the swap only). */
const nestedIn = (state: State, s: OverlayScene, id: string): boolean => state.perLayout && s.layout === null && s.through?.layout === id;
/** The scene is one of this layout's: given it, or (after the swap) showing it through a nested scene. */
const isMine = (state: State, s: OverlayScene, id: string): boolean => s.layout === id || nestedIn(state, s, id);

/** The scenes given this layout, the ones missing from OBS included. */
export const ownScenes = (state: State, id: string): OverlayScene[] => state.scenes.filter((s) => isMine(state, s, id));
/** The scenes with no layout of their own: before the swap they show the default; after it, no overlay. */
export const freeScenes = (state: State): OverlayScene[] => state.scenes.filter((s) => s.layout === null && s.inObs && (!state.perLayout || !s.through));
/** Nothing but the default shows anywhere. */
const everyScene = (state: State): boolean => !state.scenes.some((s) => s.layout !== null && s.layout !== state.defaultLayout);

/** The line under a tab's name: "Default · Gameplay and 2 more scenes", "Just Chatting, Webcam only". */
export function tabWords(state: State, id: string): string {
  const own = ownScenes(state, id).map((s) => s.name);
  if (id !== state.defaultLayout) return own.join(", ") || "No scenes yet";
  if (state.perLayout) return `Default · ${own.length ? `${own[0]}${own.length > 1 ? ` and ${count(own.length - 1, "more scene")}` : ""}` : "no scenes yet"}`;
  if (own.length === 0) return `Default · ${everyScene(state) ? "every scene" : "every other scene"}`;
  const more = own.length - 1 + freeScenes(state).length;
  return `Default · ${own[0]}${more > 0 ? ` and ${count(more, "more scene")}` : ""}`;
}

/** The words after the scenes on "Shows on"; null when the scenes say it all. */
export function alsoShowsOn(state: State, id: string): string | null {
  const own = ownScenes(state, id).length > 0;
  if (id !== state.defaultLayout || state.perLayout) return own ? null : "No scenes yet";
  if (!own && everyScene(state)) return "Every scene";
  const free = some(
    freeScenes(state).map((s) => s.name),
    8,
  );
  const names = free.length ? `: ${free.join(", ")}` : "";
  return `${own ? "and scenes" : "Scenes"} without a layout of their own${names}`;
}

function whenWords(state: State, id: string): string {
  const own = some(
    ownScenes(state, id).map((s) => s.name),
    4,
  );
  if (id === state.defaultLayout && !state.perLayout) {
    if (own.length === 0 && everyScene(state)) return "It shows on every scene.";
    return `It shows when you switch to ${join([...own, "a scene without a layout of its own"], "or")}.`;
  }
  return own.length ? `It shows when you switch to ${join(own, "or")}.` : "It isn't on a scene yet. Choose its scenes above.";
}

/** After the swap: the scene has this layout, but its source was taken out of it in OBS. */
const takenOutOf = (state: State, id: string, scene: OverlayScene): boolean =>
  (layoutInfo(state, id)?.obs?.takenOut ?? []).some((t) => (scene.uuid ? t.uuid === scene.uuid : t.name === scene.name)) ||
  (scene.layout === id && scene.hasOverlay === false && !scene.holds.includes(id));

/** The line under the canvas: whether viewers see this layout now, and what its alerts do. `widgets`: the ones in it. */
export function showingWords(state: State, id: string, widgets: readonly PlayerWidget[]): { strong: string; text: string } {
  if (state.offStream) return { strong: "Not on stream.", text: " It shows when you pick a game that uses these layouts." };
  const stages = widgets.filter(isAlerts);
  const alerts = stages.some((w) => w.visible)
    ? null
    : `${stages.length ? "Its Alerts element is hidden" : "It has no Alerts element"}, so no alerts play while it's on.`;
  if (state.hidden && showingNow(state) === id) return { strong: "Hidden at the moment.", text: " A command or a rule hid the whole overlay." };
  if (showingNow(state) === id) return { strong: "Showing in OBS now", text: `, so changes appear straight away.${alerts ? ` ${alerts}` : ""}` };
  if (!state.obsOpen) return { strong: "OBS isn't open.", text: ` ${alerts ?? whenWords(state, id)}` };
  const air = state.scenes.find((s) => s.onAir);
  // UX-074: the scene on air has this layout but its source was taken out; the In OBS line's Put it back is the fix, not Choose scenes.
  // Whatever the address shows meanwhile: with the source gone, the scene may fall back to another layout or none.
  if (air && state.perLayout && takenOutOf(state, id, air))
    return { strong: "Not showing at the moment:", text: ` its source was taken out of ${air.name}. Press Put it back above.` };
  if (state.showing === id && air)
    return {
      strong: "Not showing at the moment.",
      text: state.perLayout
        ? ` ${air.name}, the scene on air, has no overlay. Press Choose scenes to give it this layout.`
        : ` The overlay isn't in ${air.name}, the scene on air. Press Choose scenes to add it.`,
    };
  return { strong: "Not showing at the moment.", text: ` ${alerts ?? whenWords(state, id)}` };
}

// ---------------------------------------------------------------- S-O19 new layout

/** A scene as it is ticked: by its id in OBS, so a rename keeps the tick. */
export const sceneKey = (s: Pick<OverlayScene, "uuid" | "name">): string => s.uuid ?? `name:${s.name}`;
export const sceneTarget = (s: Pick<OverlayScene, "uuid" | "name">): { sceneUuid: string } | { sceneName: string } =>
  s.uuid ? { sceneUuid: s.uuid } : { sceneName: s.name };

/** What New layout opens with: the first scene with no layout of its own, ticked, and its name; else a name nobody has. */
export function newLayoutStart(state: State): { name: string; scene: string | null } {
  const fits = (name: string): boolean => layoutNameProblem(name, state.layouts) === null;
  const scene = freeScenes(state).find((s) => fits(s.name));
  if (scene) return { name: scene.name.trim(), scene: sceneKey(scene) };
  let n = state.layouts.length + 1;
  while (!fits(`Layout ${n}`)) n++;
  return { name: `Layout ${n}`, scene: null };
}

/** UX-133: "38 of 40" under a layout's name once it nears the limit, so the box never stops taking letters unsaid; null before then. */
export function nameCountWords(name: string): string | null {
  const most = OVERLAY_LAYOUT_LIMITS.name;
  return name.length >= most - 10 ? `${Math.min(name.length, most)} of ${most}` : null;
}

export const atMostLayouts = (state: State): boolean => state.layouts.length >= OVERLAY_LAYOUT_LIMITS.layouts;
export const MOST_LAYOUTS = `You can have up to ${OVERLAY_LAYOUT_LIMITS.layouts} layouts.`;

export interface SceneRow {
  key: string;
  scene: OverlayScene;
  ticked: boolean;
  /** It is one of the layout's scenes now, as saved. */
  mine: boolean;
  words: string;
  /** Saving changes something about this scene worth a second look. */
  moves: boolean;
  /** The layout's scene is not in OBS's list: "Forget it", with nothing to tick. */
  gone: boolean;
  /** S-O20 "A source you added yourself": how the layout's source is in it, when ShowSteward didn't put it there. */
  chip: "Added by you" | "Nested" | null;
}

const adds = (state: State): string =>
  state.obsOpen
    ? "The overlay isn't in this scene yet. ShowSteward adds it on top."
    : "The overlay isn't in this scene yet. It is added when OBS next connects.";

/** What a scene shows now, after the swap: "Shows Gameplay, the default", "Shows Breaks", "No overlay". */
function showsNow(state: State, scene: OverlayScene, none: string): string {
  const other = scene.layout ?? scene.through?.layout ?? null;
  if (other === null) return none;
  return other === state.defaultLayout ? `Shows ${layoutName(state, other)}, the default` : `Shows ${layoutName(state, other)}`;
}

/** After the swap: what ticking a scene that is not this layout's does to the sources in it. */
function takesPlace(state: State, scene: OverlayScene, ticks: SceneTicks | null, id: string): string {
  const from = scene.layout;
  if (from === null) return state.obsOpen ? "No overlay yet. This layout's source goes in on top." : "When OBS opens: this layout's source goes in on top";
  const name = layoutName(state, from);
  if (state.obsOpen && scene.holds.includes(id)) return `${possessive(name)} source comes out, and this one, already in the scene, becomes its layout.`;
  if (!state.obsOpen) return `When OBS opens: ${possessive(name)} source comes out and this one goes in its place`;
  const left = ticks !== null && from !== state.defaultLayout && !ownScenes(state, from).some((s) => !tickedIn(ticks, s, id, state));
  return `Shows ${name} now. ${possessive(name)} source comes out and this one goes in its place.${left ? ` ${name} will then have no scenes.` : ""}`;
}

/** S-O19 "Show it on": scenes with no layout of their own first. */
export function newLayoutScenes(state: State, ticked: ReadonlySet<string>): SceneRow[] {
  const here = state.scenes.filter((s) => s.inObs);
  const free = (s: OverlayScene): boolean => s.layout === null && (!state.perLayout || !s.through);
  return [...here.filter(free), ...here.filter((s) => !free(s))].map((scene) => {
    const key = sceneKey(scene);
    const on = ticked.has(key);
    const row = { key, scene, ticked: on, mine: false, gone: false, chip: null };
    if (state.perLayout) return { ...row, words: on ? takesPlace(state, scene, null, "") : showsNow(state, scene, "No overlay yet"), moves: on };
    const now = scene.layout ? `Shows ${layoutName(state, scene.layout)} now` : "Has no layout of its own yet";
    const add = on && scene.hasOverlay === false;
    return { ...row, words: add ? `${now}. ${adds(state)}` : now, moves: add };
  });
}

/** S-O19's button: "Create and add to 1 scene" when the new source goes into scenes in OBS now; else "Create layout". */
export function createLabel(state: State, rows: readonly SceneRow[]): string {
  const n = state.perLayout && state.obsOpen ? rows.filter((r) => r.ticked).length : 0;
  return n ? `Create and add to ${count(n, "scene")}` : "Create layout";
}

// ---------------------------------------------------------------- S-O20 choose scenes

/** What was ticked and unticked in the dialog, by scene; a scene left alone is not in it, so it follows what is saved. */
export type SceneTicks = ReadonlyMap<string, boolean>;

const tickedIn = (ticks: SceneTicks, scene: OverlayScene, id: string, state: State): boolean => ticks.get(sceneKey(scene)) ?? isMine(state, scene, id);

/** After the swap (S-O20 redrawn for decision 61): what happens to the sources in each scene. */
function sourceRows(state: State, id: string, ticks: SceneTicks): SceneRow[] {
  const isDefault = id === state.defaultLayout;
  const byDefault = layoutName(state, state.defaultLayout);
  const places = layoutInfo(state, id)?.obs?.scenes ?? [];
  let holding = false;
  const rows = state.scenes
    .filter((s) => s.inObs || s.layout === id)
    .map((scene): SceneRow => {
      const ticked = tickedIn(ticks, scene, id, state);
      const mine = isMine(state, scene, id);
      const row = { key: sceneKey(scene), scene, ticked, mine, moves: false, gone: !scene.inObs, chip: null };
      if (row.gone)
        return {
          ...row,
          words:
            "Not in this OBS scene collection. It may have been deleted, or be in another collection. If it comes back with the source still in it, it shows this layout again.",
        };
      if (mine && ticked) {
        if (nestedIn(state, scene, id))
          return { ...row, chip: "Nested", words: `Shows this layout through the scene "${scene.through!.via}" nested in it. Nothing is added.` };
        if (isDefault || !state.obsOpen) return { ...row, words: "Shows this layout" };
        if (places.find((p) => p.uuid === scene.uuid)?.how === "hand")
          return {
            ...row,
            chip: "Added by you",
            words: "You added this layout's source here yourself, so it counts as one of its scenes. ShowSteward leaves it where you put it.",
          };
        if (!scene.holds.includes(id)) return { ...row, words: "Its source was taken out in OBS, so it shows no overlay now" };
        const words = holding ? "Shows this layout, from the same source" : "Shows this layout. Its source is in the scene.";
        holding = true;
        return { ...row, words };
      }
      if (mine)
        return {
          ...row,
          moves: true,
          words: isDefault
            ? `Just unticked: its overlay comes out, so ${scene.name} will show none`
            : `Goes back to ${byDefault}, the default${state.obsOpen ? ": its source takes this one's place" : ", when OBS opens"}`,
        };
      if (ticked) return { ...row, moves: true, words: takesPlace(state, scene, ticks, id) };
      if (state.obsOpen && scene.layout !== null && scene.holds.includes(id)) {
        const own = layoutName(state, scene.layout);
        return {
          ...row,
          moves: true,
          words: `Has two layouts' sources: ${own}, its own, and this one, which you added yourself. Alerts play on ${own}. Tick it to make this its layout and take ${possessive(own)} source out.`,
        };
      }
      return { ...row, words: showsNow(state, scene, "No overlay") };
    });
  return rows.sort((a, b) => Number(!a.mine) - Number(!b.mine));
}

export function sceneRows(state: State, id: string, ticks: SceneTicks): SceneRow[] {
  if (state.perLayout) return sourceRows(state, id, ticks);
  const isDefault = id === state.defaultLayout;
  const byDefault = `${layoutName(state, state.defaultLayout)}, the default`;
  const rank = (s: OverlayScene): number => (s.layout === id ? 0 : isDefault && s.layout === null ? 1 : 2);
  const shown = state.scenes.filter((s) => s.inObs || s.layout === id);
  const rows = shown.map((scene): SceneRow => {
    const ticked = tickedIn(ticks, scene, id, state);
    const mine = scene.layout === id;
    const row = { key: sceneKey(scene), scene, ticked, mine, moves: false, gone: !scene.inObs, chip: null };
    if (row.gone) return { ...row, words: "Not in this OBS scene collection. It may have been deleted, or be in another collection." };
    if (!ticked) {
      const after = mine ? null : scene.layout;
      if (after !== null && after !== state.defaultLayout) return { ...row, words: `Shows ${layoutName(state, after)}` };
      if (isDefault) return { ...row, words: "Shows this layout, because it has none of its own" };
      return { ...row, words: mine ? `Goes back to ${byDefault}` : `Shows ${byDefault}`, moves: mine };
    }
    const words: string[] = [];
    if (!mine && scene.layout !== null) {
      const from = scene.layout;
      const left = from !== state.defaultLayout && !ownScenes(state, from).some((s) => !tickedIn(ticks, s, id, state));
      words.push(`Moves here from ${layoutName(state, from)}${left ? ", which will then have no scenes" : ""}`);
    }
    if (scene.hasOverlay === false) words.push(adds(state).slice(0, -1));
    const said = words.length ? (scene.hasOverlay === false ? `${words.join(". ")}.` : words[0]!) : null;
    return { ...row, moves: said !== null, words: said ?? (isDefault ? "Always shows this layout" : "Shows this layout") };
  });
  return rows.sort((a, b) => rank(a.scene) - rank(b.scene));
}

/** Every scene the layout shows on once this is saved, the missing ones with it, for `overlayLayouts.setScenes`. */
export const scenesToSave = (state: State, id: string, ticks: SceneTicks): { name: string; uuid: string | null }[] =>
  state.scenes.filter((s) => (s.inObs ? tickedIn(ticks, s, id, state) : s.layout === id)).map(({ name, uuid }) => ({ name, uuid }));

/** After the swap: the scenes whose sources saving changes in OBS. A nested scene's is not ShowSteward's to change. */
export const scenesChanging = (state: State, id: string, rows: readonly SceneRow[]): SceneRow[] =>
  rows.filter((r) => !r.gone && r.ticked !== r.mine && !nestedIn(state, r.scene, id));

/**
 * S-O20's button. After the swap: "Save and change 2 scenes in OBS", "Save for when OBS opens" while
 * OBS is closed, or "Save" when no scene changes. Before it: "Save and add to 1 scene" when saving
 * puts the shared source in a scene now.
 */
export function saveScenesLabel(state: State, rows: readonly SceneRow[], id: string): string {
  if (state.perLayout) {
    const n = scenesChanging(state, id, rows).length;
    if (n === 0) return "Save";
    return state.obsOpen ? `Save and change ${count(n, "scene")} in OBS` : "Save for when OBS opens";
  }
  const n = state.obsOpen ? rows.filter((r) => r.ticked && !r.gone && r.scene.hasOverlay === false).length : 0;
  return n ? `Save and add to ${count(n, "scene")}` : "Save";
}

export interface Toast {
  kind: "done" | "warning";
  title: string;
  text?: string;
}
interface SceneOutcome {
  added: readonly string[];
  later: readonly string[];
  problem: string | null;
}

const toast = (title: string, words: readonly (string | null | false)[], problem: string | null): Toast => {
  const text = [problem, ...words].filter(Boolean).join(" ");
  return { kind: problem ? "warning" : "done", title, ...(text ? { text } : {}) };
};
const changesLater = (later: readonly string[]): string | null =>
  later.length ? `${andWords(some(later, 4))} ${later.length === 1 ? "changes" : "change"} when OBS opens.` : null;

/** Before the swap: where the shared source was added. */
const sharedWords = ({ added, later }: SceneOutcome): string[] => [
  ...(added.length ? [`The overlay was added to ${andWords(some(added, 4))}.`] : []),
  ...(later.length ? [`The overlay is added to ${andWords(some(later, 4))} when OBS next connects.`] : []),
];

/**
 * After S-O20's Save. `saved`: the scenes the layout now shows on. After the swap, `added` holds
 * every scene changed in OBS: its source went into the ones saved, and came out of the rest.
 */
export function scenesSavedToast(
  state: Pick<State, "perLayout"> & { defaultName: string },
  layout: { name: string; isDefault: boolean; saved: readonly string[] },
  outcome: SceneOutcome,
): Toast {
  const { name, isDefault, saved } = layout;
  const title = isDefault ? "Saved" : saved.length ? `${name} now shows on ${count(saved.length, "scene")}` : `${name} isn't on any scene now`;
  if (!state.perLayout) return toast(title, sharedWords(outcome), outcome.problem);
  const wentIn = outcome.added.filter((s) => saved.includes(s));
  const cameOut = outcome.added.filter((s) => !saved.includes(s));
  return toast(
    title,
    [
      wentIn.length > 0 && `Its source went into ${andWords(some(wentIn, 4))}.`,
      cameOut.length > 0 &&
        (isDefault
          ? `The overlay came out of ${andWords(some(cameOut, 4))}.`
          : `${andWords(some(cameOut, 4))} now ${cameOut.length === 1 ? "shows" : "show"} ${state.defaultName}, the default.`),
      changesLater(outcome.later),
    ],
    outcome.problem,
  );
}

export function createdToast(perLayout: boolean, name: string, scenes: readonly string[], outcome: SceneOutcome): Toast {
  const where = scenes.length === 0 ? "It isn't on any scene yet." : null;
  if (!perLayout)
    return toast(
      `${name} created`,
      [where ?? `It shows on ${scenes.length === 1 ? `the ${scenes[0]} scene` : count(scenes.length, "scene")}.`, ...sharedWords(outcome)],
      outcome.problem,
    );
  const { added, later } = outcome;
  return toast(
    `${name} created`,
    [
      where,
      added.length > 0 && `Its source was added to ${added.length === 1 ? `the ${added[0]} scene` : andWords(some(added, 4))} in OBS.`,
      later.length > 0 && `Its source goes into ${andWords(some(later, 4))} when OBS next connects.`,
    ],
    outcome.problem,
  );
}

// ---------------------------------------------------------------- delete

/** "Its 3 elements and their settings go with it." */
export const deleteWords = (info: Pick<OverlayLayoutInfo, "widgets">): string =>
  info.widgets === 0
    ? "Everything in it goes."
    : `Its ${info.widgets === 1 ? "1 element and its settings go" : `${info.widgets} elements and their settings go`} with it.`;

/** "Breaks deleted. BRB now shows Gameplay"; "Breaks deleted. BRB changes when OBS opens" when OBS is closed. */
export function deletedToast(name: string, scenes: readonly string[], byDefault: string, later = false): string {
  if (scenes.length === 0) return `${name} deleted`;
  const where = andWords(some(scenes, 3));
  if (later) return `${name} deleted. ${where} ${scenes.length === 1 ? "changes" : "change"} when OBS opens`;
  return `${name} deleted. ${where} now ${scenes.length === 1 ? "shows" : "show"} ${byDefault}`;
}

/** After Duplicate (S-O02's Layout options). */
export const duplicatedToast = (perLayout: boolean): string =>
  perLayout ? "Copied, with an address of its own. Its source goes into OBS when you give it a scene." : "Copied. The copy isn't on any scene yet.";

/** After Make this the default (S-O02's Layout options). */
export const madeDefaultToast = (perLayout: boolean, name: string): string =>
  perLayout ? `${name} is now the default layout. Nothing changes in OBS until a scene loses its own layout.` : `${name} is now the default layout`;

// ---------------------------------------------------------------- one widget in several layouts

const isAlerts = (w: Pick<PlayerWidget, "type" | "props">): boolean => w.type === "animation-stage" && w.props.lane !== "effects";
export const isEffects = (w: Pick<PlayerWidget, "type" | "props">): boolean => w.type === "animation-stage" && w.props.lane === "effects";

/** What a kind of widget is called: "Chat", "Goal bar", "Deaths counter". `widget` carries its counter's name (nameCounters). */
export function kindName(widget: Pick<PlayerWidget, "type" | "props">): string {
  if (isEffects(widget)) return "Effects";
  if (widget.type === "counter") return typeof widget.props.label === "string" && widget.props.label ? `${widget.props.label} counter` : "Counter";
  return widgetTypeOf(widget.type)?.name ?? widget.type;
}

/**
 * The widgets of another layout that are the same kind as this one, the very same one (by id) first.
 * Counters are the same only when they show the same counter, and alerts are not effects.
 */
export function sameKind(widget: Pick<PlayerWidget, "id" | "type" | "props">, others: readonly PlayerWidget[]): PlayerWidget[] {
  const same = others.filter(
    (o) =>
      o.type === widget.type &&
      (widget.type !== "counter" || o.props.counter === widget.props.counter) &&
      (widget.type !== "animation-stage" || isEffects(o) === isEffects(widget)),
  );
  return [...same.filter((o) => o.id === widget.id), ...same.filter((o) => o.id !== widget.id)];
}

/** The layout a link that names none means: the one showing now if it has the widget, else the first that has, else null. */
export function layoutWith(
  state: State,
  contents: ReadonlyMap<string, readonly PlayerWidget[]>,
  has: (widgets: readonly PlayerWidget[]) => boolean,
): string | null {
  const order = [state.showing, ...state.layouts.map((l) => l.id)];
  return order.find((id) => has(contents.get(id) ?? [])) ?? null;
}

export interface CopyRow {
  layout: string;
  name: string;
  /** The ones it could change, the likeliest first; empty when it is added. */
  there: PlayerWidget[];
  words: string;
}

/** S-O21's rows: every layout but the one it is copied from. */
export function copyRows(state: State, from: string, widget: PlayerWidget, contents: ReadonlyMap<string, readonly PlayerWidget[]>): CopyRow[] {
  const kind = kindName(widget);
  return state.layouts
    .filter((l) => l.id !== from)
    .map((l) => {
      const there = sameKind(widget, contents.get(l.id) ?? []);
      const words =
        there.length === 0
          ? `Has no ${kind}: it will be added`
          : there.length === 1
            ? `Has ${kind} already: it will be changed`
            : `Has ${there.length} of these: pick the one to change`;
      return { layout: l.id, name: l.name, there, words };
    });
}

/** "Chat's settings copied to Just Chatting. Undo in that layout puts them back." */
export function copiedToast(
  label: string,
  changed: readonly { name: string; added: boolean }[],
  what: { settings: boolean; place: boolean },
): { title: string; text: string } {
  const to = andWords(changed.map((c) => c.name));
  const where = changed.length === 1 ? "that layout" : "each layout";
  if (changed.every((c) => c.added)) return { title: `${label} added to ${to}`, text: `Undo in ${where} takes it off again.` };
  const both = what.settings && what.place;
  const owner = `${label}'${label.endsWith("s") ? "" : "s"}`;
  return {
    title: both ? `${label} copied to ${to}` : `${owner} ${what.settings ? "settings" : "place and size"} copied to ${to}`,
    text: `Undo in ${where} puts ${both ? "it" : "them"} back.`,
  };
}

export interface LayoutOption {
  layout: string;
  label: string;
  /** The same kind of widget there; null when it has none, so it can't be picked. */
  widget: string | null;
}

/** S-O03's layout list: "In Gameplay", and "In Breaks (no chat)" for one without this kind. `widget` null: none is open. */
export function layoutOptions(
  state: State,
  layout: string,
  widget: PlayerWidget | null,
  contents: ReadonlyMap<string, readonly PlayerWidget[]> | null,
): LayoutOption[] {
  return state.layouts.map((l) => {
    const there = l.id === layout || !widget || !contents ? widget : (sameKind(widget, contents.get(l.id) ?? [])[0] ?? null);
    const kind = widget ? kindName(widget) : "";
    const none = widget && !there ? ` (no ${widget.type === "counter" ? kind : kind.charAt(0).toLowerCase() + kind.slice(1)})` : "";
    return { layout: l.id, label: `In ${l.name}${none}`, widget: there?.id ?? null };
  });
}

/** S-O03's note under the preview: which layout these settings are for, and who else has one. */
export function widgetLayoutNote(
  state: State,
  layout: string,
  widget: PlayerWidget,
  label: string,
  contents: ReadonlyMap<string, readonly PlayerWidget[]>,
): { title: string; text: string } {
  const kind = kindName(widget);
  const others = state.layouts.filter((l) => l.id !== layout && sameKind(widget, contents.get(l.id) ?? []).length > 0).map((l) => l.name);
  const text =
    others.length === 0
      ? `No other layout has ${kind}. Copy to other layouts adds it.`
      : `${andWords(some(others, 4))} ${others.length === 1 ? "has" : "have"} ${others.length === 1 ? "its" : "their"} own ${kind}. Pick ${others.length === 1 ? "it" : "one"} at the top, or copy these settings across.`;
  return { title: `These settings are for ${label} in the ${layoutName(state, layout)} layout`, text };
}

/** Beside a goal's "So far": the other layouts whose bar is the same goal, so its number changes with this one. Empty when there are none. */
export function sharedGoalWords(state: State, layout: string, goal: PlayerWidget, contents: ReadonlyMap<string, readonly PlayerWidget[]>): string {
  const others = state.layouts.filter((l) => l.id !== layout && (contents.get(l.id) ?? []).some((w) => showsTheSame(w, goal))).map((l) => l.name);
  if (others.length === 0) return "";
  return others.length === 1 ? `The goal bar in ${others[0]} shares this number.` : `The goal bars in ${andWords(some(others, 4))} share this number.`;
}

// ---------------------------------------------------------------- the editor's routes

export interface LayoutRoute {
  /** The layout named; null for "the one showing now if it has the widget, else the first that has". */
  layout: string | null;
  /** The widget to select: by id, or by kind when no widget has that id; `counter`, the widget of one counter. */
  widget: string | null;
  counter: string | null;
}

/**
 * #overlay-layout, #overlay-layout/<layout>, #overlay-layout/<layout>/<widget>. A "-" for the layout
 * names none: #overlay-layout/-/chat-highlight, #overlay-layout/-/counter/<counter id>.
 */
export function layoutRoute(to: Partial<LayoutRoute> = {}): string {
  const widget = to.counter ? `/counter/${encodeURIComponent(to.counter)}` : to.widget ? `/${encodeURIComponent(to.widget)}` : "";
  return `#overlay-layout${to.layout || widget ? `/${to.layout ?? "-"}` : ""}${widget}`;
}

const decoded = (part: string | undefined): string | null => {
  if (!part) return null;
  try {
    return decodeURIComponent(part);
  } catch {
    return part;
  }
};

export function layoutRouteOf(hash: string): LayoutRoute {
  const [page, layout, widget, counter] = hash.split("/");
  if (page !== "#overlay-layout") return { layout: null, widget: null, counter: null };
  const of = widget === "counter" ? decoded(counter) : null;
  return { layout: layout && layout !== "-" ? layout : null, widget: of ? null : decoded(widget), counter: of };
}

/** The widget an editor route means, among one layout's. */
export function routedWidget(route: LayoutRoute, widgets: readonly PlayerWidget[]): PlayerWidget | null {
  if (route.counter) return widgets.find((w) => w.type === "counter" && w.props.counter === route.counter) ?? null;
  if (!route.widget) return null;
  return widgets.find((w) => w.id === route.widget) ?? widgets.find((w) => w.type === route.widget) ?? null;
}
