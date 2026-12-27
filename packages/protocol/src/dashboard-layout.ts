/**
 * The dashboard's panel layouts (mock-ups D-01, D-02 and D-24, decision 42): which panels show,
 * where, how big each is and whether it is folded to its header. Kept by the Core in the
 * `dashboard-layout` settings area, so a layout survives a restart.
 *
 * There are three layouts, each saved on its own: Landscape (D-01), Portrait (D-02) and My layout
 * (one of the streamer's own, first made from the layout on show). D-24's "Compact" is not a layout
 * but a separate mode (D-03). Portrait is chosen by itself the first time the dashboard opens on a
 * window taller than it is wide (`picked` stays false until then).
 *
 * A layout is a tree (decision 42): each node is a panel, or a split that lays its children out
 * side by side (`row`, left to right) or stacked (`column`, top to bottom). So panels can sit
 * beside each other anywhere, as in Twitch's Stream Manager or OBS's docks: Music and OBS side by
 * side above Activity, beside Chat. A tidy tree has no split with fewer than two children and no
 * split inside another of the same direction, so rows and columns take turns going down.
 *
 * Sizes are weights, not pixels: the children of a split share out its room in proportion to
 * their `size`. In a column, a child whose `size` is null takes the height its content needs (a row
 * of such panels is as tall as the tallest); in a row, null counts as 1.
 *
 * The extra windows (D-60, D-61, decision 83) are kept here too: each has a name and one layout of its own. Which of them
 * are open, and where, belong to one PC, so those are in the `windows` settings area.
 *
 * Version 1 of the area kept columns of stacked panels (`{ columns: [{ width, panels }] }`); those
 * are read by `migrateColumnsLayout`, and the Core's area migrates its file once (version 2).
 */

import { oneLine } from "./one-line.js";

/** Every panel the dashboard can show, in "Add a panel" order after the four of D-01. */
export const DASHBOARD_PANELS = [
  "chat",
  "music",
  "obs",
  "activity",
  "counters",
  "polls",
  "rewards",
  "running-order",
  "chatters",
  "ads",
  "stream-info",
  // Decision 68: the Giveaway panel (D-55 to D-57).
  "giveaway",
  // Decision 81: the Mixer panel (D-59).
  "mixer",
] as const;
export type DashboardPanelId = (typeof DASHBOARD_PANELS)[number];

export const LAYOUT_KINDS = ["landscape", "portrait", "mine"] as const;
export type LayoutKind = (typeof LAYOUT_KINDS)[number];

/** `row`: children side by side, left to right. `column`: stacked, top to bottom. */
export type SplitDirection = "row" | "column";

export interface LayoutPanel {
  kind: "panel";
  id: DashboardPanelId;
  /** A weight beside its siblings; null: in a column, as tall as its content (in a row it counts as 1). */
  size: number | null;
  /** Folded to its header (in a row: to a narrow strip with its name). */
  collapsed: boolean;
}

export interface LayoutSplit {
  kind: "split";
  direction: SplitDirection;
  /** A weight beside its siblings; null: in a column, as tall as its content. */
  size: number | null;
  children: LayoutNode[];
}

export type LayoutNode = LayoutPanel | LayoutSplit;

export interface DashboardLayout {
  /** Null when no panel is on the dashboard. */
  root: LayoutNode | null;
}

/** A window of the streamer's own (D-61): only its name and its panels. */
export interface ExtraWindow {
  /** Made once, never shown: small letters and digits. */
  id: string;
  name: string;
  layout: DashboardLayout;
}

/** More than anybody has monitors for; a file with more loses the last ones. */
export const MAX_EXTRA_WINDOWS = 50;
/** As long as the Name box lets it be (D-61). */
export const MAX_EXTRA_WINDOW_NAME = 40;
const EXTRA_WINDOW_ID = /^[a-z0-9]{6,32}$/;

export const isExtraWindowId = (id: unknown): id is string => typeof id === "string" && EXTRA_WINDOW_ID.test(id);

/** A window's name as it is kept: one line, no longer than the box; empty when nothing is left of it. */
export const extraWindowName = (text: string): string => [...oneLine(text).trim()].slice(0, MAX_EXTRA_WINDOW_NAME).join("").trim();

export interface DashboardLayouts {
  /** The layout on show. */
  chosen: LayoutKind;
  /** False until a layout has been chosen, by the streamer or by the window's shape the first time. */
  picked: boolean;
  landscape: DashboardLayout;
  portrait: DashboardLayout;
  /** Null until the streamer first chooses My layout. */
  mine: DashboardLayout | null;
  /** The extra windows, in the Windows menu's order (D-60). */
  windows: ExtraWindow[];
}

/** Splits go at most this deep (the outermost is 1), so no panel is buried in slivers. */
export const MAX_LAYOUT_DEPTH = 4;
/** At most this many things side by side in one row; more would leave no room for a panel. */
export const MAX_LAYOUT_ACROSS = 4;
/** Weights are kept between these, so one panel can never squeeze another to nothing. */
export const MIN_LAYOUT_WEIGHT = 0.05;
export const MAX_LAYOUT_WEIGHT = 10_000;

const panel = (id: DashboardPanelId, size: number | null): LayoutPanel => ({ kind: "panel", id, size, collapsed: false });
const split = (direction: SplitDirection, size: number | null, children: LayoutNode[]): LayoutSplit => ({ kind: "split", direction, size, children });

/** D-01: chat on the left; music, OBS and activity stacked on the right, activity taking what is left. */
export const LANDSCAPE_LAYOUT: DashboardLayout = {
  root: split("row", 1, [panel("chat", 1.45), split("column", 1, [panel("music", null), panel("obs", null), panel("activity", 1)])]),
};

/** D-02: for a rotated monitor, chat takes the height and the other panels stack beneath. */
export const PORTRAIT_LAYOUT: DashboardLayout = {
  root: split("column", 1, [panel("chat", 3), panel("music", null), panel("obs", null), panel("activity", 1)]),
};

export const DEFAULT_DASHBOARD_LAYOUTS: DashboardLayouts = {
  chosen: "landscape",
  picked: false,
  landscape: LANDSCAPE_LAYOUT,
  portrait: PORTRAIT_LAYOUT,
  mine: null,
  windows: [],
};

/** A layout's starting point: Landscape's and Portrait's own; My layout starts as a copy of one. */
export function defaultLayout(kind: Exclude<LayoutKind, "mine">): DashboardLayout {
  return JSON.parse(JSON.stringify(kind === "portrait" ? PORTRAIT_LAYOUT : LANDSCAPE_LAYOUT)) as DashboardLayout;
}

/** The layout to show the first time: Portrait on a window taller than it is wide. */
export const firstLayoutFor = (width: number, height: number): Exclude<LayoutKind, "mine"> => (height > width ? "portrait" : "landscape");

/** Every panel in the tree, in reading order (depth first). */
export function layoutPanels(node: LayoutNode | null): LayoutPanel[] {
  if (!node) return [];
  return node.kind === "panel" ? [node] : node.children.flatMap(layoutPanels);
}

/** How deep the splits go: 0 for a lone panel, 1 for one split of panels. */
export function layoutDepth(node: LayoutNode | null): number {
  if (!node || node.kind === "panel") return 0;
  return 1 + Math.max(...node.children.map(layoutDepth));
}

/** Whether a tree keeps to the limits: splits no deeper than MAX_LAYOUT_DEPTH, rows no wider than MAX_LAYOUT_ACROSS. */
export function layoutFits(node: LayoutNode | null): boolean {
  if (layoutDepth(node) > MAX_LAYOUT_DEPTH) return false;
  const wide = (n: LayoutNode): boolean => n.kind === "split" && ((n.direction === "row" && n.children.length > MAX_LAYOUT_ACROSS) || n.children.some(wide));
  return !node || !wide(node);
}

/**
 * A split folded into its parent of the same direction: its children join the parent in its place,
 * sharing out the room it had. In a row every child gets a number; in a column those that follow
 * their content keep doing so.
 */
function spread(inner: LayoutSplit): LayoutNode[] {
  const room = inner.size ?? 1;
  if (inner.direction === "row") {
    const total = inner.children.reduce((sum, c) => sum + (c.size ?? 1), 0);
    return inner.children.map((c) => ({ ...c, size: clampWeight((room * (c.size ?? 1)) / total) }));
  }
  const shares = inner.children.filter((c) => c.size !== null);
  const total = shares.reduce((sum, c) => sum + (c.size ?? 0), 0);
  return inner.children.map((c) => (c.size === null || total === 0 ? c : { ...c, size: clampWeight((room * c.size) / total) }));
}

/**
 * Tidies a tree after a change: a split left with no children goes, one left with one child gives
 * way to that child (which takes its size), and a split inside another of the same direction joins
 * it. Gives back new nodes; the tree it was given is left alone.
 */
export function tidyLayout(node: LayoutNode | null): LayoutNode | null {
  if (!node || node.kind === "panel") return node;
  const children: LayoutNode[] = [];
  for (const child of node.children) {
    const tidied = tidyLayout(child);
    if (!tidied) continue;
    if (tidied.kind === "split" && tidied.direction === node.direction) children.push(...spread(tidied));
    else children.push(tidied);
  }
  if (children.length === 0) return null;
  if (children.length === 1) return { ...children[0]!, size: node.size };
  return { ...node, children };
}

const isObject = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null && !Array.isArray(value);

function clampWeight(value: number): number {
  return Math.min(MAX_LAYOUT_WEIGHT, Math.max(MIN_LAYOUT_WEIGHT, value));
}

function weight(value: unknown, name: string): number | null {
  if (value === null) return null;
  if (typeof value !== "number" || !Number.isFinite(value)) throw new Error(`${name} must be a number or null`);
  return clampWeight(value);
}

/**
 * A version 1 layout (columns of stacked panels) as a tree: a row of columns. Anything else is
 * given back as it is. Works on plain JSON, before it is checked.
 */
export function migrateColumnsLayout(data: unknown): unknown {
  if (!isObject(data) || !Array.isArray(data.columns) || "root" in data) return data;
  return {
    root: {
      kind: "split",
      direction: "row",
      size: 1,
      children: data.columns.map((column: unknown) => {
        if (!isObject(column) || !Array.isArray(column.panels)) return column;
        return {
          kind: "split",
          direction: "column",
          size: column.width ?? 1,
          children: column.panels.map((entry: unknown) => {
            if (!isObject(entry)) return entry;
            return { kind: "panel", id: entry.id, size: entry.height ?? null, collapsed: entry.collapsed ?? false };
          }),
        };
      }),
    },
  };
}

/** The `dashboard-layout` area's step from version 1 (columns) to version 2 (a tree), for each of the three layouts. */
export function migrateDashboardLayoutsV1(data: unknown): unknown {
  if (!isObject(data)) return data;
  const next: Record<string, unknown> = { ...data };
  for (const kind of LAYOUT_KINDS) if (next[kind] !== undefined && next[kind] !== null) next[kind] = migrateColumnsLayout(next[kind]);
  return next;
}

/** Reads one node. A panel this version does not know (from a newer copy) or one listed twice gives null. */
function parseNode(data: unknown, name: string, seen: Set<DashboardPanelId>): LayoutNode | null {
  if (!isObject(data)) throw new Error(`${name} must be an object`);
  const size = weight(data.size ?? null, `${name}.size`);
  if (data.kind === "panel") {
    const { id, collapsed = false } = data;
    if (typeof collapsed !== "boolean") throw new Error(`${name}.collapsed must be true or false`);
    if (typeof id !== "string" || !(DASHBOARD_PANELS as readonly string[]).includes(id) || seen.has(id as DashboardPanelId)) return null;
    seen.add(id as DashboardPanelId);
    return { kind: "panel", id: id as DashboardPanelId, size, collapsed };
  }
  if (data.kind === "split") {
    if (data.direction !== "row" && data.direction !== "column") throw new Error(`${name}.direction must be row or column`);
    if (!Array.isArray(data.children)) throw new Error(`${name} must have a list of children`);
    const children = data.children.map((child, i) => parseNode(child, `${name}.children[${i}]`, seen)).filter((c): c is LayoutNode => c !== null);
    return { kind: "split", direction: data.direction, size, children };
  }
  throw new Error(`${name}.kind must be panel or split`);
}

/** Brings a tidy tree within the limits: a split too deep lends its panels to its parent, a row too wide loses its last children. */
function withinLimits(node: LayoutNode, depth = 1): LayoutNode {
  if (node.kind === "panel") return node;
  const children: LayoutNode[] = [];
  for (const child of node.children) {
    const kept = withinLimits(child, depth + 1);
    if (kept.kind === "split" && depth + 1 > MAX_LAYOUT_DEPTH) children.push(...spread({ ...kept, direction: node.direction }));
    else children.push(kept);
  }
  return { ...node, children: node.direction === "row" ? children.slice(0, MAX_LAYOUT_ACROSS) : children };
}

/**
 * Checks one layout and tidies it: unknown and repeated panels are left out, splits left empty or
 * with one child give way, and the limits are kept. A version 1 layout (columns) is read too.
 * Wrong shapes fail.
 */
export function parseDashboardLayout(data: unknown, name = "layout"): DashboardLayout {
  const tree = migrateColumnsLayout(data);
  if (!isObject(tree) || !("root" in tree)) throw new Error(`${name} must have a root`);
  if (tree.root === null) return { root: null };
  const root = tidyLayout(parseNode(tree.root, `${name}.root`, new Set()));
  return { root: root ? tidyLayout(withinLimits(root)) : null };
}

/** The extra windows. One that can't be used is left out, so the others and the dashboard's own layouts stay (lesson 275). */
function parseExtraWindows(data: unknown): ExtraWindow[] {
  if (!Array.isArray(data)) return [];
  const read: ExtraWindow[] = [];
  for (const entry of data as unknown[]) {
    if (read.length === MAX_EXTRA_WINDOWS) break;
    if (!isObject(entry)) continue;
    const { id, name } = entry;
    if (!isExtraWindowId(id) || read.some((w) => w.id === id)) continue;
    try {
      const layout = parseDashboardLayout(entry.layout, "window");
      read.push({ id, name: (typeof name === "string" && extraWindowName(name)) || "Window", layout });
    } catch {
      // Not a layout this version can read.
    }
  }
  return read;
}

/** The `dashboard-layout` area's checker: fills in what is missing (an older or partial file) and tidies each layout. */
export function parseDashboardLayouts(data: unknown): DashboardLayouts {
  if (!isObject(data)) throw new Error("dashboard layouts must be an object");
  const { chosen = "landscape", picked = false, landscape, portrait, mine = null, windows } = data;
  if (typeof chosen !== "string" || !(LAYOUT_KINDS as readonly string[]).includes(chosen)) throw new Error(`chosen must be one of ${LAYOUT_KINDS.join(", ")}`);
  if (typeof picked !== "boolean") throw new Error("picked must be true or false");
  const parsedMine = mine === null ? null : parseDashboardLayout(mine, "mine");
  return {
    // My layout chosen but not there: show Landscape rather than nothing.
    chosen: chosen === "mine" && parsedMine === null ? "landscape" : (chosen as LayoutKind),
    picked,
    landscape: landscape === undefined ? defaultLayout("landscape") : parseDashboardLayout(landscape, "landscape"),
    portrait: portrait === undefined ? defaultLayout("portrait") : parseDashboardLayout(portrait, "portrait"),
    mine: parsedMine,
    windows: parseExtraWindows(windows),
  };
}
