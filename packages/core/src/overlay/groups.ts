/**
 * Layout groups (decision 77), pure. A group is one or more layouts, each on its scenes. The layouts at the top of the
 * saved overlay are those of the group in use, so whatever asks what is on the overlay needs to know nothing about
 * groups; the others are whole in `groups`. Default is the group everybody has: while another is in use it is one of
 * `groups`, with the id "default".
 *
 * `groups` is kept in one order (Default first), so going to another group and back leaves the overlay as it was.
 */
import { DEFAULT_LAYOUT_GROUP, DEFAULT_LAYOUT_GROUP_NAME, GAME_LAYOUT_LIMITS, layoutGroupNameProblem, type SavedLayoutGroup } from "@showsteward/protocol";
import type { OverlaySettings, SavedLayout } from "./area.js";
import { OverlayError } from "./errors.js";
import { justAlerts } from "./everything.js";

const GONE = "Those layouts are not there any more. They may have been deleted in another window.";

/** The id of the group in use. */
export const groupInUse = (state: OverlaySettings): string => state.group?.id ?? DEFAULT_LAYOUT_GROUP;

/** A group as the contract names it: null is Default. */
export const groupRef = (id: string): string | null => (id === DEFAULT_LAYOUT_GROUP ? null : id);
/** The other way round; left out is the one in use. */
export const groupIdOf = (state: OverlaySettings, ref: string | null | undefined): string =>
  ref === undefined ? groupInUse(state) : (ref ?? DEFAULT_LAYOUT_GROUP);

const order = (a: SavedLayoutGroup, b: SavedLayoutGroup): number =>
  Number(b.id === DEFAULT_LAYOUT_GROUP) - Number(a.id === DEFAULT_LAYOUT_GROUP) || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);

const inUseWhole = (state: OverlaySettings): SavedLayoutGroup => ({
  id: groupInUse(state),
  name: state.group?.name ?? DEFAULT_LAYOUT_GROUP_NAME,
  layouts: state.layouts,
  defaultLayout: state.defaultLayout,
  scenes: state.scenes,
});

/** Every group, the one in use too: Default first, and the rest in an order that doesn't change. */
export const allGroups = (state: OverlaySettings): SavedLayoutGroup[] => [inUseWhole(state), ...(state.groups ?? [])].sort(order);

/** The layouts of every group, those in use first. For what is counted, kept or kept up wherever it is, not what is on stream. */
export const everyLayout = (state: Pick<OverlaySettings, "layouts" | "groups">): SavedLayout[] => [
  ...state.layouts,
  ...(state.groups ?? []).flatMap((g) => g.layouts),
];

/** The id of the group a layout is in; null when there is no such layout. */
export function groupOfLayout(state: OverlaySettings, layout: string): string | null {
  if (state.layouts.some((l) => l.id === layout)) return groupInUse(state);
  return state.groups?.find((g) => g.layouts.some((l) => l.id === layout))?.id ?? null;
}

export function groupOf(state: OverlaySettings, id: string): SavedLayoutGroup {
  const group = allGroups(state).find((g) => g.id === id);
  if (!group) throw new OverlayError("unknown-group", GONE);
  return group;
}

/** The overlay with these as all its groups, `inUse` (as now, when left out) in use. */
export function withGroups(state: OverlaySettings, groups: readonly SavedLayoutGroup[], inUse = groupInUse(state)): OverlaySettings {
  const to = groups.find((g) => g.id === inUse);
  if (!to) throw new OverlayError("unknown-group", GONE);
  const { group: _group, groups: _groups, ...rest } = state;
  const others = groups.filter((g) => g !== to).sort(order);
  return {
    ...rest,
    layouts: to.layouts,
    defaultLayout: to.defaultLayout,
    scenes: to.scenes,
    ...(to.id === DEFAULT_LAYOUT_GROUP ? {} : { group: { id: to.id, name: to.name } }),
    ...(others.length > 0 ? { groups: others } : {}),
  };
}

/**
 * How many layout groups (Default, which everybody has, isn't one of them) and games a saved overlay has, for the lines that
 * say what a profile, a file or a backup holds. `saved` is as it was written, of any version: one from before has none.
 */
export function groupsAndGamesIn(saved: unknown): { groups: number; games: number } {
  const { group, groups, games } = (saved ?? {}) as { group?: { id?: unknown } | null; groups?: unknown; games?: unknown };
  const others = Array.isArray(groups) ? (groups as ({ id?: unknown } | null)[]) : [];
  return {
    groups: [group, ...others].filter((g) => typeof g?.id === "string" && g.id !== DEFAULT_LAYOUT_GROUP).length,
    games: Array.isArray(games) ? games.length : 0,
  };
}

/** The same in words: "2 layout groups", "1 game"; nothing for none. */
export function groupsAndGamesWords(saved: unknown): string[] {
  const { groups, games } = groupsAndGamesIn(saved);
  return [
    ...(groups > 0 ? [`${groups} ${groups === 1 ? "layout group" : "layout groups"}`] : []),
    ...(games > 0 ? [`${games} ${games === 1 ? "game" : "games"}`] : []),
  ];
}

/** The overlay with another group in use. */
export const swapTo = (state: OverlaySettings, id: string): OverlaySettings => (id === groupInUse(state) ? state : withGroups(state, allGroups(state), id));

/** A change made to one group as if it were in use, and put back where it came from. */
export function inGroup(state: OverlaySettings, id: string, change: (state: OverlaySettings) => OverlaySettings): OverlaySettings {
  const home = groupInUse(state);
  return swapTo(change(swapTo(state, id)), home);
}

/** The overlay as if Default were in use, to read its layouts and scenes: what comes from another app goes there. */
export const defaultGroupOf = (state: OverlaySettings): OverlaySettings => swapTo(state, DEFAULT_LAYOUT_GROUP);
/** A change made to Default, whichever group is in use. */
export const inDefaultGroup = (state: OverlaySettings, change: (state: OverlaySettings) => OverlaySettings): OverlaySettings =>
  inGroup(state, DEFAULT_LAYOUT_GROUP, change);

/** Every layout of every group, changed. */
export const mapLayouts = (state: OverlaySettings, change: (layout: SavedLayout) => SavedLayout): OverlaySettings => ({
  ...state,
  layouts: state.layouts.map(change),
  ...(state.groups ? { groups: state.groups.map((g) => ({ ...g, layouts: g.layouts.map(change) })) } : {}),
});

/**
 * The group in use is the one of the game in use: Default when no game is, or when the game's has been deleted. So a
 * group deleted while its game is picked leaves Default's layouts on stream, and Undo puts its own back.
 */
export function settled(state: OverlaySettings): OverlaySettings {
  const wanted = state.games?.find((g) => g.id === state.game)?.group ?? DEFAULT_LAYOUT_GROUP;
  return swapTo(state, allGroups(state).some((g) => g.id === wanted) ? wanted : DEFAULT_LAYOUT_GROUP);
}

// ---------------------------------------------------------------- making, naming and deleting

/** The name, or with the first number nobody has: "Minecraft 2". At most `max` long. */
export function numberedName(name: string, taken: (name: string) => boolean, max: number): string {
  let wanted = name;
  for (let n = 2; taken(wanted); n++) {
    const end = ` ${n}`;
    wanted = `${name.slice(0, max - end.length).trimEnd()}${end}`;
  }
  return wanted;
}

/** "Minecraft copy", then "Minecraft copy 2", at most `max` long. `taken`: the names there are. */
export function copyNameOf(name: string, taken: readonly string[], max: number): string {
  const used = new Set(taken.map((n) => n.trim().toLowerCase()));
  for (let n = 1; ; n++) {
    const end = n === 1 ? " copy" : ` copy ${n}`;
    const wanted = `${name.slice(0, max - end.length).trimEnd()}${end}`;
    if (!used.has(wanted.toLowerCase())) return wanted;
  }
}

const namesOf = (state: OverlaySettings): string[] => allGroups(state).map((g) => g.name);

function checkGroupName(state: OverlaySettings, name: string, self?: string): string {
  const problem = layoutGroupNameProblem(name, allGroups(state), self);
  if (problem) throw new OverlayError("invalid", problem);
  return name.trim();
}

function add(state: OverlaySettings, group: SavedLayoutGroup): OverlaySettings {
  if (allGroups(state).length > GAME_LAYOUT_LIMITS.groups)
    throw new OverlayError("invalid", `You can have up to ${GAME_LAYOUT_LIMITS.groups} besides Default. Delete one you don't use first.`);
  return withGroups(state, [...allGroups(state), group]);
}

/** A whole group of its own, whose ids are all new: one that came in a game's file (decision 78). */
export const addGroup = (state: OverlaySettings, group: SavedLayoutGroup): OverlaySettings => add(state, { ...group, name: checkGroupName(state, group.name) });

/** S-O81 "Add": one layout with just Alerts, on no scene. `id` and `layout` must be new. */
export function createGroup(state: OverlaySettings, id: string, name: string, layout: string): OverlaySettings {
  const named = checkGroupName(state, name);
  const { layouts, defaultLayout } = groupOf(state, DEFAULT_LAYOUT_GROUP);
  // The same Alerts widget as Default's, so an alert that is playing goes on when the game is picked.
  const widgets = justAlerts({ canvas: state.canvas, layouts, defaultLayout });
  return add(state, { id, name: named, layouts: [{ id: layout, name: "Main", widgets }], defaultLayout: layout, scenes: [] });
}

/** A copy of a group: its layouts on the same scenes, so with the same numbers. `newLayout` makes a layout's id. */
export function copyGroup(state: OverlaySettings, from: string, id: string, newLayout: () => string, name?: string): OverlaySettings {
  const source = groupOf(state, from);
  const named = name === undefined ? copyNameOf(source.name, namesOf(state), GAME_LAYOUT_LIMITS.name) : checkGroupName(state, name);
  const ids = new Map(source.layouts.map((l) => [l.id, newLayout()]));
  const now = (layout: string): string => ids.get(layout) ?? layout;
  return add(state, {
    id,
    name: named,
    layouts: source.layouts.map((l) => ({ ...l, id: now(l.id) })),
    defaultLayout: now(source.defaultLayout),
    scenes: source.scenes.map((s) => ({ ...s, layout: s.layout === null ? null : now(s.layout) })),
  });
}

export function renameGroup(state: OverlaySettings, id: string, name: string): OverlaySettings {
  if (id === DEFAULT_LAYOUT_GROUP) throw new OverlayError("invalid", "Default can't be renamed. Duplicate it to have one with another name.");
  groupOf(state, id);
  const named = checkGroupName(state, name, id);
  const groups = allGroups(state).map((g) => (g.id === id ? { ...g, name: named } : g));
  return withGroups(state, groups);
}

/** The games that used it keep its id, so they are right again by themselves after an Undo. */
export function removeGroup(state: OverlaySettings, id: string): { state: OverlaySettings; removed: SavedLayoutGroup } {
  if (id === DEFAULT_LAYOUT_GROUP) throw new OverlayError("invalid", "Default can't be deleted.");
  const removed = groupOf(state, id);
  const home = swapTo(state, groupInUse(state) === id ? DEFAULT_LAYOUT_GROUP : groupInUse(state));
  const left = allGroups(home).filter((g) => g.id !== id);
  return { state: withGroups(home, left), removed };
}

/** Undo of a delete, whole. A name used since gets " copy" after it. */
export function restoreGroup(state: OverlaySettings, removed: SavedLayoutGroup): OverlaySettings {
  if (allGroups(state).some((g) => g.id === removed.id)) return state;
  const taken = new Set(everyLayout(state).map((l) => l.id));
  if (removed.layouts.some((l) => taken.has(l.id))) throw new OverlayError("invalid", "Those layouts are there already.");
  const name = layoutGroupNameProblem(removed.name, allGroups(state)) ? copyNameOf(removed.name, namesOf(state), GAME_LAYOUT_LIMITS.name) : removed.name;
  return add(state, { ...removed, name });
}
