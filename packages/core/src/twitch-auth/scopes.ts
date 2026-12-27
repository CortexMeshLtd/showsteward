/**
 * Twitch permissions (scopes) per feature. Twitch's developer agreement asks apps to request only
 * what a feature needs, so ShowSteward asks for the core set at first sign-in and adds the rest
 * when the streamer first turns a feature on (architecture section 9).
 *
 * Scope names are checked against https://dev.twitch.tv/docs/authentication/scopes/ and each
 * endpoint's reference page. The lists come from V1 (src/twitch.js) plus the
 * EventSub chat scopes that replace IRC.
 */
import type { TwitchFeature, TwitchSlot } from "@showsteward/protocol";

export const FEATURE_SCOPES: Readonly<Record<TwitchFeature, readonly string[]>> = {
  /** EventSub channel.chat.message and friends with a user token over WebSockets. */
  "chat-read": ["user:read:chat"],
  /** Helix Send Chat Message with a user token. Also all the bot account ever needs. */
  "chat-send": ["user:write:chat"],
  /**
   * Follows, subs, gifts, cheers (raids need no scope): V1's EVENT_SCOPES. Then Hype Trains
   * (channel.hype_train.* v2) and channel point redemptions (channel.channel_points_custom_reward_redemption.*,
   * which also accept the "rewards" scope), so their alerts play.
   */
  alerts: ["moderator:read:followers", "channel:read:subscriptions", "bits:read", "channel:read:hype_train", "channel:read:redemptions"],
  /** Who is in chat, and the count in the top bar. */
  chatters: ["moderator:read:chatters"],
  /**
   * V1's MOD_SCOPES without user:write:chat, which is "chat-send" here, plus channel:moderate for ban and timeout
   * events (channel.ban v1). Adding and removing VIPs and moderators is "vips", S-03's own row.
   */
  moderation: [
    "channel:moderate",
    "moderator:manage:banned_users",
    "moderator:manage:chat_messages",
    "moderator:manage:chat_settings",
    "moderator:manage:shoutouts",
    "moderator:manage:announcements",
    "moderator:manage:warnings",
  ],
  /**
   * S-03's "VIPs and moderators" row: Add and Remove Channel VIP and Get VIPs need channel:manage:vips
   * (https://dev.twitch.tv/docs/api/reference/channels#add-channel-vip); Add and Remove Channel Moderator and Get
   * Moderators need channel:manage:moderators (https://dev.twitch.tv/docs/api/reference/moderation#add-channel-moderator).
   * Both were part of "moderation" until 2026-12-22, so a sign-in from before holds them and has this feature too.
   */
  vips: ["channel:manage:vips", "channel:manage:moderators"],
  /** Raid out: channels you follow, start and cancel a raid. */
  raids: ["user:read:follows", "channel:manage:raids"],
  /** Ad schedule, run an ad, snooze the next one. */
  ads: ["channel:read:ads", "channel:edit:commercial", "channel:manage:ads"],
  /**
   * Create, edit and fulfil channel point rewards. Covers reading them too. The rule action "Mark a
   * reward as done" uses it (Helix Update Redemption Status needs channel:manage:redemptions).
   */
  rewards: ["channel:manage:redemptions"],
  /**
   * The rule action "Shout out a channel": Helix Send a Shoutout (POST /helix/chat/shoutouts) needs
   * moderator:manage:shoutouts with a user token (https://dev.twitch.tv/docs/api/reference/chat#send-a-shoutout).
   * Moderation includes it too; this asks for that one scope only.
   */
  shoutouts: ["moderator:manage:shoutouts"],
  /**
   * AutoMod's held messages in the chat panel (D-29): EventSub automod.message.hold and
   * automod.message.update (v2), and Manage Held AutoMod Messages (POST /helix/moderation/automod/message),
   * all with moderator:manage:automod (https://dev.twitch.tv/docs/eventsub/eventsub-subscription-types#automodmessagehold-v2,
   * https://dev.twitch.tv/docs/api/reference/moderation#manage-held-automod-messages). Asked for the first
   * time the chat panel offers it (X-03), so a streamer who never uses it is never asked.
   */
  automod: ["moderator:manage:automod"],
  /**
   * Decision record 38. Modify Channel Information (PATCH /helix/channels: title, category, tags,
   * content classification labels, branded content) and Create Stream Marker (POST
   * /helix/streams/markers) both need channel:manage:broadcast.
   */
  "stream-info": ["channel:manage:broadcast"],
  /** Create Clip (POST /helix/clips) needs clips:edit; Get Clips needs no scope. */
  clips: ["clips:edit"],
  /** Get Creator Goals (GET /helix/goals) and EventSub channel.goal.begin/progress/end need channel:read:goals. */
  goals: ["channel:read:goals"],
  /**
   * Shield mode (D-34, decision record 40): Get and Update Shield Mode Status
   * (GET and PUT /helix/moderation/shield_mode) and EventSub channel.shield_mode.begin and .end,
   * all with moderator:manage:shield_mode (https://dev.twitch.tv/docs/api/reference/#update-shield-mode-status,
   * https://dev.twitch.tv/docs/eventsub/eventsub-subscription-types/#channelshield_modebegin). Asked for the
   * first time the chat panel offers the Shield button (X-03).
   */
  "shield-mode": ["moderator:manage:shield_mode"],
  /**
   * Polls and predictions (decision record 40, D-32, D-33): Create Poll, End Poll, Get Polls, Create
   * Prediction, End Prediction and Get Predictions, and EventSub channel.poll.* and
   * channel.prediction.* (each also accepts these manage scopes in place of the read ones). Asked for
   * the first time the dashboard card is used (X-03). Hype trains (channel:read:hype_train) are part
   * of "alerts".
   */
  polls: ["channel:manage:polls", "channel:manage:predictions"],
  /**
   * Read aloud never reads the channel's blocked terms (decision record 40, S-31): Get Blocked Terms
   * (GET /helix/moderation/blocked_terms) needs moderator:read:blocked_terms
   * (https://dev.twitch.tv/docs/api/reference/moderation#get-blocked-terms). Asked for on the Twitch page (S-03).
   */
  "blocked-terms": ["moderator:read:blocked_terms"],
  /**
   * S-36 "Blocked words" and the family friendly switch (decision record 54): Add and Remove Blocked Term (POST and
   * DELETE /helix/moderation/blocked_terms), https://dev.twitch.tv/docs/api/reference/moderation#add-blocked-term.
   */
  "blocked-terms-manage": ["moderator:manage:blocked_terms"],
  /**
   * S-34 "AutoMod" and the family friendly switch (decision record 54): Get and Update AutoMod Settings (GET and PUT
   * /helix/moderation/automod/settings), https://dev.twitch.tv/docs/api/reference/moderation#update-automod-settings.
   */
  "automod-settings": ["moderator:manage:automod_settings"],
  /**
   * Twitch charity (decision record 51, S-06): EventSub channel.charity_campaign.donate, .start,
   * .progress and .stop, and Get Charity Campaign (GET /helix/charity/campaigns), all with
   * channel:read:charity (https://dev.twitch.tv/docs/eventsub/reference/charity/). Asked for when the
   * streamer first uses Twitch charity.
   */
  charity: ["channel:read:charity"],
  /**
   * The Twitch schedule (decision record 56, S-40, S-41): Create, Update and Delete Channel Stream Schedule Segment
   * and Update Channel Stream Schedule, all with channel:manage:schedule
   * (https://dev.twitch.tv/docs/api/reference/schedule). Reading it needs no permission.
   */
  schedule: ["channel:manage:schedule"],
  /**
   * The mod view (decision record 64, S-55): Get Moderators (GET /helix/moderation/moderators, moderation:read or
   * channel:manage:moderators, https://dev.twitch.tv/docs/api/reference/moderation#get-moderators) and EventSub
   * channel.moderator.add and .remove, which take moderation:read only
   * (https://dev.twitch.tv/docs/eventsub/reference/channel-moderation/). Asked for when the mod view is switched on.
   */
  "mod-view": ["moderation:read"],
  /**
   * D-53: Get Moderated Channels (GET /helix/moderation/channels) needs user:read:moderated_channels
   * (https://dev.twitch.tv/docs/api/reference/moderation#get-moderated-channels). Asked for by "Ask Twitch".
   */
  "moderated-channels": ["user:read:moderated_channels"],
};

/** Asked for at the streamer's first sign-in. The rest are added when a feature is first turned on. */
export const CORE_FEATURES: readonly TwitchFeature[] = ["chat-read", "chat-send", "alerts", "chatters"];

/** The features each slot can have. The bot only sends chat messages (decision record 27). */
export const SLOT_FEATURES: Readonly<Record<TwitchSlot, readonly TwitchFeature[]>> = {
  broadcaster: Object.keys(FEATURE_SCOPES) as TwitchFeature[],
  bot: ["chat-send"],
};

/** Every scope the features need, without repeats, in a stable order. */
export function scopesFor(features: readonly TwitchFeature[]): string[] {
  return [...new Set(features.flatMap((feature) => FEATURE_SCOPES[feature]))].sort();
}

/** Which of a slot's features the granted scopes cover. */
export function featuresFor(slot: TwitchSlot, scopes: readonly string[]): { granted: TwitchFeature[]; missing: TwitchFeature[] } {
  const have = new Set(scopes);
  const granted: TwitchFeature[] = [];
  const missing: TwitchFeature[] = [];
  for (const feature of SLOT_FEATURES[slot]) (FEATURE_SCOPES[feature].every((s) => have.has(s)) ? granted : missing).push(feature);
  return { granted, missing };
}

/**
 * The scopes to ask for in a sign-in. The broadcaster gets the core set, whatever is already
 * granted (so adding a feature never drops another), and the features asked for. The bot gets
 * only what sending chat needs, whatever was asked.
 */
export function scopesToRequest(slot: TwitchSlot, granted: readonly string[], features: readonly TwitchFeature[]): string[] {
  if (slot === "bot") return scopesFor(SLOT_FEATURES.bot);
  const known = new Set(Object.values(FEATURE_SCOPES).flat());
  return [...new Set([...scopesFor([...CORE_FEATURES, ...features]), ...granted.filter((s) => known.has(s))])].sort();
}
