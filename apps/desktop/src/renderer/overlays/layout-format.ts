/**
 * The overlay layout editor's words and maths (S-O02), pure so they are tested alone: what each
 * widget is called and which icon it has, the "In this layout" list (front first, the whole-canvas ones
 * apart, the Find box), moving a widget forward or back, where the canvas labels go, snapping while
 * dragging, nudging with the arrow keys, the anchor's words, and the Undo history.
 */
import {
  isWidgetType,
  WIDGET_ANCHORS,
  widgetAnchorOf,
  type AddableWidgetType,
  type PlayerLayout,
  type PlayerWidget,
  type WidgetAnchor,
  type WidgetPlace,
  type WidgetType,
} from "@showsteward/protocol";
import type { IconName } from "@showsteward/ui";

export interface Rect {
  x: number;
  y: number;
  width: number;
  height: number;
}

export type Canvas = PlayerLayout["canvas"];

/** S-O04, on one layout, or on the one showing now. */
export const previewRoute = (layout?: string): string => `#overlay-preview${layout ? `/${layout}` : ""}`;
export const previewRouteOf = (hash: string): string | null => /^#overlay-preview\/([a-z0-9-]+)$/.exec(hash)?.[1] ?? null;

import { isEffects, widgetLabel } from "@showsteward/protocol";

export { isEffects, widgetLabel };

/** Whether the widget fills the whole canvas (the alert and effect stages, as ShowSteward sets them up). */
export const fillsCanvas = (w: Rect, canvas: Canvas): boolean => w.x <= 0 && w.y <= 0 && w.x + w.width >= canvas.width && w.y + w.height >= canvas.height;

const ICONS: Readonly<Record<WidgetType, IconName>> = {
  "animation-stage": "bell",
  chat: "chat",
  goal: "dollar",
  "latest-follower": "heart",
  "latest-donation": "dollar",
  "chat-highlight": "pin",
  counter: "plus",
  countdown: "clock",
  image: "image",
  "text-label": "type",
  "event-list": "list",
  "stream-tops": "award",
  "emote-wall": "smile",
  poll: "sort",
  prediction: "award",
  "hype-train": "sparkle",
  sounds: "volume",
  "giveaway-card": "gift",
  "now-playing": "music",
  "next-stream": "calendar",
  "end-credits": "film",
  wheel: "repeat",
  "heist-card": "dice",
  leaderboard: "coin",
};
export const widgetIcon = (w: Pick<PlayerWidget, "type">): IconName => (isWidgetType(w.type) ? ICONS[w.type] : "layers");

/** The widgets front first: higher layer in front, and of two on the same layer the later one. */
export function frontFirst(widgets: readonly PlayerWidget[]): PlayerWidget[] {
  return widgets
    .map((w, i) => ({ w, i }))
    .sort((a, b) => b.w.layer - a.w.layer || b.i - a.i)
    .map(({ w }) => w);
}

/** S-O02's "In this layout" list, front first. Command animations and reward effects fill the canvas and have their own row under it. */
export const listedWidgets = (widgets: readonly PlayerWidget[]): PlayerWidget[] => frontFirst(widgets).filter((w) => !isEffects(w));

/** New layers for every widget so they stack in `order` (front first). Only widgets whose layer changes are returned. */
export function layersFor(widgets: readonly PlayerWidget[], order: readonly string[]): WidgetPlace[] {
  const n = order.length;
  return order.flatMap((id, i) => {
    const w = widgets.find((x) => x.id === id);
    const layer = n - i;
    return w && w.layer !== layer ? [{ id, layer }] : [];
  });
}

/**
 * The layers after moving `id` to place `to` in the listed order (0 is the front): every widget keeps
 * its place in the whole stack except that one; unlisted widgets (the effects stage) stay in front.
 */
export function moveInList(widgets: readonly PlayerWidget[], id: string, to: number): WidgetPlace[] {
  const all = frontFirst(widgets);
  const listed = all.filter((w) => !isEffects(w)).map((w) => w.id);
  const from = listed.indexOf(id);
  if (from < 0) return [];
  const target = Math.max(0, Math.min(listed.length - 1, to));
  if (target === from) return [];
  listed.splice(from, 1);
  listed.splice(target, 0, id);
  const order = [...all.filter(isEffects).map((w) => w.id), ...listed];
  return layersFor(widgets, order);
}

/** "Layer 3 of 6. Alerts are in front of it." `nameOf` names the one in front (the editor's own names, UX-072). */
export function layerWords(widgets: readonly PlayerWidget[], id: string, nameOf: (w: PlayerWidget) => string = widgetLabel): string {
  const listed = listedWidgets(widgets);
  const at = listed.findIndex((w) => w.id === id);
  if (at < 0) return "";
  const front = listed[at - 1];
  const place = `Layer ${at + 1} of ${listed.length}.`;
  if (!front) return `${place} Nothing is in front of it.`;
  const label = nameOf(front);
  return `${place} ${label} ${["Alerts", "End credits"].includes(label) ? "are" : "is"} in front of it.`;
}

// ---------- the element list (UX-071, UX-072) ----------

/** A layout with more elements than this gets a "Find among N elements" box over its list. */
export const FIND_AFTER = 12;

/** "Find among 29 elements". */
export const findWords = (count: number): string => `Find among ${count} element${count === 1 ? "" : "s"}`;

/**
 * The list's two parts, each front first: the elements placed on the canvas, and those that fill the
 * whole canvas (Alerts, Emote wall, End credits, Wheel), which are listed with Effects and draw no
 * labelled box (UX-071). Effects is in neither: it has its own row.
 */
export function listParts(widgets: readonly PlayerWidget[], canvas: Canvas): { placed: PlayerWidget[]; whole: PlayerWidget[] } {
  const listed = listedWidgets(widgets);
  return { placed: listed.filter((w) => !fillsCanvas(w, canvas)), whole: listed.filter((w) => fillsCanvas(w, canvas)) };
}

/** Whether a name has what was typed in the Find box in it, whatever the case and spacing. */
export function findsName(name: string, query: string): boolean {
  const q = query.trim().replace(/\s+/g, " ").toLowerCase();
  return q === "" || name.replace(/\s+/g, " ").toLowerCase().includes(q);
}

/**
 * Where Alt+Up or Alt+Down sends a row: the place, in the whole listed order (listedWidgets), of the
 * row just above or below it among those `shown` (its part of the list, after the Find box). Null at
 * either end, so nothing moves.
 */
export function stepPlace(widgets: readonly PlayerWidget[], shown: readonly string[], id: string, by: -1 | 1): number | null {
  const at = shown.indexOf(id);
  const next = at < 0 ? undefined : shown[at + by];
  if (next === undefined) return null;
  const place = listedWidgets(widgets).findIndex((w) => w.id === next);
  return place < 0 ? null : place;
}

/** The note on the canvas for the elements that fill it: "+ 4 that fill the whole canvas". */
export const fillsNote = (count: number): string => `+ ${count} that fill${count === 1 ? "s" : ""} the whole canvas`;

// ---------- the canvas labels (UX-071) ----------

/** A box on the canvas, in screen pixels, with the width its label needs to show its whole name. */
export interface LabelBox extends Rect {
  id: string;
  /** The label's own width with its whole name, in screen pixels. */
  natural: number;
}

/** Where a label goes: shown or not, and how wide it may be (it ends in "…" when narrower than its name). */
export interface LabelPlace {
  show: boolean;
  width: number;
  /** The whole name shows; otherwise the box shows it on hover. */
  whole: boolean;
}

/**
 * In screen pixels: boxes narrower than `minBox` show no label; a label sits `inset` in from its box's
 * corner, is at most `height` tall, keeps `gap` from the next, and, cut short, is left out with less than `minWidth` of room.
 */
export const LABEL = { minBox: 60, inset: 3.5, height: 18, gap: 4, minWidth: 32 } as const;

/**
 * Each box's label, in its top left corner, so that no two overlap. Worked out front first: the one in
 * front keeps its label, and one behind is cut short before it, or left out when it starts under it or
 * has too little room. `blocked` are other words on the canvas that labels keep clear of (the Safe area
 * note and the whole-canvas note). Boxes under 60 px wide show their name on hover only.
 */
export function canvasLabels(boxesFrontFirst: readonly LabelBox[], blocked: readonly Rect[] = []): Map<string, LabelPlace> {
  const kept: Rect[] = [...blocked];
  const places = new Map<string, LabelPlace>();
  for (const box of boxesFrontFirst) {
    const x = box.x + LABEL.inset;
    const y = box.y + LABEL.inset;
    let room = Math.min(box.natural, box.width - 2 * LABEL.inset);
    let under = box.width < LABEL.minBox;
    for (const k of kept) {
      if (under) break;
      const sameLine = k.y < y + LABEL.height && y < k.y + k.height;
      if (!sameLine) continue;
      if (k.x <= x + LABEL.gap && x < k.x + k.width + LABEL.gap) under = true;
      else if (k.x > x) room = Math.min(room, k.x - LABEL.gap - x);
    }
    // A short name that fits whole always shows; one cut short needs room for a few letters and the "…".
    if (under || (room < box.natural && room < LABEL.minWidth)) {
      places.set(box.id, { show: false, width: 0, whole: false });
      continue;
    }
    // Room for the whole name: its own width, rounded up so that it is never cut by a fraction of a pixel.
    const whole = room >= box.natural;
    const width = whole ? Math.ceil(box.natural) : Math.floor(room);
    kept.push({ x, y, width, height: LABEL.height });
    places.set(box.id, { show: true, width, whole });
  }
  return places;
}

/** Whether any label shown meets `rect`: the Safe area note gives way to the elements' names. */
export function meetsALabel(boxes: readonly LabelBox[], places: ReadonlyMap<string, LabelPlace>, rect: Rect): boolean {
  return boxes.some((b) => {
    const place = places.get(b.id);
    if (!place?.show) return false;
    const x = b.x + LABEL.inset;
    const y = b.y + LABEL.inset;
    return x < rect.x + rect.width && rect.x < x + place.width && y < rect.y + rect.height && rect.y < y + LABEL.height;
  });
}

// ---------- snapping ----------

/** How close, in canvas pixels, an edge must come to a line to snap to it. */
export const SNAP_DISTANCE = 12;
/** The safe area: 5% in from each edge (the mock-up's dashed box). */
export const SAFE_INSET = 0.05;

interface Line {
  at: number;
  /** "the left safe edge", "the middle", "Chat" */
  what: string;
  /** Another widget's edge or middle: the note says "level with" or "in line with" it. */
  widget?: boolean;
}

export interface Snapped {
  rect: Rect;
  /** Guide lines to draw, in canvas pixels. */
  vertical: number | null;
  horizontal: number | null;
  /** "Snapped to the left safe edge, level with Now playing", or null when nothing snapped. */
  note: string | null;
}

function linesFor(axis: "x" | "y", canvas: Canvas, others: readonly { rect: Rect; label: string }[], safe: boolean): Line[] {
  const size = axis === "x" ? canvas.width : canvas.height;
  const [start, end] = axis === "x" ? ["left", "right"] : ["top", "bottom"];
  const lines: Line[] = [
    { at: 0, what: `the ${start} edge` },
    { at: size, what: `the ${end} edge` },
    { at: size / 2, what: "the middle" },
  ];
  if (safe) lines.push({ at: size * SAFE_INSET, what: `the ${start} safe edge` }, { at: size * (1 - SAFE_INSET), what: `the ${end} safe edge` });
  for (const { rect, label } of others) {
    const a = axis === "x" ? rect.x : rect.y;
    const s = axis === "x" ? rect.width : rect.height;
    lines.push({ at: a, what: label, widget: true }, { at: a + s, what: label, widget: true }, { at: a + s / 2, what: label, widget: true });
  }
  return lines;
}

/** The best snap of any of `edges` (positions on one axis) to `lines`: how far to move, and the line. */
function bestSnap(edges: readonly number[], lines: readonly Line[], within: number): { shift: number; line: Line } | null {
  let best: { shift: number; line: Line } | null = null;
  for (const edge of edges) {
    for (const line of lines) {
      const shift = line.at - edge;
      if (Math.abs(shift) <= within && (!best || Math.abs(shift) < Math.abs(best.shift))) best = { shift, line };
    }
  }
  return best;
}

/** "Snapped to the left safe edge, level with Now playing"; "In line with Chat" when only another widget's line caught it. */
function noteFor(x: Line | null, y: Line | null): string | null {
  const canvasParts = [x, y].filter((l): l is Line => l !== null && !l.widget).map((l) => l.what);
  const widgetParts = [...(x?.widget ? [`in line with ${x.what}`] : []), ...(y?.widget ? [`level with ${y.what}`] : [])];
  if (canvasParts.length) return `Snapped to ${canvasParts.join(" and ")}${widgetParts.length ? `, ${widgetParts.join(", ")}` : ""}`;
  if (!widgetParts.length) return null;
  const words = widgetParts.join(", ");
  return words[0]!.toUpperCase() + words.slice(1);
}

/**
 * A dragged widget snapped to the canvas edges and middle, the safe area (when shown) and the other
 * widgets' edges and middles. `within` is the snapping distance in canvas pixels.
 */
export function snapMove(rect: Rect, canvas: Canvas, others: readonly { rect: Rect; label: string }[], safe: boolean, within = SNAP_DISTANCE): Snapped {
  const sx = bestSnap([rect.x, rect.x + rect.width / 2, rect.x + rect.width], linesFor("x", canvas, others, safe), within);
  const sy = bestSnap([rect.y, rect.y + rect.height / 2, rect.y + rect.height], linesFor("y", canvas, others, safe), within);
  return {
    rect: { ...rect, x: Math.round(rect.x + (sx?.shift ?? 0)), y: Math.round(rect.y + (sy?.shift ?? 0)) },
    vertical: sx ? sx.line.at : null,
    horizontal: sy ? sy.line.at : null,
    note: noteFor(sx?.line ?? null, sy?.line ?? null),
  };
}

/** A widget being sized from its bottom-right corner: the right and bottom edges snap. */
export function snapResize(rect: Rect, canvas: Canvas, others: readonly { rect: Rect; label: string }[], safe: boolean, within = SNAP_DISTANCE): Snapped {
  const sx = bestSnap([rect.x + rect.width], linesFor("x", canvas, others, safe), within);
  const sy = bestSnap([rect.y + rect.height], linesFor("y", canvas, others, safe), within);
  return {
    rect: {
      ...rect,
      width: Math.max(MIN_SIZE, Math.round(rect.width + (sx?.shift ?? 0))),
      height: Math.max(MIN_SIZE, Math.round(rect.height + (sy?.shift ?? 0))),
    },
    vertical: sx ? sx.line.at : null,
    horizontal: sy ? sy.line.at : null,
    note: noteFor(sx?.line ?? null, sy?.line ?? null),
  };
}

/** The smallest a widget can be made, in canvas pixels. */
export const MIN_SIZE = 16;

/** Arrow keys nudge by 1 px, Shift for 10 (S-O02). Null for any other key. */
export function nudge(rect: Rect, key: string, shift: boolean): Rect | null {
  const step = shift ? 10 : 1;
  const move: Record<string, [number, number]> = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] };
  const by = move[key];
  return by ? { ...rect, x: rect.x + by[0], y: rect.y + by[1] } : null;
}

// ---------- the anchor ----------

export const ANCHOR_NAMES: Readonly<Record<WidgetAnchor, string>> = {
  "top-left": "Top left",
  top: "Top",
  "top-right": "Top right",
  left: "Left",
  centre: "Middle",
  right: "Right",
  "bottom-left": "Bottom left",
  bottom: "Bottom",
  "bottom-right": "Bottom right",
};
export { WIDGET_ANCHORS };

/** "Bottom left. If the canvas size changes, Chat keeps its distance from this corner." */
export function anchorWords(w: PlayerWidget, canvas: Canvas, label = widgetLabel(w)): string {
  const anchor = widgetAnchorOf(w, canvas);
  const what = anchor === "centre" ? "stays in the middle" : `keeps its distance from this ${anchor.includes("-") ? "corner" : "edge"}`;
  return `${ANCHOR_NAMES[anchor]}. If the canvas size changes, ${label} ${what}.`;
}

// ---------- adding ----------

/** The first of S-O02's "Add a widget" menu, only while the layout has no Alerts element. */
export const ALERTS_MENU = { type: "animation-stage", label: "Alerts", icon: "bell", hint: "one per layout" } as const;

/** S-O02's "Add a widget" menu, in its order, with the toast each gives. */
export const ADD_MENU: readonly { type: AddableWidgetType; label: string; icon: IconName; added: string }[] = [
  { type: "text-label", label: "Text label", icon: "type", added: "Text label added to the centre of the canvas" },
  { type: "image", label: "Image", icon: "image", added: "Image added to the centre of the canvas" },
  { type: "countdown", label: "Countdown timer", icon: "clock", added: "Countdown added to the centre of the canvas" },
  // A counter is one of the streamer's own (S-27): picking it asks which.
  { type: "counter", label: "Counter…", icon: "plus", added: "" },
  { type: "goal", label: "Goal bar", icon: "flag", added: "Goal bar added to the centre of the canvas" },
  { type: "latest-follower", label: "Latest follower", icon: "heart", added: "Latest follower added to the centre of the canvas" },
  { type: "latest-donation", label: "Latest donation", icon: "dollar", added: "Latest donation added to the centre of the canvas" },
  { type: "event-list", label: "Event list", icon: "list", added: "Event list added to the centre of the canvas" },
  { type: "stream-tops", label: "Top of the stream", icon: "award", added: "Top of the stream added to the centre of the canvas" },
  // O-24 (decision record 56).
  { type: "next-stream", label: "Next stream", icon: "calendar", added: "Next stream added to the centre of the canvas" },
  // O-29 (decision record 60): top right, as drawn. A second one is for a second currency.
  { type: "leaderboard", label: "Leaderboard", icon: "coin", added: "Leaderboard added at the top right" },
];

/** S-O02's kinds a layout has one of, after the others ("one per layout"): greyed out once it has one. */
export const ONE_PER_MENU: readonly { type: AddableWidgetType; label: string; icon: IconName; hint: string; added: string }[] = [
  // The chat highlight's toast says where its spot went (chatHighlightAdded), so it has no fixed words here.
  { type: "chat-highlight", label: "Chat highlight", icon: "pin", hint: "one per layout", added: "" },
  { type: "emote-wall", label: "Emote wall", icon: "smile", hint: "one per layout", added: "Emote wall added across the whole canvas" },
  // Decision record 40 (O-17 to O-19): placed at their usual spot, shown only while one runs on Twitch.
  { type: "poll", label: "Poll", icon: "sort", hint: "shows while one runs", added: "Poll added at the top right. It shows only while a poll runs." },
  {
    type: "prediction",
    label: "Prediction",
    icon: "award",
    hint: "shows while one runs",
    added: "Prediction added at the top right. It shows only while a prediction runs.",
  },
  {
    type: "hype-train",
    label: "Hype train bar",
    icon: "sparkle",
    hint: "shows while one runs",
    added: "Hype train bar added at the top. It shows only while a hype train runs.",
  },
  // Decision record 66 (S-O02-sounds).
  {
    type: "sounds",
    label: "Sounds",
    icon: "volume",
    hint: "a sound's video, while it plays",
    added: "Sounds added at the bottom right. It shows a sound's video while it plays.",
  },
  // Decision 68 (O-32): after Sounds, top right as drawn.
  {
    type: "giveaway-card",
    label: "Giveaway",
    icon: "gift",
    hint: "shows while a giveaway runs",
    added: "Giveaway card added at the top right. It shows only while a giveaway runs.",
  },
  // Milestone M9 (O-04).
  {
    type: "now-playing",
    label: "Now playing",
    icon: "music",
    hint: "shows while music plays",
    added: "Now playing added at the bottom right. It shows only while music plays on stream.",
  },
  // O-26 (decision record 58).
  {
    type: "end-credits",
    label: "End credits",
    icon: "film",
    hint: "for your Ending scene",
    added: "End credits added across the whole canvas. They roll when this layout comes on stream.",
  },
  // O-25 (decision record 58): over the whole canvas, with the wheel in the middle.
  {
    type: "wheel",
    label: "Wheel",
    icon: "repeat",
    hint: "shows while a wheel spins",
    added: "Wheel added across the whole canvas. It shows only while a wheel spins.",
  },
  // O-28 (decision record 60): top right, as drawn.
  {
    type: "heist-card",
    label: "Heist card",
    icon: "dice",
    hint: "shows while a heist runs",
    added: "Heist card added at the top right. It shows only while a heist runs.",
  },
];

/**
 * The toast after adding a poll or prediction card: the menu's "added at the top right", or, when
 * the other card was there first and the Core put this one beside it (liveCardSpot), says so.
 */
export function liveCardAdded(widget: Pick<PlayerWidget, "id" | "type" | "x" | "y" | "width">, widgets: readonly PlayerWidget[], words: string): string {
  const partner = widget.type === "poll" ? "prediction" : widget.type === "prediction" ? "poll" : null;
  const other = partner ? widgets.find((w) => w.id !== widget.id && w.type === partner) : undefined;
  if (!other || Math.abs(other.y - widget.y) > 4) return words;
  const touching = Math.abs(widget.x + widget.width - other.x) <= 40 || Math.abs(other.x + other.width - widget.x) <= 40;
  if (!touching) return words;
  return `${widget.type === "poll" ? "Poll" : "Prediction"} added beside the ${partner}. It shows only while a ${widget.type} runs.`;
}

/** The toast after adding a chat highlight spot: where it went ("above Chat", as the Core places it, or bottom left). */
export function chatHighlightAdded(widget: Pick<PlayerWidget, "x" | "y" | "height">, widgets: readonly PlayerWidget[]): string {
  const above = widgets.some((w) => w.type === "chat" && w.visible && widget.y + widget.height <= w.y && Math.abs(w.x - widget.x) <= 4);
  return above ? "Chat highlight spot added above Chat" : "Chat highlight spot added bottom left";
}

/** The canvas chip: "1920 × 1080 · detected from OBS", or what to do when OBS's canvas has another shape. */
export function canvasChip(layout: Canvas, obs: Canvas | null): { text: string; tone: "neutral" | "warn"; fit: Canvas | null; tooltip: string } {
  const size = (c: Canvas): string => `${c.width} × ${c.height}`;
  if (!obs) return { text: size(layout), tone: "neutral", fit: null, tooltip: "ShowSteward reads your canvas size from OBS when OBS is connected." };
  const sameShape = Math.abs(obs.width / obs.height - layout.width / layout.height) < 0.01;
  if (sameShape)
    return {
      text: `${size(obs)} · detected from OBS`,
      tone: "neutral",
      fit: null,
      tooltip: "ShowSteward reads this from OBS. Every layout uses the same canvas.",
    };
  return {
    text: `OBS is ${size(obs)}; your layouts are ${size(layout)}`,
    tone: "warn",
    fit: obs,
    tooltip: "Your OBS canvas has another shape. Fitting moves each element in every layout to keep its distance from its anchor.",
  };
}

// ---------- Undo ----------

export interface HistoryStep {
  /** "moved Chat", for "Undid: moved Chat". */
  label: string;
  undo: () => Promise<unknown>;
  redo: () => Promise<unknown>;
  /** Steps with the same key, close together, become one (arrow-key nudges). */
  key?: string;
  at?: number;
}

/** How close together, ms, two nudges of the same widget must be to undo as one. */
export const MERGE_MS = 1200;

export interface History {
  push(step: HistoryStep): void;
  /**
   * A change being made: its step is remembered once `asked` is answered, and an Undo or Redo pressed before then
   * waits for it. Without that, Ctrl+Z straight after Delete undid the change before the delete.
   */
  make<T>(asked: Promise<T>, stepOf: (answer: T) => HistoryStep): Promise<T>;
  /** Undoes the last step, or `only` that one, wherever it is now; null when there is none, or it is undone already. */
  undo(only?: HistoryStep): Promise<string | null>;
  redo(): Promise<string | null>;
  canUndo(): boolean;
  canRedo(): boolean;
}

/**
 * Undo and Redo, up to 100 steps. A step with the same key as the last one, soon after, extends it.
 * One that fails stays, so it can be tried again, unless `neverWorks` says it never will.
 */
export function createHistory(limit = 100, neverWorks: (err: unknown) => boolean = () => false): History {
  const done: HistoryStep[] = [];
  const undone: HistoryStep[] = [];
  /** The changes still being made. */
  const making = new Set<Promise<unknown>>();
  /** Undo and Redo go one at a time, in the order pressed. */
  let turn: Promise<unknown> = Promise.resolve();
  const inTurn = <T>(run: () => Promise<T>): Promise<T> => {
    const before = [turn, ...making];
    const mine = Promise.allSettled(before).then(run);
    turn = mine.catch(() => undefined);
    return mine;
  };
  /** How many changes were made: one made while an Undo or a Redo was on its way leaves nothing to redo. */
  let changes = 0;
  const push = (step: HistoryStep): void => {
    changes++;
    undone.length = 0;
    const last = done.at(-1);
    if (last && step.key && last.key === step.key && step.at !== undefined && last.at !== undefined && step.at - last.at < MERGE_MS) {
      done[done.length - 1] = { ...last, redo: step.redo, at: step.at };
      return;
    }
    done.push(step);
    if (done.length > limit) done.shift();
  };
  return {
    push,
    async make(asked, stepOf) {
      const made = asked.then((answer) => {
        push(stepOf(answer));
        return answer;
      });
      making.add(made);
      try {
        return await made;
      } finally {
        making.delete(made);
      }
    },
    undo: (only) =>
      inTurn(async () => {
        const at = only ? done.indexOf(only) : done.length - 1;
        const [step] = at < 0 ? [] : done.splice(at, 1);
        if (!step) return null;
        const before = changes;
        try {
          await step.undo();
        } catch (err) {
          // Nothing was undone, so it can be tried again.
          if (!neverWorks(err)) done.splice(at, 0, step);
          throw err;
        }
        if (changes === before) undone.push(step);
        return step.label;
      }),
    redo: () =>
      inTurn(async () => {
        const step = undone.pop();
        if (!step) return null;
        const before = changes;
        const at = done.length;
        try {
          await step.redo();
        } catch (err) {
          if (!neverWorks(err) && changes === before) undone.push(step);
          throw err;
        }
        // Below a change made meanwhile, which is undone first.
        done.splice(at, 0, { ...step, at: undefined });
        return step.label;
      }),
    canUndo: () => done.length > 0,
    canRedo: () => undone.length > 0,
  };
}

/** Its place alone, without the rest of the widget. */
export const rectOf = (w: Rect): Rect => ({ x: w.x, y: w.y, width: w.width, height: w.height });

/** A drop on the canvas: the place it asks for, and the one to go back to, which is where the widget is saved now (an Undo may have moved it since the drag began). */
export function dropPlaces(widget: PlayerWidget, rect: Rect): { after: WidgetPlace[]; before: WidgetPlace[] } {
  return { after: [{ id: widget.id, ...rect }], before: [{ id: widget.id, ...rectOf(widget) }] };
}

/** A widget's place as `overlayLayout.place` takes it, for Undo. */
export const placeOf = (w: PlayerWidget): WidgetPlace => ({
  id: w.id,
  x: w.x,
  y: w.y,
  width: w.width,
  height: w.height,
  layer: w.layer,
  visible: w.visible,
  locked: w.locked === true,
  anchor: w.anchor ?? null,
});

// ---------- counters ----------

/**
 * The layout with each counter widget named after its counter ("Counter: Deaths"). A counter
 * widget is saved with only its counter's id; the Core fills in the label and count when it
 * publishes, so the editor fills in the name for itself. Only for showing: nothing here is saved.
 */
export function withCounterNames(layout: PlayerLayout, counters: readonly { id: string; name: string }[] | null): PlayerLayout {
  if (!counters?.length || !layout.widgets.some((w) => w.type === "counter")) return layout;
  return { ...layout, widgets: nameCounters(layout.widgets, counters) };
}

/** The same for a list of widgets. */
export function nameCounters(widgets: readonly PlayerWidget[], counters: readonly { id: string; name: string }[] | null): PlayerWidget[] {
  const names = new Map((counters ?? []).map((c) => [c.id, c.name]));
  return widgets.map((w) => {
    const name = w.type === "counter" && typeof w.props.counter === "string" ? names.get(w.props.counter) : undefined;
    return name ? { ...w, props: { ...w.props, label: name } } : w;
  });
}

/** The counters that are not in this layout yet, for "Add widget", "Counter". */
export function countersToAdd<C extends { id: string }>(layout: PlayerLayout, counters: readonly C[]): C[] {
  const shown = new Set(layout.widgets.filter((w) => w.type === "counter").map((w) => w.props.counter));
  return counters.filter((c) => !shown.has(c.id));
}
