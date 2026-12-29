/**
 * The overlay layout editor (S-O02) as windows see it: the shapes of the `overlayLayout.*` methods, and of
 * `overlayPreview.sendChat` of its Test menu.
 *
 * The layout is the Core's `overlay-layout` settings area (the player's state, overlay-player.ts).
 * Each names the layout it
 * changes (decision record 47; overlay-layouts.ts has the methods for the layouts themselves).
 * These methods change where widgets sit, their size, order, whether they show and whether they
 * are locked, and add and remove widgets, so nothing has to be edited by hand. A widget's own
 * settings (its props) are the widget settings page's (S-O03); `add` takes them only so that a
 * removed widget can come back exactly as it was (Undo). Every change is announced on
 * `settings.changed` for the area "overlay-layout".
 */
import { z } from "zod";
import { chatBadgeSchema, CHAT_LIMITS } from "./overlay-widgets.js";
import {
  GAME_LAYOUT_LIMITS,
  OVERLAY_LAYOUT_LIMITS,
  overlayLayoutIdSchema,
  PLAYER_LIMITS,
  playerLayoutSchema,
  playerNameSchema,
  playerRegionSchema,
  playerWidgetIdSchema,
  playerWidgetSchema,
  WIDGET_ANCHORS,
  type WidgetAnchor,
} from "./overlay-player.js";

/**
 * The widget types "Add widget" offers (S-O02's menu), in its order. "animation-stage" is the Alerts
 * element: offered only for a layout that has none (an empty one, or one it was removed from). The
 * stage effects play on is always there, and shown or hidden by S-O02's Effects row.
 */
export const ADDABLE_WIDGET_TYPES = [
  "animation-stage",
  "text-label",
  "image",
  "countdown",
  "counter",
  "goal",
  "latest-follower",
  "latest-donation",
  "event-list",
  "stream-tops",
  "emote-wall",
  "chat",
  "chat-highlight",
  // Decision record 40: shown only while one runs on Twitch (O-17, O-18, O-19).
  "poll",
  "prediction",
  "hype-train",
  // Decision record 66 (O-31): a sound's video, shown only while it plays.
  "sounds",
  // Decision 68 (O-32): shown only while a giveaway runs.
  "giveaway-card",
  // Milestone M9 (O-04): shown while music plays on stream.
  "now-playing",
  // Decision record 56 (O-24): from the Twitch schedule.
  "next-stream",
  // Decision record 58 (O-26): who was part of this stream, for the Ending scene.
  "end-credits",
  // Decision record 58 (O-25): shown only while a wheel spins.
  "wheel",
  // Decision record 60 (O-28, O-29): viewer points. The heist card shows only while a heist runs.
  "heist-card",
  "leaderboard",
] as const;
export const addableWidgetTypeSchema = z.enum(ADDABLE_WIDGET_TYPES);
export type AddableWidgetType = z.output<typeof addableWidgetTypeSchema>;

const coordinate = z.number().min(-PLAYER_LIMITS.maxCoordinate).max(PLAYER_LIMITS.maxCoordinate);
const extent = z.number().min(1).max(PLAYER_LIMITS.maxCoordinate);
const canvasSchema = z.object({
  width: z.number().int().min(1).max(PLAYER_LIMITS.maxCanvas),
  height: z.number().int().min(1).max(PLAYER_LIMITS.maxCanvas),
});

/** One widget's place: anything left out stays as it is. `anchor: null` goes back to the corner nearest the widget. */
export const widgetPlaceSchema = z.object({
  id: playerWidgetIdSchema,
  x: coordinate.optional(),
  y: coordinate.optional(),
  width: extent.optional(),
  height: extent.optional(),
  layer: z.number().int().min(-1000).max(1000).optional(),
  visible: z.boolean().optional(),
  locked: z.boolean().optional(),
  anchor: z.enum(WIDGET_ANCHORS).nullable().optional(),
});
export type WidgetPlace = z.output<typeof widgetPlaceSchema>;

/** `overlayLayout.place`: moves, sizes, orders, shows, hides or locks some widgets at once. */
export const overlayPlaceParamsSchema = z.object({
  layout: overlayLayoutIdSchema,
  widgets: z.array(widgetPlaceSchema).max(PLAYER_LIMITS.maxWidgets),
});

/** `overlayLayout.add`: a new widget; without a place it goes in the middle of the canvas at its usual size. */
export const overlayAddParamsSchema = z.object({
  layout: overlayLayoutIdSchema,
  widget: z.object({
    type: addableWidgetTypeSchema,
    /** Only to bring back a removed widget (Undo): its own id, place and settings. */
    id: playerWidgetIdSchema.optional(),
    x: coordinate.optional(),
    y: coordinate.optional(),
    width: extent.optional(),
    height: extent.optional(),
    layer: z.number().int().min(-1000).max(1000).optional(),
    visible: z.boolean().optional(),
    locked: z.boolean().optional(),
    anchor: z.enum(WIDGET_ANCHORS).optional(),
    props: z.record(z.string(), z.unknown()).optional(),
  }),
});

export const overlayLayoutResultSchema = z.object({ layout: playerLayoutSchema });
export const overlayWidgetResultSchema = z.object({ widget: playerWidgetSchema, layout: playerLayoutSchema });
/** What `overlayLayout.remove` took away, so Undo can bring it back as it was. */
export const overlayRemoveResultSchema = z.object({ widget: playerWidgetSchema });
export const overlayWidgetTargetSchema = z.object({ layout: overlayLayoutIdSchema, id: playerWidgetIdSchema });
/** `overlayLayout.fitCanvas`: every layout is fitted (there is one canvas); `layout` is the one the result shows. */
export const overlayCanvasParamsSchema = canvasSchema.extend({ layout: overlayLayoutIdSchema });
/** The canvas and every layout's places before it was fitted, for Undo. */
export const overlayCanvasBeforeSchema = z.object({
  canvas: canvasSchema,
  layouts: z
    .array(z.object({ id: overlayLayoutIdSchema, widgets: z.array(widgetPlaceSchema).max(PLAYER_LIMITS.maxWidgets) }))
    // Every group's (decision 77).
    .max(OVERLAY_LAYOUT_LIMITS.layouts * (GAME_LAYOUT_LIMITS.groups + 1)),
  /** The views whose old sources are not swapped yet: fitted with the rest. */
  views: z
    .array(z.object({ name: playerNameSchema, widgets: z.array(widgetPlaceSchema).max(PLAYER_LIMITS.maxWidgets), region: playerRegionSchema.optional() }))
    .max(PLAYER_LIMITS.maxViews)
    .optional(),
});
export const overlayCanvasResultSchema = z.object({ layout: playerLayoutSchema, before: overlayCanvasBeforeSchema });
/** `overlayLayout.unfitCanvas`: Undo of a fit; widgets and layouts that have gone since are left out. */
export const overlayCanvasUndoParamsSchema = z.object({ layout: overlayLayoutIdSchema, before: overlayCanvasBeforeSchema });

/** "Chat burst" in Overlay layouts' Test: sample lines, shown on the chat widgets as chat lines would be. */
export const overlayPreviewChatParamsSchema = z.object({
  lines: z
    .array(
      z.object({
        name: z.string().min(1).max(CHAT_LIMITS.name),
        text: z.string().max(CHAT_LIMITS.text),
        badges: z.array(chatBadgeSchema).max(4).optional(),
      }),
    )
    .min(1)
    .max(12),
});
/** How many overlay pages got it: 0 means no "ShowSteward Overlay" page is open. */
export const overlayPreviewSentSchema = z.object({ pages: z.number().int().min(0) });

/** The anchor a widget has (S-O02): the one chosen, or the third of the canvas its middle is in. */
export function widgetAnchorOf(
  widget: { x: number; y: number; width: number; height: number; anchor?: WidgetAnchor | undefined },
  canvas: { width: number; height: number },
): WidgetAnchor {
  if (widget.anchor) return widget.anchor;
  const third = (middle: number, size: number): 0 | 1 | 2 => (middle < size / 3 ? 0 : middle > (size * 2) / 3 ? 2 : 1);
  return WIDGET_ANCHORS[third(widget.y + widget.height / 2, canvas.height) * 3 + third(widget.x + widget.width / 2, canvas.width)]!;
}
