/**
 * Channel point rewards (mock-ups S-14 Channel rewards, S-15 Reward editor, X-12 Not an Affiliate
 * yet; roadmap 2.7). The Core's rewards module (packages/core/src/rewards) talks to Twitch's Channel
 * Points API, https://dev.twitch.tv/docs/api/reference/channel-points:
 *
 * - Get Custom Reward lists every custom reward on the channel; with only_manageable_rewards, only
 *   those this app made. It answers 403 when "the broadcaster is not a partner or affiliate".
 * - Create, Update and Delete Custom Reward need channel:manage:redemptions, and "the app used to
 *   create the reward is the only app that may update [or delete] the reward". So a reward made on
 *   Twitch or by another app can be seen here but not changed; "Recreate" makes a ShowSteward copy.
 * - Get Custom Reward Redemption and Update Redemption Status (complete or refund) also work only
 *   for rewards this app made, and only on a redemption that is still UNFULFILLED.
 *
 * The limits below are Twitch's, from those pages, except where marked as ShowSteward's own.
 */
import { z } from "zod";
import { animationIdSchema } from "./animation.js";
import { ruleIdSchema } from "./rules.js";

export const REWARD_LIMITS = {
  /** "The maximum number of custom rewards per channel is 50, which includes both enabled and disabled rewards." */
  maxRewards: 50,
  /** "The title may contain a maximum of 45 characters and it must be unique (case-insensitive)." */
  maxTitle: 45,
  /** ShowSteward's own: Twitch's reference gives no maximum for the prompt; S-15 shows 200, as Twitch's own reward form does. */
  maxPrompt: 200,
  /** "The minimum is 1 point and the maximum is 1,000,000,000 points." */
  minCost: 1,
  maxCost: 1_000_000_000,
  /** "The minimum value is 60 for it to be shown in the Twitch UX", so S-15 counts in whole minutes. */
  minCooldownSeconds: 60,
  /** ShowSteward's own: the reference gives no maximum; a week is plenty for a cooldown. */
  maxCooldownSeconds: 7 * 24 * 60 * 60,
  /** max_per_stream and max_per_user_per_stream: "The minimum value is 1." No maximum is given; ShowSteward keeps it to a sane number. */
  maxPerStream: 1_000_000,
  /** Update Redemption Status: "You may specify a maximum of 50 IDs." */
  maxRedemptionIds: 50,
  /** ShowSteward's own: S-15's "Also send a chat message" (a Twitch chat message is at most 500 characters). */
  maxChat: 500,
} as const;

/** "#3BB3E0": Twitch wants "Hex format (for example, #9147FF)". */
export const rewardColourSchema = z
  .string("must be text")
  .regex(/^#[0-9A-Fa-f]{6}$/, "must be a colour such as #9147FF")
  .transform((c) => c.toUpperCase());

const limit = (max: number, what: string) =>
  z
    .number(`${what} must be a whole number`)
    .int(`${what} must be a whole number`)
    .min(1, `${what} must be at least 1`)
    .max(max, `${what} must be at most ${max.toLocaleString("en-GB")}`)
    .nullable()
    .default(null);

/** What viewers see and the limits: the fields of Create and Update Custom Reward, in plain names. */
export const rewardFieldsSchema = z.object({
  title: z
    .string("The name must be text")
    .trim()
    .min(1, "The name must not be empty")
    .max(REWARD_LIMITS.maxTitle, `The name must be at most ${REWARD_LIMITS.maxTitle} characters`),
  cost: z
    .number("The cost must be a whole number")
    .int("The cost must be a whole number")
    .min(REWARD_LIMITS.minCost, "The cost must be at least 1 point")
    .max(REWARD_LIMITS.maxCost, "The cost must be at most 1,000,000,000 points"),
  /** The description under the name on Twitch ("prompt"). */
  prompt: z
    .string("The description must be text")
    .trim()
    .max(REWARD_LIMITS.maxPrompt, `The description must be at most ${REWARD_LIMITS.maxPrompt} characters`)
    .default(""),
  colour: rewardColourSchema,
  /** "Ask the viewer to type something" (is_user_input_required). */
  userInput: z.boolean().default(false),
  /** "Shown to viewers" (is_enabled): viewers see only enabled rewards. */
  enabled: z.boolean().default(true),
  /** is_paused: viewers can see it but cannot redeem it. */
  paused: z.boolean().default(false),
  /** Seconds before anyone can redeem it again; null for no cooldown. */
  cooldownSeconds: z
    .number("The cooldown must be a whole number of minutes")
    .int("The cooldown must be a whole number of minutes")
    .min(REWARD_LIMITS.minCooldownSeconds, "The cooldown must be at least 1 minute")
    .max(REWARD_LIMITS.maxCooldownSeconds, "The cooldown must be at most 7 days")
    .nullable()
    .default(null),
  /** "Most times a stream", everyone added together; null for no limit. */
  maxPerStream: limit(REWARD_LIMITS.maxPerStream, "Most times a stream"),
  /** "Most times a stream, for each viewer"; null for no limit. */
  maxPerUserPerStream: limit(REWARD_LIMITS.maxPerStream, "Most times a stream for each viewer"),
  /**
   * should_redemptions_skip_request_queue: Twitch marks each redemption as done at once (S-15 "Mark
   * as done automatically"). False: each one waits in the queue until it is accepted or refunded
   * (S-15 "I'll approve each one").
   */
  skipQueue: z.boolean().default(true),
});
export type RewardFields = z.output<typeof rewardFieldsSchema>;
export type RewardFieldsInput = z.input<typeof rewardFieldsSchema>;

/**
 * S-15 "What happens": the reward's rule in its simple form. `animation` plays (null: nothing of
 * its own, so the Channel reward alert plays instead) and `chat` is sent (null: none). With
 * skipQueue off it plays once the redemption is accepted, on the dashboard or in Twitch's own
 * reward queue, and nothing plays when it is refunded.
 */
export const rewardHappensInputSchema = z.object({
  animation: animationIdSchema.nullable(),
  chat: z
    .string("The chat message must be text")
    .trim()
    .max(REWARD_LIMITS.maxChat, `The chat message must be at most ${REWARD_LIMITS.maxChat} characters`)
    .nullable(),
});
export type RewardHappensInput = z.output<typeof rewardHappensInputSchema>;

/** A reward as S-14 and S-15 show it. */
export const rewardSchema = z.object({
  id: z.string().max(64),
  title: z.string().max(REWARD_LIMITS.maxTitle),
  cost: z.number().int().min(0),
  prompt: z.string().max(1000),
  /** "#3BB3E0"; Twitch's colour for the reward. */
  colour: z.string().max(16),
  userInput: z.boolean(),
  enabled: z.boolean(),
  paused: z.boolean(),
  /** False when a limit has been reached for this stream (is_in_stock). */
  inStock: z.boolean(),
  cooldownSeconds: z.number().int().min(0).nullable(),
  maxPerStream: z.number().int().min(0).nullable(),
  maxPerUserPerStream: z.number().int().min(0).nullable(),
  skipQueue: z.boolean(),
  /** ShowSteward made it, so it can change, pause, delete, complete and refund it. */
  madeHere: z.boolean(),
  /** The icon the streamer uploaded on Twitch, if any (Twitch's own https address). */
  image: z.string().max(500).nullable(),
  /** ShowSteward's rule for it (a rule of kind "reward"), if it has one. */
  rule: ruleIdSchema.nullable(),
  happens: z.object({
    /** S-15 can show and change it: one animation and one chat message at most, and nothing else. */
    editable: z.boolean(),
    animation: z.object({ id: z.string().max(64), name: z.string().max(200) }).nullable(),
    chat: z.string().max(REWARD_LIMITS.maxChat).nullable(),
    /** S-14's "What happens", in plain words. */
    summary: z.string().max(300),
    /** Decision record 66: the sound it plays, made with the sound (S-57); its name and cost are changed there. */
    sound: z
      .object({ id: z.string().max(32), name: z.string().max(25) })
      .nullable()
      .optional(),
  }),
  /** How often its rule ran, and who redeemed it last (S-15 "Redeemed 86 times. Last by Rookwood at 20:21."). */
  stats: z
    .object({ runs: z.number().int().nonnegative(), lastRunAt: z.number().int().nonnegative().nullable(), lastBy: z.string().max(64).nullable() })
    .nullable(),
});
export type Reward = z.output<typeof rewardSchema>;

/**
 * `rewards.list` (S-14, X-12). `status`:
 * - "ready": `rewards` is every custom reward on the channel, made here first, each part in the streamer's own order.
 * - "not-affiliate": Twitch has not given this channel channel points (X-12).
 * - "not-signed-in", "unavailable": Twitch cannot be asked; `message` says why.
 */
export const rewardsPageSchema = z.object({
  status: z.enum(["ready", "not-affiliate", "not-signed-in", "unavailable"]),
  message: z.string().max(300).nullable(),
  rewards: z.array(rewardSchema).max(100),
  /** When Twitch was asked, milliseconds since the Unix epoch. */
  checkedAt: z.number().int().nonnegative(),
});
export type RewardsPage = z.output<typeof rewardsPageSchema>;

export const rewardTargetSchema = z.object({ id: z.string().min(1).max(64) });

/**
 * `rewards.save` (S-15 "Save to Twitch"). No id makes a new reward on Twitch; an id changes one
 * ShowSteward made. `happens` (when given) sets what the reward does in ShowSteward; left out, its
 * rule stays as it is (one changed in the rule editor).
 */
export const rewardSaveParamsSchema = z.object({
  id: z.string().min(1).max(64).optional(),
  reward: rewardFieldsSchema,
  happens: rewardHappensInputSchema.optional(),
});

/** S-14's On switch: shown to viewers or not (is_enabled). */
export const rewardSetEnabledParamsSchema = z.object({ id: z.string().min(1).max(64), enabled: z.boolean() });

/**
 * `rewards.recreate` (S-14 "Recreate in ShowSteward"): a ShowSteward copy of a reward made on
 * Twitch or by another app, with the same cost and settings, under `title`. Twitch keeps titles
 * unique, so it needs a new name until the old reward is deleted on Twitch. What the old reward
 * played in ShowSteward plays for the copy too.
 */
export const rewardRecreateParamsSchema = z.object({ id: z.string().min(1).max(64), title: rewardFieldsSchema.shape.title });

/**
 * `rewards.move` (S-14's grips, decision 109): this reward goes in front of `before`, or last with null, in the order ShowSteward
 * keeps for its own lists. Twitch has no order an app can change, so viewers see Twitch's.
 */
export const rewardMoveParamsSchema = z.object({ id: z.string().min(1).max(64), before: z.string().min(1).max(64).nullable() });

/** One redemption waiting in the queue (Get Custom Reward Redemption, status UNFULFILLED). */
export const rewardRequestSchema = z.object({
  id: z.string().max(64),
  rewardId: z.string().max(64),
  rewardTitle: z.string().max(REWARD_LIMITS.maxTitle),
  cost: z.number().int().min(0),
  user: z.object({ id: z.string().max(64), login: z.string().max(64), name: z.string().max(64) }),
  /** What the viewer typed; "" when the reward asks for nothing. */
  input: z.string().max(500),
  /** Milliseconds since the Unix epoch. */
  redeemedAt: z.number().int().nonnegative(),
});
export type RewardRequest = z.output<typeof rewardRequestSchema>;

/** `rewards.requests`: the waiting redemptions of rewards ShowSteward made, oldest first. */
export const rewardRequestsSchema = z.object({
  requests: z.array(rewardRequestSchema).max(500),
  /** Why the list could not be read, in plain words; null when it could. */
  unavailable: z.string().max(300).nullable(),
});
export type RewardRequests = z.output<typeof rewardRequestsSchema>;

/** `rewards.resolve`: accept (mark as done) or refund waiting redemptions of one reward. */
export const rewardResolveParamsSchema = z.object({
  rewardId: z.string().min(1).max(64),
  ids: z.array(z.string().min(1).max(64)).min(1).max(REWARD_LIMITS.maxRedemptionIds),
  status: z.enum(["fulfilled", "canceled"]),
});
export const rewardResolveResultSchema = z.object({
  /** How many Twitch changed: those no longer waiting are left out. */
  done: z.number().int().nonnegative(),
  /** The others, by their ids. */
  left: z.array(z.string().max(64)).max(REWARD_LIMITS.maxRedemptionIds),
});
