/**
 * `rules.channelRewards` (S-A11 "Channel point rewards"): every custom reward on the signed-in
 * channel, including the ones made on Twitch or by another app, so any of them can play an
 * animation.
 *
 * Twitch's Get Custom Reward (GET /helix/channel_points/custom_rewards,
 * https://dev.twitch.tv/docs/api/reference/channel-points) lists every custom reward on the channel
 * unless `only_manageable_rewards` is true, which keeps only those "the app may manage (the app is
 * identified by the ID in the Client-Id header)". It needs channel:read:redemptions or
 * channel:manage:redemptions, and answers 403 when the broadcaster is not an Affiliate or Partner.
 * So the Core asks twice: once for all of them, once for the ones ShowSteward made (`madeHere`).
 *
 * Twitch's EventSub channel.channel_points_custom_reward_redemption.add, which ShowSteward already
 * subscribes to without a reward_id (eventsub/subscriptions.ts), "sends a notification when a user
 * redeems a custom channel points reward on the specified channel", whoever made the reward; so a
 * reward rule for any of them runs. Update Custom Reward, Delete Custom Reward and Update
 * Redemption Status (complete or refund) work only for "the app used to create the reward", so
 * ShowSteward cannot change, pause or refund one it did not make.
 *
 * When Twitch cannot be asked, the list is empty and `unavailable` says why in plain words; the
 * method itself does not fail. Nothing on Twitch changes.
 */
import type { AppMethodHandlers, ChannelReward, ChannelRewards } from "@showsteward/protocol";
import type { RuleStore } from "../engine/index.js";
import { TwitchApiError, type HelixClient } from "../helix/index.js";
import type { Logger } from "../ports/index.js";
import { rewardRuleFor } from "./animation-use.js";

export interface ChannelRewardsDeps {
  helix: Pick<HelixClient, "request">;
  /** The signed-in channel's Twitch user id, or null. */
  broadcasterId: () => string | null;
  rules: Pick<RuleStore, "list">;
  /** The streamer's own order of them (../rewards/reward-order.ts). */
  order: { arrange<T extends ChannelReward>(rewards: readonly T[]): T[] };
  logger: Logger;
}

/** A reward as Get Custom Reward gives it (only the fields used here). */
interface TwitchReward {
  id?: unknown;
  title?: unknown;
  cost?: unknown;
  is_enabled?: unknown;
  is_paused?: unknown;
}

const PATH = "channel_points/custom_rewards";
/** Twitch allows 50 custom rewards a channel. */
const MAX_REWARDS = 50;

/** Plain words for why the rewards made on Twitch cannot be listed. */
export function channelRewardsProblem(err: unknown): string {
  if (err instanceof TwitchApiError) {
    if (err.code === "not-signed-in") return "Connect Twitch to see the rewards on your channel.";
    if (err.code === "missing-permission")
      return "ShowSteward does not have Twitch's permission to read your channel point rewards yet. Connect Twitch again and allow alerts.";
    if (err.status === 403) return "Channel point rewards need Twitch Affiliate or Partner.";
    if (err.code === "rate-limited" || err.code === "twitch-unavailable")
      return "Twitch could not be reached just now, so the rewards on your channel are not listed. Try again in a moment.";
  }
  return "Twitch did not list the rewards on your channel just now. Try again in a moment.";
}

export function createChannelRewardsHandler(deps: ChannelRewardsDeps): Pick<AppMethodHandlers, "rules.channelRewards"> {
  const log = deps.logger.child("channel-rewards");

  async function ask(broadcasterId: string, onlyMine: boolean): Promise<TwitchReward[]> {
    const { body } = await deps.helix.request<{ data?: unknown } | null>("broadcaster", {
      path: PATH,
      query: { broadcaster_id: broadcasterId, ...(onlyMine ? { only_manageable_rewards: "true" } : {}) },
    });
    return Array.isArray(body?.data) ? (body.data as TwitchReward[]) : [];
  }

  async function list(): Promise<ChannelRewards> {
    const broadcasterId = deps.broadcasterId();
    if (!broadcasterId) return { rewards: [], unavailable: "Connect Twitch to see the rewards on your channel." };
    let all: TwitchReward[];
    let mine = new Set<string>();
    try {
      all = await ask(broadcasterId, false);
      if (all.length > 0) mine = new Set((await ask(broadcasterId, true)).map((r) => (typeof r.id === "string" ? r.id : "")));
    } catch (err) {
      log.info("could not list the channel's rewards", { error: err instanceof Error ? err.message : String(err) });
      return { rewards: [], unavailable: channelRewardsProblem(err) };
    }
    const rules = deps.rules.list();
    const rewards: ChannelReward[] = [];
    for (const r of all.slice(0, MAX_REWARDS)) {
      if (typeof r.id !== "string" || r.id === "" || r.id.length > 64) continue;
      const title = typeof r.title === "string" && r.title.trim() !== "" ? r.title.trim().slice(0, 45) : "Unnamed reward";
      const cost = typeof r.cost === "number" && Number.isInteger(r.cost) && r.cost >= 0 ? r.cost : 0;
      rewards.push({
        id: r.id,
        title,
        cost,
        madeHere: mine.has(r.id),
        paused: r.is_paused === true,
        enabled: r.is_enabled !== false,
        rule: rewardRuleFor(rules, r.id)?.id ?? null,
      });
    }
    return { rewards: deps.order.arrange(rewards), unavailable: null };
  }

  return { "rules.channelRewards": () => list() };
}
