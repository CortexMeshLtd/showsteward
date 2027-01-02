/**
 * An alert that never happened, for trying a look in the Studio (decision 72, S-O67): any alert, of a variation or in another
 * animation, with a long name, a long message or a large amount, and stopped at any moment of itself. The window says only
 * which, so nothing but the made-up viewers here and in the alerts' own samples (ALERT_TYPES) can be on the preview's page.
 */
import { z } from "zod";
import { ALERT_LOOK_KINDS } from "./alert-look-rules.js";
import type { AlertSample } from "./alerts.js";
import { ANIMATION_PLAY_LIMITS, animationIdSchema, animationPlayPayloadSchema } from "./animation.js";
import type { AnyAlertKey } from "./animation-catalogue.js";
import { alertCardDataSchema, lookFrameSchema, lookHidesSchema, playerThemeSchema, variationNumberSchema } from "./overlay-player.js";

/** Where on its time line. `turn`: another number goes to `at`, and plays on from there or not; with the same one it stays where it has got to, whatever else changes. */
const place = {
  at: z.number().min(0).max(ANIMATION_PLAY_LIMITS.maxDurationMs),
  playing: z.boolean(),
  turn: z.number().int().min(0),
};

export const alertSampleAskSchema = z.object({
  kind: z.enum(Object.keys(ALERT_LOOK_KINDS) as [AnyAlertKey, ...AnyAlertKey[]]),
  /** One of the streamer's own alerts, with its words, animation and length. Left out: their first of this kind, or one as it would be if it were added now. */
  id: z.string().min(1).max(64).optional(),
  /** One of that alert's variations, by its number. */
  variation: variationNumberSchema.optional(),
  /** In another animation, for a big card or a small one. */
  animation: animationIdSchema.optional(),
  big: z.boolean().optional(),
  longName: z.boolean().optional(),
  longMessage: z.boolean().optional(),
  ...place,
});
export type AlertSampleAsk = z.output<typeof alertSampleAskSchema>;

/** One alert's words for a look, without its animation: what `alertCardNow` makes of it is all a look is told. */
export const sampleWordsSchema = z.object({
  ...alertCardDataSchema.shape,
  title: z.string().max(2_000),
  main: z.string().max(2_000),
  second: z.string().max(2_000),
  lengthMs: z.number().min(0).max(ANIMATION_PLAY_LIMITS.maxDurationMs),
});
export type SampleWords = z.output<typeof sampleWordsSchema>;

/** Every kind of alert, in the order they matter in: money first. */
export const ALERT_KINDS_FIRST: readonly AnyAlertKey[] = ["donation", ...(Object.keys(ALERT_LOOK_KINDS) as AnyAlertKey[]).filter((k) => k !== "donation")];

/** What the preview's page is told of it: an alerts stage's `cardSample`. */
export const cardSampleSchema = z.object({
  /** Without its sound, and never with a `card`: the look is beside it. */
  play: animationPlayPayloadSchema,
  ...alertCardDataSchema.shape,
  variation: variationNumberSchema.nullable(),
  /** Null: the animation's own card. */
  look: lookFrameSchema.nullable(),
  /** Where the look is measured: what else it is laid out as, each a kind of alert with its own made-up words. */
  tries: z.array(sampleWordsSchema).max(100).optional(),
  ...place,
});
export type CardSample = z.output<typeof cardSampleSchema>;

/** What the overlay page tells a look of one alert (player animation/card-look.ts), which the Core makes with the page's own code. */
const cardWordsSchema = z.object({
  texts: z.record(z.string(), z.string()),
  vars: z.record(z.string(), z.number()),
  classes: z.array(z.string()).readonly(),
});
const cardNowSchema = cardWordsSchema.extend({
  lists: z.record(z.string(), z.array(cardWordsSchema.extend({ key: z.string(), pulse: z.array(z.string()).readonly() })).readonly()),
});
/** As many alerts as one look is laid out as out of sight: every kind there is with its sub tiers, and then the streamer's own sizes. */
export const LOOK_OVER_MOST = 400;
/**
 * A look that is looked at out of sight, to find the alerts nobody sees its words in before a viewer does: an alerts stage's
 * `lookOver`, which only the preview's page is ever sent. Nothing of it is shown.
 */
export const lookOverSchema = z.object({
  /** Another number: it is looked at again. */
  turn: z.number().int().min(1),
  look: lookFrameSchema,
  /** The theme it is in, which may not be the one on stream. */
  theme: playerThemeSchema,
  alerts: z.array(z.object({ kind: alertSampleAskSchema.shape.kind, lengthMs: sampleWordsSchema.shape.lengthMs, now: cardNowSchema })).max(LOOK_OVER_MOST),
  /** For a sound's small alert, in place of `alerts`: a made-up one (SoundAlertMadeUp). */
  sound: z.unknown().optional(),
});
export type LookOver = z.output<typeof lookOverSchema>;
/** What came of it. `whole`: false where it couldn't be drawn, so that `hides` says nothing. */
export const lookOverReportSchema = z.object({
  ...lookFrameSchema.pick({ hash: true, turn: true }).shape,
  done: z.boolean(),
  whole: z.boolean(),
  hides: lookHidesSchema,
});
export type LookOverReport = z.output<typeof lookOverReportSchema>;

/** More than any built-in card has room for on one line, with Twitch's most letters. */
export const LONG_SAMPLE = {
  user: "the_one_who_builds_in_ra1n",
  message:
    "I have been watching since the very first dirt house and I still can't believe that you moved the whole village one block to the left just because the roof didn't line up",
} as const;
const BIG: AlertSample = {
  amount: 12_500,
  months: 120,
  viewers: 12_040,
  level: 40,
  streak: 365,
  badge: 1_000_000,
  items: 500,
  won: 5_000_000,
  bet: 10_000,
  crew: 120,
};
/** A large amount, or as many as there can be of whatever the alert counts. */
export const bigSample = (kind: AnyAlertKey): AlertSample => ({ ...BIG, ...(kind === "gift" ? { amount: 100 } : {}) });
