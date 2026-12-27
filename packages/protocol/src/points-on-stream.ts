/**
 * Viewer points on stream (decision record 60; mock-ups O-28, O-29, S-09, S-10): what the Core hands the
 * overlay page. This file is the agreement between the points engine (Core, S-50, S-51) and the overlay
 * (the Heist card and Leaderboard widgets, the two big-win alerts). Both sides build on it.
 *
 * - Like the wheel (O-25), the heist card and the leaderboard are fed through a widget prop (state, not an
 *   event), so every copy of the overlay, and a page loaded again halfway, shows the same thing.
 * - The two big wins are events: alerts play on them, rules can start on them, and Activity lists them.
 */
import { z } from "zod";
// From viewer-ref.ts rather than the event catalogue, which lists this file's events (an import cycle otherwise).
import { viewerRefSchema } from "./viewer-ref.js";

/** The widgets' types in a layout. */
export const HEIST_CARD_WIDGET = "heist-card";
export const LEADERBOARD_WIDGET = "leaderboard";

/** The prop the Core fills on each widget. */
export const HEIST_CARD_PROP = "heist";
export const LEADERBOARD_PROP = "board";

/** A currency's name as viewers see it, such as "Coins". */
export const currencyNameSchema = z.string().trim().min(1).max(30);

const amount = z.number().int().nonnegative();

// ---------------------------------------------------------------- the heist card (O-28)

export const heistCrewMemberSchema = z.strictObject({ user: viewerRefSchema, bet: amount });

/**
 * What the Core puts in the Heist card's `heist` prop. `null` when no heist is running or showing its result:
 * the card is not on the overlay then.
 * - "gathering": the crew is joining until `endsAt` (ms since 1970, the Core's clock). The newest joiner is first.
 * - "result": who got away (with what they took home) and who was caught, until `showUntil`.
 */
export const heistOnStreamSchema = z
  .discriminatedUnion("phase", [
    z.strictObject({
      phase: z.literal("gathering"),
      id: z.string().min(1).max(40),
      currency: currencyNameSchema,
      startedAt: z.number().int().nonnegative(),
      endsAt: z.number().int().nonnegative(),
      crew: z.array(heistCrewMemberSchema).max(500),
      /** The command a viewer types to join, as chat should see it, such as "!heist 100". */
      joinLine: z.string().max(60),
    }),
    z.strictObject({
      phase: z.literal("result"),
      id: z.string().min(1).max(40),
      currency: currencyNameSchema,
      gotAway: z.array(z.strictObject({ user: viewerRefSchema, bet: amount, won: amount })).max(500),
      caught: z.array(heistCrewMemberSchema).max(500),
      showUntil: z.number().int().nonnegative(),
    }),
  ])
  .nullable();
export type HeistOnStream = z.output<typeof heistOnStreamSchema>;

// ---------------------------------------------------------------- the leaderboard (O-29)

export const leaderboardRowSchema = z.strictObject({ place: z.number().int().min(1), user: viewerRefSchema, balance: amount });

/**
 * What the Core puts in the Leaderboard's `board` prop: the top viewers of the widget's currency, most first,
 * as many as the widget asks for (3, 5 or 10), mods left out when it says so. `movedUp` names a viewer who has
 * just moved up into or within it, lit until `until`. An empty `rows` is "nobody yet".
 */
export const leaderboardOnStreamSchema = z.strictObject({
  currency: currencyNameSchema,
  rows: z.array(leaderboardRowSchema).max(10),
  movedUp: z.strictObject({ userId: z.string().min(1).max(64), until: z.number().int().nonnegative() }).nullable(),
});
export type LeaderboardOnStream = z.output<typeof leaderboardOnStreamSchema>;

// ---------------------------------------------------------------- big wins (S-09, S-10)

/** The events the two big-win alerts play on. The names follow `eventTypeSchema`: no hyphens. */
export const POINTS_EVENTS = {
  slotsJackpot: "points.slots_jackpot",
  bigHeist: "points.big_heist",
} as const;

/** S-10 "Slots jackpot": {user} {won} {bet} {currency}. */
export const slotsJackpotPayloadSchema = z.strictObject({
  user: viewerRefSchema,
  won: amount,
  bet: amount,
  currency: currencyNameSchema,
});
export type SlotsJackpotPayload = z.output<typeof slotsJackpotPayloadSchema>;

/**
 * S-10 "Big heist": {user} (who started it) {won} (taken home by the whole crew) {currency} {crew} (how many
 * got away: S-10's chip says so, and its second line reads "{crew} got away: {winners}") {winners} (who got
 * away, as words: "alexplays, mossy_owl and Rookwood"). Sent once per heist when `won` is at least the streamer's "Only for" amount (5,000 to start with), after the card's result.
 */
export const bigHeistPayloadSchema = z.strictObject({
  user: viewerRefSchema,
  won: amount,
  currency: currencyNameSchema,
  crew: z.number().int().min(1),
  winners: z.string().max(500),
  /**
   * The same names one by one, so "Cover swear words" covers each before they are joined (PTS5-3). Absent from a
   * test or an event from before; then {winners} is `winners` as it is.
   */
  winnerNames: z.array(z.string().max(64)).max(500).optional(),
});
export type BigHeistPayload = z.output<typeof bigHeistPayloadSchema>;
