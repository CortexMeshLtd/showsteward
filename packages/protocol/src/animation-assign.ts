/**
 * Choosing what plays an animation (mock-up S-A11 "Use this animation for…"): the shapes behind the
 * methods that change what an alert, command or reward plays, and the test the screen sends first.
 *
 * Alerts change through `alerts.useAnimation` (the alert's form, so its words follow the animation
 * as "Use one set" does), commands through `commands.save` with an `animation`, and every other rule
 * (a channel point reward, a timed message, a rule of the streamer's own) through
 * `rules.useAnimation`, which changes the "overlay.animation" steps in its actions.
 */
import { z } from "zod";
import { ALERTS_LIMITS, alertIdSchema } from "./alerts.js";
import { animationIdSchema } from "./animation.js";
import { ruleIdSchema } from "./rules.js";

const variationSchema = z.number().int().min(1).max(ALERTS_LIMITS.maxVariations);

/**
 * `alerts.useAnimation`: the alert plays `animation` from now on, as its main animation or, with
 * `variation` (1 is S-11's top line), as that variation's. Null puts back the one ShowSteward gave
 * its type (a variation goes back to the alert's main animation).
 */
export const alertUseAnimationParamsSchema = z.object({ id: alertIdSchema, animation: animationIdSchema.nullable(), variation: variationSchema.optional() });

/**
 * `rules.useAnimation`: a rule that is not an alert or a command (a channel point reward, say)
 * plays `animation`: every animation it plays now becomes this one, or, if it plays none, this one
 * plays first. Null takes every animation out of it.
 */
export const ruleUseAnimationParamsSchema = z
  .object({
    id: ruleIdSchema.optional(),
    /**
     * Instead of `id`: a channel point reward on Twitch (`rules.channelRewards`), perhaps one made
     * on Twitch or by another app. Its reward rule plays the animation; when it has none, one is
     * made, named after the reward, that plays it when the reward is redeemed.
     */
    reward: z.object({ id: z.string().min(1).max(64), title: z.string().trim().min(1).max(45) }).optional(),
    animation: animationIdSchema.nullable(),
  })
  .refine((p) => (p.id === undefined) !== (p.reward === undefined), "give either the rule's id or a reward, not both");
export const ruleUseAnimationResultSchema = z.object({ id: ruleIdSchema, name: z.string().max(200), animations: z.array(animationIdSchema).max(100) });
export type RuleUseAnimationResult = z.output<typeof ruleUseAnimationResultSchema>;

/**
 * `rules.testAnimation` (S-A11 "Test first"): plays `animation` once on the overlay, marked as a
 * test, as rule `id` would play it (its sample event's words; an alert's lines; a variation's), or
 * with its own sample words when no rule is given. Nothing is saved, nothing reaches Twitch.
 */
export const ruleTestAnimationParamsSchema = z.object({ animation: animationIdSchema, id: ruleIdSchema.optional(), variation: variationSchema.optional() });
/** `holds`: it stays on screen until it is hidden (`animations.hide`), as the real thing would; at most an hour. */
export const ruleTestAnimationResultSchema = z.object({ message: z.string().max(300), lengthMs: z.number().int().nonnegative(), holds: z.boolean() });
export type RuleTestAnimationResult = z.output<typeof ruleTestAnimationResultSchema>;

/**
 * `rules.channelRewards` (S-A11's "Channel point rewards"): every custom reward on the signed-in
 * channel, as Twitch's Get Custom Reward lists it, including rewards made on Twitch or by another
 * app. Twitch sends a redemption of any of them to ShowSteward, so any of them can play an
 * animation; but Twitch lets an app change, pause or refund (mark as done) only the rewards it made
 * itself (`madeHere`). `rule`: ShowSteward's reward rule for it, if it has one. When Twitch cannot
 * be asked (not signed in, not an Affiliate or Partner, no permission, Twitch unreachable) the list
 * is empty and `unavailable` says why in plain words.
 */
export const channelRewardSchema = z.object({
  id: z.string().max(64),
  title: z.string().max(45),
  cost: z.number().int().min(0),
  madeHere: z.boolean(),
  /** Paused on Twitch: viewers cannot redeem it now. */
  paused: z.boolean(),
  /** Switched off on Twitch: viewers cannot see it. */
  enabled: z.boolean(),
  rule: ruleIdSchema.nullable(),
});
export type ChannelReward = z.output<typeof channelRewardSchema>;
export const channelRewardsSchema = z.object({ rewards: z.array(channelRewardSchema).max(100), unavailable: z.string().max(300).nullable() });
export type ChannelRewards = z.output<typeof channelRewardsSchema>;
