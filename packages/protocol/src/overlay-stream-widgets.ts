/**
 * The overlay widgets that follow the stream (decision record 38): the event list (O-10, S-O12),
 * the emote wall (O-12, S-O14) and Top of the stream (O-13, S-O15).
 *
 * - The Core keeps the recent events and this stream's tops (the `overlay-events` and
 *   `stream-tops` settings areas) and puts them into the widgets' props when it publishes the
 *   overlay state, as it does for counters and the latest follower, so a page that loads or
 *   reconnects shows them at once.
 * - The emote wall draws from the chat lines the overlay already gets (overlay-widgets.ts).
 * - `streamWidgets.*` (app contract) give the Studio's widget pages the real list and tops, and
 *   "Start again now" with its Undo.
 *
 * Only what is shown on stream (decision record 24): a name as it shows on stream and the amount,
 * already written in words. Never a login, a message or a user id.
 */
import { z } from "zod";

/** The event list's kinds (O-10), in S-O12's order. */
export const EVENT_LIST_KINDS = ["follow", "sub", "gift", "cheer", "raid", "donation"] as const;
export const eventListKindSchema = z.enum(EVENT_LIST_KINDS);
export type EventListKind = z.output<typeof eventListKindSchema>;

/** S-O12's names for the kinds ("Kinds to show"). */
export const EVENT_LIST_KIND_NAMES: Readonly<Record<EventListKind, string>> = {
  follow: "Follows",
  sub: "Subs and upgrades",
  gift: "Gift subs",
  cheer: "Cheers",
  raid: "Raids",
  donation: "Donations",
};

export const EVENT_LIST_LIMITS = {
  /** S-O12 "Events shown": 1 to 10, 5 by default. */
  minShown: 1,
  maxShown: 10,
  defaultShown: 5,
  /** The Core keeps this many: enough for 10 of one kind with the others switched off. */
  kept: 60,
  name: 64,
  amount: 40,
  title: 60,
} as const;

/** One row: who, and the amount in words ("followed", "7 months", "5 gift subs", "500 bits", "42 raiders", "£5.00"). */
export const eventListItemSchema = z.object({
  id: z.string().min(1).max(64),
  kind: eventListKindSchema,
  name: z.string().min(1).max(EVENT_LIST_LIMITS.name),
  amount: z.string().max(EVENT_LIST_LIMITS.amount),
  /** When it joined the list, milliseconds since the Unix epoch. */
  at: z.number().int().nonnegative(),
});
export type EventListItem = z.output<typeof eventListItemSchema>;

/** Top of the stream's rows (O-13), in S-O15's order. */
export const STREAM_TOP_KINDS = ["top-cheerer", "top-gifter", "biggest-donation", "top-donor", "biggest-cheer", "biggest-raid"] as const;
export const streamTopKindSchema = z.enum(STREAM_TOP_KINDS);
export type StreamTopKind = z.output<typeof streamTopKindSchema>;

/** Each row's own name: S-O15's "Shows" list, and the label when the streamer leaves it empty. */
export const STREAM_TOP_NAMES: Readonly<Record<StreamTopKind, string>> = {
  "top-cheerer": "Top cheerer",
  "top-gifter": "Top gifter",
  "biggest-donation": "Biggest donation",
  "top-donor": "Top donor",
  "biggest-cheer": "Biggest cheer",
  "biggest-raid": "Biggest raid",
};

export const STREAM_TOP_LIMITS = {
  /** O-13: "Up to three rows you choose". */
  rows: 3,
  /** S-O15: "A row's label can be up to 30 characters". */
  label: 30,
  /** "Be the first". */
  emptyText: 30,
  title: 60,
  name: 64,
  amount: 40,
  /** O-13: "a drop of up to 10 minutes counts as the same stream". */
  sameStreamMs: 10 * 60 * 1000,
} as const;

/** Who leads a row, and by how much, in words ("1,500 bits", "10 subs", "£20.00", "42 raiders"). */
export const streamTopLeaderSchema = z.object({
  name: z.string().min(1).max(STREAM_TOP_LIMITS.name),
  amount: z.string().max(STREAM_TOP_LIMITS.amount),
});
export type StreamTopLeader = z.output<typeof streamTopLeaderSchema>;

export const streamTopLeadersSchema = z.object(
  Object.fromEntries(STREAM_TOP_KINDS.map((k) => [k, streamTopLeaderSchema.nullable()])) as Record<StreamTopKind, z.ZodNullable<typeof streamTopLeaderSchema>>,
);
export type StreamTopLeaders = z.output<typeof streamTopLeadersSchema>;

/** The template values for the tops: `{top_cheerer}`, `{top_gifter}` and `{top_donation}`. */
export const STREAM_TOP_VARIABLES: Readonly<Record<string, StreamTopKind>> = {
  top_cheerer: "top-cheerer",
  top_gifter: "top-gifter",
  top_donation: "biggest-donation",
};

/** A variable's words: "tin_can_tom (1,500 bits)", or "" when nobody leads yet. */
export function streamTopWords(leader: StreamTopLeader | null): string {
  if (!leader) return "";
  return leader.amount ? `${leader.name} (${leader.amount})` : leader.name;
}

/** `streamWidgets.state`: the real event list and tops, for the Studio's widget pages. */
export const streamWidgetsStateSchema = z.object({
  /** Newest first. */
  events: z.array(eventListItemSchema).max(EVENT_LIST_LIMITS.kept),
  tops: z.object({
    leaders: streamTopLeadersSchema,
    /** When the tops last started again (going live, or "Start again now"); null before the first time. */
    startedAt: z.number().int().nonnegative().nullable(),
    /** "Start again now" can still be undone. */
    canUndo: z.boolean(),
  }),
});
export type StreamWidgetsState = z.output<typeof streamWidgetsStateSchema>;

/** The emote wall (O-12, S-O14). */
export const EMOTE_WALL_LIMITS = {
  /** "On screen at once": 5 to 60, 20 by default. */
  minOnScreen: 5,
  maxOnScreen: 60,
  defaultOnScreen: 20,
  /** "Per message": 1 to 10, 3 by default. */
  minPerMessage: 1,
  maxPerMessage: 10,
  defaultPerMessage: 3,
  /** "Size", canvas pixels on a 1080p canvas. */
  minSize: 24,
  maxSize: 200,
  defaultSize: 72,
  /** "Starts at": 2 to 20 different people, 3 by default, within comboWindowMs. */
  minComboAt: 2,
  maxComboAt: 20,
  defaultComboAt: 3,
  comboWindowMs: 10_000,
  /** A combo stays this long after the last one joins. */
  comboStayMs: 3_000,
  /** While the wall is full, a new emote waits this long for room, then is skipped. */
  waitMs: 2_000,
} as const;

export const EMOTE_WALL_SPEEDS = ["slow", "normal", "fast"] as const;
export type EmoteWallSpeed = (typeof EMOTE_WALL_SPEEDS)[number];
