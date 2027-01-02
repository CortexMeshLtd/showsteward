/**
 * The dashboard's panels as the layout places them (D-01 landscape, D-02 portrait), and D-24's
 * layout editing: the bar with the Layout choice, Add panel, Reset and Done; moving a panel by
 * dragging its header onto a side of another panel or of the board (decision 42); resizing by
 * dragging the edge between any two things side by side or stacked.
 *
 * The layout is a tree of rows and columns (dashboard-layout.ts in the protocol). Each split is a
 * `.dash-split` (data-direction row or column, data-path its place), each panel a `.dash-cell`,
 * and between two children of a split is a `.dash-edge`.
 *
 * While a panel is dragged, every other panel shows its four drop zones (left, right, top and
 * bottom) and the board's own edges show theirs; the zone under the pointer is lit and a preview
 * shows where the panel will land. A panel folded inside a row folds sideways to a narrow strip
 * with its name; elsewhere it folds to its header.
 *
 * Keyboard (D-24): while editing, each panel's grip is a button. Arrow keys move the panel one step
 * (nudgePanel in layout-model.ts) and say where it now is; Shift with an arrow key makes it
 * taller or shorter, wider or narrower. The edges are in the Tab order while editing too, and the
 * arrow keys move them. Every panel's options (Collapse, Remove, Edit layout) are always in its header.
 *
 * The same board is in the dashboard (DashboardBoard, with D-24's three layouts) and in every extra window (D-61,
 * extra-window/extra-window-app.tsx, with that window's own one): PanelBoard draws one layout and says what it became.
 *
 * Changes are shown at once and saved as they are made (use-layouts.ts). While an edge is being
 * dragged the layout being drawn is a draft, saved when the pointer is let go.
 */
import { Fragment, useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type KeyboardEvent, type PointerEvent, type ReactElement } from "react";
import type { DashboardLayout, DashboardLayouts, DashboardPanelId, LayoutKind, LayoutNode, LayoutSplit, SplitDirection } from "@showsteward/protocol";
import { Button, Icon, Segmented, useToaster, type IconName } from "@showsteward/ui";
import { MenuButton } from "../commands/commands-ui.js";
import { enterCompact } from "./compact-hook.js";
import {
  addPanel,
  chooseLayout,
  movePanel,
  narrowLayout,
  neighbours,
  nodeAt,
  nudgePanel,
  panelsIn,
  panelsOn,
  panelsToAdd,
  removePanel,
  resetShown,
  resizePair,
  resizeSpot,
  ROW_EDGE_PX,
  setCollapsed,
  shownKind,
  shownLayout,
  tryMovePanel,
  undoRemove,
  withShown,
  withSizes,
  type AddRoom,
  type DropTarget,
  type NarrowForm,
  type Nudge,
  type Path,
  type Side,
} from "./layout-model.js";
import { GRIP_HINT_ID, PanelFrameContext, type PanelFrame, type PanelsPlace } from "./panel-frame.js";
import { PANELS, type PanelData } from "./panels.js";
import type { LayoutsSaved } from "./layout-keeper.js";
import type { ChangeLayouts } from "./use-layouts.js";

/** The narrowest an open panel and the shortest a panel sharing a column's height are made. */
const MIN_PANEL_WIDTH_PX = 200;
const MIN_PANEL_PX = 90;
/**
 * UX-008: a list panel never goes below about four lines of its list (140 px), whatever is added
 * beside or under it; the room comes from the others, which scroll. Each adds what sits around its
 * list (Chat its header, message box and the line under that; Activity its header, the Alerts strip
 * and the two volumes), measured as drawn, since a narrow panel wraps them onto more rows. The
 * figures here are only until the first measuring.
 */
const LIST_KEEPS_PX = 140;
type ListKeeps = Readonly<Partial<Record<DashboardPanelId, number>>>;
const MIN_LIST_PANEL_PX: ListKeeps = {
  chat: LIST_KEEPS_PX + 130,
  activity: LIST_KEEPS_PX + 130,
};
/** The part of each list panel that scrolls: what is left of the panel is what sits around it. */
const LIST_PART: Readonly<Partial<Record<DashboardPanelId, string>>> = {
  chat: ".chat-log-wrap",
  activity: ".activity-feed",
};
/** A column's padding, so the dashed outline of its panels shows while editing. */
const COLUMN_PAD_PX = 6;
/** How far one arrow key press moves an edge. */
const KEY_STEP_PX = 32;
/** Dropping this close to the board's own edge makes a full-height or full-width area along it. */
const BOARD_EDGE_PX = 22;

const ARROWS: Readonly<Record<string, Nudge>> = { ArrowUp: "up", ArrowDown: "down", ArrowLeft: "left", ArrowRight: "right" };
const SIDES: readonly Side[] = ["left", "right", "top", "bottom"];
const SIDE_ICON: Readonly<Record<Side, IconName>> = { left: "left", right: "right", top: "up", bottom: "down" };

/** D-24's Layout choice, in the mock-up's order. Compact is a mode of its own (D-03), not a layout. */
const CHOICES: readonly { label: string; kind: LayoutKind | "compact" }[] = [
  { label: "Landscape", kind: "landscape" },
  { label: "Portrait", kind: "portrait" },
  { label: "Compact", kind: "compact" },
  { label: "My layout", kind: "mine" },
];

const windowShape = (): { width: number; height: number } => ({ width: window.innerWidth, height: window.innerHeight });

/** "Chat", "Chat and OBS", "Chat, Music and OBS". */
function listed(ids: readonly DashboardPanelId[]): string {
  const titles = ids.map((id) => PANELS[id].title);
  return titles.length <= 1 ? (titles[0] ?? "") : `${titles.slice(0, -1).join(", ")} and ${titles.at(-1)!}`;
}

/** A node's name for screen readers: a panel's title, or the row or column and what is in it. */
function nameOf(node: LayoutNode): string {
  return node.kind === "panel" ? PANELS[node.id].title : `the ${node.direction} with ${listed(panelsIn(node))}`;
}

/** Says where a panel is, for screen readers: what is beside it in its row, or above and below it in its column. */
export function placeWords(layout: DashboardLayout, id: DashboardPanelId): string {
  const title = PANELS[id].title;
  const near = neighbours(layout, id);
  if (!near) return `${title}: the only panel`;
  const row = near.direction === "row";
  const parts = [near.before && `${row ? "right of" : "below"} ${listed(near.before)}`, near.after && `${row ? "left of" : "above"} ${listed(near.after)}`];
  return `${title}: ${parts.filter(Boolean).join(", ")}`;
}

// ---------- sizes: how small each part may go ----------

const isFolded = (node: LayoutNode): boolean => node.kind === "panel" && node.collapsed;

/** The panels that are just their header now without being folded (OBS with Details closed). */
type HeadOnly = ReadonlySet<DashboardPanelId>;
const isColumn = (node: LayoutNode): boolean => node.kind === "split" && node.direction === "column";
/** In a column, a panel as tall as its header: folded, or with nothing under it. */
const isHead = (node: LayoutNode, heads: HeadOnly): boolean => node.kind === "panel" && (node.collapsed || heads.has(node.id));

/** The narrowest a node can be (a folded panel in a row is a strip as wide as its content). */
function minWidth(node: LayoutNode, inRow: boolean): number {
  if (node.kind === "panel") return node.collapsed && inRow ? 0 : MIN_PANEL_WIDTH_PX;
  if (node.direction === "row") return node.children.reduce((sum, c) => sum + minWidth(c, true), 0) + ROW_EDGE_PX * (node.children.length - 1);
  return Math.max(...node.children.map((c) => minWidth(c, false))) + COLUMN_PAD_PX;
}

/** The shortest a node can be when it shares out height (a column scrolls inside instead). */
function minHeight(node: LayoutNode, keeps: ListKeeps): number {
  if (node.kind === "panel") return node.collapsed ? 0 : (keeps[node.id] ?? MIN_LIST_PANEL_PX[node.id] ?? MIN_PANEL_PX);
  if (node.direction === "column") return 0;
  return Math.max(...node.children.map((c) => minHeight(c, keeps)));
}

/** Where a node sits: in a row, a column, or the board itself; `fit` when its height follows its content. */
interface Place {
  parent: SplitDirection | null;
  fit: boolean;
}

/** Whether a child's height follows its content: in a column, when it has no share (or is just a header); in a row, when the row's does. */
function childFits(parent: LayoutSplit, place: Place, child: LayoutNode, heads: HeadOnly): boolean {
  if (place.fit) return true;
  return parent.direction === "column" && (child.size === null || isHead(child, heads));
}

function flexOf(node: LayoutNode, place: Place, keeps: ListKeeps): CSSProperties {
  if (place.parent === null) return { flex: "1 1 0px", minWidth: minWidth(node, false), minHeight: minHeight(node, keeps) };
  if (place.parent === "row") {
    if (isFolded(node)) return { flex: "0 0 auto" };
    return { flex: `${node.size ?? 1} 1 0px`, minWidth: minWidth(node, true), minHeight: place.fit ? undefined : minHeight(node, keeps) };
  }
  if (place.fit) return { flex: "0 0 auto", minWidth: minWidth(node, false) };
  return { flex: `${node.size ?? 1} 1 0px`, minWidth: minWidth(node, false), minHeight: minHeight(node, keeps) };
}

/** Whether the edge before child `i` of a split can be dragged: not beside a folded panel (or, in a column, one that is just its header), nor in a column whose heights follow their content. */
function edgeMoves(split: LayoutSplit, place: Place, i: number, heads: HeadOnly): boolean {
  const before = split.children[i - 1];
  const after = split.children[i];
  if (!before || !after) return false;
  const still = (node: LayoutNode): boolean => (split.direction === "column" ? isHead(node, heads) : isFolded(node));
  if (still(before) || still(after)) return false;
  return !(split.direction === "column" && place.fit);
}

/** Where an edge is between the two things beside it, for screen readers: the first one's share of their room, in percent. */
const shareOf = (before: number, after: number): number => Math.round((100 * before) / Math.max(1e-6, before + after));

/** A stable key for a node: a panel's id, or a split's first panel. */
const keyOf = (node: LayoutNode): string => (node.kind === "panel" ? node.id : `split-${panelsIn(node)[0] ?? ""}`);

interface Rect {
  left: number;
  top: number;
  width: number;
  height: number;
}

const rectOf = (el: Element): Rect => {
  const r = el.getBoundingClientRect();
  return { left: r.left, top: r.top, width: r.width, height: r.height };
};

/** While a panel is dragged: the other panels and the sides each will take it on, the board's edges that will, where it is aimed and where the pointer is. */
interface Drag {
  id: DashboardPanelId;
  targets: { id: DashboardPanelId; rect: Rect; sides: Side[] }[];
  board: { rect: Rect; sides: Side[] };
  target: DropTarget | null;
  preview: Rect | null;
  x: number;
  y: number;
}

/** Where the panel would land, drawn as a box: half the panel it goes beside, or a band along the board. */
function previewOf(drag: Drag, target: DropTarget): Rect {
  const half = (r: Rect, side: Side, part: number): Rect => {
    if (side === "left") return { ...r, width: r.width * part };
    if (side === "right") return { ...r, left: r.left + r.width * (1 - part), width: r.width * part };
    if (side === "top") return { ...r, height: r.height * part };
    return { ...r, top: r.top + r.height * (1 - part), height: r.height * part };
  };
  if ("panel" in target) return half(drag.targets.find((t) => t.id === target.panel)!.rect, target.side, 0.5);
  const b = drag.board.rect;
  const inner = { left: b.left + 10, top: b.top + 10, width: b.width - 20, height: b.height - 20 };
  const part = target.board === "left" || target.board === "right" ? Math.min(0.33, 320 / inner.width) : Math.min(0.33, 220 / inner.height);
  return half(inner, target.board, part);
}

/** The bar along one of the board's own edges, in its padding. */
function boardZone(b: Rect, side: Side): Rect {
  const bar = 7;
  if (side === "left") return { left: b.left + 1, top: b.top + 10, width: bar, height: b.height - 20 };
  if (side === "right") return { left: b.left + b.width - bar - 1, top: b.top + 10, width: bar, height: b.height - 20 };
  if (side === "top") return { left: b.left + 10, top: b.top + 1, width: b.width - 20, height: bar };
  return { left: b.left + 10, top: b.top + b.height - bar - 1, width: b.width - 20, height: bar };
}

/** The drop zone under the pointer: near the board's own edge, that edge; over another panel, its nearest side. */
function aimAt(drag: Drag, x: number, y: number): DropTarget | null {
  const b = drag.board.rect;
  const fromEdge: [Side, number][] = [
    ["left", x - b.left],
    ["right", b.left + b.width - x],
    ["top", y - b.top],
    ["bottom", b.top + b.height - y],
  ];
  const edge = fromEdge.filter(([side, d]) => d < BOARD_EDGE_PX && drag.board.sides.includes(side)).sort((a, c) => a[1] - c[1])[0];
  if (edge) return { board: edge[0] };
  const over = drag.targets.find((t) => x >= t.rect.left && x <= t.rect.left + t.rect.width && y >= t.rect.top && y <= t.rect.top + t.rect.height);
  if (!over) return null;
  const r = over.rect;
  // The nearest side, measured as a share of the panel's size, so each side's zone is a quarter of it.
  const near: [Side, number][] = [
    ["left", (x - r.left) / r.width],
    ["right", (r.left + r.width - x) / r.width],
    ["top", (y - r.top) / r.height],
    ["bottom", (r.top + r.height - y) / r.height],
  ];
  const side = near.sort((a, c) => a[1] - c[1])[0]![0];
  return over.sides.includes(side) ? { panel: over.id, side } : null;
}

const sameTarget = (a: DropTarget | null, b: DropTarget | null): boolean => JSON.stringify(a) === JSON.stringify(b);

export interface DashboardBoardProps {
  layouts: DashboardLayouts;
  onLayouts: ChangeLayouts;
  editing: boolean;
  onEditing: (editing: boolean) => void;
  data: PanelData;
}

/** The dashboard's board: whichever of its layouts is on show. */
export function DashboardBoard({ layouts, onLayouts, ...board }: DashboardBoardProps): ReactElement {
  const kind = shownKind(layouts);
  return (
    <PanelBoard
      {...board}
      place="dashboard"
      layout={shownLayout(layouts)}
      owner="dashboard"
      name={layouts.chosen}
      onLayout={(next) => onLayouts(withShown(layouts, next))}
      onPutBack={(id, before) => onLayouts((now) => undoRemove(now, kind, id, before))}
    />
  );
}

/** What the board says of where its panels are. */
const PLACE_WORDS: Readonly<Record<PanelsPlace, { removed: (title: string) => string; addAgain: string; empty: string; emptyText: string; edit: string }>> = {
  dashboard: {
    removed: (title) => `${title} is off the dashboard`,
    addAgain: "Add it again from Edit layout, Add panel.",
    empty: "No panels on the dashboard",
    emptyText: "Edit the layout and add the panels you want.",
    edit: "Edit layout",
  },
  window: {
    removed: (title) => `${title} is out of this window`,
    addAgain: "Add it again from Edit window, Add panel.",
    empty: "Nothing in this window yet",
    emptyText: "Press Edit window, then Add panel, to choose what goes in it.",
    edit: "Edit window",
  },
};

export interface PanelBoardProps {
  place: PanelsPlace;
  /** As PanelFrame's. */
  owner: string;
  layout: DashboardLayout;
  /** Which layout it is, in the page (data-layout). */
  name: string;
  onLayout: (next: DashboardLayout) => void;
  /** Undo of Remove, pressed later: the panel comes back to the layout it was taken from, as that is by then. */
  onPutBack: (id: DashboardPanelId, before: DashboardLayout) => void;
  editing: boolean;
  onEditing: (editing: boolean) => void;
  data: PanelData;
}

export function PanelBoard({ place: where, owner, layout, name, onLayout, onPutBack, editing, onEditing, data }: PanelBoardProps): ReactElement {
  const toaster = useToaster();
  const words = PLACE_WORDS[where];
  const [draft, setDraft] = useState<DashboardLayout | null>(null);
  const board = useRef<HTMLDivElement>(null);
  // UX-010: how much room the board has inside its padding, for how the layout is drawn in a narrow window.
  const [room, setRoom] = useState<{ width: number; height: number } | null>(null);
  useLayoutEffect(() => {
    const el = board.current;
    if (!el) return;
    const measure = (): void => {
      const pad = getComputedStyle(el);
      const width = Math.round(el.clientWidth - parseFloat(pad.paddingLeft) - parseFloat(pad.paddingRight));
      const height = Math.round(el.clientHeight - parseFloat(pad.paddingTop) - parseFloat(pad.paddingBottom));
      setRoom((now) => (now && now.width === width && now.height === height ? now : { width, height }));
    };
    measure();
    const watch = new ResizeObserver(measure);
    watch.observe(el);
    return () => watch.disconnect();
  }, []);
  // While the layout is being edited it is drawn as saved, so what is dragged is what is kept; otherwise a narrow
  // window draws it in two columns or one instead of scrolling sideways. The saved layout is never changed by this.
  // An extra window is as wide as the streamer made it for the panels they put in it: always drawn as saved.
  const narrow: { layout: DashboardLayout; form: NarrowForm } =
    editing || draft || !room || where === "window" ? { layout: draft ?? layout, form: null } : narrowLayout(layout, room.width);
  const drawn = narrow.layout;
  const [drag, setDrag] = useState<Drag | null>(null);
  const dragNow = useRef<Drag | null>(null);
  dragNow.current = drag;
  const pressed = useRef<{ id: DashboardPanelId; x: number; y: number; moved: boolean } | null>(null);
  const [focusGrip, setFocusGrip] = useState<DashboardPanelId | null>(null);
  const [spoken, setSpoken] = useState("");
  // The edge with the keyboard on it, and where it was measured to be when it got there.
  const [edgeAt, setEdgeAt] = useState<{ edge: string; share: number } | null>(null);

  const change = onLayout;

  // A panel moved from the keyboard keeps focus on its grip, wherever it went.
  useLayoutEffect(() => {
    if (!focusGrip) return;
    board.current?.querySelector<HTMLElement>(`.dash-cell[data-panel="${focusGrip}"] .dash-grip`)?.focus();
    setFocusGrip(null);
  }, [focusGrip, drawn]);

  // Esc while dragging a panel puts it down where it was.
  const dragging = drag !== null;
  useEffect(() => {
    if (!dragging) return;
    const key = (event: globalThis.KeyboardEvent): void => {
      if (event.key !== "Escape") return;
      event.preventDefault();
      pressed.current = null;
      setDrag(null);
    };
    window.addEventListener("keydown", key, true);
    return () => window.removeEventListener("keydown", key, true);
  }, [dragging]);

  // ---------- panels that are just their header (OBS with Details closed) ----------
  const [heads, setHeads] = useState<HeadOnly>(new Set());
  const tellHead = useRef(new Map<DashboardPanelId, (headOnly: boolean) => void>());
  const onHeadOnly = (id: DashboardPanelId): ((headOnly: boolean) => void) => {
    let tell = tellHead.current.get(id);
    if (!tell) {
      tell = (headOnly) =>
        setHeads((now) => {
          if (now.has(id) === headOnly) return now;
          const next = new Set(now);
          if (headOnly) next.add(id);
          else next.delete(id);
          return next;
        });
      tellHead.current.set(id, tell);
    }
    return tell;
  };

  // ---------- measuring ----------
  // UX-008: each list panel keeps four lines of its list, on top of whatever sits around the list as drawn.
  const [keeps, setKeeps] = useState<ListKeeps>({});
  useLayoutEffect(() => {
    const el = board.current;
    if (!el) return;
    const measure = (): void => {
      const next: Partial<Record<DashboardPanelId, number>> = {};
      for (const [id, part] of Object.entries(LIST_PART) as [DashboardPanelId, string][]) {
        const cell = el.querySelector<HTMLElement>(`.dash-cell[data-panel="${id}"]`);
        const list = cell?.querySelector<HTMLElement>(part);
        if (!cell || !list || list.offsetParent === null) continue;
        next[id] = Math.ceil(cell.getBoundingClientRect().height - list.getBoundingClientRect().height + LIST_KEEPS_PX);
      }
      setKeeps((now) => {
        const ids = new Set([...Object.keys(now), ...Object.keys(next)] as DashboardPanelId[]);
        return [...ids].every((id) => Math.abs((now[id] ?? 0) - (next[id] ?? 0)) <= 2) ? now : next;
      });
    };
    measure();
    const watch = new ResizeObserver(measure);
    for (const id of Object.keys(LIST_PART)) {
      const cell = el.querySelector<HTMLElement>(`.dash-cell[data-panel="${id}"]`);
      if (cell) watch.observe(cell);
      const list = cell?.querySelector<HTMLElement>(LIST_PART[id as DashboardPanelId]!);
      if (list) watch.observe(list);
    }
    return () => watch.disconnect();
  }, [drawn]);

  const splitEl = (path: Path): HTMLElement | null => board.current?.querySelector<HTMLElement>(`.dash-split[data-path="${path.join(".")}"]`) ?? null;
  /**
   * The room each child of a split takes, which is what it is given by its share. A column is drawn 3 pixels over it all
   * round (dashboard.css, its padding and its margin): counted as well, they moved an edge by up to 4 pixels less than the
   * pointer.
   */
  const lengths = (path: Path, axis: SplitDirection): number[] =>
    [...(splitEl(path)?.querySelectorAll<HTMLElement>(":scope > .dash-cell, :scope > .dash-split") ?? [])].map((el) => {
      const { width, height } = el.getBoundingClientRect();
      const { marginLeft, marginRight, marginTop, marginBottom } = getComputedStyle(el);
      return axis === "row" ? width + parseFloat(marginLeft) + parseFloat(marginRight) : height + parseFloat(marginTop) + parseFloat(marginBottom);
    });
  /** The smallest each child of a split may be made by dragging an edge, as `lengths` measures it. */
  const mins = (split: LayoutSplit): number[] =>
    split.children.map((c) =>
      split.direction === "row" ? minWidth(c, true) - (isColumn(c) ? COLUMN_PAD_PX : 0) : isFolded(c) ? 0 : minHeight(c, keeps) || MIN_PANEL_PX,
    );

  // ---------- resizing: the edge between two children of a split ----------
  const resize = (from: DashboardLayout, path: Path, index: number, delta: number, start?: number[]): DashboardLayout | null => {
    const split = nodeAt(from.root, path);
    if (!split || split.kind !== "split") return null;
    const before = start ?? lengths(path, split.direction);
    const sizes: (number | null)[] = resizePair(before, index, delta, mins(split));
    // One that is just its header now keeps the share it has once it opens, in the new sizes' terms; no share stays none.
    const pair = (split.children[index]?.size ?? 0) + (split.children[index + 1]?.size ?? 0);
    const scale = pair > 0 ? ((before[index] ?? 0) + (before[index + 1] ?? 0)) / pair : 0;
    if (split.direction === "column")
      split.children.forEach((c, i) => {
        if (isHead(c, heads)) sizes[i] = c.size === null || scale === 0 ? null : c.size * scale;
      });
    return withSizes(from, path, sizes);
  };

  const startEdgeDrag = (event: PointerEvent<HTMLDivElement>, path: Path, axis: SplitDirection, index: number): void => {
    if (event.button !== 0) return;
    event.preventDefault();
    const el = event.currentTarget;
    el.setPointerCapture(event.pointerId);
    const from = layout;
    const start = lengths(path, axis);
    const origin = axis === "row" ? event.clientX : event.clientY;
    let last: DashboardLayout | null = null;
    const move = (e: globalThis.PointerEvent): void => {
      last = resize(from, path, index, (axis === "row" ? e.clientX : e.clientY) - origin, start);
      setDraft(last);
    };
    const up = (): void => {
      el.removeEventListener("pointermove", move);
      el.removeEventListener("pointerup", up);
      el.removeEventListener("pointercancel", up);
      setDraft(null);
      if (last) change(last);
    };
    el.addEventListener("pointermove", move);
    el.addEventListener("pointerup", up);
    el.addEventListener("pointercancel", up);
  };

  const edgeKey = (event: KeyboardEvent<HTMLDivElement>, path: Path, axis: SplitDirection, index: number): void => {
    const step = { ArrowLeft: -1, ArrowUp: -1, ArrowRight: 1, ArrowDown: 1 }[event.key];
    if (step === undefined || (axis === "row") !== (event.key === "ArrowLeft" || event.key === "ArrowRight")) return;
    event.preventDefault();
    const next = resize(layout, path, index, step * KEY_STEP_PX);
    if (!next) return;
    change(next);
    // From here the two have the shares they were given.
    setEdgeAt(null);
  };

  // ---------- moving a panel: dragging its header onto a side of another panel or of the board ----------
  const beginDrag = (id: DashboardPanelId, x: number, y: number): Drag | null => {
    const el = board.current;
    if (!el) return null;
    const allowed = (target: DropTarget): boolean => tryMovePanel(layout, id, target) !== null;
    const targets = [...el.querySelectorAll<HTMLElement>(".dash-cell[data-panel]")]
      .map((cell) => cell.getAttribute("data-panel") as DashboardPanelId)
      .filter((other) => other !== id)
      .map((other) => ({
        id: other,
        rect: rectOf(el.querySelector(`.dash-cell[data-panel="${other}"]`)!),
        sides: SIDES.filter((side) => allowed({ panel: other, side })),
      }));
    return { id, targets, board: { rect: rectOf(el), sides: SIDES.filter((side) => allowed({ board: side })) }, target: null, preview: null, x, y };
  };

  const headDown = (event: PointerEvent<HTMLDivElement>, id: DashboardPanelId): void => {
    if (!editing || event.button !== 0) return;
    const target = event.target as Element;
    const head = target.closest(".panel-head");
    if (!head || !event.currentTarget.contains(head)) return;
    if (target.closest("button, a, input, select, textarea, label, [role=radiogroup], .menu") && !target.closest(".dash-grip")) return;
    event.preventDefault();
    event.currentTarget.setPointerCapture(event.pointerId);
    pressed.current = { id, x: event.clientX, y: event.clientY, moved: false };
  };
  const headMove = (event: PointerEvent<HTMLDivElement>): void => {
    const p = pressed.current;
    if (!p) return;
    if (!p.moved && Math.hypot(event.clientX - p.x, event.clientY - p.y) < 5) return;
    const current = p.moved ? dragNow.current : beginDrag(p.id, event.clientX, event.clientY);
    p.moved = true;
    if (!current) return;
    const target = aimAt(current, event.clientX, event.clientY);
    const next: Drag = {
      ...current,
      x: event.clientX,
      y: event.clientY,
      target,
      preview: sameTarget(target, current.target) ? current.preview : target ? previewOf(current, target) : null,
    };
    dragNow.current = next;
    setDrag(next);
  };
  const headUp = (): void => {
    const p = pressed.current;
    pressed.current = null;
    const target = dragNow.current?.target ?? null;
    setDrag(null);
    if (!p?.moved || !target) return;
    const next = movePanel(layout, p.id, target);
    if (next === layout) return;
    change(next);
    setSpoken(placeWords(next, p.id));
  };

  // ---------- the grip from the keyboard ----------
  const gripKey = (event: KeyboardEvent<HTMLButtonElement>, id: DashboardPanelId): void => {
    const direction = ARROWS[event.key];
    if (!direction) return;
    event.preventDefault();
    if (event.shiftKey) {
      // Bigger or smaller: the edge after it in the nearest row (or column), or before it when it is last.
      const axis: SplitDirection = direction === "up" || direction === "down" ? "column" : "row";
      const spot = resizeSpot(layout, id, axis);
      const split = spot && nodeAt(layout.root, spot.split);
      if (!spot || !split || split.kind !== "split") return;
      const last = spot.index === split.children.length - 1;
      const edge = last ? spot.index - 1 : spot.index;
      if (!edgeMoves(split, { parent: null, fit: fitsAt(spot.split) }, edge + 1, heads)) return;
      const grow = direction === "down" || direction === "right" ? KEY_STEP_PX : -KEY_STEP_PX;
      const next = resize(layout, spot.split, edge, last ? -grow : grow);
      if (next) change(next);
      return;
    }
    const next = nudgePanel(layout, id, direction);
    if (next === layout) return;
    change(next);
    setFocusGrip(id);
    setSpoken(placeWords(next, id));
  };

  /** Whether the split at a path has its height from its content (so its column's edges do not move). */
  const fitsAt = (path: Path): boolean => splitEl(path)?.getAttribute("data-fit") === "true";

  const frameFor = (id: DashboardPanelId, collapsed: boolean): PanelFrame => ({
    title: PANELS[id].title,
    place: where,
    owner,
    editing,
    collapsed,
    onCollapse: (fold) => change(setCollapsed(layout, id, fold)),
    onRemove: () => {
      const before = layout;
      change(removePanel(layout, id));
      toaster.show({
        kind: "done",
        title: words.removed(PANELS[id].title),
        text: words.addAgain,
        action: { label: "Undo", run: () => onPutBack(id, before) },
      });
    },
    onEditLayout: () => onEditing(true),
    onHeadOnly: onHeadOnly(id),
    onGripKey: (event) => gripKey(event, id),
  });

  // In one column (UX-010) Chat fills the board's first view; the others follow below it.
  const shownKeeps: ListKeeps = narrow.form === "one" && room ? { ...keeps, chat: Math.max(keeps.chat ?? 0, room.height - 2 * COLUMN_PAD_PX) } : keeps;
  const renderNode = (node: LayoutNode, path: Path, place: Place): ReactElement => {
    const style = flexOf(node, place, shownKeeps);
    if (node.kind === "panel") {
      const folded = node.collapsed;
      return (
        <div
          className="dash-cell"
          data-panel={node.id}
          data-collapsed={folded ? "true" : undefined}
          data-fold={folded && place.parent === "row" ? "side" : undefined}
          data-size={place.fit || folded ? "auto" : "share"}
          data-dragging={drag?.id === node.id ? "true" : undefined}
          style={style}
          onPointerDown={(e) => headDown(e, node.id)}
          onPointerMove={headMove}
          onPointerUp={headUp}
          onPointerCancel={() => {
            pressed.current = null;
            setDrag(null);
          }}
        >
          <PanelFrameContext.Provider value={frameFor(node.id, folded)}>{PANELS[node.id].render(data)}</PanelFrameContext.Provider>
        </div>
      );
    }
    const fit = place.fit || (place.parent === "column" && node.size === null);
    const here: Place = { parent: place.parent, fit };
    return (
      <div className="dash-split" data-direction={node.direction} data-path={path.join(".")} data-fit={fit ? "true" : undefined} style={style}>
        {node.children.map((child, i) => {
          // A layout drawn for a narrow window is not the saved one: its edges do not move.
          const moves = i > 0 && narrow.form === null && edgeMoves(node, here, i, heads);
          const prev = node.children[i - 1];
          return (
            <Fragment key={keyOf(child)}>
              {prev && (
                <div
                  className="dash-edge"
                  data-axis={node.direction}
                  role={moves ? "separator" : undefined}
                  aria-orientation={moves ? (node.direction === "row" ? "vertical" : "horizontal") : undefined}
                  aria-valuemin={moves ? 0 : undefined}
                  aria-valuemax={moves ? 100 : undefined}
                  aria-valuenow={moves ? (edgeAt?.edge === `${path.join(".")}:${i}` ? edgeAt.share : shareOf(prev.size ?? 1, child.size ?? 1)) : undefined}
                  aria-label={moves ? `Edge between ${nameOf(prev)} and ${nameOf(child)}` : undefined}
                  data-resizable={moves ? "true" : undefined}
                  tabIndex={editing && moves ? 0 : -1}
                  title={moves ? "Drag to resize" : undefined}
                  onFocus={
                    moves
                      ? () => {
                          const at = lengths(path, node.direction);
                          setEdgeAt({ edge: `${path.join(".")}:${i}`, share: shareOf(at[i - 1] ?? 1, at[i] ?? 1) });
                        }
                      : undefined
                  }
                  onPointerDown={moves ? (e) => startEdgeDrag(e, path, node.direction, i - 1) : undefined}
                  onKeyDown={moves ? (e) => edgeKey(e, path, node.direction, i - 1) : undefined}
                />
              )}
              {renderNode(child, [...path, i], { parent: node.direction, fit: childFits(node, here, child, heads) })}
            </Fragment>
          );
        })}
      </div>
    );
  };

  if (drawn.root === null)
    return (
      <div className="dash-board dash-none" ref={board}>
        <div className="empty">
          <Icon name="grid" size="xl" />
          <b>{words.empty}</b>
          <p>{where === "window" && editing ? "Press Add panel to choose what goes in it." : words.emptyText}</p>
          {!editing && <Button label={words.edit} icon="grid" onClick={() => onEditing(true)} />}
        </div>
      </div>
    );

  const box = (r: Rect): CSSProperties => ({ left: r.left, top: r.top, width: r.width, height: r.height });
  const isAim = (target: DropTarget): boolean => sameTarget(drag?.target ?? null, target);

  return (
    <div
      className="dash-board"
      ref={board}
      data-editing={editing ? "true" : undefined}
      data-dragging={drag ? "true" : undefined}
      data-stale={data.connection === null ? undefined : String(data.connection !== "connected")}
      data-layout={name}
      data-narrow={narrow.form ?? undefined}
    >
      {renderNode(drawn.root, [], { parent: null, fit: false })}
      {drag && (
        <div className="dash-drag" aria-hidden="true">
          {drag.board.sides.map((side) => (
            <div
              key={side}
              className="dash-board-zone"
              data-side={side}
              data-active={isAim({ board: side }) ? "true" : undefined}
              style={box(boardZone(drag.board.rect, side))}
            />
          ))}
          {drag.targets.map((t) => (
            <div
              key={t.id}
              className="dash-target"
              data-panel={t.id}
              data-active={drag.target && "panel" in drag.target && drag.target.panel === t.id ? "true" : undefined}
              style={box(t.rect)}
            >
              {t.sides.map((side) => (
                <span key={side} className="dash-zone" data-side={side} data-active={isAim({ panel: t.id, side }) ? "true" : undefined}>
                  <Icon name={SIDE_ICON[side]} size="sm" />
                </span>
              ))}
            </div>
          ))}
          {drag.preview && (
            <div className="dash-drop" style={box(drag.preview)}>
              <span className="dash-drop-label">
                <Icon name={PANELS[drag.id].icon} size="sm" />
                {PANELS[drag.id].title}
              </span>
            </div>
          )}
          <div
            className="dash-ghost"
            style={drag.x > window.innerWidth - 200 ? { right: window.innerWidth - drag.x + 14, top: drag.y + 14 } : { left: drag.x + 14, top: drag.y + 14 }}
          >
            <Icon name="grip" size="sm" />
            {PANELS[drag.id].title}
          </div>
        </div>
      )}
      <p className="sr-only" id={GRIP_HINT_ID}>
        Arrow keys move the panel. Shift and an arrow key make it bigger or smaller.
      </p>
      <p className="sr-only dash-spoken" role="status">
        {spoken}
      </p>
    </div>
  );
}

/** UX-008: how wide the board and its last panel are as drawn, for where Add panel puts a panel. Undefined when the board isn't there. */
export function roomOnBoard(layout: DashboardLayout): AddRoom | undefined {
  const board = document.querySelector<HTMLElement>(".dash-board");
  if (!board) return undefined;
  const pad = getComputedStyle(board);
  const inner = board.clientWidth - parseFloat(pad.paddingLeft) - parseFloat(pad.paddingRight);
  const lastId = panelsOn(layout).at(-1);
  const last = lastId ? board.querySelector(`.dash-cell[data-panel="${lastId}"]`) : null;
  return { board: inner, last: last ? last.getBoundingClientRect().width : 0 };
}

/** D-24's bar under the top bar while the layout is being edited. */
export function EditBar({
  layouts,
  onLayouts,
  settled,
  onDone,
}: {
  layouts: DashboardLayouts;
  onLayouts: ChangeLayouts;
  /** Whether every change has been saved, once what is on its way has arrived. */
  settled: () => Promise<LayoutsSaved>;
  onDone: () => void;
}): ReactElement {
  const toaster = useToaster();
  const layout = shownLayout(layouts);
  const toAdd = panelsToAdd(layout);
  return (
    <div className="edit-bar" role="region" aria-label="Editing layout" id="edit-bar">
      <Icon name="move" />
      <b>Editing layout</b>
      <span className="muted edit-bar-hint">Drag a panel by its header. Drag edges to resize.</span>
      <span className="label">Layout</span>
      <Segmented
        label="Layout"
        options={CHOICES.map((c) => ({ label: c.label }))}
        value={CHOICES.findIndex((c) => c.kind === layouts.chosen)}
        onChange={(i) => {
          const kind = CHOICES[i]?.kind;
          if (!kind) return;
          if (kind === "compact") enterCompact();
          else onLayouts(chooseLayout(layouts, kind));
        }}
      />
      <MenuButton
        label="Add a panel"
        heading="Add a panel"
        trigger={
          <button type="button" className="btn sm" disabled={toAdd.length === 0} title={toAdd.length === 0 ? "Every panel is on the dashboard" : undefined}>
            <Icon name="plus" size="sm" />
            <span>Add panel</span>
          </button>
        }
        items={() =>
          toAdd.map((id) => ({
            label: PANELS[id].title,
            icon: PANELS[id].icon,
            onSelect: () => onLayouts(withShown(layouts, addPanel(layout, id, roomOnBoard(layout)))),
          }))
        }
      />
      <Button
        label="Reset"
        variant="ghost"
        size="sm"
        onClick={() => {
          const before = layout;
          const kind = shownKind(layouts);
          onLayouts(resetShown(layouts, windowShape()));
          toaster.show({
            kind: "done",
            title: "Layout put back as it started",
            action: { label: "Undo", run: () => onLayouts((now) => ({ ...now, [kind]: before })) },
          });
        }}
      />
      <Button
        label="Done"
        variant="primary"
        size="sm"
        onClick={() => {
          // Every change is kept as it is made; Done only ends editing, and says whether it is saved.
          onDone();
          void settled().then((result) => {
            if (result === "saved") toaster.show({ kind: "done", title: "Layout saved" });
            else if (result === "waiting")
              toaster.show({
                kind: "warning",
                title: "Layout not saved yet",
                text: "It is kept in this window, and saved when ShowSteward's background service is back.",
              });
          });
        }}
      />
    </div>
  );
}
