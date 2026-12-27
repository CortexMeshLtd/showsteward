/**
 * Decision 72: a look an AI assistant suggests for a widget (S-O36, S-O37). A suggestion is kept apart from the looks and
 * from the streamer's own drafts, stored locally, until the streamer answers it: nothing an assistant sends is ever a
 * version, a draft or on stream by itself. What an assistant may ask for is in assistant-look-tools.ts.
 *
 * It is for one place in one theme (look-places.ts), which may have no HTML of its own yet.
 *
 * An answer names exactly what was seen: the suggestion, the `hash` of its HTML and CSS, and the `revision` of what the place
 * had. A newer suggestion, or a place changed since, is refused with how things are now.
 */
import { z } from "zod";
import { assistantIdSchema, ASSISTANT_LIMITS } from "./assistant-ids.js";
import { lookHomeSchema } from "./look-places.js";
import { lookHashSchema, lookIdSchema } from "./overlay-player.js";
import { LOOK_TYPES } from "./widget-look-rules.js";
import { lookCheckSchema, lookContentSchema, lookDetailSchema, lookNameSchema, lookTypeSchema, lookUseSchema } from "./widget-looks.js";

export const LOOK_SUGGESTION_LIMITS = {
  /** From every assistant together: one for each kind of widget and for alerts, so a whole theme can wait (decision 79). */
  waiting: LOOK_TYPES.length,
  /** Sent by one assistant in this long: a whole theme, and again with its corrections. */
  sent: LOOK_TYPES.length * 2,
  sentMs: 10 * 60_000,
  /** "In the assistant's own words". */
  note: 400,
  /** Answers kept, so an assistant can be told what became of what it sent. */
  answered: 30,
} as const;

const epochMs = z.number().int().nonnegative();

/** An assistant's own words, always shown as plain text: line ends may stay, and other hidden characters may not. */
export const lookNoteSchema = z
  .string()
  .trim()
  .max(LOOK_SUGGESTION_LIMITS.note, `A note can be up to ${LOOK_SUGGESTION_LIMITS.note} characters.`)
  .refine((note) => !/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/u.test(note.replace(/\r?\n/g, "")), "A note can't hold hidden characters.");

const suggestionId = z.string().regex(/^sug-[a-f0-9]{12}$/, "not a suggestion's id");
/** Its name as it was when it sent this: it is still said so after a rename. */
const sender = z.object({ id: assistantIdSchema, name: z.string().max(ASSISTANT_LIMITS.maxNameLength) });

export const savedLookSuggestionSchema = lookContentSchema.extend({
  /** A look's id by its pattern, so the closed frame draws a suggestion from its own address like any look. */
  id: suggestionId,
  assistant: sender,
  /** Whose HTML it would change. */
  home: lookHomeSchema,
  /** What that was called when it was sent, for the answers. */
  name: lookNameSchema,
  type: lookTypeSchema,
  hash: lookHashSchema,
  /** The version it was made from; null where the place had none of its own. */
  basedOn: z.object({ version: z.number().int().min(1), hash: lookHashSchema }).nullable(),
  note: z.string().max(LOOK_SUGGESTION_LIMITS.note).nullable(),
  at: epochMs,
});
export type SavedLookSuggestion = z.output<typeof savedLookSuggestionSchema>;

/** What the streamer did with one: used it, kept it as a draft, or turned it down. */
export const LOOK_ANSWERS = ["used", "kept", "turned-down"] as const;
export type LookAnswer = (typeof LOOK_ANSWERS)[number];

export const answeredLookSuggestionSchema = savedLookSuggestionSchema
  .pick({ id: true, home: true, name: true, type: true, at: true })
  .extend({ assistant: assistantIdSchema, answer: z.enum(LOOK_ANSWERS), answeredAt: epochMs });
export type AnsweredLookSuggestion = z.output<typeof answeredLookSuggestionSchema>;

/** The `look-suggestions` settings area. */
export const lookSuggestionsSettingsSchema = z.object({
  /** Newest first. A few more than may wait: one for a theme of another profile waits out of sight. */
  waiting: z
    .array(savedLookSuggestionSchema)
    .max(LOOK_SUGGESTION_LIMITS.waiting * 5)
    .default([]),
  /** Newest first. */
  answered: z.array(answeredLookSuggestionSchema).max(LOOK_SUGGESTION_LIMITS.answered).default([]),
});
export type LookSuggestionsSettings = z.output<typeof lookSuggestionsSettingsSchema>;

// ---------------------------------------------------------------- what windows see

export const lookSuggestionSummarySchema = savedLookSuggestionSchema.pick({ id: true, assistant: true, home: true, type: true, hash: true, at: true }).extend({
  /** The place's look now; null when it has none of its own. */
  look: lookIdSchema.nullable(),
  /** The place and its theme, as they are called now. */
  name: lookNameSchema,
  themeName: z.string().max(80),
  /** The widgets that would change with it now: none when the theme isn't in use. */
  usedBy: z.array(lookUseSchema).max(1000),
});
export type LookSuggestionSummary = z.output<typeof lookSuggestionSummarySchema>;

/** `lookSuggestions.state`: what waits for the streamer, newest first, without the HTML and CSS. */
export const lookSuggestionsStateSchema = z.object({
  waiting: z.array(lookSuggestionSummarySchema).max(LOOK_SUGGESTION_LIMITS.waiting * 5),
});
export type LookSuggestionsState = z.output<typeof lookSuggestionsStateSchema>;

/** One, with what it would change as that is now. */
export const lookSuggestionDetailSchema = lookSuggestionSummarySchema.extend({
  content: lookContentSchema,
  note: z.string().max(LOOK_SUGGESTION_LIMITS.note).nullable(),
  /** By today's rules and the media library as it is now. */
  check: lookCheckSchema,
  /** The place's look as it is now; null when it has none of its own. */
  current: lookDetailSchema.nullable(),
  /** What the place has now, whatever it is, to see beside it: its own HTML, or what it follows. */
  now: lookContentSchema,
  /** What the place has isn't what this was made from. */
  changedSince: z.boolean(),
});
export type LookSuggestionDetail = z.output<typeof lookSuggestionDetailSchema>;

export const lookSuggestionTargetSchema = z.object({ id: suggestionId });
/** Null once it has been answered, or its theme or its assistant has gone. */
export const lookSuggestionGetResultSchema = z.object({ suggestion: lookSuggestionDetailSchema.nullable() });
/** `hash`: what was drawn. `revision`: that of the look it was compared with; null when the place had none. */
export const lookSuggestionAnswerParamsSchema = lookSuggestionTargetSchema.extend({ hash: lookHashSchema, revision: z.number().int().min(1).nullable() });
/** Another sent in its place since is not turned down unseen. */
export const lookSuggestionTurnDownParamsSchema = lookSuggestionTargetSchema.extend({ hash: lookHashSchema });
/** `replaceDraft`: the streamer was told they have a draft of their own, and said to put this in its place. */
export const lookSuggestionKeepParamsSchema = lookSuggestionAnswerParamsSchema.extend({ replaceDraft: z.boolean().optional() });

/**
 * Why an answer was not taken. `newer`: the assistant has sent another in its place. `stale`: the look has changed since it
 * was opened. `draft`: the streamer has a draft of their own, which is left alone until they say otherwise.
 */
export const lookSuggestionResultSchema = z.discriminatedUnion("ok", [
  z.object({ ok: z.literal(true), look: lookDetailSchema }),
  z.object({
    ok: z.literal(false),
    why: z.enum(["gone", "newer", "stale", "problems", "held", "full", "draft"]),
    reason: z.string().max(400),
    /** As it is now; null when it is gone. */
    suggestion: lookSuggestionDetailSchema.nullable(),
  }),
]);
export type LookSuggestionResult = z.output<typeof lookSuggestionResultSchema>;
/** Not ok: it is gone (null), or this newer one has come in its place. */
export const lookSuggestionTurnDownResultSchema = z.object({ ok: z.boolean(), suggestion: lookSuggestionDetailSchema.nullable() });
export type LookSuggestionTurnDownResult = z.output<typeof lookSuggestionTurnDownResultSchema>;
