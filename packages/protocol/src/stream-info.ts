/**
 * Stream info, built-in chat commands and Twitch's creator goals as windows see them (decision
 * record 38): the shapes behind `streamInfo.*` (D-23), `builtinCommands.*` (S-12 "Built in", S-29)
 * and `twitchGoals.get` (S-O16).
 *
 * Twitch's limits, from the Helix reference (https://dev.twitch.tv/docs/api/reference/):
 * - Modify Channel Information (channels#modify-channel-information): a title of up to 140
 *   characters; up to 10 tags of up to 25 characters, letters and digits only; the content
 *   classification labels DebatedSocialIssuesAndPolitics, DrugsIntoxication, SexualThemes,
 *   ViolentGraphic, Gambling and ProfanityVulgarity (MatureGame cannot be set: Twitch adds it from
 *   the category); is_branded_content. 409: branded content cannot be changed right now; 429: too
 *   many changes in a short time.
 * - Create Stream Marker (streams#create-stream-marker): a description of up to 140 characters.
 * - Create Clip (clips#create-clip): asynchronous; Get Clips by id confirms it.
 *
 * As elsewhere, params are checked for shape and size; the Core answers a bad value in plain words.
 */
import { z } from "zod";
import { ownRoleIdSchema, REGULARS_LIMITS } from "./regulars.js";
import { TWITCH_GOAL_CHOICES, twitchGoalTypeSchema } from "./twitch-more-events.js";

export const STREAM_INFO_LIMITS = {
  maxTitle: 140,
  maxTags: 10,
  maxTagLength: 25,
  maxMarkerNote: 140,
  /** Most categories a search returns to D-23. */
  maxCategoryResults: 20,
} as const;

/** The six labels a streamer may tick (D-23), in the mock-up's reading order. */
export const CONTENT_LABELS = [
  { id: "DebatedSocialIssuesAndPolitics", label: "Politics and sensitive social issues" },
  { id: "DrugsIntoxication", label: "Drugs, intoxication or excessive tobacco use" },
  { id: "Gambling", label: "Gambling" },
  { id: "ProfanityVulgarity", label: "Significant profanity or vulgarity" },
  { id: "SexualThemes", label: "Sexual themes" },
  { id: "ViolentGraphic", label: "Violent and graphic depictions" },
] as const;
export const CONTENT_LABEL_IDS = CONTENT_LABELS.map((l) => l.id) as [(typeof CONTENT_LABELS)[number]["id"], ...(typeof CONTENT_LABELS)[number]["id"][]];
export const contentLabelIdSchema = z.enum(CONTENT_LABEL_IDS);
export type ContentLabelId = z.output<typeof contentLabelIdSchema>;
/** The label Twitch sets from the category, shown locked. */
export const MATURE_GAME_LABEL = "MatureGame";

/** D-23's "Language": Twitch's broadcaster_language (ISO 639-1, or "other"). The common ones, by name. */
export const STREAM_LANGUAGES: readonly { code: string; name: string }[] = [
  { code: "en", name: "English" },
  { code: "es", name: "Spanish" },
  { code: "fr", name: "French" },
  { code: "de", name: "German" },
  { code: "it", name: "Italian" },
  { code: "pt", name: "Portuguese" },
  { code: "nl", name: "Dutch" },
  { code: "sv", name: "Swedish" },
  { code: "da", name: "Danish" },
  { code: "no", name: "Norwegian" },
  { code: "fi", name: "Finnish" },
  { code: "pl", name: "Polish" },
  { code: "cs", name: "Czech" },
  { code: "hu", name: "Hungarian" },
  { code: "ro", name: "Romanian" },
  { code: "el", name: "Greek" },
  { code: "tr", name: "Turkish" },
  { code: "ru", name: "Russian" },
  { code: "uk", name: "Ukrainian" },
  { code: "ar", name: "Arabic" },
  { code: "hi", name: "Hindi" },
  { code: "th", name: "Thai" },
  { code: "vi", name: "Vietnamese" },
  { code: "id", name: "Indonesian" },
  { code: "ms", name: "Malay" },
  { code: "tl", name: "Tagalog" },
  { code: "ja", name: "Japanese" },
  { code: "ko", name: "Korean" },
  { code: "zh", name: "Chinese" },
  { code: "asl", name: "American Sign Language" },
  { code: "other", name: "Other" },
];

const L = STREAM_INFO_LIMITS;

export const streamCategorySchema = z.object({ id: z.string().max(64), name: z.string().max(200) });
export type StreamCategory = z.output<typeof streamCategorySchema>;

/** `streamInfo.get`: what Twitch has now (D-23 opens with it). */
export const streamInfoSchema = z.object({
  title: z.string().max(L.maxTitle),
  /** Null when no category is set. */
  category: streamCategorySchema.nullable(),
  /** Twitch's broadcaster_language. */
  language: z.string().max(16),
  tags: z.array(z.string().max(L.maxTagLength)).max(L.maxTags),
  /** The six labels a streamer may tick, each on or off. */
  labels: z.record(contentLabelIdSchema, z.boolean()),
  /** True when Twitch has set the Mature-rated game label from the category (shown ticked and locked). */
  matureGame: z.boolean(),
  brandedContent: z.boolean(),
  /** False when the channel account lacks the "stream-info" permission: the dialog shows what Twitch has, and asks for it before saving. */
  canSave: z.boolean(),
});
export type StreamInfo = z.output<typeof streamInfoSchema>;

/** `streamInfo.save`: only the fields given are sent. Shape and size only. */
export const streamInfoSaveParamsSchema = z.object({
  title: z
    .string()
    .max(L.maxTitle * 4)
    .optional(),
  /** A category id from `streamInfo.searchCategories`; "" clears it. */
  categoryId: z.string().max(64).optional(),
  language: z.string().max(16).optional(),
  tags: z
    .array(z.string().max(L.maxTagLength * 4))
    .max(L.maxTags * 4)
    .optional(),
  labels: z.record(z.string().max(64), z.boolean()).optional(),
  brandedContent: z.boolean().optional(),
});
export type StreamInfoSaveParams = z.output<typeof streamInfoSaveParamsSchema>;

export const categorySearchParamsSchema = z.object({ query: z.string().max(200) });
export const categorySearchResultSchema = z.object({ categories: z.array(streamCategorySchema).max(L.maxCategoryResults) });

// ---- Built-in commands (S-12 "Built in", S-29) ----

/**
 * The last three (decision record 63, S-29 "About themselves") tell a viewer their own watch time, first-seen day and
 * message count from Viewers (S-46). They start switched off, and `waitSeconds` is for each person.
 */
export const BUILTIN_COMMAND_IDS = ["title", "game", "clip", "marker", "song", "permit", "schedule", "watchtime", "firstseen", "messages"] as const;
/** S-29's "About themselves" tabs. */
export const BUILTIN_LOOKUP_IDS = ["watchtime", "firstseen", "messages"] as const;
export type BuiltinLookupId = (typeof BUILTIN_LOOKUP_IDS)[number];
export const builtinCommandIdSchema = z.enum(BUILTIN_COMMAND_IDS);
export type BuiltinCommandId = z.output<typeof builtinCommandIdSchema>;

/** S-29 "Who can change it" for !title, !game and !marker, and who can use !permit: the streamer always can. */
export const BUILTIN_CHANGE_LEVELS = ["vips", "moderators", "broadcaster"] as const;
export type BuiltinChangeLevel = (typeof BUILTIN_CHANGE_LEVELS)[number];
/** S-29 "Who can ask for it", and !clip, !song and !schedule's "Who can use it": each choice includes the ones to its right. */
export const BUILTIN_USE_LEVELS = ["everyone", "followers", "subscribers", "vips", "moderators"] as const;
export type BuiltinUseLevel = (typeof BUILTIN_USE_LEVELS)[number];

export const BUILTIN_LIMITS = {
  maxAliases: 10,
  maxReplyLength: 500,
  /** Longest wait between changes or clips. */
  maxWaitSeconds: 24 * 60 * 60,
} as const;

/** One built-in command as S-12 lists it and S-29 edits it. */
export const builtinCommandSchema = z.object({
  id: builtinCommandIdSchema,
  /** "title": the name it always has, without "!". */
  name: z.string().max(50),
  enabled: z.boolean(),
  /** S-29 "Also works as", lower case without "!". */
  aliases: z.array(z.string().max(50)).max(BUILTIN_LIMITS.maxAliases),
  /**
   * !title, !game, !marker, !permit: who can change it (add a marker, let a link through). !clip, !song, !schedule: who can use it. Stored as
   * one level; for those three it is one of BUILTIN_USE_LEVELS, for the others one of BUILTIN_CHANGE_LEVELS.
   */
  who: z.enum([...new Set([...BUILTIN_USE_LEVELS, ...BUILTIN_CHANGE_LEVELS])] as [string, ...string[]]),
  /**
   * S-29 "Or anyone with" (decision record 63, as in S-13): the streamer's own roles, by id, that may also do what `who`
   * allows (change the title, use !clip). They widen `who`, never narrow it, and are kept, unused, while it is
   * "everyone". A save keeps only roles that exist on this computer, one that doesn't (a backup from before it was
   * deleted) lets nobody in, and deleting a role takes it out (S-46).
   */
  roles: z.array(ownRoleIdSchema).max(REGULARS_LIMITS.roles),
  /** !title and !game: who can ask for the title or category. */
  askBy: z.enum(BUILTIN_USE_LEVELS),
  /** The reply after a change (!title, !game), a clip (!clip) or a marker (!marker), !song's (S-M12), !permit's and !schedule's (S-40); "" for none (!marker and !permit only). */
  reply: z.string().max(BUILTIN_LIMITS.maxReplyLength),
  /** !title: the reply when someone asks. !watchtime: "When there's nothing yet". */
  askReply: z.string().max(BUILTIN_LIMITS.maxReplyLength),
  /**
   * Seconds between changes (!title, !game) , clips (!clip, for everyone) or answers (!song and !schedule, for everyone).
   * 0 for none. For !watchtime, !firstseen and !messages, for each person.
   */
  waitSeconds: z.number().int().min(0).max(BUILTIN_LIMITS.maxWaitSeconds),
  /** !clip: "Also add a stream marker". */
  alsoMarker: z.boolean(),
  /** S-12 "Uses", since ShowSteward was installed. */
  uses: z.number().int().nonnegative(),
  /** S-29 "last by PixelWarden at 20:12". */
  lastUsed: z.object({ by: z.string().max(64), at: z.number().int().nonnegative() }).nullable(),
  /**
   * Words this command answers to that one of the streamer's own commands (or rules) also uses
   * ("Two commands can't share a name"). While there is one, the built-in stands aside for that
   * word and S-12 asks which to keep.
   */
  clashes: z.array(z.object({ word: z.string().max(50), ruleId: z.string().max(64), ruleName: z.string().max(100) })).max(20),
});
export type BuiltinCommand = z.output<typeof builtinCommandSchema>;

export const builtinCommandsListSchema = z.object({
  commands: z.array(builtinCommandSchema).max(BUILTIN_COMMAND_IDS.length),
  /** The variables each reply may use (S-29 "Click to insert"), names without braces. */
  variables: z.record(builtinCommandIdSchema, z.array(z.string().max(32)).max(10)),
});
export type BuiltinCommandsList = z.output<typeof builtinCommandsListSchema>;

/** `builtinCommands.save`: the fields given change. Shape and size only. */
export const builtinCommandSaveParamsSchema = z.object({
  id: builtinCommandIdSchema,
  enabled: z.boolean().optional(),
  aliases: z
    .array(z.string().max(200))
    .max(BUILTIN_LIMITS.maxAliases * 4)
    .optional(),
  who: z.string().max(32).optional(),
  /** S-29 "Or anyone with": every role picked, by id; missing keeps what it has. One that doesn't exist here is left out. */
  roles: z
    .array(z.string().max(64))
    .max(REGULARS_LIMITS.roles * 2)
    .optional(),
  askBy: z.string().max(32).optional(),
  reply: z
    .string()
    .max(BUILTIN_LIMITS.maxReplyLength * 4)
    .optional(),
  askReply: z
    .string()
    .max(BUILTIN_LIMITS.maxReplyLength * 4)
    .optional(),
  waitSeconds: z.number().optional(),
  alsoMarker: z.boolean().optional(),
});
export type BuiltinCommandSaveParams = z.output<typeof builtinCommandSaveParamsSchema>;

/** S-12's question when a built-in and one of the streamer's commands share a word: keep the built-in (the other is switched off) or theirs (the built-in is). */
export const builtinClashParamsSchema = z.object({ id: builtinCommandIdSchema, word: z.string().max(50), keep: z.enum(["builtin", "mine"]) });

// ---- Twitch's creator goals (S-O16) ----

export const twitchGoalSchema = z.object({
  id: z.string().max(64),
  type: twitchGoalTypeSchema,
  description: z.string().max(200),
  current: z.number().int().nonnegative(),
  target: z.number().int().nonnegative(),
  /** Milliseconds since the Unix epoch. */
  startedAt: z.number().int().nonnegative().nullable(),
});
export type TwitchGoal = z.output<typeof twitchGoalSchema>;

/** `twitchGoals.get`: the goals running on Twitch now, for S-O16's card. */
export const twitchGoalsStateSchema = z.object({
  /** False when ShowSteward may not read goals yet (S-O16 "Needs permission"). */
  permitted: z.boolean(),
  /** False until Twitch has answered once (or when no channel is signed in). */
  known: z.boolean(),
  goals: z.array(twitchGoalSchema).max(20),
});
export type TwitchGoalsState = z.output<typeof twitchGoalsStateSchema>;

/** A goal bar's "Which goal" (S-O16): the newest one running, or one kind. */
export const GOAL_BAR_PICKS = ["newest", ...TWITCH_GOAL_CHOICES] as const;
export type GoalBarPick = (typeof GOAL_BAR_PICKS)[number];
