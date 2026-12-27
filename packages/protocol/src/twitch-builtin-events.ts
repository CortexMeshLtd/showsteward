/**
 * Twitch's own rewards and Power-ups as events (archive/04-feature-inventory: "Twitch built-in rewards as triggers",
 * confirmed by spike 0.4; gap fixes 2026-12-22), kept in their own file and spread into event-catalogue.ts:
 *
 * - `twitch.reward.builtin`: EventSub channel.channel_points_automatic_reward_redemption.add, version 2
 *   (https://dev.twitch.tv/docs/eventsub/reference/channel-points/, read 2026-12-22). A viewer spends channel
 *   points on one of the rewards Twitch itself offers (Highlight my message, sub-only message, the emote
 *   unlocks). Twitch decides which exist, so they are a fixed list, named by Twitch's `reward.type`. Version 2
 *   no longer sends Power-ups; those come with channel.bits.use.
 * - `twitch.power_up`: EventSub channel.bits.use, version 1, `type` "power_up"
 *   (https://dev.twitch.tv/docs/eventsub/reference/channel/, read 2026-12-22): bits spent on one of Twitch's
 *   Power-ups (`power_up.type`: message_effect, celebration, gigantify_an_emote). Custom Power-ups
 *   (`custom_power_up`) stay Later, as archive/04-feature-inventory says.
 *
 * This file imports nothing at run time from event-catalogue.ts, so it can be imported there without a cycle.
 */
import { z } from "zod";
import type { viewerRefSchema } from "./event-catalogue.js";

const shortText = (max: number) => z.string().max(max);

/** Twitch's own channel point rewards, by the `reward.type` Twitch sends (version 2). */
export const TWITCH_BUILTIN_REWARDS = [
  "send_highlighted_message",
  "single_message_bypass_sub_mode",
  "random_sub_emote_unlock",
  "chosen_sub_emote_unlock",
  "chosen_modified_sub_emote_unlock",
] as const;
export type TwitchBuiltinReward = (typeof TWITCH_BUILTIN_REWARDS)[number];
export const twitchBuiltinRewardSchema = z.enum(TWITCH_BUILTIN_REWARDS);

/** Each reward's name as a viewer sees it on Twitch (S-17-builtin "Which", {reward}). */
export const TWITCH_BUILTIN_REWARD_WORDS: Readonly<Record<TwitchBuiltinReward, string>> = {
  send_highlighted_message: "Highlight my message",
  single_message_bypass_sub_mode: "Send a message in sub-only mode",
  random_sub_emote_unlock: "Unlock a random sub emote",
  chosen_sub_emote_unlock: "Choose an emote to unlock",
  chosen_modified_sub_emote_unlock: "Modify a single emote",
};

/** A built-in reward's type as Twitch writes it, or null for one ShowSteward does not know yet. */
export function twitchBuiltinReward(value: unknown): TwitchBuiltinReward | null {
  return typeof value === "string" && (TWITCH_BUILTIN_REWARDS as readonly string[]).includes(value) ? (value as TwitchBuiltinReward) : null;
}

/** Twitch's Power-ups, by the `power_up.type` Twitch sends. */
export const TWITCH_POWER_UPS = ["message_effect", "celebration", "gigantify_an_emote"] as const;
export type TwitchPowerUp = (typeof TWITCH_POWER_UPS)[number];
export const twitchPowerUpSchema = z.enum(TWITCH_POWER_UPS);

/** Each Power-up's name as Twitch shows it (S-17-builtin "Which", the Power-up alert's {power_up}). */
export const TWITCH_POWER_UP_WORDS: Readonly<Record<TwitchPowerUp, string>> = {
  message_effect: "Message effects",
  celebration: "On-screen celebration",
  gigantify_an_emote: "Gigantify an emote",
};

/** A Power-up's type as Twitch writes it, or null for one ShowSteward does not know yet. */
export function twitchPowerUp(value: unknown): TwitchPowerUp | null {
  return typeof value === "string" && (TWITCH_POWER_UPS as readonly string[]).includes(value) ? (value as TwitchPowerUp) : null;
}

/** The event types this file adds. */
export const BUILTIN_TWITCH_EVENTS = {
  builtinReward: "twitch.reward.builtin",
  powerUp: "twitch.power_up",
} as const;

const emoteSchema = z.object({ id: shortText(64), name: shortText(100) });

/** The entries for event-catalogue.ts: payload schema, label and example. */
export function builtinTwitchEventEntries(viewerRef: typeof viewerRefSchema) {
  const sample = { id: "1234", login: "sampleviewer", displayName: "SampleViewer" };
  const builtinReward = z.object({
    user: viewerRef,
    redemptionId: shortText(64),
    /** `title`: the reward's name as Twitch shows it, so {reward} reads as a custom reward's does. `cost`: channel points. */
    reward: z.object({ type: twitchBuiltinRewardSchema, title: shortText(45), cost: z.number().int().min(0).max(1_000_000_000) }),
    /** The message a highlighted or sub-only message carried; "" for the emote unlocks, and when AutoMod held it. */
    input: shortText(500),
    /** The emote unlocked or modified; null for the message rewards. */
    emote: emoteSchema.nullable(),
  });
  const powerUp = z.object({
    /** Null when Twitch's anonymous account sent it. */
    user: viewerRef.nullable(),
    bits: z.number().int().min(1).max(10_000_000),
    kind: twitchPowerUpSchema,
    /** What the viewer wrote with it; "" for none. */
    message: shortText(500),
    /** The emote a Gigantify made big; null otherwise. */
    emote: emoteSchema.nullable(),
  });
  return {
    [BUILTIN_TWITCH_EVENTS.builtinReward]: {
      schema: builtinReward,
      label: "Twitch's own reward",
      example: {
        user: sample,
        redemptionId: "sample-builtin-redemption",
        reward: { type: "send_highlighted_message", title: TWITCH_BUILTIN_REWARD_WORDS.send_highlighted_message, cost: 150 },
        input: "the castle is load-bearing",
        emote: null,
      } satisfies z.input<typeof builtinReward>,
    },
    [BUILTIN_TWITCH_EVENTS.powerUp]: {
      schema: powerUp,
      label: "Power-up",
      example: { user: sample, bits: 100, kind: "gigantify_an_emote", message: "", emote: { id: "25", name: "Kappa" } } satisfies z.input<typeof powerUp>,
    },
  };
}
