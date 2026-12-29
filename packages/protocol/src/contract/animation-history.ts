/** The app's contract, one subject: what an animation's HTML editor keeps between visits (S-O87). Joined in app-contract.ts. */
import { z } from "zod";
import { animationDocumentSchema } from "../animation.js";
import { animationDraftKeepParamsSchema, animationHistoryParamsSchema, animationHistorySchema, animationVersionParamsSchema } from "../animation-history.js";
import { defineMethod } from "../contract.js";

export const animationHistoryMethods = {
  "animationHistory.get": defineMethod({ params: animationHistoryParamsSchema, result: animationHistorySchema }),
  /** As it is typed, a moment after the last letter. */
  "animationHistory.keepDraft": defineMethod({ params: animationDraftKeepParamsSchema, result: z.object({}) }),
  /** One earlier version, whole. */
  "animationHistory.version": defineMethod({ params: animationVersionParamsSchema, result: animationDocumentSchema }),
};
