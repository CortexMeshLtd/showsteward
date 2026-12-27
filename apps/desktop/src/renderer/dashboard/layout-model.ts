/**
 * Changing a dashboard layout (D-24, decision 42): add, remove, fold and move panels, and share out
 * the room between the things in a row or a column. Pure: each function gives back a new layout
 * and leaves the one it was given alone. The layouts themselves (a tree of rows, columns and
 * panels), their defaults, tidying and checks are the protocol's (dashboard-layout.ts).
 *
 * A place in the tree is a path: the child indexes from the root down ([] is the root itself).
 */
import {
  DASHBOARD_PANELS,
  defaultLayout,
  firstLayoutFor,
  layoutFits,
  layoutPanels,
  MAX_LAYOUT_WEIGHT,
  MIN_LAYOUT_WEIGHT,
  tidyLayout,
  type DashboardLayout,
  type DashboardLayouts,
  type DashboardPanelId,
  type LayoutKind,
  type LayoutNode,
  type LayoutPanel,
  type LayoutSplit,
  type SplitDirection,
} from "@showsteward/protocol";

export type Path = readonly number[];
/** A side of a panel, or of the whole board. */
export type Side = "left" | "right" | "top" | "bottom";
/**
 * Where a dragged panel goes: beside another panel, sharing that panel's room; or along one side
 * of the whole board, as a full-height or full-width area.
 */
export type DropTarget = { panel: DashboardPanelId; side: Side } | { board: Side };
export type Nudge = "up" | "down" | "left" | "right";

const copyNode = <T extends LayoutNode | null>(node: T): T => JSON.parse(JSON.stringify(node)) as T;
const copy = (layout: DashboardLayout): DashboardLayout => ({ root: copyNode(layout.root) });

const clampWeight = (value: number): number => Math.min(MAX_LAYOUT_WEIGHT, Math.max(MIN_LAYOUT_WEIGHT, value));

/** Left and right lay things out in a row; top and bottom in a column. */
export const axisOf = (side: Side): SplitDirection => (side === "left" || side === "right" ? "row" : "column");
const first = (side: Side): boolean => side === "left" || side === "top";

/** The layout on show. */
export function shownLayout(layouts: DashboardLayouts): DashboardLayout {
  return layouts.chosen === "mine" && layouts.mine ? layouts.mine : layouts.chosen === "portrait" ? layouts.portrait : layouts.landscape;
}

/** Which layout is on show. */
export const shownKind = (layouts: DashboardLayouts): LayoutKind => (layouts.chosen === "mine" && !layouts.mine ? "landscape" : layouts.chosen);

/** The same layouts with the one on show replaced. */
export function withShown(layouts: DashboardLayouts, layout: DashboardLayout): DashboardLayouts {
  return { ...layouts, [shownKind(layouts)]: layout };
}

/**
 * Undo of Remove: the panel comes back where it was when nothing in that layout changed since,
 * otherwise at the foot as "Add a panel" puts it. The other layouts, the one chosen and every later
 * change stay.
 */
export function undoRemove(now: DashboardLayouts, kind: LayoutKind, id: DashboardPanelId, before: DashboardLayout): DashboardLayouts {
  const layout = now[kind];
  return layout ? { ...now, [kind]: putBack(layout, id, before) } : now;
}

/** The same for one layout, which an extra window has (D-61). */
export function putBack(now: DashboardLayout, id: DashboardPanelId, before: DashboardLayout): DashboardLayout {
  const untouched = JSON.stringify(now) === JSON.stringify(removePanel(before, id));
  return untouched ? before : addPanel(now, id);
}

/** D-24's Layout choice. My layout, the first time, starts as a copy of the layout on show. */
export function chooseLayout(layouts: DashboardLayouts, kind: LayoutKind): DashboardLayouts {
  const mine = kind === "mine" && !layouts.mine ? copy(shownLayout(layouts)) : layouts.mine;
  return { ...layouts, chosen: kind, picked: true, mine };
}

/**
 * D-24's Reset: the layout on show goes back to how it started. Landscape and Portrait have their
 * own; My layout goes back to the one that suits the window's shape.
 */
export function resetShown(layouts: DashboardLayouts, windowShape: { width: number; height: number }): DashboardLayouts {
  const kind = layouts.chosen === "mine" ? firstLayoutFor(windowShape.width, windowShape.height) : layouts.chosen;
  return withShown(layouts, defaultLayout(kind));
}

// ---------- finding things ----------

/** The node at a path, or null. */
export function nodeAt(root: LayoutNode | null, path: Path): LayoutNode | null {
  let node = root;
  for (const i of path) {
    if (!node || node.kind !== "split") return null;
    node = node.children[i] ?? null;
  }
  return node;
}

/** Where a panel is, or null when it is not on the dashboard. */
export function pathOf(root: LayoutNode | null, id: DashboardPanelId): number[] | null {
  if (!root) return null;
  if (root.kind === "panel") return root.id === id ? [] : null;
  for (const [i, child] of root.children.entries()) {
    const below = pathOf(child, id);
    if (below) return [i, ...below];
  }
  return null;
}

/** A panel's own entry, or null when it is not on the dashboard. */
export function panelOf(layout: DashboardLayout, id: DashboardPanelId): LayoutPanel | null {
  return layoutPanels(layout.root).find((p) => p.id === id) ?? null;
}

/** The panels on the dashboard, in reading order. */
export const panelsOn = (layout: DashboardLayout): DashboardPanelId[] => layoutPanels(layout.root).map((p) => p.id);

/** "Add a panel": the panels not on the dashboard, in the usual order. */
export const panelsToAdd = (layout: DashboardLayout): DashboardPanelId[] => DASHBOARD_PANELS.filter((id) => !panelsOn(layout).includes(id));

/** The panels in a node, in reading order. */
export const panelsIn = (node: LayoutNode): DashboardPanelId[] => layoutPanels(node).map((p) => p.id);

/** Two trees laid out the same way, whatever their sizes. */
function sameShape(a: LayoutNode | null, b: LayoutNode | null): boolean {
  if (!a || !b) return a === b;
  if (a.kind === "panel" || b.kind === "panel") return a.kind === "panel" && b.kind === "panel" && a.id === b.id;
  return a.direction === b.direction && a.children.length === b.children.length && a.children.every((c, i) => sameShape(c, b.children[i]!));
}

/** A changed tree, tidied, or null when it breaks the limits. */
function finish(root: LayoutNode | null): DashboardLayout | null {
  const tidied = tidyLayout(root);
  return layoutFits(tidied) ? { root: tidied } : null;
}

/** Takes a node out of the tree by identity (the tree is left untidy). */
function removeNode(root: LayoutNode | null, node: LayoutNode): LayoutNode | null {
  if (root === node) return null;
  if (!root || root.kind === "panel") return root;
  const at = root.children.indexOf(node);
  if (at >= 0) root.children.splice(at, 1);
  else for (const child of root.children) removeNode(child, node);
  return root;
}

/** Puts `node` in place of the node at `path` (the root when the path is empty). */
function replaceAt(root: LayoutNode | null, path: Path, node: LayoutNode): LayoutNode {
  if (path.length === 0) return node;
  const parent = nodeAt(root, path.slice(0, -1)) as LayoutSplit;
  parent.children[path.at(-1)!] = node;
  return root!;
}

/** The share a newcomer to a split gets: as wide as the others on average in a row; in a column, its content's height or the usual share. */
function newcomerSize(into: LayoutSplit, moving: LayoutNode): number | null {
  if (into.direction === "column") {
    if (moving.size === null) return null;
    const shares = into.children.map((c) => c.size).filter((s): s is number => s !== null);
    return shares.length > 0 ? shares.reduce((a, b) => a + b, 0) / shares.length : 1;
  }
  return into.children.reduce((sum, c) => sum + (c.size ?? 1), 0) / Math.max(1, into.children.length);
}

/**
 * Puts `moving` beside the node at `path`, on `side`. Beside a panel (`share`), the two share that
 * panel's room; along the board (the root), the newcomer gets a usual share. When the node's
 * split already runs that way the newcomer joins it; otherwise the node and the newcomer become a
 * new split of their own in the node's place.
 */
function placeBeside(root: LayoutNode | null, path: Path, moving: LayoutNode, side: Side, share: boolean): LayoutNode {
  const axis = axisOf(side);
  const target = nodeAt(root, path);
  if (!root || !target) return { ...moving, size: null };
  const parent = path.length > 0 ? (nodeAt(root, path.slice(0, -1)) as LayoutSplit) : null;
  // Along the board, a root already running that way takes the newcomer at its start or end.
  const joining = share ? (parent?.direction === axis ? parent : null) : target.kind === "split" && target.direction === axis ? target : null;
  if (joining) {
    if (share && axis === "row") {
      const room = target.size ?? 1;
      target.size = room / 2;
      moving.size = room / 2;
    } else if (share && target.size !== null && moving.size !== null) {
      target.size /= 2;
      moving.size = target.size;
    } else moving.size = newcomerSize(joining, moving);
    if (share) joining.children.splice(path.at(-1)! + (first(side) ? 0 : 1), 0, moving);
    else if (first(side)) joining.children.unshift(moving);
    else joining.children.push(moving);
    return root;
  }
  const room = target.size;
  // In a new row the two are as wide as each other; in a new column the old one fills and the newcomer keeps its kind.
  target.size = axis === "column" || target.size !== null ? 1 : null;
  moving.size = moving.size === null ? null : 1;
  const pair: LayoutSplit = { kind: "split", direction: axis, size: room, children: first(side) ? [moving, target] : [target, moving] };
  return replaceAt(root, path, pair);
}

// ---------- changes ----------

/** The room an edge takes between two things side by side (its 6 pixels and a margin each side). */
export const ROW_EDGE_PX = 10;
/** UX-008: a board at least this wide takes a newly added panel as a column of its own at the right… */
export const NEW_COLUMN_BOARD_PX = 1600;
/** …as long as every column, the new one too, keeps at least this width. Beside the last panel, the same. */
export const COLUMN_KEEPS_PX = 320;
/** A new column is a fifth of the board, and never narrower than a column keeps. */
const NEW_COLUMN_PART = 0.2;

/** How wide the board is where Add panel was pressed, and how wide the last panel on it is (pixels, as drawn). */
export interface AddRoom {
  board: number;
  last: number;
}

/** The most things side by side inside a node (1 for a panel or a column of panels). */
function across(node: LayoutNode): number {
  if (node.kind === "panel") return 1;
  const each = node.children.map(across);
  return node.direction === "row" ? each.reduce((a, b) => a + b, 0) : Math.max(...each);
}

/**
 * A new column at the right of the board, a fifth of its width, when every column then keeps
 * COLUMN_KEEPS_PX (for each thing side by side inside it). Null when there is not the room.
 */
function asNewColumn(root: LayoutNode, entry: LayoutPanel, board: number): LayoutNode | null {
  const columns = root.kind === "split" && root.direction === "row" ? root.children : [root];
  const open = columns.filter((c) => !isFoldedPanel(c));
  const weights = open.map((c) => (c === root ? 1 : (c.size ?? 1)));
  const total = weights.reduce((a, b) => a + b, 0);
  const room = board - ROW_EDGE_PX * columns.length;
  const width = Math.max(COLUMN_KEEPS_PX, room * NEW_COLUMN_PART);
  if (total <= 0 || room - width <= 0) return null;
  if (open.some((c, i) => ((room - width) * weights[i]!) / total < COLUMN_KEEPS_PX * across(c))) return null;
  const column: LayoutPanel = { ...entry, size: (total * width) / (room - width) };
  if (root.kind === "split" && root.direction === "row") {
    root.children.push(column);
    return root;
  }
  return {
    kind: "split",
    direction: "row",
    size: root.size ?? 1,
    children: [
      { ...root, size: 1 },
      { ...column, size: width / (room - width) },
    ],
  };
}

const isFoldedPanel = (node: LayoutNode): boolean => node.kind === "panel" && node.collapsed;

/**
 * Add panel (UX-008): the new panel gets room of its own, never only its content's height.
 * - On a board at least NEW_COLUMN_BOARD_PX wide where every column keeps COLUMN_KEEPS_PX, a new
 *   column at the right (as the full Landscape layout has Counters).
 * - Else beside the last panel, when that is wide enough for the two to keep COLUMN_KEEPS_PX each
 *   (a portrait board: Counters beside Activity, as the full Portrait layout has it).
 * - Else under the last panel with the same share as it has (1 : 1), in the column it is in or a
 *   new one under it; too deep for that, at the foot of the nearest column.
 * Without `room` (Undo of Remove, a panel the Studio adds) it goes under the last panel. The board
 * keeps a list panel's few lines (dashboard-board.tsx), taking the room from the newcomer, which
 * scrolls. Already there: unchanged.
 */
export function addPanel(layout: DashboardLayout, id: DashboardPanelId, room?: AddRoom): DashboardLayout {
  if (pathOf(layout.root, id)) return layout;
  const entry: LayoutPanel = { kind: "panel", id, size: 1, collapsed: false };
  if (!layout.root) return { root: { ...entry, size: null } };
  const last = layoutPanels(layout.root).at(-1)!;
  if (room && room.board >= NEW_COLUMN_BOARD_PX) {
    const column = asNewColumn(copyNode(layout.root), entry, room.board);
    const added = column && finish(column);
    if (added) return added;
  }
  if (room && room.last >= 2 * COLUMN_KEEPS_PX + ROW_EDGE_PX && !last.collapsed) {
    const beside = finish(placeBeside(copyNode(layout.root), pathOf(layout.root, last.id)!, { ...entry }, "right", true));
    if (beside) return beside;
  }
  const root = copyNode(layout.root);
  const path = pathOf(root, last.id)!;
  const share = (nodeAt(root, path) as LayoutPanel).size ?? 1;
  const below = finish(placeUnder(root, path, { ...entry, size: share }));
  if (below) return below;
  // Too deep for a new column there: the foot of the nearest column it is in.
  const again = copyNode(layout.root);
  const at = pathOf(again, last.id)!;
  for (let k = at.length - 1; k >= 0; k--) {
    const split = nodeAt(again, at.slice(0, k)) as LayoutSplit;
    if (split.direction !== "column") continue;
    split.children.push({ ...entry, size: share });
    return finish(again) ?? layout;
  }
  return layout;
}

/**
 * Puts a newcomer under the node at `path` with the share it was given: into the column the node
 * is in, or with the node as a new column in its place (the two 1 : 1).
 */
function placeUnder(root: LayoutNode, path: Path, moving: LayoutPanel): LayoutNode {
  const parent = path.length > 0 ? (nodeAt(root, path.slice(0, -1)) as LayoutSplit) : null;
  if (parent?.direction === "column") {
    parent.children.splice(path.at(-1)! + 1, 0, moving);
    return root;
  }
  const target = nodeAt(root, path)!;
  const pair: LayoutSplit = {
    kind: "split",
    direction: "column",
    size: target.size,
    children: [
      { ...target, size: 1 },
      { ...moving, size: 1 },
    ],
  };
  return replaceAt(root, path, pair);
}

export function removePanel(layout: DashboardLayout, id: DashboardPanelId): DashboardLayout {
  const root = copyNode(layout.root);
  const path = pathOf(root, id);
  if (!path) return layout;
  return { root: tidyLayout(removeNode(root, nodeAt(root, path)!)) };
}

export function setCollapsed(layout: DashboardLayout, id: DashboardPanelId, collapsed: boolean): DashboardLayout {
  const next = copy(layout);
  const found = layoutPanels(next.root).find((p) => p.id === id);
  if (!found) return layout;
  found.collapsed = collapsed;
  return next;
}

/**
 * Moves a panel by dragging (D-24, decision 42): beside another panel, the two sharing that panel's
 * room, or along a side of the board as a full-height or full-width area. Gives back null when the
 * move would break the limits (too deep, or too many side by side), or the panel is not there.
 */
export function tryMovePanel(layout: DashboardLayout, id: DashboardPanelId, target: DropTarget): DashboardLayout | null {
  if ("panel" in target && target.panel === id) return null;
  const root = copyNode(layout.root);
  const from = pathOf(root, id);
  if (!from) return null;
  const moving = nodeAt(root, from) as LayoutPanel;
  const rest = tidyLayout(removeNode(root, moving));
  let placed: LayoutNode;
  if ("panel" in target) {
    const to = pathOf(rest, target.panel);
    if (!to) return null;
    placed = placeBeside(rest, to, moving, target.side, true);
  } else placed = placeBeside(rest, [], moving, target.board, false);
  const next = finish(placed);
  if (!next) return null;
  // Dropped where it already was: the sizes stay as they were too.
  return sameShape(next.root, layout.root) ? layout : next;
}

/** Moves a panel by dragging; unchanged when the move is not allowed. */
export function movePanel(layout: DashboardLayout, id: DashboardPanelId, target: DropTarget): DashboardLayout {
  return tryMovePanel(layout, id, target) ?? layout;
}

const SIDE_OF: Readonly<Record<Nudge, Side>> = { up: "top", down: "bottom", left: "left", right: "right" };

/** Inserts `moving` into a split at `index`, with a newcomer's share. */
function enter(into: LayoutSplit, moving: LayoutNode, index: number): void {
  moving.size = newcomerSize(into, moving);
  into.children.splice(Math.max(0, Math.min(into.children.length, index)), 0, moving);
}

/**
 * Moving a panel from the keyboard (an arrow key on its grip), one step that way:
 * - along the row or column it is in, it swaps places with the next thing; when that is a split
 *   running the other way, it goes into it (first in it going right or down, last going left or up);
 * - across the column or row it is in, it goes into the next thing that way at the same place (a
 *   panel there and it become a new column or row);
 * - at the end of its row or column it steps out beside the area it is in, and at last becomes a
 *   full-height or full-width area along that side of the board.
 * Unchanged when there is nowhere further to go, or the move would break the limits.
 */
export function nudgePanel(layout: DashboardLayout, id: DashboardPanelId, direction: Nudge): DashboardLayout {
  const root = copyNode(layout.root);
  const path = pathOf(root, id);
  if (!root || !path || path.length === 0) return layout;
  const axis: SplitDirection = direction === "up" || direction === "down" ? "column" : "row";
  const forward = direction === "down" || direction === "right";
  const step = forward ? 1 : -1;
  const old = nodeAt(root, path) as LayoutPanel;
  const moving: LayoutPanel = { ...old };
  const parentPath = path.slice(0, -1);
  const parent = nodeAt(root, parentPath) as LayoutSplit;
  const index = path.at(-1)!;
  let next: LayoutNode | null = root;

  if (parent.direction === axis) {
    const neighbour = parent.children[index + step];
    if (neighbour?.kind === "panel") {
      // Swap places, each keeping its size.
      parent.children[index] = neighbour;
      parent.children[index + step] = old;
      return finish(root) ?? layout;
    }
    if (neighbour) enter(neighbour, moving, forward ? 0 : neighbour.children.length);
    else {
      // At the end: out beside the area this row or column is in, or to the board's edge.
      let k = parentPath.length - 1;
      while (k >= 0 && (nodeAt(root, parentPath.slice(0, k)) as LayoutSplit).direction !== axis) k--;
      if (k >= 0) {
        const outer = nodeAt(root, parentPath.slice(0, k)) as LayoutSplit;
        enter(outer, moving, parentPath[k]! + (forward ? 1 : 0));
      } else {
        if (parentPath.length === 0) return layout;
        next = placeBeside(root, [], moving, SIDE_OF[direction], false);
      }
    }
  } else {
    const outerPath = parentPath.slice(0, -1);
    const outer = parentPath.length > 0 ? (nodeAt(root, outerPath) as LayoutSplit) : null;
    const at = parentPath.at(-1) ?? 0;
    const neighbour = outer?.children[at + step];
    if (!outer) next = placeBeside(root, [], moving, SIDE_OF[direction], false);
    else if (!neighbour) enter(outer, moving, at + (forward ? 1 : 0));
    else if (neighbour.kind === "split") enter(neighbour, moving, index);
    else {
      // Beside a lone panel: the two become a column (or row) the way this one was, at the same place.
      const side: Side = parent.direction === "column" ? (index === 0 ? "top" : "bottom") : index === 0 ? "left" : "right";
      next = placeBeside(root, [...outerPath, at + step], moving, side, true);
    }
  }
  const done = finish(removeNode(next, old));
  return done && !sameShape(done.root, layout.root) ? done : layout;
}

/** What is either side of a panel in the row or column it is in, for saying where it is. */
export function neighbours(
  layout: DashboardLayout,
  id: DashboardPanelId,
): { direction: SplitDirection; before: DashboardPanelId[] | null; after: DashboardPanelId[] | null } | null {
  const path = pathOf(layout.root, id);
  if (!path || path.length === 0) return null;
  const parent = nodeAt(layout.root, path.slice(0, -1)) as LayoutSplit;
  const index = path.at(-1)!;
  const named = (node: LayoutNode | undefined): DashboardPanelId[] | null => (node ? panelsIn(node) : null);
  return { direction: parent.direction, before: named(parent.children[index - 1]), after: named(parent.children[index + 1]) };
}

/**
 * Where Shift and an arrow resize a panel: the nearest row (left and right) or column (up and
 * down) it is in, and which of that split's children holds it.
 */
export function resizeSpot(layout: DashboardLayout, id: DashboardPanelId, axis: SplitDirection): { split: number[]; index: number } | null {
  const path = pathOf(layout.root, id);
  if (!path) return null;
  for (let k = path.length - 1; k >= 0; k--) {
    const split = nodeAt(layout.root, path.slice(0, k)) as LayoutSplit;
    if (split.direction === axis) return { split: path.slice(0, k), index: path[k]! };
  }
  return null;
}

/**
 * Drags the edge between item `i` and item `i + 1` by `delta` (the same units as the sizes, which
 * are measured lengths): one grows by what the other gives up. Neither goes below its smallest
 * size (`min`: one for both, or one per item).
 */
export function resizePair(sizes: readonly number[], i: number, delta: number, min: number | readonly number[]): number[] {
  const next = [...sizes];
  const a = next[i];
  const b = next[i + 1];
  if (a === undefined || b === undefined) return next;
  const total = a + b;
  const minA = Math.min(typeof min === "number" ? min : (min[i] ?? 0), total / 2);
  const minB = Math.min(typeof min === "number" ? min : (min[i + 1] ?? 0), total / 2);
  const grown = Math.max(minA, Math.min(total - minB, a + delta));
  next[i] = grown;
  next[i + 1] = total - grown;
  return next;
}

/**
 * A split's children after an edge in it was dragged: each gets a share equal to its measured
 * length (so a panel that followed its content now keeps the height it was given). Folded panels
 * keep what they had, for when they open again; a null length leaves that child alone.
 */
export function withSizes(layout: DashboardLayout, split: Path, sizes: readonly (number | null)[]): DashboardLayout {
  const next = copy(layout);
  const node = nodeAt(next.root, split);
  if (!node || node.kind !== "split") return layout;
  node.children.forEach((child, i) => {
    const size = sizes[i];
    if (size === null || size === undefined || (child.kind === "panel" && child.collapsed)) return;
    child.size = clampWeight(size);
  });
  return next;
}

// ---------- UX-010: how a layout is drawn in a narrow window ----------

/** Below this board width a layout whose top is a row is drawn as one scrolling column (a laptop window at 125%). */
export const ONE_COLUMN_BELOW_PX = 760;
/** How wide a panel side by side is comfortable; Chat a little wider. Not a limit: decision 42's 200 px still is. */
export const COMFORT_PX = 260;
export const CHAT_COMFORT_PX = 300;

/** How narrow drawing changed a layout: not at all, to two columns, to one, or a top column with its rows stacked. */
export type NarrowForm = "two" | "one" | "stacked" | null;

/** The width a node is comfortable at: its panels side by side at COMFORT_PX, with the edges between. */
export function comfortWidth(node: LayoutNode): number {
  if (node.kind === "panel") return node.collapsed ? 40 : node.id === "chat" ? CHAT_COMFORT_PX : COMFORT_PX;
  const each = node.children.map(comfortWidth);
  return node.direction === "row" ? each.reduce((a, b) => a + b, 0) + ROW_EDGE_PX * (each.length - 1) : Math.max(...each);
}

/** List panels share out height in a column made for a narrow window; the rest are as tall as what they show. */
const SHARES: Readonly<Partial<Record<DashboardPanelId, number>>> = { chat: 3, activity: 1 };

/** A node's panels, one under the other, in reading order, sized for a column made for a narrow window. */
function stacked(node: LayoutNode): LayoutPanel[] {
  return layoutPanels(node).map((p) => ({ ...p, size: SHARES[p.id] ?? null }));
}

/**
 * UX-010: the layout as drawn on a board `width` pixels wide (inside its padding). The saved layout is never changed;
 * only its drawing is, so it comes back as it was when the window is wider again:
 *  - a top row narrower than ONE_COLUMN_BELOW_PX: every panel in one column that scrolls, Chat first;
 *  - a top row narrower than is comfortable: two columns, the one with Chat (or the first) on the left and every other
 *    panel stacked on the right, instead of scrolling sideways;
 *  - a row inside a top column (Portrait's Music beside OBS) narrower than is comfortable: its panels stacked.
 */
export function narrowLayout(layout: DashboardLayout, width: number): { layout: DashboardLayout; form: NarrowForm } {
  const root = layout.root;
  if (!root || root.kind === "panel") return { layout, form: null };
  if (root.direction === "row") {
    if (width < ONE_COLUMN_BELOW_PX) {
      const panels = stacked(root);
      const chat = panels.filter((p) => p.id === "chat");
      return { layout: { root: { kind: "split", direction: "column", size: 1, children: [...chat, ...panels.filter((p) => p.id !== "chat")] } }, form: "one" };
    }
    if (comfortWidth(root) <= width || root.children.length < 2) return { layout, form: null };
    const at = Math.max(
      0,
      root.children.findIndex((c) => layoutPanels(c).some((p) => p.id === "chat")),
    );
    const left = root.children[at]!;
    const rest = root.children.filter((_, i) => i !== at);
    const right: LayoutSplit = {
      kind: "split",
      direction: "column",
      // As wide as the widest of the columns it takes in, so Chat keeps about half of a narrow board.
      size: Math.max(...rest.map((c) => c.size ?? 1)),
      children: rest.flatMap(stacked),
    };
    // A lone panel left alone in its column is just that panel.
    const rightNode: LayoutNode = right.children.length === 1 ? { ...right.children[0]!, size: right.size } : right;
    const leftNode: LayoutNode =
      left.kind === "split" && left.direction === "row" ? { kind: "split", direction: "column", size: left.size, children: stacked(left) } : left;
    return { layout: { root: { ...root, children: [leftNode, rightNode] } }, form: "two" };
  }
  // A top column: rows in it that are too narrow stack their panels in its place.
  let changed = false;
  const children = root.children.flatMap((c) => {
    if (c.kind === "split" && c.direction === "row" && comfortWidth(c) > width) {
      changed = true;
      return layoutPanels(c).map((p) => ({ ...p, size: c.size === null ? null : (SHARES[p.id] ?? null) }));
    }
    return [c];
  });
  return changed ? { layout: { root: { ...root, children } }, form: "stacked" } : { layout, form: null };
}
