/**
 * Twitch actions for rules (S-17 "Shout out a channel", "Mark a reward as done"). Both use the
 * Helix client with the channel account's sign-in. Test runs never reach Twitch: the step says
 * what it would have done (roadmap 5.5).
 *
 * Send a Shoutout, POST /helix/chat/shoutouts
 * (https://dev.twitch.tv/docs/api/reference/chat#send-a-shoutout): a user token with
 * moderator:manage:shoutouts; from_broadcaster_id, to_broadcaster_id and moderator_id (the token's
 * user) in the query; 204 when sent. "The broadcaster may send a Shoutout once every 2 minutes.
 * They may send the same broadcaster a Shoutout once every 60 minutes." Going past either is a 429.
 * A 400 means the channel is not live, or it was a shout-out to yourself; a 403 means Twitch will
 * not let this channel shout out that one.
 *
 * Update Redemption Status, PATCH /helix/channel_points/custom_rewards/redemptions
 * (https://dev.twitch.tv/docs/api/reference/channel-points#update-redemption-status): a user token
 * with channel:manage:redemptions; id, broadcaster_id and reward_id in the query; body
 * { status: "FULFILLED" | "CANCELED" }. Only an UNFULFILLED redemption may be updated, and "the app
 * used to create the reward is the only app that may update the redemption": a 403 when the
 * Client-Id is not the one that made the reward, a 404 when the redemption is no longer waiting.
 */
import { personOf, type ActionDefinition, type ActionRegistry } from "../engine/index.js";
import { TwitchApiError, UNSURE_MESSAGE, type HelixClient } from "../helix/index.js";

export const SHOUTOUT_ACTION = "twitch.shoutout";
export const REWARD_DONE_ACTION = "twitch.reward-done";

/** Twitch logins are 4 to 25 letters, digits and underscores; older ones may be shorter. */
const LOGIN = /^[a-zA-Z0-9_]{1,25}$/;
const MAX_TEMPLATE = 100;

export type ShoutoutParams = { who: "viewer" } | { who: "channel"; channel: string };

export interface RewardDoneParams {
  /** "fulfilled": mark it done. "canceled": refund the viewer's points. */
  status: "fulfilled" | "canceled";
}

export interface TwitchActionsDeps {
  helix: Pick<HelixClient, "request">;
  /** The signed-in channel's Twitch user id, or null. */
  broadcasterId: () => string | null;
}

const NOT_SIGNED_IN = "Connect Twitch first: there is no channel signed in.";

export function parseShoutoutParams(params: Record<string, unknown>): ShoutoutParams {
  const { who = "viewer", channel } = params;
  if (who === "viewer") return { who };
  if (who !== "channel") throw new Error("who must be viewer or channel");
  if (typeof channel !== "string" || channel.trim() === "" || channel.length > MAX_TEMPLATE) throw new Error("channel must name the channel to shout out");
  return { who, channel };
}

export function parseRewardDoneParams(params: Record<string, unknown>): RewardDoneParams {
  const { status = "fulfilled" } = params;
  if (status !== "fulfilled" && status !== "canceled") throw new Error("status must be fulfilled or canceled");
  return { status };
}

/** Plain words for why a shout-out failed. */
export function shoutoutProblem(err: unknown, name: string): string {
  if (!(err instanceof TwitchApiError)) return `Could not shout out ${name}.`;
  switch (err.code) {
    case "not-signed-in":
      return NOT_SIGNED_IN;
    case "missing-permission":
      return "ShowSteward does not have Twitch's permission to send shout-outs yet. Open this rule and choose Allow on Twitch.";
    case "rate-limited":
      return `Twitch asked ShowSteward to slow down, so ${name} was not shouted out. Try again in a minute.`;
    case "twitch-unavailable":
      return err.unsure ? UNSURE_MESSAGE : `Twitch could not be reached, so ${name} was not shouted out.`;
    case "request-failed":
      break;
  }
  const detail = (err.detail ?? "").toLowerCase();
  if (err.status === 429)
    return detail.includes("same")
      ? `${name} was not shouted out: Twitch allows one shout-out to the same channel every 60 minutes.`
      : `${name} was not shouted out: Twitch allows one shout-out every 2 minutes.`;
  if (err.status === 400) {
    if (detail.includes("live") || detail.includes("streaming")) return `${name} was not shouted out: Twitch only allows shout-outs while you are live.`;
    if (detail.includes("themselves")) return "You cannot shout out your own channel.";
    return `Twitch would not shout out ${name}.`;
  }
  if (err.status === 403) return `Twitch does not allow your channel to shout out ${name}.`;
  return `Twitch would not shout out ${name}.`;
}

/** Plain words for why a redemption could not be marked. */
export function rewardDoneProblem(err: unknown): string {
  if (!(err instanceof TwitchApiError)) return "Could not mark the reward.";
  switch (err.code) {
    case "not-signed-in":
      return NOT_SIGNED_IN;
    case "missing-permission":
      return "ShowSteward does not have Twitch's permission to manage channel point rewards yet. Open this rule and choose Allow on Twitch.";
    case "rate-limited":
    case "twitch-unavailable":
      if (err.unsure) return "Twitch did not answer, so the reward may not have been marked. Check your reward queue on Twitch.";
      return "Twitch could not be reached, so the reward was not marked. Mark it in your reward queue on Twitch.";
    case "request-failed":
      break;
  }
  if (err.status === 403) {
    const detail = (err.detail ?? "").toLowerCase();
    if (detail.includes("partner") || detail.includes("affiliate")) return "Channel point rewards need Twitch Affiliate or Partner.";
    return "Only the app that made a reward can mark it. This reward was made on Twitch, so mark it in your reward queue on Twitch.";
  }
  if (err.status === 404) return "Already done or refunded: Twitch only lets ShowSteward mark a redemption that is still waiting in the queue.";
  return "Twitch would not mark the reward. Mark it in your reward queue on Twitch.";
}

interface TwitchUser {
  id: string;
  name: string;
}

export function twitchActionDefinitions(deps: TwitchActionsDeps): {
  shoutout: ActionDefinition<ShoutoutParams>;
  rewardDone: ActionDefinition<RewardDoneParams>;
} {
  function channel(): string {
    const id = deps.broadcasterId();
    if (!id) throw new Error(NOT_SIGNED_IN);
    return id;
  }

  /** Who to shout out: the event's viewer, or a login (after "@") looked up on Twitch. */
  async function target(params: ShoutoutParams, render: (t: string) => string, event: Parameters<typeof personOf>[0]): Promise<TwitchUser> {
    if (params.who === "viewer") {
      const person = personOf(event);
      if (!person) throw new Error("Nobody to shout out: this event has no viewer.");
      return { id: person.id, name: person.displayName || person.login };
    }
    const login = render(params.channel).trim().replace(/^@/, "").split(/\s+/)[0] ?? "";
    if (!LOGIN.test(login))
      throw new Error(login ? `"${login.slice(0, 40)}" is not a Twitch channel name.` : "Nobody to shout out: the channel name is empty.");
    let body: { data?: { id?: unknown; display_name?: unknown; login?: unknown }[] } | null;
    try {
      ({ body } = await deps.helix.request<typeof body>("broadcaster", { path: "users", query: { login: login.toLowerCase() } }));
    } catch (err) {
      throw new Error(shoutoutProblem(err, login), { cause: err });
    }
    const user = body?.data?.[0];
    if (!user || typeof user.id !== "string") throw new Error(`There is no Twitch channel called ${login}.`);
    return { id: user.id, name: typeof user.display_name === "string" && user.display_name ? user.display_name : login };
  }

  const shoutout: ActionDefinition<ShoutoutParams> = {
    name: SHOUTOUT_ACTION,
    label: "Shout out a channel",
    outsideEffects: true,
    parse: parseShoutoutParams,
    async run(params, ctx) {
      if (ctx.test) {
        const person = params.who === "viewer" ? personOf(ctx.event) : null;
        const who = params.who === "viewer" ? (person?.displayName ?? "the viewer") : ctx.render(params.channel).trim().replace(/^@/, "") || "the channel";
        ctx.note(`Test run: would shout out ${who} on Twitch.`);
        return;
      }
      const from = channel();
      const to = await target(params, (t) => ctx.render(t), ctx.event);
      if (to.id === from) throw new Error("You cannot shout out your own channel.");
      try {
        await deps.helix.request("broadcaster", {
          method: "POST",
          path: "chat/shoutouts",
          query: { from_broadcaster_id: from, to_broadcaster_id: to.id, moderator_id: from },
          feature: "shoutouts",
        });
      } catch (err) {
        throw new Error(shoutoutProblem(err, to.name), { cause: err });
      }
      ctx.note(`Shouted out ${to.name}.`);
    },
  };

  const rewardDone: ActionDefinition<RewardDoneParams> = {
    name: REWARD_DONE_ACTION,
    label: "Mark a reward as done",
    outsideEffects: true,
    parse: parseRewardDoneParams,
    async run(params, ctx) {
      const p = (ctx.event.payload ?? {}) as { redemptionId?: unknown; reward?: { id?: unknown; title?: unknown } };
      const redemption = typeof p.redemptionId === "string" ? p.redemptionId : null;
      const reward = typeof p.reward?.id === "string" ? p.reward.id : null;
      if (ctx.event.type !== "twitch.reward.redeemed" || !redemption || !reward)
        throw new Error("Only a rule started by a channel point reward can mark it as done.");
      const title = typeof p.reward?.title === "string" && p.reward.title ? `"${p.reward.title}"` : "the reward";
      if (ctx.test) {
        ctx.note(`Test run: would ${params.status === "fulfilled" ? `mark ${title} as done` : `refund ${title}`} on Twitch.`);
        return;
      }
      try {
        await deps.helix.request("broadcaster", {
          method: "PATCH",
          path: "channel_points/custom_rewards/redemptions",
          query: { id: redemption, broadcaster_id: channel(), reward_id: reward },
          body: { status: params.status === "fulfilled" ? "FULFILLED" : "CANCELED" },
          feature: "rewards",
        });
      } catch (err) {
        throw new Error(rewardDoneProblem(err), { cause: err });
      }
      ctx.note(params.status === "fulfilled" ? `Marked ${title} as done.` : `Refunded ${title}.`);
    },
  };

  return { shoutout, rewardDone };
}

/** Registers the Twitch actions. Returns a function that removes them. */
export function registerTwitchActions(registry: ActionRegistry, deps: TwitchActionsDeps): () => void {
  const actions = twitchActionDefinitions(deps);
  const removers = [registry.register(actions.shoutout), registry.register(actions.rewardDone)];
  return () => {
    for (const remove of removers) remove();
  };
}
