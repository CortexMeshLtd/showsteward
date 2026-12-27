/**
 * Viewer points on stream, the overlay's side (decision record 60; mock-ups O-28, O-29, S-O25, S-O26,
 * S-09, S-10): the Heist card's and the Leaderboard's own settings, which the streamer sets on their
 * widget pages and which are saved in the widget's props, and the made-up people the previews, the
 * alerts' tests and the event catalogue use.
 *
 * What the Core fills in (`heist`, `board`) and the two big-win events are in points-on-stream.ts.
 * The points engine reads four of the settings below from the widget's props: the leaderboard's
 * `currency`, `howMany` and `leaveOutMods` (what goes into `board`), and the heist card's
 * `resultSeconds` (how long its result shows, `showUntil`).
 */
import { z } from "zod";
import type { BigHeistPayload, HeistOnStream, LeaderboardOnStream, SlotsJackpotPayload } from "./points-on-stream.js";

// ---------------------------------------------------------------- the heist card's settings (S-O25)

/** S-O25 "Names at most". */
export const HEIST_NAMES_AT_MOST = [4, 6, 8, 10] as const;
export type HeistNamesAtMost = (typeof HEIST_NAMES_AT_MOST)[number];
/** S-O25 "Show the result for", in seconds. */
export const HEIST_RESULT_SECONDS = [5, 10, 20] as const;
export type HeistResultSeconds = (typeof HEIST_RESULT_SECONDS)[number];

export const HEIST_CARD_LIMITS = {
  /** S-O25: "The title and the join line can be up to 40 characters." */
  title: 40,
  joinText: 40,
  /** O-28: "in the last 10 seconds the time pulses" ("Last call"). */
  lastCallMs: 10_000,
} as const;

/** The heist card's settings as the drawing starts them. */
export const HEIST_CARD_DEFAULTS = {
  title: "Heist",
  /** "Show who joins". Off: just how many, and the Coins in. */
  showNames: true,
  namesAtMost: 6 as HeistNamesAtMost,
  /** "Show amounts": what each put in, and took home. */
  showAmounts: true,
  /** "How to join": the line at the bottom while the crew gathers. Empty hides it. */
  joinText: "!heist 100 to join",
  /** "Show the result for". */
  resultSeconds: 10 as HeistResultSeconds,
} as const;

/** The heist card's own settings, in its props (every one optional there: a missing one is its default). */
export const heistCardSettingsSchema = z.strictObject({
  title: z.string().max(HEIST_CARD_LIMITS.title),
  showNames: z.boolean(),
  namesAtMost: z.literal(HEIST_NAMES_AT_MOST),
  showAmounts: z.boolean(),
  joinText: z.string().max(HEIST_CARD_LIMITS.joinText),
  resultSeconds: z.literal(HEIST_RESULT_SECONDS),
});
export type HeistCardSettings = z.output<typeof heistCardSettingsSchema>;

/** The settings a widget's props hold, with the defaults for any it leaves out; null when one is not a setting it could hold. */
export function heistCardSettings(props: Readonly<Record<string, unknown>>): HeistCardSettings | null {
  const picked = Object.fromEntries(Object.keys(HEIST_CARD_DEFAULTS).map((k) => [k, props[k] ?? HEIST_CARD_DEFAULTS[k as keyof typeof HEIST_CARD_DEFAULTS]]));
  const parsed = heistCardSettingsSchema.safeParse(picked);
  return parsed.success ? parsed.data : null;
}

// ---------------------------------------------------------------- the leaderboard's settings (S-O26)

/** S-O26 "How many". */
export const LEADERBOARD_HOW_MANY = [3, 5, 10] as const;
export type LeaderboardHowMany = (typeof LEADERBOARD_HOW_MANY)[number];

export const LEADERBOARD_LIMITS = {
  title: 40,
  /** A currency's id, as the points engine names it. */
  currency: 40,
  /** O-29: "keeps up as they earn and spend, at most once every few seconds so it doesn't flicker". */
  minRedrawMs: 3_000,
} as const;

/** The leaderboard's settings as the drawing starts them. */
export const LEADERBOARD_DEFAULTS = {
  /** "Currency": the currency's id in the points engine; null for the first (with one currency, the only one). */
  currency: null as string | null,
  howMany: 5 as LeaderboardHowMany,
  /** "Title": null is "Top <the currency's name>" ("Top Coins"); "" hides it. */
  title: null as string | null,
  showAmounts: true,
  /** "Leave out your mods". The streamer and the accounts that earn nothing are never on it. */
  leaveOutMods: false,
  /** "Light up someone who moves up". */
  lightUpMoves: true,
} as const;

export const leaderboardSettingsSchema = z.strictObject({
  currency: z.string().min(1).max(LEADERBOARD_LIMITS.currency).nullable(),
  howMany: z.literal(LEADERBOARD_HOW_MANY),
  title: z.string().max(LEADERBOARD_LIMITS.title).nullable(),
  showAmounts: z.boolean(),
  leaveOutMods: z.boolean(),
  lightUpMoves: z.boolean(),
});
export type LeaderboardSettings = z.output<typeof leaderboardSettingsSchema>;

export function leaderboardSettings(props: Readonly<Record<string, unknown>>): LeaderboardSettings | null {
  const picked = Object.fromEntries(
    Object.keys(LEADERBOARD_DEFAULTS).map((k) => [k, props[k] ?? LEADERBOARD_DEFAULTS[k as keyof typeof LEADERBOARD_DEFAULTS]]),
  );
  const parsed = leaderboardSettingsSchema.safeParse(picked);
  return parsed.success ? parsed.data : null;
}

/** The title as shown: the streamer's, or "Top Coins" while they have set none. */
export const leaderboardTitle = (title: string | null, currency: string): string => title ?? `Top ${currency}`;

// ---------------------------------------------------------------- made-up people (O-28, O-29, S-O25, S-O26)

const person = (displayName: string, id: string) => ({ id, login: displayName.toLowerCase(), displayName });

/** The drawings' people, with made-up ids. */
export const POINTS_SAMPLE_PEOPLE = {
  alexplays: person("alexplays", "9001"),
  rookwood: person("Rookwood", "9002"),
  deedee: person("DeeDeeBricks", "9003"),
  mossy: person("mossy_owl", "9004"),
  tom: person("tin_can_tom", "9005"),
  kettle: person("Kettle_Kat", "9006"),
  neighbour: person("new_neighbour", "9007"),
  peat: person("Peat_and_Moss", "9008"),
  brick: person("brick_by_brick", "9009"),
} as const;
const P = POINTS_SAMPLE_PEOPLE;

/** How long the drawing's crew has to gather. */
export const HEIST_SAMPLE_GATHER_MS = 60_000;

/** O-28 "Crew joining", 0:42 left, for a preview at `now`: mossy_owl just joined. */
export function sampleHeistGathering(now: number, currency = "Coins"): NonNullable<HeistOnStream> {
  return {
    phase: "gathering",
    id: "sample-heist",
    currency,
    startedAt: now - 18_000,
    endsAt: now + 42_000,
    crew: [
      { user: P.mossy, bet: 200 },
      { user: P.alexplays, bet: 1000 },
      { user: P.tom, bet: 500 },
    ],
    joinLine: "!heist 100",
  };
}

/** O-28 "Who got away": three got away with 3,000 Coins between them, three were caught. */
export function sampleHeistResult(now: number, resultSeconds = HEIST_CARD_DEFAULTS.resultSeconds, currency = "Coins"): NonNullable<HeistOnStream> {
  return {
    phase: "result",
    id: "sample-heist",
    currency,
    gotAway: [
      { user: P.alexplays, bet: 1000, won: 2000 },
      { user: P.rookwood, bet: 300, won: 600 },
      { user: P.mossy, bet: 200, won: 400 },
    ],
    caught: [
      { user: P.tom, bet: 500 },
      { user: P.deedee, bet: 250 },
      { user: P.neighbour, bet: 50 },
    ],
    showUntil: now + resultSeconds * 1000,
  };
}

/** O-29 "Top 5" (S-O26's preview). */
export function sampleLeaderboard(currency = "Coins"): LeaderboardOnStream {
  return {
    currency,
    rows: [
      { place: 1, user: P.alexplays, balance: 48_210 },
      { place: 2, user: P.rookwood, balance: 31_905 },
      { place: 3, user: P.deedee, balance: 22_640 },
      { place: 4, user: P.mossy, balance: 12_050 },
      { place: 5, user: P.tom, balance: 9_880 },
      { place: 6, user: P.kettle, balance: 8_315 },
      { place: 7, user: P.neighbour, balance: 5_400 },
      { place: 8, user: P.peat, balance: 3_120 },
      { place: 9, user: P.brick, balance: 2_075 },
      { place: 10, user: person("quietlurker22", "9010"), balance: 940 },
    ],
    movedUp: null,
  };
}

/** S-10's slots jackpot, as viewers see it: Kettle_Kat won 1,000 Coins on a bet of 50. */
export const SLOTS_JACKPOT_EVENT_SAMPLE: SlotsJackpotPayload = { user: P.kettle, won: 1000, bet: 50, currency: "Coins" };

/** S-10's sample heist: alexplays started it; 6,400 Coins taken home by the three who got away. */
export const BIG_HEIST_EVENT_SAMPLE: BigHeistPayload = {
  user: P.alexplays,
  won: 6400,
  currency: "Coins",
  crew: 3,
  winners: "alexplays, mossy_owl and Rookwood",
};
