/**
 * Twitch sign-in as windows see it (task 2.1): the two account slots, the features that need
 * Twitch permissions, and the sign-in state the Core publishes on `twitch.auth`. Tokens never
 * appear here; they stay in the Core's secret store.
 */
import { z } from "zod";

/**
 * Which Twitch account. `broadcaster` is the streamer's own account. `bot` is an optional second
 * account that sends ShowSteward's automatic chat messages (decision record 27).
 */
export const TWITCH_SLOTS = ["broadcaster", "bot"] as const;
export const twitchSlotSchema = z.enum(TWITCH_SLOTS);
export type TwitchSlot = z.output<typeof twitchSlotSchema>;

/**
 * Features that need their own Twitch permissions. The Core maps each to its scopes; a window
 * only ever deals in features.
 */
export const TWITCH_FEATURES = [
  "chat-read",
  "chat-send",
  "alerts",
  "chatters",
  "moderation",
  // S-03's own row: adding and removing VIPs and moderators (part of "moderation" until 2026-12-22).
  "vips",
  "raids",
  "ads",
  "rewards",
  "shoutouts",
  "automod",
  // Decision record 38: stream info (title, category, tags, content labels, stream markers), clips, creator goals.
  "stream-info",
  "clips",
  "goals",
  // Decision record 40 (D-34): turning shield mode on and off, and seeing when a mod does.
  "shield-mode",
  "polls",
  // Decision record 40 (S-31): the channel's blocked terms, which Read aloud never reads.
  "blocked-terms",
  // Decision record 54 (S-34, S-36): adding and removing blocked words, and AutoMod's level.
  "blocked-terms-manage",
  "automod-settings",
  // Decision record 51 (S-06): donations to the channel's charity campaign on Twitch.
  "charity",
  // Decision record 56 (S-40): adding, changing and cancelling streams on the Twitch schedule, and holidays.
  "schedule",
  // Decision record 64 (S-55): reading who the channel's moderators are, and hearing at once when one is added or removed.
  "mod-view",
  // Decision record 64 (D-53): reading which channels this account moderates, for the mod view of other channels.
  "moderated-channels",
] as const;
export const twitchFeatureSchema = z.enum(TWITCH_FEATURES);
export type TwitchFeature = z.output<typeof twitchFeatureSchema>;

/** https, host twitch.tv or www.twitch.tv, no port or credentials, path /activate, an optional plain query. */
const ACTIVATION_URL = /^https:\/\/(www\.)?twitch\.tv\/activate(\?[A-Za-z0-9\-._~%=&+]*)?$/;

/** True only for an https link to Twitch's device activation page. The only link a sign-in shows. */
export function isTwitchActivationUrl(url: string): boolean {
  return url.length <= 500 && ACTIVATION_URL.test(url);
}

export const twitchActivationUrlSchema = z.string().max(500).refine(isTwitchActivationUrl, "must be Twitch's https activation page");

/** Who an account slot is signed in as. */
export const twitchAccountSchema = z.object({
  userId: z.string().max(64),
  login: z.string().max(64),
  displayName: z.string().max(64),
});
export type TwitchAccount = z.output<typeof twitchAccountSchema>;

/** A device-code sign-in waiting for the user to approve it on Twitch. */
export const twitchSignInSchema = z.object({
  /** The code the user types (or sees prefilled) on Twitch's activation page. */
  userCode: z.string().max(32),
  verificationUri: twitchActivationUrlSchema,
  /** Milliseconds since the Unix epoch; after this the code no longer works. */
  expiresAt: z.number().int().nonnegative(),
  /** True when the slot is already signed in and this sign-in adds permissions. The old session keeps working until it succeeds. */
  adding: z.boolean(),
});
export type TwitchSignIn = z.output<typeof twitchSignInSchema>;

export const twitchSlotStatusSchema = z.enum([
  "signed-out",
  /** Not signed in; a sign-in is waiting for approval (see `signIn`). */
  "awaiting-approval",
  "signed-in",
  /** The session ended on Twitch's side (expired, revoked, password changed). `reason` says so plainly. */
  "needs-sign-in",
]);
export type TwitchSlotStatus = z.output<typeof twitchSlotStatusSchema>;

export const twitchSlotStateSchema = z.object({
  slot: twitchSlotSchema,
  status: twitchSlotStatusSchema,
  /** Signed in: who. Needs sign-in: who it was. Otherwise null. */
  account: twitchAccountSchema.nullable(),
  /** A sign-in in progress, also while signed in (adding permissions). */
  signIn: twitchSignInSchema.nullable(),
  /** Plain words for a person: why the session ended, or why the last sign-in did not finish. */
  reason: z.string().max(500).nullable(),
  /** Features this slot's permissions cover, and the ones it lacks. The bot slot only ever has "chat-send". */
  granted: z.array(twitchFeatureSchema).max(TWITCH_FEATURES.length),
  missing: z.array(twitchFeatureSchema).max(TWITCH_FEATURES.length),
  /** When Twitch last confirmed the session, milliseconds since the Unix epoch. */
  validatedAt: z.number().int().nonnegative().nullable(),
  /** S-03: when this account was signed in on this computer (Twitch does not say), milliseconds since the Unix epoch; null when not known. */
  signedInAt: z.number().int().nonnegative().nullable().optional(),
  /** S-03: Twitch's broadcaster type from Get Users ("affiliate", "partner", "" for neither); null when not known. */
  broadcasterType: z.enum(["affiliate", "partner", ""]).nullable().optional(),
});
export type TwitchSlotState = z.output<typeof twitchSlotStateSchema>;

export const twitchAuthStateSchema = z.object({
  /** False when this copy of ShowSteward cannot sign in to Twitch at all (no app ID). */
  available: z.boolean(),
  /** Why sign-in is unavailable, in plain words; null when available. */
  unavailableReason: z.string().max(500).nullable(),
  broadcaster: twitchSlotStateSchema,
  bot: twitchSlotStateSchema,
});
export type TwitchAuthState = z.output<typeof twitchAuthStateSchema>;

/**
 * The live connection to Twitch's event service (EventSub, task 2.2), as the Core publishes it on
 * `twitch.connection`. Only the shape of the connection: never the contents of any event.
 *
 * - `off`: not running (no channel account signed in, or no Twitch in this copy).
 * - `idle`: signed in, but there is nothing ShowSteward may listen for (every kind needs a permission).
 * - `connecting`: opening the first connection.
 * - `connected`: receiving events.
 * - `reconnecting`: the connection dropped; trying again. `reason` says why in plain words.
 */
export const TWITCH_CONNECTION_STATES = ["off", "idle", "connecting", "connected", "reconnecting"] as const;
export const twitchConnectionStatusSchema = z.enum(TWITCH_CONNECTION_STATES);
export type TwitchConnectionStatus = z.output<typeof twitchConnectionStatusSchema>;

/** One kind of Twitch event, such as `channel.follow` version `2`. */
export const twitchEventKindSchema = z.object({
  type: z.string().max(100),
  version: z.string().max(16),
});
export type TwitchEventKind = z.output<typeof twitchEventKindSchema>;

/** A kind ShowSteward wants but is not receiving, and why. */
export const twitchSkippedEventKindSchema = twitchEventKindSchema.extend({
  /** The permission that would allow it; null when a permission would not help (a Twitch limit or refusal). */
  feature: twitchFeatureSchema.nullable(),
  /** Plain words for a person. */
  reason: z.string().max(500),
});
export type TwitchSkippedEventKind = z.output<typeof twitchSkippedEventKindSchema>;

/** Twitch allows 300 subscriptions on one connection. */
export const MAX_TWITCH_EVENT_KINDS = 300;

export const twitchConnectionStateSchema = z.object({
  state: twitchConnectionStatusSchema,
  /** When `state` last changed, milliseconds since the Unix epoch. */
  since: z.number().int().nonnegative(),
  /** Plain words for a person when reconnecting or idle; otherwise null. */
  reason: z.string().max(500).nullable(),
  /** Kinds being received now. */
  active: z.array(twitchEventKindSchema).max(MAX_TWITCH_EVENT_KINDS),
  /** Kinds wanted but not received: a missing permission (with the feature to add), or Twitch said no. */
  skipped: z.array(twitchSkippedEventKindSchema).max(MAX_TWITCH_EVENT_KINDS),
  /** When the last event arrived, milliseconds since the Unix epoch; null before the first. */
  lastEventAt: z.number().int().nonnegative().nullable(),
  /** X-01: while reconnecting, when the next try is due (milliseconds since the Unix epoch); otherwise null. */
  nextAttemptAt: z.number().int().nonnegative().nullable().optional(),
  /** X-01: connections tried since the last one that worked (0 while connected). */
  attempts: z.number().int().nonnegative().optional(),
});
export type TwitchConnectionState = z.output<typeof twitchConnectionStateSchema>;
