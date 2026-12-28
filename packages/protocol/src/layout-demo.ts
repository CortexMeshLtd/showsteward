/**
 * The demo in OBS (decision 90): while the layout editor (S-O02) is open and nothing is being streamed or recorded, the
 * layout being edited plays with made-up alerts, chat and cards in OBS, without sound, and OBS goes to a scene that has it.
 */
import { z } from "zod";
import { overlayLayoutIdSchema } from "./overlay-player.js";
import type { WheelOnStream } from "./wheels.js";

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

/** The wheel spun in the demo: each time it lands on the next choice. */
export function demoWheel(turn: number, now: number): WheelOnStream {
  const choices = ["Build a boat", "Go fishing", "Explore the nether", "Decorate the base", "Viewer's choice", "Start a farm"];
  return {
    id: `demo-wheel-${turn}`,
    wheel: "What next?",
    choices: choices.map((label) => ({ label, shares: 1 })),
    landed: (turn * 2 + 1) % choices.length,
    spot: 0.5,
    turns: 5,
    by: "tin_can_tom",
    startedAt: now,
    test: false,
  };
}
