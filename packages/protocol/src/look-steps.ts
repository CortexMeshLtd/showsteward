/**
 * What the Studio's preview of a look is made of (S-O31 to S-O35), for the kinds with a file in look-made-up/. A test
 * button is a step by its name, never words, so there is no way to put a viewer's own words in the preview: neither a
 * window's request nor the Core's own answer has a field that could hold any. Chat has lines of its own (look-chat-lines.ts).
 */
import { z } from "zod";
import type { SoundAlertPlace } from "./sounds.js";

export const LOOK_STEPS = [
  ...(["more", "donation", "long", "many", "none", "holiday", "soon", "over", "away", "start"] as const),
  // The cards that come and go.
  ...(["last", "draw", "wheel", "accepted", "ended", "locked", "cancelled", "level", "golden", "shared", "mod", "nobody"] as const),
] as const;
export type LookStepId = (typeof LOOK_STEPS)[number];
/** As many as are kept: after this the preview starts afresh with the newest. */
export const LOOK_STEPS_MOST = 60;

/** One press: which, and a number of its own, as the same one can be pressed twice. */
export const lookStepSchema = z.strictObject({ n: z.number().int().min(1).max(1_000_000), id: z.enum(LOOK_STEPS) });
export type LookStep = z.output<typeof lookStepSchema>;

export interface MadeUpAt {
  /** The widget as it is set, with what the stream shows: for what is the streamer's own in it, such as the points' name. */
  readonly props: Readonly<Record<string, unknown>>;
  /** What was pressed, oldest first. */
  readonly steps: readonly LookStep[];
  /** When the newest came, or the preview itself with none. */
  readonly since: number;
  readonly now: number;
  /** For the cards that come and go, which carry on from one press to the next: when the preview itself came, and when each step did. */
  readonly began?: number;
  readonly pressed?: readonly number[];
  /** The now-playing card's settings (S-M11). */
  readonly card: { readonly artwork: boolean; readonly artist: boolean; readonly requestText: string };
  /** The streamer's own for a sound's small alert: its words and corner (S-58), and one sound's name with its #. */
  readonly sound?: { readonly text?: string | undefined; readonly name?: string | undefined; readonly place?: SoundAlertPlace | undefined };
}

export interface LookMadeUp {
  /**
   * True: it holds what viewers did or are called, so the preview always shows people made up. False: it shows the
   * streamer's own words and times, and something made up only when there are none or a button was pressed.
   */
  readonly viewers: boolean;
  /** What is filled in, over what the stream shows. Null: the widget's own. */
  live(at: MadeUpAt): Record<string, unknown> | null;
  /** Ms until it shows something else with nothing pressed: a draw that goes on to its winner. Null, or left out: never. */
  next?(at: MadeUpAt): number | null;
}

/** The newest of these that was pressed. */
export const lastStep = (steps: readonly LookStep[], ...ids: readonly LookStepId[]): LookStep | undefined => steps.findLast((s) => ids.includes(s.id));
export const LONG_NAME = "the_one_who_builds_in_the_rain_99";
/** One of these, a different one for each press. */
export const oneOf = <T>(list: readonly T[], n: number): T => list[(n - 1) % list.length]!;
