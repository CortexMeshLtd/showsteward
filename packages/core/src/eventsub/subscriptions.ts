/**
 * Subscription declarations: what another module needs from Twitch's event service. The EventSub
 * client subscribes to what is declared and permitted, and reports the rest.
 *
 * Types, versions, conditions and scopes are checked against Twitch's EventSub reference
 * (https://dev.twitch.tv/docs/eventsub/reference/channel, .../chat, .../channel-points,
 * .../hype-train and .../channel-moderation), December 2026.
 */
import type { TwitchFeature } from "@showsteward/protocol";

export interface SubscriptionDeclaration {
  /** Twitch's subscription type, e.g. "channel.follow". */
  type: string;
  /** Twitch's version of that type, e.g. "2". */
  version: string;
  /** The condition, built from the signed-in channel's user ID once it is known. */
  condition: (broadcasterUserId: string) => Record<string, string>;
  /**
   * The feature whose permission (scopes) Twitch requires for it; null when Twitch requires none.
   * Without it the kind is skipped and reported with this feature, so the UI can offer to add it.
   */
  feature: TwitchFeature | null;
  /**
   * The scopes Twitch accepts for it, any one of which is enough. When given, the kind is
   * subscribed as soon as the sign-in holds one of them, even while its feature lacks a scope
   * added for something else; otherwise the whole feature is needed.
   */
  scopes?: readonly string[];
}

const channel = (id: string): Record<string, string> => ({ broadcaster_user_id: id });
/** Chat types read as the broadcaster: user_id is the account whose token reads the chat. */
const chatAs = (id: string): Record<string, string> => ({ broadcaster_user_id: id, user_id: id });
const REDEMPTIONS = ["channel:read:redemptions", "channel:manage:redemptions"];

/**
 * Alerts (task 2.3 turns these into engine events): V1's subscribeAll set, with cheers read from
 * channel.bits.use (its message comes in fragments, so the cheermotes can be told from the words),
 * plus Hype Trains and channel point redemptions.
 */
export const ALERT_SUBSCRIPTIONS: readonly SubscriptionDeclaration[] = [
  // moderator_user_id is the broadcaster when the broadcaster authorised.
  {
    type: "channel.follow",
    version: "2",
    condition: (id) => ({ broadcaster_user_id: id, moderator_user_id: id }),
    feature: "alerts",
    scopes: ["moderator:read:followers"],
  },
  { type: "channel.subscribe", version: "1", condition: channel, feature: "alerts", scopes: ["channel:read:subscriptions"] },
  { type: "channel.subscription.gift", version: "1", condition: channel, feature: "alerts", scopes: ["channel:read:subscriptions"] },
  { type: "channel.subscription.message", version: "1", condition: channel, feature: "alerts", scopes: ["channel:read:subscriptions"] },
  // Cheers (type "cheer") and Twitch's Power-ups (type "power_up"); custom Power-ups are left for later.
  { type: "channel.bits.use", version: "1", condition: channel, feature: "alerts", scopes: ["bits:read"] },
  { type: "channel.hype_train.begin", version: "2", condition: channel, feature: "alerts", scopes: ["channel:read:hype_train"] },
  { type: "channel.hype_train.progress", version: "2", condition: channel, feature: "alerts", scopes: ["channel:read:hype_train"] },
  { type: "channel.hype_train.end", version: "2", condition: channel, feature: "alerts", scopes: ["channel:read:hype_train"] },
  // Every custom reward, including ones made outside ShowSteward (spike 0.4).
  { type: "channel.channel_points_custom_reward_redemption.add", version: "1", condition: channel, feature: "alerts", scopes: REDEMPTIONS },
  { type: "channel.channel_points_custom_reward_redemption.update", version: "1", condition: channel, feature: "alerts", scopes: REDEMPTIONS },
  // Twitch's own rewards: Highlight my message, a sub-only message and the emote unlocks (spike 0.4).
  // Version 2 (https://dev.twitch.tv/docs/eventsub/reference/channel-points/): Power-ups come with channel.bits.use instead.
  { type: "channel.channel_points_automatic_reward_redemption.add", version: "2", condition: channel, feature: "alerts", scopes: REDEMPTIONS },
  // "No authorization required". Exactly one of from_/to_broadcaster_user_id.
  { type: "channel.raid", version: "1", condition: (id) => ({ to_broadcaster_user_id: id }), feature: null },
];

/** Raids out, ad breaks (task 2.6) and bans and timeouts (task 2.5). */
export const CHANNEL_SUBSCRIPTIONS: readonly SubscriptionDeclaration[] = [
  // Fires when this channel's raid goes through ("Creating or canceling a raid doesn't send a notification").
  { type: "channel.raid", version: "1", condition: (id) => ({ from_broadcaster_user_id: id }), feature: null },
  { type: "channel.ad_break.begin", version: "1", condition: channel, feature: "ads", scopes: ["channel:read:ads"] },
  { type: "channel.ban", version: "1", condition: channel, feature: "moderation", scopes: ["channel:moderate"] },
];

/** Reading chat (task 2.4): messages, chat notices, and removals. All need user:read:chat. */
export const CHAT_READ_SUBSCRIPTIONS: readonly SubscriptionDeclaration[] = [
  { type: "channel.chat.message", version: "1", condition: chatAs, feature: "chat-read" },
  { type: "channel.chat.notification", version: "1", condition: chatAs, feature: "chat-read" },
  { type: "channel.chat.message_delete", version: "1", condition: chatAs, feature: "chat-read" },
  { type: "channel.chat.clear", version: "1", condition: chatAs, feature: "chat-read" },
  { type: "channel.chat.clear_user_messages", version: "1", condition: chatAs, feature: "chat-read" },
];

/**
 * Decision record 38's rule triggers: a shout-out from another channel, the title or category
 * changing, and the channel's creator goals (which also feed a goal bar that follows Twitch).
 */
export const MORE_SUBSCRIPTIONS: readonly SubscriptionDeclaration[] = [
  // Twitch does not send it in every case; moderator_user_id is the broadcaster when they authorised.
  {
    type: "channel.shoutout.receive",
    version: "1",
    condition: (id) => ({ broadcaster_user_id: id, moderator_user_id: id }),
    feature: "shoutouts",
    scopes: ["moderator:read:shoutouts", "moderator:manage:shoutouts"],
  },
  // "No authorization required."
  { type: "channel.update", version: "2", condition: channel, feature: null },
  { type: "channel.goal.begin", version: "1", condition: channel, feature: "goals", scopes: ["channel:read:goals"] },
  { type: "channel.goal.progress", version: "1", condition: channel, feature: "goals", scopes: ["channel:read:goals"] },
  { type: "channel.goal.end", version: "1", condition: channel, feature: "goals", scopes: ["channel:read:goals"] },
];

/**
 * Twitch charity (decision record 51). Declared by the donations module while Twitch charity is
 * connected, so a streamer who does not use it is never told that a permission is missing.
 */
export const CHARITY_SUBSCRIPTIONS: readonly SubscriptionDeclaration[] = ["donate", "start", "progress", "stop"].map((kind) => ({
  type: `channel.charity_campaign.${kind}`,
  version: "1",
  condition: channel,
  feature: "charity",
  scopes: ["channel:read:charity"],
}));

/** Declared by the Core at start: what every channel needs, whatever is switched on. */
export const DEFAULT_SUBSCRIPTIONS: readonly SubscriptionDeclaration[] = [
  ...ALERT_SUBSCRIPTIONS,
  ...CHANNEL_SUBSCRIPTIONS,
  ...CHAT_READ_SUBSCRIPTIONS,
  ...MORE_SUBSCRIPTIONS,
];
