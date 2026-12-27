/**
 * Test fixtures: small raw EventSub payloads in the shapes of Twitch's EventSub reference
 * (https://dev.twitch.tv/docs/eventsub/reference/channel and .../reference/chat), and a test
 * catalogue. Test support only; not exported from the module.
 */
import { eventCatalogue, fail, ok, type Result } from "@showsteward/protocol";
import type { TwitchNotification } from "../eventsub/index.js";

export const CHANNEL = { broadcaster_user_id: "100", broadcaster_user_login: "streamer", broadcaster_user_name: "Streamer" };

export interface Person {
  id: string;
  login: string;
  name: string;
}
export const person = (name: string, id = `id-${name.toLowerCase()}`): Person => ({ id, login: name.toLowerCase(), name });

const as = (p: Person | null, prefix = "") => ({
  [`${prefix}user_id`]: p?.id ?? null,
  [`${prefix}user_login`]: p?.login ?? null,
  [`${prefix}user_name`]: p?.name ?? null,
});
const tierCode = (tier: 1 | 2 | 3) => String(tier * 1000);

/** One raw notification. */
export type Raw = { type: string; version: string; event: Record<string, unknown> };

/** Part of a cheer message: plain text, or a cheermote as [prefix, bits]. */
export type CheerPart = string | [string, number];
const fragment = (part: CheerPart) =>
  typeof part === "string"
    ? { type: "text", text: part, cheermote: null, emote: null }
    : {
        type: "cheermote",
        text: `${part[0]}${part[1]}`,
        cheermote: { prefix: part[0].toLowerCase(), bits: part[1], tier: part[1] >= 100 ? 100 : 1 },
        emote: null,
      };

export const raw = {
  follow: (p: Person): Raw => ({ type: "channel.follow", version: "2", event: { ...as(p), ...CHANNEL, followed_at: "2026-12-17T12:00:00.123456789Z" } }),
  subscribe: (p: Person, tier: 1 | 2 | 3 = 1, isGift = false): Raw => ({
    type: "channel.subscribe",
    version: "1",
    event: { ...as(p), ...CHANNEL, tier: tierCode(tier), is_gift: isGift, is_free_trial: false },
  }),
  gift: (gifter: Person | null, total: number, tier: 1 | 2 | 3 = 1, cumulative: number | null = null): Raw => ({
    type: "channel.subscription.gift",
    version: "1",
    event: { ...as(gifter), ...CHANNEL, total, tier: tierCode(tier), cumulative_total: gifter ? cumulative : null, is_anonymous: gifter === null },
  }),
  /** The chat notice for one gifted sub: who gave it to whom, and whether it is one of a gift of several. */
  giftNotice: (gifter: Person | null, recipient: Person, inBatch: boolean): Raw => ({
    type: "channel.chat.notification",
    version: "1",
    event: {
      ...CHANNEL,
      chatter_user_id: gifter?.id ?? null,
      chatter_user_login: gifter?.login ?? null,
      chatter_user_name: gifter?.name ?? null,
      chatter_is_anonymous: gifter === null,
      notice_type: "sub_gift",
      message: { text: "", fragments: [] },
      sub_gift: { duration_months: 1, cumulative_total: null, recipient_user_id: recipient.id, sub_tier: "1000", community_gift_id: inBatch ? "cg-1" : null },
    },
  }),
  resub: (p: Person, months: { cumulative?: number; streak?: number | null; duration?: number }, message = "", tier: 1 | 2 | 3 = 1): Raw => ({
    type: "channel.subscription.message",
    version: "1",
    event: {
      ...as(p),
      ...CHANNEL,
      tier: tierCode(tier),
      message: { text: message, emotes: null },
      cumulative_months: months.cumulative ?? 0,
      streak_months: months.streak ?? null,
      duration_months: months.duration ?? 1,
    },
  }),
  /** A cheer (channel.bits.use): the message as text pieces and [prefix, bits] cheermotes, in order. */
  cheer: (p: Person | null, bits: number, message: CheerPart[] = []): Raw => ({
    type: "channel.bits.use",
    version: "1",
    event: {
      // Twitch's anonymous stand-in account for a cheerer who hid their name.
      ...as(p ?? { id: "407665396", login: "ananonymouscheerer", name: "AnAnonymousCheerer" }),
      ...CHANNEL,
      bits,
      type: "cheer",
      message: { text: message.map((m) => (typeof m === "string" ? m : `${m[0]}${m[1]}`)).join(""), fragments: message.map(fragment) },
      power_up: null,
      custom_power_up: null,
    },
  }),
  /** A Power-up paid with bits (channel.bits.use, type "power_up"). */
  powerUp: (p: Person, bits: number, kind: string, emote: { id: string; name: string } | null = null, text = ""): Raw => ({
    type: "channel.bits.use",
    version: "1",
    event: {
      ...as(p),
      ...CHANNEL,
      bits,
      type: "power_up",
      message: { text, fragments: text ? [fragment(text)] : [] },
      power_up: { type: kind, emote, message_effect_id: kind === "message_effect" ? "effect-1" : null },
      custom_power_up: null,
    },
  }),
  /** One of Twitch's own rewards (channel.channel_points_automatic_reward_redemption.add, version 2). */
  builtinReward: (p: Person, type: string, cost: number, text: string | null = null, emote: { id: string; name: string } | null = null): Raw => ({
    type: "channel.channel_points_automatic_reward_redemption.add",
    version: "2",
    event: {
      ...CHANNEL,
      ...as(p),
      id: `auto-${p.login}`,
      reward: { type, channel_points: cost, emote },
      message: text === null ? null : { text, fragments: [{ type: "text", text, emote: null }] },
      redeemed_at: "2026-12-22T19:00:00.123Z",
    },
  }),
  raid: (from: Person, viewers: number, to = { id: CHANNEL.broadcaster_user_id, login: "streamer", name: "Streamer" }): Raw => ({
    type: "channel.raid",
    version: "1",
    event: { ...as(from, "from_broadcaster_"), ...as(to, "to_broadcaster_"), viewers },
  }),
  redemption: (p: Person, reward: { id: string; title: string; cost: number }, input = "", status = "unfulfilled", update = false): Raw => ({
    type: `channel.channel_points_custom_reward_redemption.${update ? "update" : "add"}`,
    version: "1",
    event: {
      id: `redemption-${p.login}`,
      ...CHANNEL,
      ...as(p),
      user_input: input,
      status,
      reward: { ...reward, prompt: "" },
      redeemed_at: "2026-12-17T12:00:00.123Z",
    },
  }),
  hypeTrain: (stage: "begin" | "progress" | "end", level: number, more: Record<string, unknown> = {}): Raw => ({
    type: `channel.hype_train.${stage}`,
    version: "2",
    event: {
      id: "train-1",
      ...CHANNEL,
      total: level * 1000,
      level,
      top_contributions: [],
      shared_train_participants: null,
      started_at: "2026-12-17T12:00:00Z",
      type: "regular",
      is_shared_train: false,
      ...(stage === "end"
        ? { ended_at: "2026-12-17T12:05:00Z", cooldown_ends_at: "2026-12-17T13:05:00Z" }
        : { progress: 200, goal: 1000, expires_at: "2026-12-17T12:05:00Z", ...(stage === "begin" ? { all_time_high_level: 1, all_time_high_total: 0 } : {}) }),
      ...more,
    },
  }),
  chat: (p: Person, text: string, more: Record<string, unknown> = {}): Raw => ({
    type: "channel.chat.message",
    version: "1",
    event: {
      ...CHANNEL,
      chatter_user_id: p.id,
      chatter_user_login: p.login,
      chatter_user_name: p.name,
      message_id: `msg-${p.login}`,
      message: { text, fragments: [{ type: "text", text, cheermote: null, emote: null, mention: null }] },
      message_type: "text",
      badges: [],
      cheer: null,
      color: "#1E90FF",
      reply: null,
      channel_points_custom_reward_id: null,
      source_broadcaster_user_id: null,
      source_broadcaster_user_login: null,
      source_broadcaster_user_name: null,
      source_message_id: null,
      source_badges: null,
      is_source_only: null,
      ...more,
    },
  }),
};

let serial = 0;
export function notification(r: Raw, timestamp = Date.UTC(2026, 11, 17, 12)): TwitchNotification {
  serial++;
  return { messageId: `m-${serial}`, subscriptionId: `s-${r.type}`, type: r.type, version: r.version, timestamp, event: r.event };
}

/**
 * The protocol catalogue plus the chat additions of protocol chat-events.ts, which are not merged
 * into it yet. Once they are, use `eventCatalogue` from @showsteward/protocol instead.
 */
export const testCatalogue = {
  check(type: string, payload: unknown): Result<unknown> {
    const p = (typeof payload === "object" && payload !== null ? payload : {}) as Record<string, unknown>;
    const user = (): Result<unknown> => eventCatalogue.check("twitch.follow", { user: p.user });
    switch (type) {
      case "chat.cleared":
        return ok({});
      case "chat.user.cleared":
        return user().ok ? ok(payload) : fail("payload of chat.user.cleared: user is not a viewer");
      case "chat.message.deleted":
        return user().ok && typeof p.messageId === "string" && p.messageId.length > 0 ? ok(payload) : fail("payload of chat.message.deleted: bad");
      case "chat.message": {
        const { display, ...rest } = p;
        const checked = eventCatalogue.check(type, rest);
        return checked.ok && display !== undefined ? ok({ ...(checked.value as object), display }) : checked;
      }
      default:
        return eventCatalogue.check(type, payload);
    }
  },
};
