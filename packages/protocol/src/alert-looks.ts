/**
 * Decision 72: the streamer's own HTML for alerts (S-O62 to S-O71, O-35), as windows ask for it. A look for alerts is a look
 * like any other (widget-looks.ts), at home in a theme; what is only so for alerts is here.
 *
 * Which look an alert has is found from the bottom up in the theme in use (the Core's widget-looks.ts alertLook), each step following
 * the one above where it has none: the variation's own, the alert's own, that of every alert, and the built-in card.
 */
import { z } from "zod";
import { ALERT_LOOK_KINDS } from "./alert-look-rules.js";
import type { AnyAlertKey } from "./animation-catalogue.js";
import { lookHomeSchema } from "./look-places.js";
import { lookIdSchema, variationNumberSchema } from "./overlay-player.js";
import { lookProblemSchema } from "./widget-looks.js";

const words = (max: number) => z.string().max(max);
const epochMs = z.number().int().nonnegative();
const alertId = z.string().min(1).max(64);
const alertKey = z.enum(Object.keys(ALERT_LOOK_KINDS) as [AnyAlertKey, ...AnyAlertKey[]]);

/** The look something has now. `look` null: the built-in card. `from`: which of the steps it came from; "theme" is every alert's. */
export const alertLookNowSchema = z.object({ look: lookIdSchema.nullable(), from: z.enum(["variation", "alert", "theme", "built-in"]) });
export type AlertLookNow = z.output<typeof alertLookNowSchema>;

const setSchema = z.object({
  now: alertLookNowSchema,
  /** False: its animation is a video, or has no card, so there is nothing for a look to take the place of (S-O64). */
  hasCard: z.boolean(),
});

export const alertLookVariationSchema = setSchema.extend({
  number: variationNumberSchema,
  /** Which amounts it is for, as in its line: "1,000 or more". */
  words: words(120),
});
export type AlertLookVariation = z.output<typeof alertLookVariationSchema>;

export const alertLookAlertSchema = setSchema.extend({
  id: alertId,
  type: alertKey,
  /** The alert's own name, "Cheer alert", and what the screens call it in a line: "Cheer". */
  name: words(100),
  label: words(100),
  /** Switched on, so that it plays. */
  enabled: z.boolean(),
  /** False: changed in the rule editor in a way the form can't show. */
  editable: z.boolean(),
  /** In the order of the list. */
  variations: z.array(alertLookVariationSchema).max(100),
});
export type AlertLookAlert = z.output<typeof alertLookAlertSchema>;

/** Why the built-in card finished an alert (O-35), or played all of it. */
export const ALERT_CARD_FAULTS = ["late", "broke", "slow", "crowded", "unseen"] as const;

/** S-O71: one alert whose look couldn't show it all. The alert itself was seen, whole and once. */
export const alertCardFaultSchema = z.object({
  /** The play's own id. */
  id: words(64),
  /** Null when its rule has gone. */
  alert: alertId.nullable(),
  variation: variationNumberSchema.nullable(),
  look: lookIdSchema,
  /** Where it is changed: the look's place in its theme. Null when it has gone. */
  home: lookHomeSchema.nullable(),
  /**
   * - `late`: the look wasn't ready when the alert's turn came, so the built-in card showed it all.
   * - `broke`: it stopped half-way.
   * - `slow`: it slowed the stream.
   * - `crowded`: too many alerts at once (LOOK_LIMITS.alerts.open).
   * - `unseen`: nobody could see its words in this kind of alert.
   */
  how: z.enum(ALERT_CARD_FAULTS),
  at: epochMs,
  /** What viewers saw: the look until here, and then the built-in card until the end, ms from the alert's start. */
  untilMs: z.number().int().min(0),
  lengthMs: z.number().int().min(0),
  /** Frames a second while it was on show and without it, and each second's count. */
  fps: z.number().nullable(),
  smooth: z.number().nullable(),
  counts: z.array(z.number().min(0).max(1000)).max(20),
  /** What is most likely to be slow in it, when the checker can say. */
  likely: lookProblemSchema.nullable(),
  /** How the look is since: off until it is changed or tried again, being made ready, or ready, from when. */
  lookIs: z.discriminatedUnion("state", [
    z.object({ state: z.literal("off") }),
    z.object({ state: z.literal("getting-ready") }),
    z.object({ state: z.literal("ready"), since: epochMs }),
  ]),
  /** A test, which no viewer sent. */
  test: z.boolean(),
  /** "BlockByBlockBea's raid was shown in full. Its HTML was slowing your stream, so the built-in card finished it." */
  title: words(400),
  /** What happens now. */
  text: words(400),
  /** What may have caused it, when there is something to say. */
  cause: words(400).nullable(),
});
export type AlertCardFault = z.output<typeof alertCardFaultSchema>;

/** `alertLooks.state`: which look each alert has in the theme in use, and those that couldn't be shown. */
export const alertLookStateSchema = z.object({
  /** The theme in use, and its look for every alert; null when it has none. */
  theme: z.object({ id: words(60), name: words(80), look: lookIdSchema.nullable() }),
  /** In the order of the Alerts screen. */
  alerts: z.array(alertLookAlertSchema).max(1000),
  /** Newest first, since ShowSteward's background service started: the last few, one for each alert. */
  faults: z.array(alertCardFaultSchema).max(20),
});
export type AlertLookState = z.output<typeof alertLookStateSchema>;
