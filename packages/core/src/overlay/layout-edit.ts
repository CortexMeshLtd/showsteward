/**
 * The layout editor's changes to the overlay (S-O02), pure: where a new widget goes, a widget's
 * usual place ("Reset position"), placing several widgets at once, and fitting a
 * layout to a new canvas size with each widget keeping its distance from its anchor.
 *
 * Sizes below are for a 1920 x 1080 canvas and are scaled to the layout's own canvas.
 */
import {
  isWidgetType,
  NEW_LOOK_WIDGETS,
  widgetAnchorOf,
  type AddableWidgetType,
  type PlayerLayout,
  type PlayerWidget,
  type WidgetAnchor,
  type WidgetPlace,
  type WidgetType,
} from "@showsteward/protocol";
import type { OldViews } from "./area.js";
import { OverlayError } from "./errors.js";

const BASE = { width: 1920, height: 1080 } as const;

interface Box {
  x: number;
  y: number;
  width: number;
  height: number;
}

/** Those of the looks that are widgets of their own: alerts are drawn by the Alerts element. */
const { alert: _alert, "sound-alert": _sound, ...LOOK_WIDGETS } = NEW_LOOK_WIDGETS;

/** What "Add widget" puts on the canvas: its size and first settings (a goal bar needs a target). */
export const NEW_WIDGETS: Readonly<Record<AddableWidgetType, { width: number; height: number; props: Record<string, unknown> }>> = {
  // The Alerts element, for a layout that has none. Covers the whole canvas.
  "animation-stage": { width: 1920, height: 1080, props: { lane: "alerts" } },
  image: { width: 360, height: 360, props: {} },
  // From here on, the boxes keep room around the card for its glow. Every kind that can have a look of its own.
  ...LOOK_WIDGETS,
  // Covers the whole canvas (newWidgetBox).
  "emote-wall": { width: 1920, height: 1080, props: {} },
  chat: { width: 576, height: 454, props: {} },
  "chat-highlight": { width: 640, height: 240, props: {} },
  // Decision record 40 (O-17 to O-19): added at their usual place (homeBox), shown only while one runs.
  poll: { width: 690, height: 780, props: {} },
  prediction: { width: 690, height: 780, props: {} },
  "hype-train": { width: 860, height: 330, props: {} },
  // O-31 (decision record 66): a quarter of the canvas wide, a 16:9 video with its line under it; added at its usual place.
  sounds: { width: 480, height: 302, props: {} },
  // O-32 (decision 68): the card is 32% of the canvas wide and its glow, with room for a prize of two lines,
  // how to enter on two, five names and the footer; added at its usual place, shown only while a giveaway runs.
  "giveaway-card": { width: 706, height: 720, props: {} },
  // O-25: covers the whole canvas (newWidgetBox), with the wheel square in the middle; shown only while it spins.
  wheel: { width: 1920, height: 1080, props: {} },
  // O-28: the card is 30% of the canvas wide and its glow, with room for six names, "and N more" and the footer.
  "heist-card": { width: 668, height: 760, props: {} },
};

/** "Reset position": each kind's usual place on a 1920 x 1080 canvas. Stages fill the canvas. */
const HOME: Readonly<Record<WidgetType, Box | "canvas">> = {
  "animation-stage": "canvas",
  "emote-wall": "canvas",
  wheel: "canvas",
  "event-list": { x: 1320, y: 8, width: 600, height: 470 },
  "stream-tops": { x: 2, y: 8, width: 620, height: 460 },
  chat: { x: 48, y: 486, width: 900, height: 540 },
  "latest-follower": { x: 2, y: 8, width: 480, height: 210 },
  "latest-donation": { x: 2, y: 218, width: 480, height: 210 },
  goal: { x: 1358, y: 8, width: 560, height: 212 },
  counter: { x: 1558, y: 220, width: 360, height: 280 },
  countdown: { x: 760, y: 8, width: 400, height: 234 },
  image: { x: 780, y: 360, width: 360, height: 360 },
  "text-label": { x: 640, y: 492, width: 640, height: 96 },
  // O-11: bottom left (chatHighlightSpot puts a new one above the chat box when there is one).
  "chat-highlight": { x: 48, y: 786, width: 640, height: 240 },
  // O-17, O-18: top right; O-19: at the top, in the middle.
  poll: { x: 1221, y: 138, width: 690, height: 780 },
  prediction: { x: 1221, y: 138, width: 690, height: 780 },
  "hype-train": { x: 530, y: 8, width: 860, height: 330 },
  // O-31: bottom right, as drawn (S-O02).
  sounds: { x: 1392, y: 724, width: 480, height: 302 },
  // O-32: top right, with the card 2.5% in from the side and 5% down, as drawn.
  "giveaway-card": { x: 1212, y: 8, width: 706, height: 720 },
  // O-04: bottom right, with the card 2.5% in from the side and 5% up.
  "now-playing": { x: 1058, y: 772, width: 860, height: 300 },
  // O-24: in the middle, for the end of a stream.
  "next-stream": { x: 319, y: 270, width: 1282, height: 540 },
  // O-26: the whole canvas.
  "end-credits": "canvas",
  // O-28, O-29: top right, with the card 2.5% in from the side and 5% down, as drawn.
  "heist-card": { x: 1250, y: 8, width: 668, height: 760 },
  leaderboard: { x: 1346, y: 8, width: 572, height: 760 },
};

const isStage = (w: Pick<PlayerWidget, "type">): boolean => w.type === "animation-stage";
const round = (n: number): number => Math.round(n);

/** A box sized for 1920 x 1080, on `canvas`: places scale with each side, sizes keep their shape. */
export function scaled(box: Box, canvas: PlayerLayout["canvas"]): Box {
  const sx = canvas.width / BASE.width;
  const sy = canvas.height / BASE.height;
  const s = Math.min(sx, sy);
  return { x: round(box.x * sx), y: round(box.y * sy), width: round(box.width * s), height: round(box.height * s) };
}

/** Where a new widget of `type` goes: the middle of the canvas, at its usual size (the emote wall covers the canvas). */
export function newWidgetBox(type: AddableWidgetType, canvas: PlayerLayout["canvas"]): Box {
  if (HOME[type] === "canvas") return { x: 0, y: 0, width: canvas.width, height: canvas.height };
  const size = scaled({ x: 0, y: 0, ...NEW_WIDGETS[type] }, canvas);
  return { x: round((canvas.width - size.width) / 2), y: round((canvas.height - size.height) / 2), width: size.width, height: size.height };
}

/** A widget's usual place for its kind (S-O02 "Reset position"); a kind with none goes to the middle at its size now. */
export function homeBox(widget: Pick<PlayerWidget, "type" | "width" | "height">, canvas: PlayerLayout["canvas"]): Box {
  const home = isWidgetType(widget.type) ? HOME[widget.type] : undefined;
  if (home === "canvas") return { x: 0, y: 0, width: canvas.width, height: canvas.height };
  if (home) return scaled(home, canvas);
  return { x: round((canvas.width - widget.width) / 2), y: round((canvas.height - widget.height) / 2), width: widget.width, height: widget.height };
}

/** Space left between the chat box and a chat highlight spot above it, on 1920 x 1080. */
const SPOT_GAP = 16;

/**
 * Where a new chat highlight spot goes (O-11, D-30): above the chat box, lined up with its left
 * edge, when the layout has a chat box with room above it; otherwise bottom left.
 */
export function chatHighlightSpot(layout: PlayerLayout): { box: Box; where: "above your chat" | "bottom left" } {
  const { canvas } = layout;
  const size = scaled({ x: 0, y: 0, ...NEW_WIDGETS["chat-highlight"] }, canvas);
  const chat = layout.widgets.find((w) => w.type === "chat" && w.visible);
  if (chat) {
    const gap = round(SPOT_GAP * Math.min(canvas.width / BASE.width, canvas.height / BASE.height));
    const y = chat.y - gap - size.height;
    if (y >= 0) {
      const x = Math.max(0, Math.min(chat.x, canvas.width - size.width));
      return { box: { x, y, width: size.width, height: size.height }, where: "above your chat" };
    }
  }
  return { box: homeBox({ type: "chat-highlight", ...size }, canvas), where: "bottom left" };
}

/** The poll and prediction cards (O-17, O-18): Twitch can run one of each at once. */
const LIVE_CARD_PARTNER: Readonly<Record<string, string>> = { poll: "prediction", prediction: "poll" } satisfies Partial<Record<WidgetType, WidgetType>>;

const overlaps = (a: Box, b: Box): boolean => a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;

/**
 * Where a poll or prediction card goes when it is added or put back (S-O02): its usual place at the
 * top right, where O-17 and O-18 both draw it, unless the other card is in the way. Then it goes
 * beside that one at the same height, to its left (or its right when there is no room), so the two
 * never cover each other when a poll and a prediction run together. `self` is the card being put
 * back, left out of the check.
 */
export function liveCardSpot(layout: PlayerLayout, type: string, self?: string): { box: Box; where: "home" | "beside" } {
  const { canvas } = layout;
  const home = homeBox({ type, ...(NEW_WIDGETS[type as AddableWidgetType] ?? { width: 0, height: 0 }) }, canvas);
  const partner = layout.widgets.find((w) => w.type === LIVE_CARD_PARTNER[type] && w.id !== self);
  if (!partner || !overlaps(home, partner)) return { box: home, where: "home" };
  const gap = round(SPOT_GAP * Math.min(canvas.width / BASE.width, canvas.height / BASE.height));
  const y = Math.max(0, Math.min(partner.y, canvas.height - home.height));
  const left = partner.x - gap - home.width;
  if (left >= 0) return { box: { ...home, x: left, y }, where: "beside" };
  const right = partner.x + partner.width + gap;
  if (right + home.width <= canvas.width) return { box: { ...home, x: right, y }, where: "beside" };
  return { box: home, where: "home" };
}

/** The layer for a new widget: in front of the other widgets, but behind the alert and effect stages. */
export function frontLayer(widgets: readonly PlayerWidget[]): number {
  const others = widgets.filter((w) => !isStage(w)).map((w) => w.layer);
  const stages = widgets.filter(isStage).map((w) => w.layer);
  const front = others.length ? Math.max(...others) + 1 : 0;
  return stages.length ? Math.min(front, Math.min(...stages) - 1) : front;
}

/** The anchor a widget has: the one chosen, or the part of the canvas (thirds) its middle is in (protocol's, shared with the editor). */
export const anchorOf = widgetAnchorOf;

/** Places some widgets at once. Every id must be in the layout. */
export function placeWidgets(widgets: readonly PlayerWidget[], places: readonly WidgetPlace[]): PlayerWidget[] {
  const byId = new Map(places.map((p) => [p.id, p]));
  const ids = new Set(widgets.map((w) => w.id));
  for (const id of byId.keys()) {
    if (!ids.has(id)) throw new OverlayError("unknown-widget", `There is no widget called "${id}" in this layout. It may have been removed in another window.`);
  }
  return widgets.map((w): PlayerWidget => {
    const place = byId.get(w.id);
    if (!place) return w;
    const { id: _id, anchor, ...rest } = place;
    const given = Object.fromEntries(Object.entries(rest).filter(([, v]) => v !== undefined));
    const next: PlayerWidget = { ...w, ...given };
    if (anchor === null) delete next.anchor;
    else if (anchor !== undefined) next.anchor = anchor;
    if (next.locked === false) delete next.locked;
    return next;
  });
}

/** A view whose old source is still in OBS, for another canvas. One of only a part of the canvas goes on showing that part, whatever the new shape. */
export function fitView(view: OldViews["views"][number], from: PlayerLayout["canvas"], to: PlayerLayout["canvas"]): OldViews["views"][number] {
  if (!view.region) return { ...view, widgets: fitWidgets(view.widgets, from, to) };
  const s = Math.min(to.width / from.width, to.height / from.height);
  const { x, y, width, height } = view.region;
  return {
    ...view,
    widgets: fitWidgets(view.widgets, from, { width: from.width * s, height: from.height * s }),
    region: { x: round(x * s), y: round(y * s), width: Math.max(1, round(width * s)), height: Math.max(1, round(height * s)) },
  };
}

/** Widgets fitted to another canvas and back again: each at the place it had, and what was added since by the same sum. */
export function unfitWidgets(all: readonly PlayerWidget[], places: readonly WidgetPlace[], fitted: readonly PlayerWidget[]): PlayerWidget[] {
  const known = places.filter((p) => all.some((w) => w.id === p.id));
  return placeWidgets(
    all.map((w, i) => (known.some((p) => p.id === w.id) ? w : fitted[i]!)),
    known,
  );
}

/** Where a widget is now, as `placeWidgets` takes it, to put it back later. */
export function placeOf(w: PlayerWidget): WidgetPlace {
  const { id, x, y, width, height, layer, visible, locked, anchor } = w;
  return { id, x, y, width, height, layer, visible, locked: locked === true, anchor: anchor ?? null };
}

const H: Readonly<Record<WidgetAnchor, 0 | 0.5 | 1>> = {
  "top-left": 0,
  left: 0,
  "bottom-left": 0,
  top: 0.5,
  centre: 0.5,
  bottom: 0.5,
  "top-right": 1,
  right: 1,
  "bottom-right": 1,
};
const V: Readonly<Record<WidgetAnchor, 0 | 0.5 | 1>> = {
  "top-left": 0,
  top: 0,
  "top-right": 0,
  left: 0.5,
  centre: 0.5,
  right: 0.5,
  "bottom-left": 1,
  bottom: 1,
  "bottom-right": 1,
};

/**
 * The layout on a canvas of another size (S-O02's anchor: "If the canvas size changes, Chat keeps
 * its distance from this corner"). Sizes and distances scale by the smaller of the two changes, so
 * nothing is stretched; a stage that filled the old canvas fills the new one.
 */
export function fitWidgets(all: readonly PlayerWidget[], from: PlayerLayout["canvas"], to: PlayerLayout["canvas"]): PlayerWidget[] {
  const sx = to.width / from.width;
  const sy = to.height / from.height;
  const s = Math.min(sx, sy);
  return all.map((w): PlayerWidget => {
    if (w.x === 0 && w.y === 0 && w.width === from.width && w.height === from.height) return { ...w, width: to.width, height: to.height };
    const anchor = anchorOf(w, from);
    const width = round(w.width * s);
    const height = round(w.height * s);
    // The anchor point's distance from the same point of the canvas keeps its length, scaled.
    const ax = H[anchor];
    const ay = V[anchor];
    const x = round(to.width * ax + (w.x + w.width * ax - from.width * ax) * s - width * ax);
    const y = round(to.height * ay + (w.y + w.height * ay - from.height * ay) * s - height * ay);
    return { ...w, x, y, width, height };
  });
}
