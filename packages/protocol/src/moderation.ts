/**
 * Moderating chat from ShowSteward's chat panel (screens D-06 to D-10): the moderation actions,
 * the chat modes, the chatters list and a viewer's details. The Core's moderation module
 * (packages/core/src/moderation) does each through Twitch's Helix API with the channel account's
 * sign-in; this file only describes the shapes for the IPC contract. Limits are Twitch's:
 * https://dev.twitch.tv/docs/api/reference/moderation and .../chat.
 */
import { z } from "zod";
import { twitchFeatureSchema } from "./twitch.js";

/** Twitch's longest timeout: 1,209,600 seconds (two weeks) (Ban User). */
export const MAX_TIMEOUT_SECONDS = 1_209_600;
/** Ban, timeout and warning reasons, and announcements: "a maximum of 500 characters". */
export const MAX_MODERATION_TEXT = 500;
/** Update Chat Settings: slow mode waits 3 to 120 seconds. */
export const SLOW_MODE_SECONDS = { min: 3, max: 120 } as const;
/** Update Chat Settings: followers-only takes 0 (any follow age) to 129,600 minutes (3 months). */
export const MAX_FOLLOWER_MINUTES = 129_600;
/** Announcement colours Twitch offers; "primary" is the channel's accent colour. */
export const ANNOUNCEMENT_COLOURS = ["primary", "blue", "green", "orange", "purple"] as const;

/**
 * A viewer, by Twitch user id (with the name to show, when known) or by login (the Core looks the login up). Besides
 * Twitch's ids (digits), a test run's and a rehearsal's made-up viewers ("test-viewer-1", "rehearsal-3"): the Core
 * acts those out in ShowSteward and never sends them to Twitch (D-06 on a test line, gap fixes 2026-12-22).
 */
export const chatUserTargetSchema = z.union([
  z.object({ id: z.string().regex(/^(\d{1,20}|(test-viewer|rehearsal)-\d{1,6})$/, "a Twitch user id is digits"), name: z.string().max(64).optional() }),
  z.object({ login: z.string().regex(/^@?[A-Za-z0-9_]{1,25}$/, "a Twitch name is letters, digits and _") }),
]);
export type ChatUserTarget = z.output<typeof chatUserTargetSchema>;

const reason = z.string().max(MAX_MODERATION_TEXT);

/** The chat modes, as Twitch's chat settings hold them. Null durations mean the mode is off. */
export const chatModesSchema = z.object({
  /** Seconds between messages; null: slow mode off. */
  slowSeconds: z.number().int().min(SLOW_MODE_SECONDS.min).max(SLOW_MODE_SECONDS.max).nullable(),
  /** How long a viewer must have followed, in minutes (0: any follow); null: followers-only off. */
  followersMinutes: z.number().int().min(0).max(MAX_FOLLOWER_MINUTES).nullable(),
  subscribersOnly: z.boolean(),
  emotesOnly: z.boolean(),
  /** Twitch's "unique chat": blocks repeated messages. */
  uniqueChat: z.boolean(),
});
export type ChatModes = z.output<typeof chatModesSchema>;

/** One action from the message menu, the user card, the chat modes menu or a slash command. */
export const chatModerateParamsSchema = z.discriminatedUnion("action", [
  /** Delete Chat Messages with message_id. */
  z.object({ action: z.literal("delete"), messageId: z.string().min(1).max(64) }),
  /** Delete Chat Messages without message_id: clears chat for everyone. */
  z.object({ action: z.literal("clear") }),
  z.object({ action: z.literal("timeout"), user: chatUserTargetSchema, seconds: z.number().int().min(1).max(MAX_TIMEOUT_SECONDS), reason: reason.optional() }),
  /** Ends a timeout (Unban User). */
  z.object({ action: z.literal("untimeout"), user: chatUserTargetSchema }),
  z.object({ action: z.literal("ban"), user: chatUserTargetSchema, reason: reason.optional() }),
  z.object({ action: z.literal("unban"), user: chatUserTargetSchema }),
  /** Warn Chat User: the reason is required. */
  z.object({ action: z.literal("warn"), user: chatUserTargetSchema, reason: reason.min(1) }),
  z.object({ action: z.literal("shoutout"), user: chatUserTargetSchema }),
  z.object({ action: z.literal("vip"), user: chatUserTargetSchema, on: z.boolean() }),
  z.object({ action: z.literal("mod"), user: chatUserTargetSchema, on: z.boolean() }),
  z.object({ action: z.literal("announce"), message: z.string().min(1).max(MAX_MODERATION_TEXT), colour: z.enum(ANNOUNCEMENT_COLOURS).optional() }),
  /** Update Chat Settings: only the modes named change. */
  z.object({ action: z.literal("modes"), modes: chatModesSchema.partial() }),
]);
export type ChatModerateParams = z.output<typeof chatModerateParamsSchema>;
export type ChatModerateAction = ChatModerateParams["action"];

/** Never fails as a call: a refusal says why in plain words. */
export const chatModerateResultSchema = z.discriminatedUnion("ok", [
  z.object({
    ok: z.literal(true),
    /** What was done, for a toast: "Timed out mossy_owl for 10 minutes". */
    done: z.string().max(300),
    /** D-06 on a test or rehearsal line: acted out in ShowSteward only, and nothing was sent to Twitch. */
    pretend: z.literal(true).optional(),
  }),
  z.object({
    ok: z.literal(false),
    reason: z.string().max(500),
    /** Set when Twitch's permission for this is missing: the window offers "Allow on Twitch". */
    feature: twitchFeatureSchema.nullable(),
  }),
]);
export type ChatModerateResult = z.output<typeof chatModerateResultSchema>;

/** The chat modes as the window shows them (the slow-mode chip, D-07). */
export const chatSettingsStateSchema = z.object({
  /** Null until Twitch has answered, or when the channel account is not signed in. */
  modes: chatModesSchema.nullable(),
  /** Why the modes are not known, in plain words; null when they are. */
  reason: z.string().max(300).nullable(),
});
export type ChatSettingsState = z.output<typeof chatSettingsStateSchema>;

/** Most chatters one answer carries (Get Chatters pages of 1,000). The total is always Twitch's. */
export const MAX_CHATTERS_LISTED = 5000;

export const chatterSchema = z.object({ id: z.string().max(64), login: z.string().max(64), displayName: z.string().max(64) });
export type Chatter = z.output<typeof chatterSchema>;

export const chatChattersResultSchema = z.discriminatedUnion("ok", [
  z.object({
    ok: z.literal(true),
    /** Twitch's count of everyone in chat, lurkers and bots included. */
    total: z.number().int().min(0),
    chatters: z.array(chatterSchema).max(MAX_CHATTERS_LISTED),
    /** Milliseconds since the Unix epoch. */
    at: z.number().int().nonnegative(),
  }),
  z.object({ ok: z.literal(false), reason: z.string().max(500), feature: twitchFeatureSchema.nullable() }),
]);
export type ChatChattersResult = z.output<typeof chatChattersResultSchema>;

/** What a lookup could not find out is "unknown" (a missing permission, or Twitch did not answer). */
export const chatUserDetailsSchema = z.object({
  id: z.string().max(64),
  login: z.string().max(64),
  displayName: z.string().max(64),
  /** The channel's bio. */
  description: z.string().max(1000),
  /** Milliseconds since the Unix epoch. */
  createdAt: z.number().int().nullable(),
  /** "affiliate", "partner" or "". */
  broadcasterType: z.string().max(32),
  follow: z.discriminatedUnion("state", [
    z.object({ state: z.literal("following"), since: z.number().int() }),
    z.object({ state: z.literal("not-following") }),
    z.object({ state: z.literal("unknown") }),
  ]),
  subscription: z.discriminatedUnion("state", [
    z.object({ state: z.literal("subscribed"), tier: z.enum(["1000", "2000", "3000"]), gift: z.boolean() }),
    z.object({ state: z.literal("not-subscribed") }),
    z.object({ state: z.literal("unknown") }),
  ]),
  /** Null when Twitch could not be asked. */
  role: z.enum(["broadcaster", "moderator", "vip", "viewer"]).nullable(),
  ban: z.discriminatedUnion("state", [
    z.object({ state: z.literal("banned"), reason: z.string().max(MAX_MODERATION_TEXT) }),
    /** `until`: milliseconds since the Unix epoch. */
    z.object({ state: z.literal("timed-out"), until: z.number().int(), reason: z.string().max(MAX_MODERATION_TEXT) }),
    z.object({ state: z.literal("not-banned") }),
    z.object({ state: z.literal("unknown") }),
  ]),
});
export type ChatUserDetails = z.output<typeof chatUserDetailsSchema>;

export const chatUserResultSchema = z.discriminatedUnion("ok", [
  z.object({ ok: z.literal(true), user: chatUserDetailsSchema }),
  z.object({ ok: z.literal(false), reason: z.string().max(500), feature: twitchFeatureSchema.nullable() }),
]);
export type ChatUserResult = z.output<typeof chatUserResultSchema>;

/**
 * Well-known chat bots, by Twitch login. The chatters list marks them "bot", and they never count
 * as first-time chatters (the Core adds the streamer's own bot account from its sign-in).
 */
export const KNOWN_CHAT_BOTS: ReadonlySet<string> = new Set([
  "nightbot",
  "streamelements",
  "streamlabs",
  "moobot",
  "fossabot",
  "wizebot",
  "sery_bot",
  "soundalerts",
  "kofistreambot",
  "botrixoficial",
  "pokemoncommunitygame",
]);

/**
 * Well-known viewer-list bots, by Twitch login (VIEW5-5): accounts that sit in thousands of channels' chat lists
 * without ever chatting, to gather statistics. They are not people, so Viewers keeps no record of them and gives
 * them no watch time. Only the best-known few: such a list can only ever be incomplete, as new ones appear all
 * the time, and a name is left out rather than risk leaving out a real viewer.
 */
export const KNOWN_VIEWER_LIST_BOTS: ReadonlySet<string> = new Set(["commanderroot", "anotherttvviewer", "lurxx", "drapsnatt", "v_and_k", "aliengathering"]);
