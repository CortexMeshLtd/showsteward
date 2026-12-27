/**
 * The mapper: one raw EventSub notification in, zero or more ShowSteward events out. Pure: no
 * clock, no state. Gifts are the exception that needs both, so a gift and a gifted sub come out as
 * signals for the gift matcher (gifts.ts) rather than as finished events. Hype Train level-ups,
 * which need the level seen before, are added by hype-train.ts.
 *
 * Field names and versions follow Twitch's EventSub reference
 * (https://dev.twitch.tv/docs/eventsub/reference/channel, .../chat, .../channel-points,
 * .../hype-train and .../channel-moderation, read December 2026).
 * The resulting payloads are validated against the event catalogue by the bus when published.
 */
import {
  TWITCH_BUILTIN_REWARD_WORDS,
  twitchBuiltinReward,
  twitchGoalType,
  twitchPowerUp,
  withoutDirection,
  type EventPayloads,
  type SubTier,
  type ViewerRef,
} from "@showsteward/protocol";
import { badgeInfo, clip, displayBadges, int, obj, text, tierOf, viewer, type Raw } from "./read.js";

// ---- Output types ----

/** One piece of a chat message (protocol chat-events.ts `chatFragmentSchema`). */
export type ChatFragment =
  | { type: "text"; text: string }
  | { type: "emote"; text: string; id: string; animated: boolean }
  | { type: "mention"; text: string }
  | { type: "cheermote"; text: string; prefix: string; bits: number; tier: number };

/** Drawing details of a chat message (protocol chat-events.ts `chatMessageDisplaySchema`). */
export interface ChatMessageDisplay {
  color: string;
  isAction: boolean;
  fragments: ChatFragment[];
  reply: { parentMessageId: string; userDisplayName: string; text: string } | null;
  /** The chatter's badges in Twitch's order, for their pictures; left out when there are none. */
  badges?: { setId: string; id: string }[];
  /** The channel whose badges and cheermotes the line uses. */
  channelId?: string;
  /** A moderator's announcement, with Twitch's highlight colour. */
  announcement?: { colour: AnnouncementColour };
  /** Highlighted with channel points (message_type "channel_points_highlighted"). */
  pointsHighlight?: true;
}

/** Twitch's announcement colours (channel.chat.notification announcement.color), lower case; "" or unknown is "primary". */
const ANNOUNCEMENT_COLOURS = ["primary", "blue", "green", "orange", "purple"] as const;
type AnnouncementColour = (typeof ANNOUNCEMENT_COLOURS)[number];
function announcementColour(raw: unknown): AnnouncementColour {
  const lower = typeof raw === "string" ? raw.toLowerCase() : "";
  return (ANNOUNCEMENT_COLOURS as readonly string[]).includes(lower) ? (lower as AnnouncementColour) : "primary";
}

export type ChatMessagePayload = EventPayloads["chat.message"] & { display?: ChatMessageDisplay };

/** Events this module publishes, with their payloads. The chat ones are defined in protocol chat-events.ts. */
export interface TwitchEventPayloads {
  "twitch.follow": EventPayloads["twitch.follow"];
  "twitch.sub": EventPayloads["twitch.sub"];
  "twitch.resub": EventPayloads["twitch.resub"];
  "twitch.gift.single": EventPayloads["twitch.gift.single"];
  "twitch.gift.batch": EventPayloads["twitch.gift.batch"];
  "twitch.cheer": EventPayloads["twitch.cheer"];
  "twitch.raid": EventPayloads["twitch.raid"];
  "twitch.raid.outgoing": EventPayloads["twitch.raid.outgoing"];
  "twitch.reward.redeemed": EventPayloads["twitch.reward.redeemed"];
  "twitch.reward.updated": EventPayloads["twitch.reward.updated"];
  // Twitch's own rewards and Power-ups (protocol twitch-builtin-events.ts).
  "twitch.reward.builtin": EventPayloads["twitch.reward.builtin"];
  "twitch.power_up": EventPayloads["twitch.power_up"];
  "twitch.hype_train.begin": EventPayloads["twitch.hype_train.begin"];
  "twitch.hype_train.progress": EventPayloads["twitch.hype_train.progress"];
  "twitch.hype_train.level_up": EventPayloads["twitch.hype_train.level_up"];
  "twitch.hype_train.end": EventPayloads["twitch.hype_train.end"];
  "twitch.ad_break.started": EventPayloads["twitch.ad_break.started"];
  "twitch.ban": EventPayloads["twitch.ban"];
  // Decision record 38 (protocol twitch-more-events.ts).
  "twitch.watch_streak": EventPayloads["twitch.watch_streak"];
  "twitch.sub.upgraded": EventPayloads["twitch.sub.upgraded"];
  "twitch.pay_it_forward": EventPayloads["twitch.pay_it_forward"];
  "twitch.bits_badge": EventPayloads["twitch.bits_badge"];
  "twitch.mod_anniversary": EventPayloads["twitch.mod_anniversary"];
  "twitch.shoutout.received": EventPayloads["twitch.shoutout.received"];
  "twitch.channel.updated": EventPayloads["twitch.channel.updated"];
  "twitch.goal.begin": EventPayloads["twitch.goal.begin"];
  "twitch.goal.progress": EventPayloads["twitch.goal.progress"];
  "twitch.goal.end": EventPayloads["twitch.goal.end"];
  "chat.message": ChatMessagePayload;
  "chat.message.deleted": { messageId: string; user: ViewerRef };
  "chat.cleared": Record<string, never>;
  "chat.user.cleared": { user: ViewerRef };
}
export type TwitchEventType = keyof TwitchEventPayloads;
export type MappedEvent = { [K in TwitchEventType]: { type: K; payload: TwitchEventPayloads[K] } }[TwitchEventType];

/** A `channel.subscription.gift`: who gave how many. Twitch does not say to whom. */
export interface GiftSignal {
  kind: "gift";
  /** Null when anonymous. */
  gifter: ViewerRef | null;
  tier: SubTier;
  total: number;
  cumulativeTotal: number | null;
}

/**
 * A `sub_gift` chat notice: who gave whom one sub, and whether it was part of a larger gift. Read
 * only to pair the two events below; it raises nothing itself. Needs the chat-read permission.
 */
export interface GiftNotice {
  kind: "gift-notice";
  /** Null when anonymous. */
  gifter: ViewerRef | null;
  recipientId: string;
  /** One of the subs of a gift of several (Twitch's community gift). */
  inBatch: boolean;
}

/** A `channel.subscribe` with `is_gift`: who received one. Twitch does not say from whom. */
export interface GiftedSubSignal {
  kind: "gifted-sub";
  recipient: ViewerRef;
  tier: SubTier;
}

export type MappedOutput = { kind: "event"; event: MappedEvent } | GiftSignal | GiftedSubSignal | GiftNotice;

export type MapResult =
  | { status: "mapped"; outputs: MappedOutput[] }
  /** Understood, and on purpose not an event. */
  | { status: "ignored"; reason: string }
  /** A type or version this module does not read. */
  | { status: "unsupported" }
  /** A known type missing a field it cannot do without. `reason` names the field, never its value. */
  | { status: "malformed"; reason: string };

export interface MapContext {
  /** The signed-in channel's Twitch user id, when known. Used to tell incoming raids from outgoing ones. */
  channelUserId: string | null;
}

type Mapper = (event: Raw, context: MapContext) => MapResult;

const one = (event: MappedEvent): MapResult => ({ status: "mapped", outputs: [{ kind: "event", event }] });
const malformed = (reason: string): MapResult => ({ status: "malformed", reason });
const ignored = (reason: string): MapResult => ({ status: "ignored", reason });

/** Catalogue limits on viewer text. */
const MAX_MESSAGE = 500;
const MAX_REPLY_TEXT = 80;

const message = (value: unknown): string => (typeof value === "string" ? clip(withoutDirection(value), MAX_MESSAGE) : "");

// ---- Alerts ----

const follow: Mapper = (e) => {
  const user = viewer(e, "");
  return user ? one({ type: "twitch.follow", payload: { user } }) : malformed("no follower id");
};

const subscribe: Mapper = (e) => {
  const user = viewer(e, "");
  if (!user) return malformed("no subscriber id");
  const tier = tierOf(e.tier);
  if (e.is_gift !== true) return one({ type: "twitch.sub", payload: { user, tier, isGift: false } });
  // A gifted sub is still a new subscriber (counters, chat welcomes); the alert is the gift's.
  return {
    status: "mapped",
    outputs: [
      { kind: "event", event: { type: "twitch.sub", payload: { user, tier, isGift: true } } },
      { kind: "gifted-sub", recipient: user, tier },
    ],
  };
};

const subscriptionGift: Mapper = (e) => {
  const anonymous = e.is_anonymous === true;
  const total = int(e.total);
  const cumulative = int(e.cumulative_total);
  return {
    status: "mapped",
    outputs: [
      {
        kind: "gift",
        // No id on a named gift reads as anonymous, as V1 showed "Someone".
        gifter: anonymous ? null : viewer(e, ""),
        tier: tierOf(e.tier),
        total: total !== null && total >= 1 ? total : 1,
        cumulativeTotal: !anonymous && cumulative !== null && cumulative >= 0 ? cumulative : null,
      },
    ],
  };
};

const subscriptionMessage: Mapper = (e) => {
  const user = viewer(e, "");
  if (!user) return malformed("no subscriber id");
  const cumulative = int(e.cumulative_months);
  const duration = int(e.duration_months);
  const streak = int(e.streak_months);
  return one({
    type: "twitch.resub",
    payload: {
      user,
      tier: tierOf(e.tier),
      // V1 read cumulative_months, then duration_months.
      months: cumulative !== null && cumulative >= 1 ? cumulative : duration !== null && duration >= 1 ? duration : 1,
      streakMonths: streak !== null && streak >= 1 ? streak : null,
      message: message(obj(e.message)?.text),
    },
  });
};

/**
 * What a cheerer wrote, without the cheermotes, from Twitch's message fragments: the text of every
 * fragment that is not a cheermote, with the spaces left around them closed up. Emotes stay as
 * their names. Without fragments the text is kept as sent: nothing is guessed from the words.
 */
export function cheerWords(rawText: string, fragments: unknown): string {
  if (!Array.isArray(fragments)) return rawText;
  const words = fragments
    .map((item) => {
      const f = obj(item);
      return f && f.type !== "cheermote" && typeof f.text === "string" ? f.text : "";
    })
    .join("");
  return words.replace(/\s+/g, " ").trim();
}

/** An emote Twitch names ({ id, name }), or null. */
function emoteOf(value: unknown): { id: string; name: string } | null {
  const e = obj(value);
  const id = text(e?.id);
  return e && id ? { id: clip(id, 64), name: clip(typeof e.name === "string" ? e.name : "", 100) } : null;
}

/**
 * channel.bits.use: cheers become `twitch.cheer`, and Twitch's own Power-ups `twitch.power_up` (gap fixes
 * 2026-12-22). Custom Power-ups (type "custom_power_up") are left for later (archive/04-feature-inventory).
 */
const bitsUse: Mapper = (e) => {
  const kind = text(e.type);
  const bits = int(e.bits);
  const body = obj(e.message);
  const rawText = typeof body?.text === "string" ? body.text : "";
  if (kind === "power_up") {
    const power = obj(e.power_up);
    const which = twitchPowerUp(power?.type);
    if (!which) return ignored(`a Power-up ShowSteward does not know ("${typeof power?.type === "string" ? power.type.slice(0, 40) : "no type"}")`);
    if (bits === null || bits < 1) return malformed("no bits");
    return one({
      type: "twitch.power_up",
      payload: { user: viewer(e, ""), bits, kind: which, message: message(cheerWords(rawText, body?.fragments)), emote: emoteOf(power?.emote) },
    });
  }
  if (kind !== "cheer") return ignored(kind ? `bits used for "${kind.slice(0, 40)}", not a cheer or a Power-up` : "bits used without a type");
  if (bits === null) return malformed("no bits");
  // Twitch's anonymous stand-in account reads as no viewer (read.ts), as on channel.cheer.
  return one({
    type: "twitch.cheer",
    payload: { user: viewer(e, ""), bits, message: message(cheerWords(rawText, body?.fragments)), rawMessage: message(rawText) },
  });
};

const viewerCount = (value: unknown): number => {
  const n = int(value);
  return n !== null && n >= 0 ? n : 0;
};

/** Incoming, or (with the channel's id known) outgoing: Twitch sends the same type for both. */
const raid: Mapper = (e, context) => {
  const to = text(e.to_broadcaster_user_id);
  const from = text(e.from_broadcaster_user_id);
  const home = context.channelUserId;
  if (home && from === home && to !== home) {
    const user = viewer(e, "to_broadcaster_");
    if (!user) return malformed("no raided channel id");
    return one({ type: "twitch.raid.outgoing", payload: { user, viewers: viewerCount(e.viewers) } });
  }
  if (home && to !== home) return ignored("a raid that is not to or from this channel");
  const user = viewer(e, "from_broadcaster_");
  if (!user) return malformed("no raiding channel id");
  return one({ type: "twitch.raid", payload: { user, viewers: viewerCount(e.viewers) } });
};

// ---- Channel points ----

const REWARD_TITLE_MAX = 45;

type Redemption = EventPayloads["twitch.reward.redeemed"];

function redemptionOf(e: Raw): Redemption | string {
  const user = viewer(e, "");
  if (!user) return "no viewer id";
  const redemptionId = text(e.id);
  if (!redemptionId) return "no redemption id";
  const reward = obj(e.reward);
  const rewardId = text(reward?.id);
  const cost = int(reward?.cost);
  if (!reward || !rewardId) return "no reward id";
  if (cost === null || cost < 0) return "no reward cost";
  return {
    user,
    redemptionId: clip(redemptionId, 64),
    reward: { id: clip(rewardId, 64), title: clip(typeof reward.title === "string" ? reward.title : "", REWARD_TITLE_MAX), cost },
    input: message(e.user_input),
  };
}

const redemptionAdd: Mapper = (e) => {
  const r = redemptionOf(e);
  return typeof r === "string" ? malformed(r) : one({ type: "twitch.reward.redeemed", payload: r });
};

/**
 * channel.channel_points_automatic_reward_redemption.add version 2: one of Twitch's own rewards. Its name is
 * the one viewers see on Twitch, so {reward} reads as a custom reward's does; the message (Highlight my
 * message, a sub-only message) is its {input}. A reward type Twitch adds later is noted, not guessed at.
 */
const builtinReward: Mapper = (e) => {
  const user = viewer(e, "");
  if (!user) return malformed("no viewer id");
  const redemptionId = text(e.id);
  if (!redemptionId) return malformed("no redemption id");
  const reward = obj(e.reward);
  const type = twitchBuiltinReward(reward?.type);
  if (!type) return ignored(`a Twitch reward ShowSteward does not know ("${typeof reward?.type === "string" ? reward.type.slice(0, 40) : "no type"}")`);
  const cost = int(reward?.channel_points);
  return one({
    type: "twitch.reward.builtin",
    payload: {
      user,
      redemptionId: clip(redemptionId, 64),
      reward: { type, title: TWITCH_BUILTIN_REWARD_WORDS[type], cost: cost !== null && cost >= 0 ? cost : 0 },
      input: message(obj(e.message)?.text),
      emote: emoteOf(reward?.emote),
    },
  });
};

const redemptionUpdate: Mapper = (e) => {
  const status = e.status;
  if (status !== "fulfilled" && status !== "canceled") return ignored("a redemption update that neither completes nor refunds it");
  const r = redemptionOf(e);
  return typeof r === "string" ? malformed(r) : one({ type: "twitch.reward.updated", payload: { ...r, status } });
};

// ---- Hype Train (version 2) ----

const TRAIN_TYPE = /^[a-z][a-z0-9_]{0,31}$/;

type HypeTrain = EventPayloads["twitch.hype_train.end"];

/** Twitch's gifter name for anonymous gifts: never named on stream. */
const ANONYMOUS_LOGIN = "ananonymousgifter";

/**
 * What the hype train bar shows (decision record 40, O-19): the top cheerer and top gifter from
 * top_contributions (type "bits" and "subscription"), and the other channels of a shared train
 * from shared_train_participants. Each left out when Twitch gives none.
 */
function hypeTrainShown(e: Raw): Pick<HypeTrain, "topBits" | "topSubs" | "sharedWith"> {
  const out: Pick<HypeTrain, "topBits" | "topSubs" | "sharedWith"> = {};
  const name = (c: Raw): string | null => {
    const login = text(c.user_login)?.toLowerCase() ?? "";
    if (login === ANONYMOUS_LOGIN) return null;
    const shown = text(c.user_name) ?? text(c.user_login);
    return shown ? clip(shown, 64) : null;
  };
  if (Array.isArray(e.top_contributions)) {
    for (const c of e.top_contributions) {
      if (typeof c !== "object" || c === null) continue;
      const kind = (c as Raw).type;
      const who = name(c as Raw);
      if (!who) continue;
      if (kind === "bits" && !out.topBits) out.topBits = who;
      else if (kind === "subscription" && !out.topSubs) out.topSubs = who;
    }
  }
  if (Array.isArray(e.shared_train_participants)) {
    const self = text(e.broadcaster_user_id);
    const others = e.shared_train_participants
      .filter((p): p is Raw => typeof p === "object" && p !== null && text((p as Raw).broadcaster_user_id) !== self)
      .map((p) => text(p.broadcaster_user_name) ?? text(p.broadcaster_user_login))
      .filter((n): n is string => n !== null)
      .map((n) => clip(n, 64))
      .slice(0, 10);
    if (others.length > 0) out.sharedWith = others;
  }
  return out;
}

/** Twitch's expires_at, while a train runs. */
function endsAtOf(e: Raw): { endsAt?: number } {
  const at = typeof e.expires_at === "string" ? Date.parse(e.expires_at) : NaN;
  return Number.isFinite(at) && at >= 0 ? { endsAt: at } : {};
}

function hypeTrainOf(e: Raw): HypeTrain | string {
  const trainId = text(e.id);
  if (!trainId) return "no train id";
  const level = int(e.level);
  if (level === null || level < 1) return "no level";
  const total = int(e.total);
  const kind = text(e.type)?.toLowerCase() ?? "";
  return {
    trainId: clip(trainId, 64),
    level,
    total: total !== null && total >= 0 ? total : 0,
    // Twitch's types are regular, treasure, golden_kappa and mythic; one it adds later still passes.
    trainType: TRAIN_TYPE.test(kind) ? kind : "regular",
    shared: e.is_shared_train === true,
  };
}

const points = (value: unknown): number => {
  const n = int(value);
  return n !== null && n >= 0 ? n : 0;
};

const hypeTrainBegin: Mapper = (e) => {
  const t = hypeTrainOf(e);
  if (typeof t === "string") return malformed(t);
  const high = int(e.all_time_high_level);
  return one({
    type: "twitch.hype_train.begin",
    payload: {
      ...t,
      progress: points(e.progress),
      goal: points(e.goal),
      ...hypeTrainShown(e),
      ...endsAtOf(e),
      ...(high !== null && high >= 0 && high <= 1000 ? { allTimeHigh: high } : {}),
    },
  });
};

const hypeTrainProgress: Mapper = (e) => {
  const t = hypeTrainOf(e);
  return typeof t === "string"
    ? malformed(t)
    : one({ type: "twitch.hype_train.progress", payload: { ...t, progress: points(e.progress), goal: points(e.goal), ...hypeTrainShown(e), ...endsAtOf(e) } });
};

const hypeTrainEnd: Mapper = (e) => {
  const t = hypeTrainOf(e);
  return typeof t === "string" ? malformed(t) : one({ type: "twitch.hype_train.end", payload: { ...t, ...hypeTrainShown(e) } });
};

// ---- Ads and moderation ----

const AD_MAX_SECONDS = 600;

const adBreakBegin: Mapper = (e) => {
  const duration = int(e.duration_seconds);
  if (duration === null || duration < 0) return malformed("no duration");
  return one({ type: "twitch.ad_break.started", payload: { durationSeconds: Math.min(duration, AD_MAX_SECONDS), automatic: e.is_automatic === true } });
};

/** Twitch's longest timeout: two weeks. */
const TIMEOUT_MAX_SECONDS = 1_209_600;

const ban: Mapper = (e) => {
  const user = viewer(e, "");
  if (!user) return malformed("no banned user id");
  const permanent = e.is_permanent === true;
  let durationSeconds: number | null = null;
  if (!permanent) {
    const start = Date.parse(text(e.banned_at) ?? "");
    const end = Date.parse(text(e.ends_at) ?? "");
    if (Number.isFinite(start) && Number.isFinite(end) && end >= start) durationSeconds = Math.min(Math.round((end - start) / 1000), TIMEOUT_MAX_SECONDS);
  }
  return one({
    type: "twitch.ban",
    payload: { user, moderator: viewer(e, "moderator_"), reason: message(e.reason), permanent, durationSeconds },
  });
};

// ---- Chat ----

/** Twitch: a /me message's text "begins with \u0001ACTION and ends with \u0001". */
const ACTION_START = "\u0001ACTION ";
const ACTION_END = "\u0001";
const COLOR = /^#[0-9A-Fa-f]{6}$/;
const MAX_FRAGMENTS = 250;

function stripAction(value: string): { text: string; isAction: boolean } {
  const isAction = value.startsWith(ACTION_START) && value.endsWith(ACTION_END) && value.length >= ACTION_START.length + ACTION_END.length;
  return isAction ? { text: value.slice(ACTION_START.length, -ACTION_END.length), isAction } : { text: value, isAction };
}

/** Twitch's fragments, kept to what the chat widget draws; unknown kinds (gif, ...) become text. */
function fragmentsOf(raw: unknown, plain: string, isAction: boolean): ChatFragment[] {
  if (!Array.isArray(raw)) return plain ? [{ type: "text", text: plain }] : [];
  const out: ChatFragment[] = [];
  const pushText = (value: string): void => {
    const last = out[out.length - 1];
    if (last?.type === "text") last.text += value;
    else out.push({ type: "text", text: value });
  };
  for (const item of raw) {
    const f = obj(item);
    const t = typeof f?.text === "string" ? withoutDirection(f.text) : "";
    if (!f || !t) continue;
    const emote = obj(f.emote);
    const cheermote = obj(f.cheermote);
    if (f.type === "emote" && text(emote?.id)) {
      const format = emote?.format;
      out.push({ type: "emote", text: t, id: String(emote?.id), animated: Array.isArray(format) && format.includes("animated") });
    } else if (f.type === "mention") {
      out.push({ type: "mention", text: t });
    } else if (f.type === "cheermote" && text(cheermote?.prefix) && int(cheermote?.bits) !== null && int(cheermote?.tier) !== null) {
      out.push({ type: "cheermote", text: t, prefix: String(cheermote?.prefix).toLowerCase(), bits: Number(cheermote?.bits), tier: Number(cheermote?.tier) });
    } else {
      pushText(t);
    }
  }
  // Twitch says /me fragments hold only the message; strip the wrapper anyway if one slipped in.
  if (isAction) {
    const first = out[0];
    const last = out[out.length - 1];
    if (first?.type === "text" && first.text.startsWith(ACTION_START)) first.text = first.text.slice(ACTION_START.length);
    if (last?.type === "text" && last.text.endsWith(ACTION_END)) last.text = last.text.slice(0, -ACTION_END.length);
  }
  const kept = out.filter((f) => f.text.length > 0);
  if (kept.length > MAX_FRAGMENTS) return plain ? [{ type: "text", text: plain }] : [];
  return kept.map((f) => ({ ...f, text: clip(f.text, MAX_MESSAGE) }));
}

function replyOf(raw: unknown): ChatMessageDisplay["reply"] {
  const r = obj(raw);
  const id = text(r?.parent_message_id);
  if (!r || !id) return null;
  const body = withoutDirection(typeof r.parent_message_body === "string" ? r.parent_message_body : "")
    .replace(/\s+/g, " ")
    .trim();
  return {
    parentMessageId: clip(id, 64),
    userDisplayName: clip(text(r.parent_user_name) ?? text(r.parent_user_login) ?? "", 64),
    // V1 cut the replied-to text to 80 characters with an ellipsis.
    text: body.length <= MAX_REPLY_TEXT ? body : `${clip(body, MAX_REPLY_TEXT - 1)}…`,
  };
}

/** True for a message relayed from another channel in a shared chat session. */
function fromOtherChannel(e: Raw): boolean {
  const source = text(e.source_broadcaster_user_id);
  const home = text(e.broadcaster_user_id);
  return source !== null && home !== null && source !== home;
}

/** The payload of a chat message (or announcement), or why it cannot be read. `badges`: the badges to read roles from. */
function chatPayload(e: Raw, badges: unknown): ChatMessagePayload | { malformed: string } {
  const messageId = text(e.message_id);
  if (!messageId) return { malformed: "no message id" };
  const user = viewer(e, "chatter_");
  if (!user) return { malformed: "no chatter id" };
  const body = obj(e.message);
  if (!body || typeof body.text !== "string") return { malformed: "no message text" };
  const { text: plain, isAction } = stripAction(withoutDirection(body.text));
  const { roles, subTier } = badgeInfo(badges);
  const color = typeof e.color === "string" && COLOR.test(e.color) ? e.color : "";
  return {
    messageId,
    user: subTier ? { ...user, roles, subTier } : { ...user, roles },
    text: clip(plain, MAX_MESSAGE),
    // The chat sender (task 2.4a) marks ShowSteward's own messages.
    fromShowSteward: false,
    display: {
      color,
      isAction,
      fragments: fragmentsOf(body.fragments, clip(plain, MAX_MESSAGE), isAction),
      reply: replyOf(e.reply),
      ...displayBadges(e, badges),
      // https://dev.twitch.tv/docs/eventsub/reference/chat: message_type "channel_points_highlighted".
      ...(e.message_type === "channel_points_highlighted" ? { pointsHighlight: true as const } : {}),
    },
  };
}

/**
 * A chat message, also used for announcements (channel.chat.notification has the same fields).
 * Messages from other channels in a shared chat are never events (D-35): no command, rule, alert,
 * points, counter or viewer record ever sees them. The shared chat module shows them in the chat
 * panel by itself (readOtherChannelLine).
 */
function chatLine(e: Raw): MapResult {
  if (fromOtherChannel(e)) return ignored("a message from another channel in a shared chat");
  const payload = chatPayload(e, e.badges);
  return "malformed" in payload ? malformed(payload.malformed) : one({ type: "chat.message", payload });
}

/** A message relayed from another channel in Twitch's shared chat (D-35), with that channel. */
export interface OtherChannelLine {
  source: { id: string; login: string; name: string };
  payload: ChatMessagePayload;
}

/**
 * Reads a channel.chat.message (or a shared_chat_announcement notice) that came from another
 * channel in a shared chat, for the chat panel and the overlay's chat box only. Null when it came
 * from this channel, or cannot be read. Roles come from the badges the viewer has in their own
 * channel (source_badges) when Twitch sends them.
 */
export function readOtherChannelLine(event: unknown): OtherChannelLine | null {
  const e = obj(event);
  if (!e || !fromOtherChannel(e)) return null;
  const id = text(e.source_broadcaster_user_id)!;
  const name = text(e.source_broadcaster_user_name)?.trim() || null;
  const login = text(e.source_broadcaster_user_login)?.trim().toLowerCase() || name?.toLowerCase() || id;
  const payload = chatPayload(e, Array.isArray(e.source_badges) ? e.source_badges : e.badges);
  if ("malformed" in payload) return null;
  return { source: { id: clip(id, 64), login: clip(login, 64), name: clip(name ?? login, 64) }, payload };
}

const chatMessage: Mapper = (e) => chatLine(e);

// ---- Decision record 38: five shared chat moments, shout-outs in, channel updates, creator goals ----

const MAX_STREAK = 100_000;
const MAX_BADGE = 100_000_000;
const MAX_GOAL = 1_000_000_000;
const MAX_TITLE = 140;

/** The chatter who shared the moment; an anonymous chatter shares nothing ShowSteward can name. */
const chatter = (e: Raw): ViewerRef | null => (e.chatter_is_anonymous === true ? null : viewer(e, "chatter_"));
const noticeText = (e: Raw): string => message(obj(e.message)?.text);
/** A gifter named in a notice, or null when anonymous. */
const gifterIn = (body: Raw): ViewerRef | null => (body.gifter_is_anonymous === true ? null : viewer(body, "gifter_"));

/** The chat notices that are a viewer sharing a moment (each its own alert). */
const SHARED_NOTICES: Readonly<Record<string, Mapper>> = {
  watch_streak: (e) => {
    const user = chatter(e);
    const body = obj(e.watch_streak);
    const streak = int(body?.streak_count);
    if (!user) return malformed("no chatter");
    if (streak === null || streak < 1) return malformed("no streak count");
    const points = int(body?.channel_points_awarded);
    return one({
      type: "twitch.watch_streak",
      payload: { user, streak: Math.min(streak, MAX_STREAK), pointsAwarded: points !== null && points >= 0 ? points : null, message: noticeText(e) },
    });
  },
  gift_paid_upgrade: (e) => {
    const user = chatter(e);
    if (!user) return malformed("no chatter");
    const body = obj(e.gift_paid_upgrade) ?? {};
    // Twitch does not say the tier of the sub they now pay for; the subscriber badge does, else tier 1.
    const tier = badgeInfo(e.badges).subTier ?? 1;
    return one({ type: "twitch.sub.upgraded", payload: { user, kind: "gift", tier, gifter: gifterIn(body) } });
  },
  prime_paid_upgrade: (e) => {
    const user = chatter(e);
    if (!user) return malformed("no chatter");
    const body = obj(e.prime_paid_upgrade);
    const tier = body?.sub_tier !== undefined ? tierOf(body.sub_tier) : (badgeInfo(e.badges).subTier ?? 1);
    return one({ type: "twitch.sub.upgraded", payload: { user, kind: "prime", tier, gifter: null } });
  },
  pay_it_forward: (e) => {
    const user = chatter(e);
    if (!user) return malformed("no chatter");
    const body = obj(e.pay_it_forward) ?? {};
    return one({ type: "twitch.pay_it_forward", payload: { user, gifter: gifterIn(body), recipient: viewer(body, "recipient_") } });
  },
  bits_badge_tier: (e) => {
    const user = chatter(e);
    const badge = int(obj(e.bits_badge_tier)?.tier);
    if (!user) return malformed("no chatter");
    if (badge === null || badge < 1) return malformed("no badge tier");
    return one({ type: "twitch.bits_badge", payload: { user, badge: Math.min(badge, MAX_BADGE), message: noticeText(e) } });
  },
  modiversary: (e) => {
    const user = chatter(e);
    const months = int(obj(e.modiversary)?.months);
    if (!user) return malformed("no chatter");
    if (months === null || months < 1) return malformed("no months");
    return one({ type: "twitch.mod_anniversary", payload: { user, months: Math.min(months, 10_000) } });
  },
};

const shoutoutReceive: Mapper = (e) => {
  const user = viewer(e, "from_broadcaster_");
  if (!user) return malformed("no channel");
  const viewers = int(e.viewer_count);
  return one({ type: "twitch.shoutout.received", payload: { user, viewers: viewers !== null && viewers >= 0 ? Math.min(viewers, 10_000_000) : 0 } });
};

/**
 * channel.update gives only the new title and category. What they were before, and so what
 * changed, is filled in by twitch-events.ts, which remembers them (channel-memory.ts).
 */
const channelUpdate: Mapper = (e) => {
  if (typeof e.title !== "string") return malformed("no title");
  const id = typeof e.category_id === "string" ? e.category_id.slice(0, 64) : "";
  const name = typeof e.category_name === "string" ? clip(e.category_name, 200) : "";
  return one({
    type: "twitch.channel.updated",
    payload: { title: clip(e.title, MAX_TITLE), category: { id, name }, oldTitle: null, oldCategory: null, titleChanged: true, categoryChanged: true },
  });
};

type GoalEventType = "twitch.goal.begin" | "twitch.goal.progress" | "twitch.goal.end";

const goalEvent =
  (type: GoalEventType): Mapper =>
  (e) => {
    const goalId = text(e.id);
    const goalType = twitchGoalType(e.type);
    if (!goalId) return malformed("no goal id");
    if (!goalType) return ignored(`a "${String(e.type).slice(0, 40)}" goal`);
    const amount = (value: unknown): number => Math.min(Math.max(int(value) ?? 0, 0), MAX_GOAL);
    const goal = {
      goalId: goalId.slice(0, 64),
      goalType,
      description: typeof e.description === "string" ? clip(e.description, 200) : "",
      current: amount(e.current_amount),
      target: amount(e.target_amount),
    };
    if (type === "twitch.goal.end") return one({ type, payload: { ...goal, achieved: e.is_achieved === true } });
    return one({ type, payload: goal });
  };

/**
 * `channel.chat.notification` kinds. Announcements become events (a chat message a moderator
 * highlighted), and so do the moments viewers share. Subs, gifts and raids are not mapped here: they arrive as their own
 * channel.* events, and mapping both would raise two alerts (V1 likewise read chat notices only
 * when EventSub was not running). The rest have no catalogue event yet.
 */
export const NOTICE_HANDLING: Readonly<Record<string, string>> = {
  announcement: "chat.message",
  sub: "ignored: alerted from channel.subscribe",
  resub: "ignored: alerted from channel.subscription.message",
  sub_gift: "pairs channel.subscription.gift with channel.subscribe, which raise the alert",
  community_sub_gift: "ignored: alerted from channel.subscription.gift",
  raid: "ignored: alerted from channel.raid",
  gift_paid_upgrade: "twitch.sub.upgraded",
  prime_paid_upgrade: "twitch.sub.upgraded",
  pay_it_forward: "twitch.pay_it_forward",
  unraid: "ignored: no catalogue event",
  bits_badge_tier: "twitch.bits_badge",
  charity_donation: "ignored: alerted from channel.charity_campaign.donate",
  watch_streak: "twitch.watch_streak",
  modiversary: "twitch.mod_anniversary",
  gifted_drops_summary: "ignored: no catalogue event",
  "shared_chat_*": "ignored: another channel in a shared chat",
  unknown: "ignored: Twitch does not say what it is",
};

/** Fields checked against https://dev.twitch.tv/docs/eventsub/reference/chat, 2026-12-19. Without a recipient it says nothing. */
function giftNotice(e: Raw): MapResult {
  if (fromOtherChannel(e)) return ignored("a gift in another channel in a shared chat");
  const body = obj(e.sub_gift);
  const recipientId = text(body?.recipient_user_id);
  if (!body || !recipientId) return ignored("a gift notice without a recipient");
  return { status: "mapped", outputs: [{ kind: "gift-notice", gifter: chatter(e), recipientId, inBatch: text(body.community_gift_id) !== null }] };
}

const chatNotification: Mapper = (e, context) => {
  const kind = text(e.notice_type);
  if (!kind) return malformed("no notice type");
  const shared = SHARED_NOTICES[kind];
  if (shared) return shared(e, context);
  if (kind === "sub_gift") return giftNotice(e);
  if (kind !== "announcement") {
    return ignored(kind.startsWith("shared_chat_") ? "a shared chat notice" : `a "${kind.slice(0, 40)}" chat notice`);
  }
  if (e.chatter_is_anonymous === true) return ignored("an anonymous announcement");
  // D-05: drawn highlighted in Twitch's colour for it. announcement.color is "" when sent without one.
  const result = chatLine(e);
  if (result.status !== "mapped") return result;
  for (const output of result.outputs)
    if (output.kind === "event" && output.event.type === "chat.message" && output.event.payload.display)
      output.event.payload.display.announcement = { colour: announcementColour(obj(e.announcement)?.color) };
  return result;
};

const messageDelete: Mapper = (e) => {
  const messageId = text(e.message_id);
  const user = viewer(e, "target_");
  if (!messageId) return malformed("no message id");
  if (!user) return malformed("no target user id");
  return one({ type: "chat.message.deleted", payload: { messageId, user } });
};

const chatClear: Mapper = () => one({ type: "chat.cleared", payload: {} });

const clearUserMessages: Mapper = (e) => {
  const user = viewer(e, "target_");
  return user ? one({ type: "chat.user.cleared", payload: { user } }) : malformed("no target user id");
};

/** Read by the donations module (donations/twitch-charity.ts), which publishes "donation.received" for a donation. */
const charityCampaign: Mapper = () => ignored("read by the donations module");

/** Every EventSub type and version this module reads (see eventsub DEFAULT_SUBSCRIPTIONS). */
const MAPPERS: Readonly<Record<string, Mapper>> = {
  "channel.follow@2": follow,
  "channel.subscribe@1": subscribe,
  "channel.subscription.gift@1": subscriptionGift,
  "channel.subscription.message@1": subscriptionMessage,
  "channel.bits.use@1": bitsUse,
  "channel.raid@1": raid,
  "channel.channel_points_custom_reward_redemption.add@1": redemptionAdd,
  "channel.channel_points_custom_reward_redemption.update@1": redemptionUpdate,
  "channel.channel_points_automatic_reward_redemption.add@2": builtinReward,
  "channel.hype_train.begin@2": hypeTrainBegin,
  "channel.hype_train.progress@2": hypeTrainProgress,
  "channel.hype_train.end@2": hypeTrainEnd,
  "channel.ad_break.begin@1": adBreakBegin,
  "channel.ban@1": ban,
  "channel.chat.message@1": chatMessage,
  "channel.chat.notification@1": chatNotification,
  "channel.chat.message_delete@1": messageDelete,
  "channel.chat.clear@1": chatClear,
  "channel.chat.clear_user_messages@1": clearUserMessages,
  "channel.shoutout.receive@1": shoutoutReceive,
  "channel.update@2": channelUpdate,
  "channel.goal.begin@1": goalEvent("twitch.goal.begin"),
  "channel.goal.progress@1": goalEvent("twitch.goal.progress"),
  "channel.goal.end@1": goalEvent("twitch.goal.end"),
  "channel.charity_campaign.donate@1": charityCampaign,
  "channel.charity_campaign.start@1": charityCampaign,
  "channel.charity_campaign.progress@1": charityCampaign,
  "channel.charity_campaign.stop@1": charityCampaign,
};

/** The EventSub type and version pairs this module reads, as "type@version". */
export const SUPPORTED_EVENTSUB_TYPES: readonly string[] = Object.keys(MAPPERS);

export function mapTwitchEvent(type: string, version: string, event: unknown, context: MapContext = { channelUserId: null }): MapResult {
  const mapper = MAPPERS[`${type}@${version}`];
  if (!mapper) return { status: "unsupported" };
  const raw = obj(event);
  return raw ? mapper(raw, context) : malformed("no event object");
}
