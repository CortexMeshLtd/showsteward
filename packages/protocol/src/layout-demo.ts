/**
 * The demo in OBS (decision 90): while the layout editor (S-O02) is open and nothing is being streamed or recorded, the
 * layout being edited plays with made-up alerts, chat and cards in OBS, without sound, and OBS goes to a scene that has it.
 *
 * And the same layout as Overlay layouts itself draws it (decision 93): every widget with its sample, in any theme.
 */
import { z } from "zod";
import { cardSampleSchema } from "./alert-sample.js";
import { overlayLayoutIdSchema, playerStateSchema } from "./overlay-player.js";
import { overlayThemeRefSchema } from "./overlay-screens.js";

/**
 * Why nothing plays now. "unknown": OBS has only just connected, and hasn't said yet whether it streams. "no-scene" is the
 * one that plays all the same, as the layout's address may be open somewhere ShowSteward can't see.
 */
export const LAYOUT_DEMO_WAITS = ["live", "recording", "panic", "rehearsal", "hidden", "obs-closed", "unknown", "no-scene"] as const;
export type LayoutDemoWait = (typeof LAYOUT_DEMO_WAITS)[number];

export const layoutDemoStateSchema = z.object({
  /** The editor's "Demo in OBS", kept from one time to the next. */
  on: z.boolean(),
  /** The layout playing; null while none is. */
  playing: overlayLayoutIdSchema.nullable(),
  /** The scene on air in OBS, when that is where it can be seen. */
  scene: z.string().max(256).nullable(),
  why: z.enum(LAYOUT_DEMO_WAITS).nullable(),
});
export type LayoutDemoState = z.output<typeof layoutDemoStateSchema>;

export const layoutDemoShowParamsSchema = z.object({ layout: overlayLayoutIdSchema });
export const layoutDemoSetOnParamsSchema = z.object({ on: z.boolean() });

/** How many alerts "Play" goes through. */
export const LAYOUT_DRAWING_ALERTS = 6;

/** Whose drawing. `theme`: null for the one the layout has on stream. */
export const layoutDrawingParamsSchema = z.object({ layout: overlayLayoutIdSchema, theme: overlayThemeRefSchema.nullable() });

/** An alert to show on it: without a sound, and without where it is on its time line, which the page says. */
export const layoutDrawingAlertSchema = z.object({
  id: z.string().min(1).max(64),
  name: z.string().max(200),
  sample: cardSampleSchema.omit({ at: true, playing: true, turn: true, tries: true }),
});
export type LayoutDrawingAlert = z.output<typeof layoutDrawingAlertSchema>;

/** How the id of everything a demo made up begins, so an overlay page can take its chat lines away should the Core stop half-way. */
export const DEMO_ID = "demo-";

export const layoutDrawingSchema = z.object({
  /** When it was made: the samples' clocks go by this moment, and stand still at it. */
  at: z.number(),
  /** The theme it is drawn in, and the one the layout has on stream: a game's own, where the layout is a game's. */
  theme: overlayThemeRefSchema,
  onStream: overlayThemeRefSchema,
  state: playerStateSchema,
  /** The first is the one that stands there; "Play" goes through them all. */
  alerts: z.array(layoutDrawingAlertSchema).max(LAYOUT_DRAWING_ALERTS),
});
export type LayoutDrawing = z.output<typeof layoutDrawingSchema>;
