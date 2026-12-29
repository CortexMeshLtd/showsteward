/**
 * What the HTML editor of an animation of the streamer's own keeps between visits (S-O87), stored locally: what was typed and
 * not saved yet, and the versions a save has put aside. The animation itself is in the library (animation-library.ts).
 */
import { z } from "zod";
import { animationDocumentSchema, animationIdSchema } from "./animation.js";

export const ANIMATION_HISTORY_LIMITS = {
  /** Earlier versions of one animation. */
  versions: 20,
  /** Characters of HTML, and of CSS, a draft may have. The editor says long before this that it is too much. */
  text: 400_000,
} as const;

const epochMs = z.number().int().nonnegative();
const text = z.string().max(ANIMATION_HISTORY_LIMITS.text);

/** Typed and not saved. The HTML and CSS are kept as they were typed, mistakes and all, so they are beside the document. */
export const animationDraftSchema = z.object({
  html: text,
  css: text,
  /** Its settings: the length, when it leaves, its samples. */
  document: animationDocumentSchema,
  /** The version it was made from (`updatedAt`). */
  madeFrom: epochMs,
});
export type AnimationDraft = z.output<typeof animationDraftSchema>;

export const animationHistoryParamsSchema = z.object({ id: animationIdSchema });
export const animationHistorySchema = z.object({
  draft: animationDraftSchema.nullable(),
  /** Newest first. `at`: when it was saved. */
  versions: z.array(z.object({ number: z.number().int().positive(), at: epochMs })).max(ANIMATION_HISTORY_LIMITS.versions),
});
export type AnimationHistory = z.output<typeof animationHistorySchema>;

/** Null: there is nothing unsaved any more. */
export const animationDraftKeepParamsSchema = z.object({ id: animationIdSchema, draft: animationDraftSchema.nullable() });
export const animationVersionParamsSchema = z.object({ id: animationIdSchema, number: z.number().int().positive() });
