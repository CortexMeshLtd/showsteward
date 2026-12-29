/** The app's contract, one subject: decision 92, what a theme's alerts play and the folders animations are in. Joined in app-contract.ts. */
import { z } from "zod";
import { animationEntrySchema } from "../animation-library.js";
import { defineMethod, defineTopic } from "../contract.js";
import {
  animationFolderSchema,
  animationMoveParamsSchema,
  themeAlertPickParamsSchema,
  themeAlertsParamsSchema,
  themeAlertsSchema,
} from "../theme-animations.js";

export const themeAnimationsMethods = {
  /** S-O84: every alert and variation in a theme, built-in or the streamer's own, with what it plays there. */
  "themeAlerts.list": defineMethod({ params: themeAlertsParamsSchema, result: themeAlertsSchema }),
  /** Plays this animation for that alert in that theme only; null goes back to the theme's own. */
  "themeAlerts.pick": defineMethod({ params: themeAlertPickParamsSchema, result: themeAlertsSchema }),
  /** Moves one of the streamer's own animations to another folder. What plays it goes on playing it. */
  "animations.move": defineMethod({ params: animationMoveParamsSchema, result: animationEntrySchema }),
};

export const themeAnimationsTopics = {
  /** What a theme's alerts play has changed: a pick, an alert, an animation, or the theme in use. Nothing arrives on subscribe. */
  "themeAlerts.changed": defineTopic({ payload: z.object({ theme: animationFolderSchema }) }),
};
