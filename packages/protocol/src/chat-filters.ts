/**
 * The chat filters, Twitch's blocked words and AutoMod level, and the family friendly switch
 * (mock-ups S-34 to S-36, D-40, O-23 and W-26; decision records 34, 35 and 54).
 *
 * - Four filters look at each message before anything else in ShowSteward hears of it. A caught
 *   message runs no command, alert or rule, is not read aloud and never reaches the overlay; it is
 *   deleted on Twitch, and somebody who keeps going is timed out. ShowSteward never bans by itself.
 * - "Cover swear words" puts four stars over them in everything that goes on stream.
 * - The family friendly switch sets the whole lot, with AutoMod and Twitch's blocked words, and puts
 *   each back when it is switched off, apart from what was changed since.
 *
 * Swear words never go in a log, and a deleted message is kept in memory only, for a day at most.
 */
import { z } from "zod";
import { twitchFeatureSchema } from "./twitch.js";

/** In the order they look at a message: the first to catch it is the one that is named. */
export const CHAT_FILTER_IDS = ["swearing", "links", "capitals", "emotes"] as const;
export const chatFilterIdSchema = z.enum(CHAT_FILTER_IDS);
export type ChatFilterId = z.output<typeof chatFilterIdSchema>;

/** S-35 "How strict": each level holds the one before it. Slurs are in all three. */
export const SWEAR_LEVELS = ["strong", "everyday", "everything"] as const;
export const swearLevelSchema = z.enum(SWEAR_LEVELS);
export type SwearLevel = z.output<typeof swearLevelSchema>;

export const CHAT_FILTER_LIMITS = {
  /** Sites anyone can link to. */
  maxSites: 100,
  maxSiteLength: 200,
  /** S-35 "Never catch". */
  maxNever: 200,
  maxNeverLength: 50,
  /** "What ShowSteward says". */
  maxSays: 300,
  /** A message to try: Twitch's longest. */
  maxTry: 500,
  /** Caught messages kept for S-34's "This stream" and D-40's buttons. */
  maxCaught: 200,
  minEmotes: 1,
  maxEmotes: 50,
  /** Twitch's limits for a blocked word. */
  minBlockedWord: 2,
  maxBlockedWord: 500,
  /** Most of Twitch's blocked words read. */
  maxBlockedWords: 2000,
} as const;

/** "When a filter catches someone": the message is always deleted, with a time-out of this many seconds (0: none). */
export const CHAT_FILTER_TIMEOUTS = [0, 60, 600] as const;
/** "How long they have" after !permit, in seconds. */
export const PERMIT_SECONDS = [60, 120, 300] as const;
/** "How much of the message", in per cent: more than 50, 70 or 90, and 100 for all of it. */
export const CAPITALS_PERCENT = [50, 70, 90, 100] as const;
/** "Leave short messages alone": shorter than this many letters. */
export const CAPITALS_SHORTEST = [12, 20, 30] as const;
/** "Say why in chat": at most every 30 seconds, every time, never. */
export const SAY_WHY = ["sometimes", "always", "never"] as const;

const oneOf = <T extends readonly number[]>(values: T) =>
  z.union(values.map((v) => z.literal(v)) as unknown as [z.ZodLiteral<T[number]>, z.ZodLiteral<T[number]>]);

const says = z.string().max(CHAT_FILTER_LIMITS.maxSays);

/** The streamer's settings. `sites` is filled in: YouTube, Twitch clips and the streamer's own pages until it is changed. */
export const chatFilterSettingsSchema = z.object({
  swearing: z.object({
    on: z.boolean(),
    /** Also what "Cover swear words" covers, and the family friendly card's "How strict about swearing". */
    level: swearLevelSchema,
    never: z.array(z.string().min(1).max(CHAT_FILTER_LIMITS.maxNeverLength)).max(CHAT_FILTER_LIMITS.maxNever),
    says,
  }),
  links: z.object({
    on: z.boolean(),
    /** "example.com" or "example.com/just-this-page", without https:// or www. */
    sites: z.array(z.string().min(3).max(CHAT_FILTER_LIMITS.maxSiteLength)).max(CHAT_FILTER_LIMITS.maxSites),
    permitSeconds: oneOf(PERMIT_SECONDS),
    /** "example dot com", "example(.)com". */
    disguised: z.boolean(),
    says,
  }),
  capitals: z.object({ on: z.boolean(), percent: oneOf(CAPITALS_PERCENT), shortest: oneOf(CAPITALS_SHORTEST), says }),
  emotes: z.object({ on: z.boolean(), most: z.number().int().min(CHAT_FILTER_LIMITS.minEmotes).max(CHAT_FILTER_LIMITS.maxEmotes), says }),
  /** The time-out for the first time, the second time and after that. */
  steps: z.tuple([oneOf(CHAT_FILTER_TIMEOUTS), oneOf(CHAT_FILTER_TIMEOUTS), oneOf(CHAT_FILTER_TIMEOUTS)]),
  sayWhy: z.enum(SAY_WHY),
  leaveAlone: z.object({ vips: z.boolean(), subscribers: z.boolean() }),
  /** "Cover swear words" on stream. */
  cover: z.boolean(),
});
export type ChatFilterSettings = z.output<typeof chatFilterSettingsSchema>;

/** `chatFilters.save`: only what is named changes. A site may be pasted as a whole link. */
export const chatFilterSaveSchema = z
  .object({
    swearing: chatFilterSettingsSchema.shape.swearing.partial(),
    links: chatFilterSettingsSchema.shape.links.extend({ sites: z.array(z.string().min(1).max(2000)).max(CHAT_FILTER_LIMITS.maxSites) }).partial(),
    capitals: chatFilterSettingsSchema.shape.capitals.partial(),
    emotes: chatFilterSettingsSchema.shape.emotes.partial(),
    steps: chatFilterSettingsSchema.shape.steps,
    sayWhy: chatFilterSettingsSchema.shape.sayWhy,
    leaveAlone: chatFilterSettingsSchema.shape.leaveAlone.partial(),
    cover: z.boolean(),
  })
  .partial();
export type ChatFilterSave = z.output<typeof chatFilterSaveSchema>;

/** The lines under the family friendly switch, in order. */
export const FAMILY_PARTS = ["filters", "cover", "automod", "blocked-words"] as const;
export type FamilyPartId = (typeof FAMILY_PARTS)[number];

export const familyPartSchema = z.object({
  id: z.enum(FAMILY_PARTS),
  /**
   * - `done`: as the line says.
   * - `working`: on its way to Twitch.
   * - `changed`: the streamer has changed it since, so the line is no longer true.
   * - `failed`: it could not be done (or, while the switch is off, put back); `reason` says why.
   * - `off`: the switch is off, and there is nothing to put back.
   */
  status: z.enum(["done", "working", "changed", "failed", "off"]),
  reason: z.string().max(300).nullable(),
  /** Set when a Twitch permission is missing: "Allow on Twitch". */
  feature: twitchFeatureSchema.nullable(),
});
export type FamilyPart = z.output<typeof familyPartSchema>;

/** D-40, S-34 "This stream": one message a filter caught. Newest first in a list. */
export const chatCaughtSchema = z.object({
  /** Twitch's message id, or made up for a test. */
  messageId: z.string().max(64),
  at: z.number().int().nonnegative(),
  userId: z.string().max(64),
  /** The viewer's name, as shown. */
  name: z.string().max(64),
  filter: chatFilterIdSchema,
  /** The site a link went to ("imgur.com"), for "Always allow imgur.com"; null for the others. */
  site: z.string().max(CHAT_FILTER_LIMITS.maxSiteLength).nullable(),
  status: z.enum(["deleting", "deleted", "failed"]),
  /** Why Twitch did not delete it, in plain words. */
  reason: z.string().max(500).nullable(),
  /** Set when Twitch's permission is missing: nothing can be deleted until it is given. */
  feature: twitchFeatureSchema.nullable(),
  /** The time-out it came with, in seconds; 0 for none, or when Twitch did not do it. */
  timeoutSeconds: z.number().int().nonnegative(),
  /** "Undo time-out" was pressed, or they can chat again. */
  timeoutUndone: z.boolean(),
  /** "Let them post it" was pressed. */
  letThrough: z.boolean(),
  /** `failed`, as more came at once than can be deleted one by one: ShowSteward did not try. */
  flood: z.boolean().optional(),
});
export type ChatCaught = z.output<typeof chatCaughtSchema>;

/** D-40, in chat and in Activity: "Deleted a link from alexplays". */
export const CAUGHT_WHAT: Readonly<Record<ChatFilterId, string>> = {
  swearing: "a message with a swear word",
  links: "a link",
  capitals: "a message in capitals",
  emotes: "a message full of emotes",
};

/** `chatFilters.said`: what a caught message said, for "Show it" in Activity. Null once ShowSteward no longer has it. */
export const chatCaughtSaidSchema = z.object({ text: z.string().max(1500).nullable() });

/** AutoMod's level for the channel: Twitch's 0 to 4, or the streamer's own mix of its eight kinds. */
export const AUTOMOD_LEVELS = [0, 1, 2, 3, 4] as const;
export const automodLevelSchema = z.union([oneOf(AUTOMOD_LEVELS), z.literal("mix")]);
export type AutomodLevel = z.output<typeof automodLevelSchema>;

export const chatFiltersStateSchema = z.object({
  settings: chatFilterSettingsSchema,
  family: z.object({ on: z.boolean(), parts: z.array(familyPartSchema).length(FAMILY_PARTS.length) }),
  /** Whether the channel's Twitch account is connected: without it only "On stream" works. */
  connected: z.boolean(),
  /** Set when Twitch has not given permission to delete messages: the filters catch nothing for viewers until it does. */
  needs: twitchFeatureSchema.nullable(),
  automod: z.object({
    /** Null until Twitch has said. */
    level: automodLevelSchema.nullable(),
    /** What it was before family friendly raised it; null when it did not. */
    before: automodLevelSchema.nullable(),
    /** Why it is not known or was not changed, in plain words. */
    reason: z.string().max(300).nullable(),
    feature: twitchFeatureSchema.nullable(),
  }),
  blockedWords: z.object({
    /** Null until Twitch has said. "23 words and phrases of your own, 41 from family friendly". */
    own: z.number().int().nonnegative().nullable(),
    family: z.number().int().nonnegative(),
    /** Counts up with every change to the list: an open S-36 asks for it again. */
    revision: z.number().int().nonnegative(),
  }),
  /** !permit (S-35): on or off, and the streamer's own command that has the same name, if any. It is a built-in command. */
  permit: z.object({ on: z.boolean(), clash: z.object({ word: z.string().max(50), ruleName: z.string().max(100) }).nullable() }),
  /** S-34 "This stream": how many were caught, and the newest of them. */
  caught: z.object({ total: z.number().int().nonnegative(), newest: z.array(chatCaughtSchema).max(CHAT_FILTER_LIMITS.maxCaught) }),
});
export type ChatFiltersState = z.output<typeof chatFiltersStateSchema>;

/** `chatFilters.setFamily`: S-34's switch, and W-26. `level` sets "How strict" with it. */
export const familySetParamsSchema = z.object({ on: z.boolean(), level: swearLevelSchema.optional() });
export type FamilySetParams = z.output<typeof familySetParamsSchema>;

/** S-34 "Try a message". `only`: as if just that filter were on (S-35). Nothing is sent. */
export const chatFilterTryParamsSchema = z.object({ text: z.string().max(CHAT_FILTER_LIMITS.maxTry), only: chatFilterIdSchema.optional() });
export const chatFilterTryResultSchema = z.object({
  /** The filter that would catch it; null for none. */
  filter: chatFilterIdSchema.nullable(),
  /** "because of www.example.com": the part it caught; a swear word is covered. Null when the whole message is why. */
  because: z.string().max(200).nullable(),
  /** It would be caught, but that filter is switched off. */
  off: z.boolean(),
});
export type ChatFilterTryResult = z.output<typeof chatFilterTryResultSchema>;

/** A button on a caught message. Never fails as a call: a refusal says why in plain words. */
export const chatFilterResultSchema = z.discriminatedUnion("ok", [
  z.object({ ok: z.literal(true), done: z.string().max(300) }),
  z.object({ ok: z.literal(false), reason: z.string().max(500), feature: twitchFeatureSchema.nullable() }),
]);
export type ChatFilterResult = z.output<typeof chatFilterResultSchema>;

/** D-40's buttons: "Let them post it", "Undo time-out", "Try again" (deleting), and "Always allow imgur.com". */
export const chatFilterAnswerParamsSchema = z.object({
  messageId: z.string().min(1).max(64),
  answer: z.enum(["let-through", "undo-timeout", "delete-again", "allow-site"]),
});
export type ChatFilterAnswerParams = z.output<typeof chatFilterAnswerParamsSchema>;

/** S-36: one of the channel's blocked words on Twitch. */
export const blockedWordSchema = z.object({
  id: z.string().min(1).max(64),
  text: z.string().min(1).max(CHAT_FILTER_LIMITS.maxBlockedWord),
  /** It has a swear word in it: covered until "Show the words". */
  swear: z.boolean(),
  /** `automod`: added by AutoMod for a while. `family`: added by family friendly. */
  from: z.enum(["you", "mod", "automod", "family"]),
  /** The moderator's name, when a mod added it and Twitch knows it. */
  by: z.string().max(64).nullable(),
  at: z.number().int().nonnegative().nullable(),
  /** When it stops being blocked; null when it stays. */
  until: z.number().int().nonnegative().nullable(),
});
export type BlockedWord = z.output<typeof blockedWordSchema>;

export const blockedWordsListSchema = z.object({
  /** Newest first. Null: it could not be read, and `reason` says why. */
  words: z.array(blockedWordSchema).max(CHAT_FILTER_LIMITS.maxBlockedWords).nullable(),
  reason: z.string().max(300).nullable(),
  /** The permission to read it is missing. */
  feature: twitchFeatureSchema.nullable(),
  /** "ShowSteward can read this list but not change it yet": the permission to change it is missing. */
  changeNeeds: twitchFeatureSchema.nullable(),
});
export type BlockedWordsList = z.output<typeof blockedWordsListSchema>;

// ---- What ShowSteward keeps (settings areas "chat-filters" and "family-friendly"; packages/core/src/chat-filters/area.ts). ----

/** The streamer's settings as kept: `sites` is null until it is changed, as the usual ones follow who is signed in. */
export const storedChatFiltersSchema = chatFilterSettingsSchema.extend({
  links: chatFilterSettingsSchema.shape.links.extend({ sites: chatFilterSettingsSchema.shape.links.shape.sites.nullable() }),
});
export type StoredChatFilters = z.output<typeof storedChatFiltersSchema>;

/** The settings family friendly changes, as they were. One the streamer has changed since is no longer here. */
const beforeSchema = z
  .object({
    swearing: z.boolean(),
    links: z.boolean(),
    capitals: z.boolean(),
    emotes: z.boolean(),
    cover: z.boolean(),
    level: chatFilterSettingsSchema.shape.swearing.shape.level,
  })
  .partial();
export type FamilyBefore = z.output<typeof beforeSchema>;

/** Twitch's eight kinds (Get AutoMod Settings), each 0 to 4. */
export const AUTOMOD_KINDS = [
  "aggression",
  "bullying",
  "disability",
  "misogyny",
  "race_ethnicity_or_religion",
  "sex_based_terms",
  "sexuality_sex_or_gender",
  "swearing",
] as const;
const level = z.number().int().min(0).max(4);
const automodSettingsSchema = z.object({ overall: level.nullable(), kinds: z.record(z.enum(AUTOMOD_KINDS), level) });
/** The channel's AutoMod settings: one level for everything, or (`overall` null) a level for each kind. */
export type AutomodSettings = z.output<typeof automodSettingsSchema>;

/** What family friendly did on Twitch, for one channel. Null: nothing to put back. */
const onTwitchSchema = z.object({
  /** `set` null: it was level 3 or higher already. `done`: Twitch has it. */
  automod: z.object({ before: automodSettingsSchema, set: automodSettingsSchema.nullable(), done: z.boolean() }).nullable(),
  /**
   * The words it added (not the ones that were there already). `done`: Twitch has them all. `ids`:
   * Twitch's id of each, so that one the streamer took off and put back is theirs.
   */
  words: z
    .object({ added: z.array(z.string().max(100)).max(200), ids: z.record(z.string().max(100), z.string().max(100)).optional(), done: z.boolean() })
    .nullable(),
});
export type FamilyOnTwitch = z.output<typeof onTwitchSchema>;

export const familyFriendlySchema = z.object({
  on: z.boolean(),
  before: beforeSchema.nullable(),
  /** By the channel's Twitch id. */
  twitch: z.record(z.string().max(64), onTwitchSchema),
});
export type FamilyFriendly = z.output<typeof familyFriendlySchema>;
