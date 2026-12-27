/**
 * Raiding out from the dashboard (D-11 to D-13, with D-11's "Raids you sent"): suggestions, search,
 * favourites, the raid in progress and the raids sent. The Core asks Twitch (packages/core/src/raids,
 * whose header names each endpoint in Twitch's reference); these schemas check shape and size.
 *
 * Starting and cancelling stay `raids.start` and `raids.cancel` (twitch-manage.ts), which the AI
 * assistants use too: a raid started either way shows the same countdown.
 */
import { z } from "zod";
import { pictureDataUrlSchema } from "./shared-chat.js";
import { twitchFeatureSchema } from "./twitch.js";
import { twitchUserRefSchema } from "./twitch-manage.js";

export const RAID_LIMITS = {
  /** Start a raid: Twitch sends everyone when the streamer presses Raid Now on Twitch, or after 90 seconds. */
  countdownSeconds: 90,
  /** Similar streams shown, closest to your size first. */
  similarShown: 15,
  /** Followed channels shown: one page of Get Followed Streams. */
  followingShown: 100,
  /** Search Channels: results asked for and shown. */
  searchShown: 40,
  /** Words typed into Search Twitch. */
  queryMax: 100,
  /** Favourites kept for a channel. With the raids sent, one Get Streams request (100 ids) says who is live. */
  favouritesMax: 50,
  /** Raids sent kept for a channel ("Raids you sent", D-11-history). */
  historyMax: 50,
  /** Stream titles, as Twitch allows. */
  titleMax: 140,
  /** Tags on a channel, and the length of one, as Twitch allows. */
  tagsMax: 10,
  tagMax: 25,
} as const;

const R = RAID_LIMITS;

/** A live channel to raid, as a card in D-11, D-12 or Favourites. */
export const raidChannelSchema = z.object({
  id: z.string().max(64),
  login: z.string().max(64),
  /** The display name. */
  name: z.string().max(64),
  title: z.string().max(R.titleMax),
  /** The category's name; "" when none is set. */
  game: z.string().max(256),
  /** Twitch's language code (ISO 639-1, or "other"). */
  language: z.string().max(8),
  viewers: z.number().int().min(0).max(100_000_000),
  /** When the stream went live, milliseconds since the Unix epoch; null when Twitch didn't say. */
  startedAt: z.number().int().nonnegative().nullable(),
  tags: z.array(z.string().max(R.tagMax)).max(R.tagsMax),
  /** Plays the same category as you. */
  sameGame: z.boolean(),
  /** Their tags that you have too, as they write them. */
  sharedTags: z.array(z.string().max(R.tagMax)).max(R.tagsMax),
  /** Twitch's content labels on the channel, in plain words ("Mature" on the card); empty when none or not known. */
  labels: z.array(z.string().max(80)).max(10),
  /** D-12: their channel name is exactly what was searched for. */
  exact: z.boolean(),
});
export type RaidChannel = z.output<typeof raidChannelSchema>;

/** One list in the drawer: its channels, or why Twitch didn't give them (with the permission to ask for, X-03). */
export const raidListSchema = z.discriminatedUnion("ok", [
  z.object({ ok: z.literal(true), channels: z.array(raidChannelSchema).max(R.followingShown) }),
  z.object({ ok: z.literal(false), reason: z.string().max(500), feature: twitchFeatureSchema.nullable() }),
]);
export type RaidList = z.output<typeof raidListSchema>;

/** You, as D-11's head says it: "You have 128 viewers · Minecraft". */
export const raidMeSchema = z.object({
  live: z.boolean(),
  /** null when not live. */
  viewers: z.number().int().min(0).nullable(),
  game: z.string().max(256),
  /** Twitch's language code for your channel; "" when not known. */
  language: z.string().max(8),
});
export type RaidMe = z.output<typeof raidMeSchema>;

/** `raids.suggestions`: everything D-11 and its tabs show, asked of Twitch in one go. */
export const raidSuggestionsSchema = z.discriminatedUnion("ok", [
  z.object({
    ok: z.literal(true),
    me: raidMeSchema,
    following: raidListSchema,
    similar: raidListSchema,
    /** Your favourites that are live now. */
    favourites: raidListSchema,
    /** Of the channels you raided ("Raids you sent"), those live now. */
    history: raidListSchema,
    /** Milliseconds since the Unix epoch. */
    at: z.number().int().nonnegative(),
  }),
  z.object({ ok: z.literal(false), reason: z.string().max(500), feature: twitchFeatureSchema.nullable() }),
]);
export type RaidSuggestions = z.output<typeof raidSuggestionsSchema>;

export const raidSearchParamsSchema = z.object({ query: z.string().trim().min(1, "type something to search for").max(R.queryMax) });
export type RaidSearchParams = z.output<typeof raidSearchParamsSchema>;

/** D-12: live channels only, the exact match first. */
export const raidSearchResultSchema = z.discriminatedUnion("ok", [
  z.object({ ok: z.literal(true), query: z.string().max(R.queryMax), channels: z.array(raidChannelSchema).max(R.searchShown) }),
  z.object({ ok: z.literal(false), reason: z.string().max(500), feature: twitchFeatureSchema.nullable() }),
]);
export type RaidSearchResult = z.output<typeof raidSearchResultSchema>;

/** A card's stream preview, by the channel's Twitch id, for a card from the last suggestions or search. */
export const raidPreviewParamsSchema = z.object({ id: z.string().regex(/^\d{1,20}$/, "not a Twitch id") });
/** The preview as a data: URL, because the window loads nothing from the internet; null when there is none. */
export const raidPreviewResultSchema = z.object({ picture: pictureDataUrlSchema.nullable() });

/** A starred channel. */
export const raidFavouriteSchema = twitchUserRefSchema.extend({
  /** When it was starred, milliseconds since the Unix epoch. */
  at: z.number().int().nonnegative(),
});
export type RaidFavourite = z.output<typeof raidFavouriteSchema>;

export const raidFavouriteParamsSchema = z.object({ channel: twitchUserRefSchema, on: z.boolean() });
export type RaidFavouriteParams = z.output<typeof raidFavouriteParamsSchema>;

/**
 * How a raid ended: "sent" when Twitch said it went (channel.raid), "cancelled" when it was cancelled here or by an
 * assistant, "unknown" when its countdown passed and Twitch said nothing (the live events were down, or it was
 * cancelled on Twitch's own page).
 */
export const RAID_OUTCOMES = ["sent", "cancelled", "unknown"] as const;
export const raidOutcomeSchema = z.enum(RAID_OUTCOMES);
export type RaidOutcome = z.output<typeof raidOutcomeSchema>;

/** One raid in "Raids you sent". */
export const raidSentSchema = z.object({
  id: z.string().max(64),
  to: twitchUserRefSchema,
  /** When Twitch took the raid (or sent it, for one started on Twitch), milliseconds since the Unix epoch. */
  at: z.number().int().nonnegative(),
  /** Their category then; "" when not known. */
  game: z.string().max(256),
  /** How many Twitch says went; null unless sent. */
  viewers: z.number().int().min(0).nullable(),
  outcome: raidOutcomeSchema,
});
export type RaidSent = z.output<typeof raidSentSchema>;

/** D-13: the raid in progress. */
export const raidPendingSchema = z.object({
  to: twitchUserRefSchema,
  /** When Twitch took the raid, by this PC's clock. */
  startedAt: z.number().int().nonnegative(),
  /** When Twitch's countdown ends, by this PC's clock: at most 90 seconds after. */
  endsAt: z.number().int().nonnegative(),
});
export type RaidPending = z.output<typeof raidPendingSchema>;

/** The `raids.state` topic, for the signed-in channel. */
export const raidsStateSchema = z.object({
  raid: raidPendingSchema.nullable(),
  favourites: z.array(raidFavouriteSchema).max(R.favouritesMax),
  /** Newest first. */
  history: z.array(raidSentSchema).max(R.historyMax),
});
export type RaidsState = z.output<typeof raidsStateSchema>;

/** What is kept on disk (settings area "raids"), for every channel signed in on this PC. Never exported. */
export const raidsStoreSchema = z.object({
  favourites: z.array(raidFavouriteSchema.extend({ channel: z.string().max(64) })).max(R.favouritesMax * 4),
  history: z.array(raidSentSchema.extend({ channel: z.string().max(64) })).max(R.historyMax * 4),
  /** The raid whose countdown was running, so a restart still ends it and notes it. */
  pending: raidPendingSchema.extend({ id: z.string().max(64), channel: z.string().max(64), game: z.string().max(256) }).nullable(),
});
export type RaidsStore = z.output<typeof raidsStoreSchema>;
