/**
 * AutoMod's held messages in the chat panel (mock-up D-29, decision record 38). A message Twitch's
 * AutoMod holds back appears as a chat line marked `held`, dimmed, with Allow and Deny; only the
 * streamer and their mods see it, and it never reaches the overlay.
 *
 * Twitch's side (checked 2026-12-18):
 * - EventSub automod.message.hold and automod.message.update, version 2 (reason "automod" with a
 *   category, or "blocked_term" with the terms found), scope moderator:manage:automod: the
 *   "automod" feature.
 * - Manage Held AutoMod Messages, POST /helix/moderation/automod/message {user_id, msg_id, action
 *   ALLOW|DENY}; a 400 can mean the message is no longer held.
 * - Twitch does not document how long it holds a message, and sends nothing when one expires, so
 *   a held line stays until someone answers. It says the message ran out only when Allow (or Deny)
 *   is refused.
 */
import { z } from "zod";
import { twitchFeatureSchema } from "./twitch.js";

/** Why AutoMod held a message: one of its categories, or a blocked term. */
export const chatHeldReasonSchema = z.discriminatedUnion("kind", [
  /** `category` in plain words: "Bullying", "Swearing". */
  z.object({ kind: z.literal("automod"), category: z.string().max(80) }),
  z.object({
    kind: z.literal("blocked-term"),
    /** The words that matched, taken from the message; null when Twitch's positions did not fit it. */
    term: z.string().max(500).nullable(),
    /** The streamer's own blocked term (another channel's in a shared chat when false). */
    own: z.boolean(),
    /** The channel whose term it is, when it is not the streamer's own. */
    owner: z.string().max(64).nullable(),
  }),
]);
export type ChatHeldReason = z.output<typeof chatHeldReasonSchema>;

/**
 * - `held`: waiting for an answer. It stays until someone answers.
 * - `allowed`: in chat for everyone; the line becomes an ordinary one marked "allowed by …".
 * - `denied`: nobody else saw it; one grey line says so, and "Show it" shows the words again.
 * - `expired`: Allow (or Deny) came too late: Twitch had already let it go.
 */
export const CHAT_HELD_STATES = ["held", "allowed", "denied", "expired"] as const;
export type ChatHeldState = (typeof CHAT_HELD_STATES)[number];

/** On a chat line held by AutoMod (`chatLogEntrySchema.held`). */
export const chatHeldSchema = z.object({
  state: z.enum(CHAT_HELD_STATES),
  reason: chatHeldReasonSchema,
  /** Who answered: the moderator's display name; null while held, or when Twitch let it go. */
  by: z.string().max(64).nullable(),
  /** The streamer answered (here, on Twitch, or from another app signed in as them). */
  byYou: z.boolean(),
  /** An answer on its way to Twitch. */
  answering: z.enum(["allow", "deny"]).nullable(),
  /** What was tried when Twitch said it was too late (state `expired`). */
  tried: z.enum(["allow", "deny"]).nullable(),
  /** Plain words when Allow or Deny did not work and it is still held. */
  failure: z.string().max(500).nullable(),
});
export type ChatHeld = z.output<typeof chatHeldSchema>;

/** `automod.answer`: Allow or Deny one held message, by Twitch's message id. */
export const automodAnswerParamsSchema = z.object({
  messageId: z.string().min(1).max(64),
  action: z.enum(["allow", "deny"]),
});
export type AutomodAnswerParams = z.output<typeof automodAnswerParamsSchema>;

/** Never fails as a call. `feature` is set when Twitch's permission is missing (X-03). */
export const automodAnswerResultSchema = z.discriminatedUnion("ok", [
  z.object({ ok: z.literal(true), done: z.string().max(300) }),
  z.object({ ok: z.literal(false), reason: z.string().max(500), feature: twitchFeatureSchema.nullable() }),
]);
export type AutomodAnswerResult = z.output<typeof automodAnswerResultSchema>;

/** AutoMod's categories as Twitch names them, in plain words (D-29 "Held by AutoMod · Bullying"). */
export const AUTOMOD_CATEGORY_WORDS: Readonly<Record<string, string>> = {
  aggression: "Aggression",
  bullying: "Bullying",
  disability: "Disability",
  misogyny: "Misogyny",
  race_ethnicity_or_religion: "Race, ethnicity or religion",
  sex_based_terms: "Sex-based terms",
  sexuality_sex_or_gender: "Sexuality, sex or gender",
  swearing: "Swearing",
};

/** A category in plain words: Twitch's own name tidied when it is one ShowSteward does not know. */
export function automodCategoryWords(category: string): string {
  const known = AUTOMOD_CATEGORY_WORDS[category.toLowerCase()];
  if (known) return known;
  const words = category.replace(/[_-]+/g, " ").trim();
  return words ? words[0]!.toUpperCase() + words.slice(1).toLowerCase() : "Something AutoMod watches for";
}
