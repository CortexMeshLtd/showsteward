/**
 * S-A12 "Send to OBS as a test": the Studio sends the animation as it has it, saved or not, and the
 * Core plays it once on the overlay page, at once, ahead of anything waiting, marked as a test.
 * Nothing goes to Twitch and nothing is counted. The `animations.test` method's shapes.
 */
import { z } from "zod";
import { ANIMATION_LANES, ANIMATION_LIMITS, animationIdSchema, animationPlayTagSchema, variableNameSchema } from "./animation.js";

export const animationTestParamsSchema = z.object({
  /** The whole document as the Studio has it; the Core checks it (older versions are brought up to date). */
  document: z.unknown(),
  /** Words for its {variables} (S-A12 "Try it with"). Default: the document's own samples. */
  variables: z
    .record(variableNameSchema, z.string().max(ANIMATION_LIMITS.maxVariableLength))
    .refine((v) => Object.keys(v).length <= ANIMATION_LIMITS.maxSamples, `can hold at most ${ANIMATION_LIMITS.maxSamples} values`)
    .optional(),
  /** The overlay stage it plays on. Default "alerts". */
  lane: z.enum(ANIMATION_LANES).optional(),
  /** S-O04 "Name tag": who to name in the corner while it plays ("tin_can_tom used !hype"). Default none. */
  tag: animationPlayTagSchema.optional(),
});
export type AnimationTestParams = z.input<typeof animationTestParamsSchema>;

export const animationTestResultSchema = z.object({
  /** The play's id. */
  id: z.string().max(64),
  /** How long it plays, ms. */
  lengthMs: z.number().int().min(0),
  /**
   * How many overlay pages it was sent to. 0: no "ShowSteward Overlay" page is open (OBS is not
   * running it, or the overlay server is not running), so nothing showed anywhere.
   */
  pages: z.number().int().min(0),
  /**
   * It stays on screen until it is hidden (S-A02 Lower third), like the real thing: hide it with
   * `animations.hide`. It leaves by itself after an hour.
   */
  holds: z.boolean(),
});
export type AnimationTestResult = z.output<typeof animationTestResultSchema>;

/**
 * `animations.hide`: every play of the animation `id` that stays until hidden leaves the overlay,
 * playing its way out, whether a rule played it (as the "overlay.animation.hide" action does) or
 * it is a Studio test. One still waiting for its turn does not play. `hidden` says how many.
 */
export const animationHideParamsSchema = z.object({ id: animationIdSchema });
export const animationHideResultSchema = z.object({ hidden: z.number().int().min(0) });
export type AnimationHideResult = z.output<typeof animationHideResultSchema>;
