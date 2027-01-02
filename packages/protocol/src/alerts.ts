/**
 * Alerts as windows see them (mock-ups S-09 Alerts list, S-10 alert editor, S-11 variations): the
 * alert types, and the shapes behind the `alerts.*` methods. Every alert is a rule of kind "alert"
 * in the Core's rule store (decision record 4); the Core's alerts module (packages/core/src/alerts)
 * turns the form below into that rule and back, and checks every value.
 *
 * As with commands.ts: results are what the Core saved, in normal form; params are checked for
 * shape and size only, and the Core answers a bad value with a sentence a streamer can read.
 */
import { z } from "zod";
import { ALL_ALERT_KEYS, ANIMATION_GROUP_LABELS, DONOR_ALERT_KEYS, WISHLIST_ALERT_KEY, type AnyAlertKey, type AnimationGroup } from "./animation-catalogue.js";
import { ANIMATION_GROUPS, ANIMATION_LANES, ANIMATION_PLAY_LIMITS, animationIdSchema, animationPlayCardSchema, assetIdSchema } from "./animation.js";
import { ASSET_LIMITS, STREAM_SAFETY } from "./assets.js";
import { CATCH_UP_EVENT, CATCH_UP_VARIABLE_WORDS } from "./catch-up.js";
import { DONATION_EVENTS, WISHLIST_WORDINGS, type WishlistWording } from "./donation-services.js";
import { variationNumberSchema } from "./overlay-player.js";
import { POINTS_EVENTS } from "./points-on-stream.js";
import { BIG_HEIST_EVENT_SAMPLE, SLOTS_JACKPOT_EVENT_SAMPLE } from "./points-overlay.js";
import { alertReadAloudSchema } from "./read-aloud.js";
import { TEXT_ICONS } from "./text-icons.js";
import type { AmountField } from "./rules.js";

export const ALERTS_LIMITS = {
  /** S-11: ordered variations per alert. */
  maxVariations: 20,
  /** S-10: a main or second line. */
  maxLineLength: 200,
  /** S-10 "Set a time". */
  minDurationMs: ANIMATION_PLAY_LIMITS.minDurationMs,
  maxDurationMs: ANIMATION_PLAY_LIMITS.maxDurationMs,
  /** Largest amount a variation can name (bits, gifts, months or money). */
  maxAmount: 1_000_000_000,
} as const;

/**
 * O-02: an alert that plays at its animation's own length stays a little longer when the viewer's message on it is
 * long, so it can be read. The animation's own time covers the first `freeWords`; each word after adds
 * `msPerWord` (about 200 words a minute, a comfortable reading pace), up to `maxExtraMs`: the card shows three
 * lines at most, so a longer message is trimmed and has no more to read. A set time (S-10) is kept as set. Read
 * aloud is the same either way: its reading waits for the animation to end, then holds the next alert until it is
 * read (decision record 40), so the time added here is for eyes only and never cut short by it.
 */
export const ALERT_READING = { freeWords: 15, msPerWord: 300, maxExtraMs: 6000 } as const;

/** How much longer an alert stays for `message`, by ALERT_READING. */
export function readingExtraMs(message: string): number {
  const words = message.trim() === "" ? 0 : message.trim().split(/\s+/).length;
  return Math.min(ALERT_READING.maxExtraMs, Math.max(0, words - ALERT_READING.freeWords) * ALERT_READING.msPerWord);
}

/** What an alert's variations are split by (S-11). "per-reward" is set on each reward (S-14), not here. */
export const VARIATION_BASES = ["bits", "gifts", "tier", "months", "money", "per-reward", "streak"] as const;
export type VariationBasis = (typeof VARIATION_BASES)[number];
/** A basis with a number to compare: what S-11's lines and "Try an amount" are about. */
export type AmountBasis = Exclude<VariationBasis, "per-reward">;

/** The sample that puts `amount` where an alert split by `basis` reads it. A new basis must be added here to build. */
export function amountSample(basis: AmountBasis, amount: number): AlertSample {
  const whole = Math.max(1, Math.round(amount));
  switch (basis) {
    case "bits":
    case "gifts":
      return { amount: whole };
    case "money":
      return { amount };
    case "tier":
      return { tier: Math.min(3, whole) as 1 | 2 | 3 };
    case "months":
      return { months: whole };
    case "streak":
      return { streak: whole };
  }
}

/** An amount a variation fits, for trying it: its lowest, or its highest when that is 0. */
export const amountFitting = (v: { min: number; max: number | null }): number => (v.min > 0 ? v.min : (v.max ?? 1));

/** The words for a text variable a window offers as a chip (S-10 "Click to insert"). */
export const ALERT_VARIABLE_WORDS: Readonly<Record<string, string>> = {
  // The catch-up's own (its {bits} is overridden below by the cheer's words; alertVariableWords gives it its own).
  ...CATCH_UP_VARIABLE_WORDS,
  user: "The viewer's name",
  amount: "Bits, subs gifted or money, depending on the alert",
  months: "Months subscribed",
  message: "What the viewer wrote",
  tier: 'Their sub tier, as "Tier 1"',
  count: "How many subs were gifted",
  bits: "Bits cheered",
  viewers: "Viewers in the raid",
  currency: "The money's currency, such as GBP",
  recipient: "Who received a single gifted sub",
  reward: "The reward's name",
  input: "What the viewer typed for the reward",
  level: "The Hype Train's level",
  // Decision record 38's alerts (S-10-streak).
  streak: "How many streams in a row they have watched",
  kind: 'Which sub was upgraded: "gifted sub" or "Prime sub"',
  gifter: "Who gave them the gifted sub",
  badge: "The bits badge they reached, such as 1,000",
  // Decision record 40 (O-20): one Hype Train row, two alerts.
  train: '"Hype Train" as it starts, "Hype Train ended", or "New Hype Train record"',
  train_big: '"All aboard!" as it starts, then the level it reached',
  train_note: "What to do as it starts, then who to thank",
  top: "The top cheerer and top gifter, as Twitch names them",
  // Decision record 51: donations and what else donors pay for (O-22).
  service: "Where it came from, such as Ko-fi",
  charity: "The charity it went to; blank when it went to you",
  coffees: "How many coffees, on Buy Me a Coffee; blank on any other service",
  items: "How many things they bought",
  // Gap fixes 2026-12-22: Twitch's own rewards and Power-ups.
  emote: "The emote unlocked, changed or made giant",
  power_up: 'Which Power-up, such as "Gigantify an emote"',
  // Decision record 65: Gift to chat.
  item: "What they bought",
  // Decision record 60: the big wins (S-10-wins).
  won: "What they won",
  bet: "What they bet",
  crew: "How many got away",
  winners: "The names of those who got away",
};

/**
 * The Wishlist gift alert's four wordings (decision 110), in the order its page and "What to test" have them: each is one
 * sentence the streamer can change. `lead` is who or what it is about, which is its big line (wordingLines).
 */
export const ALERT_WORDINGS: Readonly<Record<WishlistWording, { readonly label: string; readonly words: string; readonly lead: "user" | "item" }>> = {
  gift: { label: "A gift", words: "{user} bought you {item}", lead: "user" },
  surprise: { label: "A surprise gift", words: "{user} sent a surprise gift", lead: "user" },
  "chip-in": { label: "Chipping in", words: "{user} put {amount} towards {item}", lead: "user" },
  funded: { label: "Fully funded", words: "{item} is fully funded", lead: "item" },
};

/** A wording on a card: who or what it is about as the big line with the rest under it, or the whole sentence where it begins with something else. */
export function wordingLines(sentence: string, lead: "user" | "item"): { title: string; second: string } {
  const name = `{${lead}}`;
  const words = sentence.trim();
  const rest = words.startsWith(`${name} `) ? words.slice(name.length + 1).trim() : "";
  if (rest !== "" && !rest.includes(name)) return { title: name, second: rest };
  return words.includes(name) && words !== name ? { title: name, second: words } : { title: words, second: "" };
}
/** The sentence back from its lines; null when they aren't a wording's. */
export function wordingOf({ title, second }: { title: string; second: string }, lead: "user" | "item"): string | null {
  const name = `{${lead}}`;
  if (second === "") return title;
  if (title !== name) return null;
  return second.includes(name) ? second : `${name} ${second}`;
}

/** Sample values for tests and previews (S-10 "Sample viewer"); each alert type uses the ones it has. */
export interface AlertSample {
  user?: string;
  /** Bits (cheer), subs gifted (gift) or money (donation). */
  amount?: number;
  message?: string;
  months?: number;
  tier?: 1 | 2 | 3;
  viewers?: number;
  /** Donations: a three-letter code such as GBP. */
  currency?: string;
  reward?: string;
  level?: number;
  /** Watch streak: streams in a row. */
  streak?: number;
  /** Bits badge: the badge reached (1000, 10000, ...). */
  badge?: number;
  /** Sub upgrade and pay it forward: who gave the first gift. */
  gifter?: string;
  /** Sub upgrade: which kind. */
  kind?: "gift" | "prime";
  /** Membership: the tier's own name. */
  tierName?: string;
  /** Shop order: how many things. Gift to chat: how many gifts. */
  items?: number;
  /** Wishlist gift: what was bought, which of its four wordings it is, and whether one that is fully funded is a surprise. */
  item?: string;
  wording?: WishlistWording;
  surprise?: boolean;
  /** Slots jackpot and Big heist (decision record 60): what was won ({won}). */
  won?: number;
  /** Slots jackpot: what was bet ({bet}). */
  bet?: number;
  /** Big heist: how many got away ({crew}). */
  crew?: number;
  /** Big heist: who got away, as words ({winners}). */
  winners?: string;
  /** Slots jackpot and Big heist: the currency's name, such as Coins ({currency}). Not a three-letter code. */
  points?: string;
}

/** The icons S-09 shows beside each alert: the text icons, decision record 38's calendar, arrow and shield, and decision record 51's parcel and pen. */
export const ALERT_ICONS = [...TEXT_ICONS, "calendar", "up", "shield", "package", "edit", "dice", "users"] as const;
export type AlertIcon = (typeof ALERT_ICONS)[number];

export interface AlertTypeInfo {
  readonly key: AnyAlertKey;
  /** S-09 "When this happens": "Cheer". */
  readonly label: string;
  /** S-09's small line: "Bits cheered in chat". */
  readonly summary: string;
  /** S-10's line under the heading: "Plays when someone cheers bits in chat." */
  readonly plays: string;
  readonly icon: AlertIcon;
  /** The event types that play it. The first is the one a test uses. */
  readonly events: readonly string[];
  /** False when ShowSteward cannot receive its events yet; `problem` says why (it can still be tested when the event has a sample). */
  readonly supported: boolean;
  readonly problem: string | null;
  readonly variationBy: VariationBasis | null;
  /** Variables its lines can use (S-10 chips), by name without braces. */
  readonly variables: readonly string[];
  /** On or off when ShowSteward adds it (S-09: Hype Train starts off). */
  readonly startsOn: boolean;
  /** The sample S-10 starts with. */
  readonly sample: Readonly<AlertSample>;
  /**
   * Its own main and second lines, when they are not its animation's (decision records 38 and 51's
   * alerts, which play an animation made for another alert). Absent: the animation's own words.
   * `title`: its own big line too (a membership's tier, where a donation has its amount).
   */
  readonly lines?: { readonly main: string; readonly second: string; readonly title?: string };
  /** It has the four wordings of ALERT_WORDINGS in place of a second line. */
  readonly wordings?: true;
  /** The smallest amount that plays it (O-16: watch streaks start from 5 streams), on its `variationBy` number. Absent: any. */
  readonly minAmount?: number;
  /**
   * An alert's "Only from" (S-10; decision records 60 and 92): the event number it compares, what a new alert starts
   * with, and the smallest the streamer may set. `start` null: it may be left empty, which is any amount. Absent: none.
   */
  readonly onlyFor?: { readonly field: AmountField; readonly start: number | null; readonly min: number };
}

/** The name a new copy's viewer points start with (decision record 60): what S-09 and S-10 say until the streamer renames it. */
const DEFAULT_POINTS_NAME = "Coins";

/** Big heist's summary (S-09) and line (S-10), in the heist's currency. */
function bigHeistWords(currency: string): { summary: string; plays: string } {
  return {
    summary: `A heist crew takes home a lot of ${currency}`,
    plays: `Plays when a heist crew takes home a lot of ${currency} between them, after the heist card shows who got away.`,
  };
}

/** The alerts S-09 lists, in its order. */
export const ALERT_TYPES: readonly AlertTypeInfo[] = [
  {
    key: "follow",
    label: "Follow",
    summary: "Someone follows the channel",
    plays: "Plays when someone follows the channel.",
    icon: "heart",
    events: ["twitch.follow"],
    supported: true,
    problem: null,
    variationBy: null,
    variables: ["user"],
    startsOn: true,
    sample: { user: "mossy_owl" },
  },
  {
    key: "subscription",
    label: "Subscription",
    summary: "A new sub, any tier",
    plays: "Plays when someone subscribes, at any tier. Gifted subs play the Gift subs alert instead.",
    icon: "star",
    events: ["twitch.sub"],
    supported: true,
    problem: null,
    variationBy: "tier",
    variables: ["user", "tier"],
    startsOn: true,
    sample: { user: "Rookwood", tier: 1 },
  },
  {
    key: "resub",
    label: "Resub",
    summary: "Someone shares their resub message",
    plays: "Plays when someone shares their resub message.",
    icon: "repeat",
    events: ["twitch.resub"],
    supported: true,
    problem: null,
    variationBy: "months",
    variables: ["user", "months", "tier", "message"],
    startsOn: true,
    sample: { user: "Rookwood", months: 7, tier: 1, message: "seven months of cosy builds" },
  },
  {
    key: "gift",
    label: "Gift subs",
    summary: "One or more subs gifted",
    plays: "Plays once for each gift, however many subs are in it.",
    icon: "gift",
    events: ["twitch.gift.batch", "twitch.gift.single"],
    supported: true,
    problem: null,
    variationBy: "gifts",
    variables: ["user", "amount", "count", "tier", "recipient"],
    startsOn: true,
    sample: { user: "alexplays", amount: 5, tier: 1 },
  },
  {
    key: "cheer",
    label: "Cheer",
    summary: "Bits cheered in chat",
    plays: "Plays when someone cheers bits in chat.",
    icon: "zap",
    events: ["twitch.cheer"],
    supported: true,
    problem: null,
    variationBy: "bits",
    variables: ["user", "amount", "bits", "message"],
    startsOn: true,
    sample: { user: "alexplays", amount: 250, message: "for the creeper's funeral" },
    onlyFor: { field: "bits", start: null, min: 1 },
  },
  {
    key: "raid",
    label: "Raid",
    summary: "Another channel raids you",
    plays: "Plays when another channel raids you.",
    icon: "send",
    events: ["twitch.raid"],
    supported: true,
    problem: null,
    variationBy: null,
    variables: ["user", "viewers"],
    startsOn: true,
    sample: { user: "BlockByBlockBea", viewers: 42 },
    onlyFor: { field: "viewers", start: null, min: 1 },
  },
  {
    key: "donation",
    label: "Donation",
    summary: "Ko-fi, Tiltify, DonorDrive, Twitch charity, StreamElements, Streamlabs, Fourthwall and Buy Me a Coffee",
    plays: "Plays when someone donates through a connected service.",
    icon: "dollar",
    events: ["donation.received"],
    supported: true,
    problem: null,
    variationBy: "money",
    variables: ["user", "amount", "currency", "message", "service", "charity", "coffees"],
    startsOn: true,
    sample: { user: "DeeDeeBricks", amount: 5, currency: "GBP", message: "for the nether fund" },
    onlyFor: { field: "amount", start: null, min: 0.01 },
  },
  // ---- Decision record 51: what else donors pay for (O-22) ----
  {
    key: "membership",
    label: "Membership",
    summary: "Someone starts a membership on Ko-fi, Patreon, Fourthwall or Buy Me a Coffee",
    plays: "Plays when someone starts a membership on Ko-fi, Patreon, Fourthwall or Buy Me a Coffee. Renewals are listed in Activity, without an alert.",
    icon: "star",
    events: ["donation.membership"],
    supported: true,
    problem: null,
    variationBy: "money",
    variables: ["user", "tier", "amount", "message", "service"],
    startsOn: true,
    sample: { user: "DeeDeeBricks", tierName: "Gold", amount: 4, currency: "GBP", message: "happy to help" },
    lines: { main: "{user} became a member", title: "{tier}", second: '"{message}"' },
  },
  {
    key: "shop-order",
    label: "Shop order",
    summary: "Someone buys from your Ko-fi, Fourthwall or Buy Me a Coffee shop",
    plays: "Plays when someone buys from your Ko-fi, Fourthwall or Buy Me a Coffee shop.",
    icon: "package",
    events: ["donation.shop_order"],
    supported: true,
    problem: null,
    variationBy: "money",
    variables: ["user", "items", "amount", "message", "service"],
    startsOn: true,
    sample: { user: "DeeDeeBricks", items: 2, amount: 12, currency: "GBP", message: "love the stickers" },
    lines: { main: "{user} bought {items|something|# things}", second: "from the {service} shop" },
  },
  {
    key: "commission",
    label: "Commission",
    summary: "Someone commissions you on Ko-fi or Buy Me a Coffee",
    plays: "Plays when someone commissions you on Ko-fi or Buy Me a Coffee.",
    icon: "edit",
    events: ["donation.commission"],
    supported: true,
    problem: null,
    variationBy: "money",
    variables: ["user", "amount", "message", "service"],
    startsOn: true,
    sample: { user: "DeeDeeBricks", amount: 30, currency: "GBP", message: "a pixel portrait, please" },
    lines: { main: "{user} commissioned", second: '"{message}"' },
  },
  // Decision record 65: gifts a viewer bought for chat on Fourthwall. Fourthwall runs the draw.
  {
    key: "chat-gift",
    label: "Gift to chat",
    summary: "Someone buys gifts for chat on Fourthwall",
    plays: "Plays when someone buys gifts for your chat on Fourthwall. Fourthwall runs the draw for who gets them.",
    icon: "gift",
    events: ["donation.chat_gift"],
    supported: true,
    problem: null,
    variationBy: "money",
    variables: ["user", "count", "item", "amount", "service"],
    startsOn: true,
    sample: { user: "DeeDeeBricks", amount: 150, currency: "GBP", items: 5 },
    lines: { main: "{user} gifted {count|a gift|# gifts} to chat", second: "{item}" },
  },
  // Decision 110: a gift from the streamer's wishlist, which is no payment: it has no sizes by amount and no "Only from".
  {
    key: "wishlist-gift",
    label: "Wishlist gift",
    summary: "Someone buys you a gift on Throne, or pays towards one on Buy Me a Coffee",
    plays: "Plays when someone buys you a gift on Throne, when someone chips in for one there or on Buy Me a Coffee, and when one is fully funded.",
    icon: "gift",
    events: [DONATION_EVENTS["wishlist-gift"], DONATION_EVENTS["wishlist-chip-in"], DONATION_EVENTS["wishlist-funded"]],
    supported: true,
    problem: null,
    variationBy: null,
    variables: ["user", "item", "amount", "service"],
    startsOn: true,
    sample: { user: "Kettle_Kat", item: "Microphone arm", amount: 5, currency: "GBP" },
    lines: { main: "Wishlist gift", second: "" },
    wordings: true,
  },
  {
    key: "reward",
    label: "Channel reward",
    summary: "A viewer spends channel points",
    plays: "Plays when a viewer redeems a channel point reward.",
    icon: "award",
    events: ["twitch.reward.redeemed"],
    supported: true,
    problem: null,
    variationBy: "per-reward",
    variables: ["user", "reward", "input"],
    startsOn: true,
    sample: { user: "mossy_owl", reward: "Hydrate", message: "time for a drink" },
  },
  {
    key: "hype-train",
    label: "Hype Train",
    summary: "Starts and ends; each level shows on the hype train bar",
    plays: "Plays when a Hype Train starts and when it ends. Each new level shows on the hype train bar, with no alert of its own.",
    icon: "sparkle",
    // From Twitch's channel.hype_train.begin and .end (decision record 40: a level-up plays no alert;
    // the hype train bar, O-19, shows it).
    events: ["twitch.hype_train.begin", "twitch.hype_train.end"],
    supported: true,
    problem: null,
    variationBy: null,
    variables: ["train", "train_big", "train_note", "level", "top"],
    startsOn: false,
    sample: { level: 3 },
  },
  {
    key: "catch-up",
    label: "Catch-up",
    summary: "Held alerts, all in one",
    plays: 'Plays when you let held alerts play with "Catch up in one". It names every kind of event once, with how many, and thanks the people behind them.',
    icon: "history",
    events: [CATCH_UP_EVENT],
    supported: true,
    problem: null,
    variationBy: null,
    variables: ["summary", "names", "total", "followers", "subs", "giftedSubs", "bits", "donations", "wishlistGifts"],
    startsOn: true,
    sample: {},
  },
  // ---- Decision record 38: five more kinds of chat notification (S-09, S-10-streak, O-16) ----
  {
    key: "watch-streak",
    label: "Watch streak",
    summary: "Someone shares a watch streak in chat",
    plays: "Plays when a viewer shares their watch streak in chat: how many of your streams in a row they have watched.",
    icon: "calendar",
    events: ["twitch.watch_streak"],
    supported: true,
    problem: null,
    variationBy: "streak",
    variables: ["user", "streak", "message"],
    startsOn: true,
    sample: { user: "mossy_owl", streak: 5, message: "never missing the cosy builds" },
    minAmount: 5,
  },
  {
    key: "sub-upgrade",
    label: "Sub upgrade",
    summary: "A gifted or Prime sub becomes a paid one",
    plays: "Plays when someone keeps a gifted sub going, or turns a Prime sub into a paid one.",
    icon: "up",
    events: ["twitch.sub.upgraded"],
    supported: true,
    problem: null,
    variationBy: null,
    variables: ["user", "kind", "tier", "gifter"],
    startsOn: true,
    sample: { user: "Kettle_Kat", kind: "gift", tier: 1, gifter: "alexplays" },
    lines: { main: "Upgraded their {kind}", second: "now a {tier} sub" },
  },
  {
    key: "pay-it-forward",
    label: "Pay it forward",
    summary: "Someone who was gifted a sub gifts one on",
    plays: "Plays when someone who was gifted a sub gifts one on. The gift itself plays the Gift subs alert too.",
    icon: "gift",
    events: ["twitch.pay_it_forward"],
    supported: true,
    problem: null,
    variationBy: null,
    variables: ["user", "gifter", "recipient"],
    startsOn: false,
    sample: { user: "Rookwood", gifter: "tin_can_tom" },
    lines: { main: "Paying it forward", second: "passed on {gifter}'s gift sub" },
  },
  {
    key: "bits-badge",
    label: "Bits badge",
    summary: "Someone shares a new bits badge in chat",
    plays: "Plays when someone shares a new bits badge in chat. The cheer that earned it plays the Cheer alert too.",
    icon: "award",
    events: ["twitch.bits_badge"],
    supported: true,
    problem: null,
    variationBy: null,
    variables: ["user", "badge", "message"],
    startsOn: false,
    sample: { user: "tin_can_tom", badge: 10_000 },
    lines: { main: "New bits badge · {badge}", second: "{message}" },
  },
  {
    key: "mod-anniversary",
    label: "Mod anniversary",
    summary: "A mod shares how long they have modded for you",
    plays: "Plays when a moderator shares in chat how long they have modded for you.",
    icon: "shield",
    events: ["twitch.mod_anniversary"],
    supported: true,
    problem: null,
    variationBy: "months",
    variables: ["user", "months"],
    startsOn: true,
    sample: { user: "PixelWarden", months: 24 },
    lines: { main: "Moderator for {months|# month|# months}", second: "thank you for keeping chat cosy" },
  },
  // ---- Gap fixes 2026-12-22: Twitch's own rewards and Power-ups (S-09-builtin), each the look of the alert it is a kind of ----
  {
    key: "twitch-reward",
    label: "Twitch's own reward",
    summary: "Highlight my message, an emote unlock and the like",
    plays:
      "Plays when a viewer spends channel points on one of Twitch's own rewards, such as Highlight my message or an emote unlock. Your own rewards play Channel reward.",
    icon: "award",
    events: ["twitch.reward.builtin"],
    supported: true,
    problem: null,
    variationBy: null,
    variables: ["user", "reward", "input", "emote"],
    startsOn: true,
    sample: { user: "mossy_owl", reward: "Highlight my message", message: "the castle is load-bearing" },
    lines: { main: "Used {reward}", second: "{input}{emote}" },
  },
  {
    key: "power-up",
    label: "Power-up",
    summary: "Bits spent on one of Twitch's Power-ups",
    plays:
      "Plays when someone spends bits on one of Twitch's Power-ups: message effects, an on-screen celebration or a gigantified emote. Cheers play the Cheer alert.",
    icon: "zap",
    events: ["twitch.power_up"],
    supported: true,
    problem: null,
    variationBy: "bits",
    variables: ["user", "power_up", "bits", "amount", "emote", "message"],
    startsOn: true,
    sample: { user: "alexplays", amount: 100, message: "" },
    lines: { main: "{power_up} · {bits|# bit|# bits}", second: "{message}" },
  },
  // ---- Decision record 60: viewer points' big wins (S-09-wins, S-10-wins), on the set's Big win ----
  {
    key: "slots-jackpot",
    label: "Slots jackpot",
    summary: "Someone hits the top prize at slots",
    plays: "Plays when someone hits the top prize at slots, three 7s. Smaller wins are said in chat only.",
    icon: "dice",
    events: [POINTS_EVENTS.slotsJackpot],
    supported: true,
    problem: null,
    variationBy: null,
    variables: ["user", "won", "bet", "currency"],
    startsOn: true,
    sample: {
      user: SLOTS_JACKPOT_EVENT_SAMPLE.user.displayName,
      won: SLOTS_JACKPOT_EVENT_SAMPLE.won,
      bet: SLOTS_JACKPOT_EVENT_SAMPLE.bet,
      points: SLOTS_JACKPOT_EVENT_SAMPLE.currency,
    },
    // S-10-wins: "JACKPOT!" over the player's name, and what they won under it.
    lines: { main: "JACKPOT!", second: "won {won} {currency} on a bet of {bet}" },
  },
  {
    key: "big-heist",
    label: "Big heist",
    summary: bigHeistWords(DEFAULT_POINTS_NAME).summary,
    plays: bigHeistWords(DEFAULT_POINTS_NAME).plays,
    icon: "users",
    events: [POINTS_EVENTS.bigHeist],
    supported: true,
    problem: null,
    variationBy: null,
    variables: ["user", "won", "currency", "crew", "winners"],
    startsOn: true,
    sample: {
      user: BIG_HEIST_EVENT_SAMPLE.user.displayName,
      won: BIG_HEIST_EVENT_SAMPLE.won,
      crew: BIG_HEIST_EVENT_SAMPLE.crew,
      winners: "alexplays, mossy_owl, Rookwood",
      points: BIG_HEIST_EVENT_SAMPLE.currency,
    },
    // S-10-wins: "BIG HEIST" over everything the crew took home, and who got away under it.
    lines: { main: "Big heist", title: "{won} {currency}", second: "{crew} got away: {winners}" },
    onlyFor: { field: "won", start: 5000, min: 100 },
  },
];

/**
 * What an "Only from" amount is, in words: "2 viewers", "100 bits", "£5.00", "5,000 Coins". `currency` is the money's
 * three-letter code for a donation, and the points' name for the heist.
 */
export function onlyFromWords(field: string, value: number, currency?: string): string {
  const n = value.toLocaleString("en-GB");
  if (field === "viewers") return value === 1 ? "1 viewer" : `${n} viewers`;
  if (field === "bits") return value === 1 ? "1 bit" : `${n} bits`;
  if (field === "won") return `${n} ${currency ?? DEFAULT_POINTS_NAME}`;
  return currency === undefined ? n : value.toLocaleString("en-GB", { style: "currency", currency });
}

/**
 * S-09's summary: "A heist crew takes home 5,000 Coins or more", "Another channel raids you, 2 viewers or more", with the
 * alert's own "Only from". `currency` as in `onlyFromWords`.
 */
export function alertSummary(info: Pick<AlertTypeInfo, "key" | "summary">, onlyFor: number | null | undefined, currency?: string): string {
  if (info.key === "big-heist") {
    if (typeof onlyFor === "number") return `A heist crew takes home ${onlyFromWords("won", onlyFor, currency)} or more`;
    return bigHeistWords(currency ?? DEFAULT_POINTS_NAME).summary;
  }
  const field = typeof onlyFor === "number" ? alertType(info.key)?.onlyFor?.field : undefined;
  return field === undefined || typeof onlyFor !== "number" ? info.summary : `${info.summary}, ${onlyFromWords(field, onlyFor, currency)} or more`;
}

/** S-10's line under the heading: Big heist's names the heist's currency. */
export function alertPlays(info: Pick<AlertTypeInfo, "key" | "plays">, currency = DEFAULT_POINTS_NAME): string {
  return info.key === "big-heist" ? bigHeistWords(currency).plays : info.plays;
}

/** The alerts for payments from donors: Donation and decision record 51's three. Their people are not Twitch accounts. */
export const isDonorAlert = (type: AnyAlertKey): boolean => type === "donation" || (DONOR_ALERT_KEYS as readonly string[]).includes(type);

const DONOR_WORDS: Readonly<Partial<Record<AnyAlertKey, string>>> = {
  membership: "Who paid",
  "shop-order": "Who bought",
  commission: "Who commissioned you",
  "chat-gift": "Who bought the gifts",
};

/** The words for a variable of one alert type's chips: the catch-up's {bits} are all the held bits added up. */
export function alertVariableWords(type: AnyAlertKey, name: string): string {
  // S-10's words for what donors pay for. Donation's people are not viewers on Twitch either.
  if (type === "membership" && name === "tier") return "The membership tier's name";
  if (type === "chat-gift" && name === "count") return "How many gifts";
  if (type === "chat-gift" && name === "item") return "What they bought";
  if (type === WISHLIST_ALERT_KEY) {
    if (name === "user") return "The name they have on Throne, or gave on Buy Me a Coffee";
    if (name === "item") return 'What it is; "a surprise gift" for a surprise';
    if (name === "amount") return "How much they chipped in. Never a gift's price";
  }
  if (isDonorAlert(type)) {
    if (name === "user") return DONOR_WORDS[type] ?? "The name they gave";
    if (name === "amount") return "How much they paid";
    if (name === "message") return "What they wrote";
  }
  if (type === "mod-anniversary" && name === "months") return "Months they have been a moderator";
  if (type === "power-up" && name === "amount") return "Bits spent on it";
  if (type === "power-up" && name === "message") return "What they wrote with it";
  if (type === "twitch-reward" && name === "input") return "The message they highlighted or sent";
  if (type === "twitch-reward" && name === "reward") return 'Which of Twitch\'s rewards, such as "Highlight my message"';
  // S-10-wins' chips.
  if (type === "big-heist" && name === "user") return "Who started the heist";
  if (type === "big-heist" && name === "won") return "Everything the crew took home";
  if (type === "slots-jackpot" && name === "user") return "Who played";
  if ((type === "big-heist" || type === "slots-jackpot") && name === "currency") return "Your currency's name";
  if (type === "pay-it-forward" && name === "recipient") return "Who received the sub they gifted on (empty for a community gift)";
  if ((type === "watch-streak" || type === "bits-badge") && name === "message") return "What the viewer wrote when they shared it";
  return (type === "catch-up" ? CATCH_UP_VARIABLE_WORDS[name] : undefined) ?? ALERT_VARIABLE_WORDS[name] ?? "";
}

export function alertType(key: string): AlertTypeInfo | undefined {
  return ALERT_TYPES.find((t) => t.key === key);
}

// ---- Shapes ----

/** An alert's id: its rule's id. */
export const alertIdSchema = z.string().regex(/^[A-Za-z0-9_-]{1,64}$/, "not a valid alert id");
export const alertTypeSchema = z.enum(ALL_ALERT_KEYS);
const soundIdSchema = z.string().regex(/^[a-z0-9][a-z0-9-]{0,63}$/, "not a valid sound id");

/**
 * S-10 "Sound": the one that comes with the animation, none, one of ShowSteward's own (its id in
 * BUILT_IN_SOUNDS), or one of the streamer's own sound files in the media library (its asset id,
 * see assets.ts). The Core refuses a sound that is not there, and says why.
 */
export const alertSoundSchema = z.discriminatedUnion("source", [
  z.object({ source: z.literal("animation") }),
  z.object({ source: z.literal("none") }),
  z.object({ source: z.literal("library"), id: soundIdSchema }),
  z.object({ source: z.literal("file"), asset: assetIdSchema }),
]);
export type AlertSound = z.output<typeof alertSoundSchema>;

/** S-10 "How long it stays": as long as the animation, or a set time. */
export const alertDurationSchema = z.discriminatedUnion("mode", [
  z.object({ mode: z.literal("animation") }),
  z.object({ mode: z.literal("fixed"), ms: z.number().int().min(ALERTS_LIMITS.minDurationMs).max(ALERTS_LIMITS.maxDurationMs) }),
]);

const amount = z.number().min(0).max(ALERTS_LIMITS.maxAmount);

/**
 * One line of S-11: an amount range, which plays an animation of its own: the theme's for its slot (variationSlot), or what
 * was picked for it there. `max` null is "or more". The list
 * is read from the top and the first line the amount fits is used; if none fits, the main alert
 * plays. Money compares in the alert's `currency`.
 */
export const alertVariationSchema = z.object({
  min: amount,
  max: amount.nullable(),
  /** Decision 72: its own number, `.variation-2` in a look's CSS: given when it is made, kept wherever it is moved, and never another's. */
  number: variationNumberSchema.optional(),
});
export type AlertVariation = z.output<typeof alertVariationSchema>;

const alertWordingsSchema = (max: number) =>
  z.object({ gift: z.string().max(max), surprise: z.string().max(max), "chip-in": z.string().max(max), funded: z.string().max(max) } satisfies Record<
    WishlistWording,
    z.ZodString
  >);
export type AlertWordings = Record<WishlistWording, string>;

/** One alert, as S-10 edits it. */
export const alertSchema = z.object({
  id: alertIdSchema,
  type: alertTypeSchema,
  /** The rule's name: "Cheer alert". */
  name: z.string().min(1).max(100),
  enabled: z.boolean(),
  /** One of the alerts ShowSteward set up, which "Reset to built-in" puts back. */
  builtIn: z.boolean(),
  /**
   * False when its rule was changed in the rule editor in a way this form cannot show (S-10
   * "Advanced"); the fields below are then the alert type's defaults, and saving is refused.
   */
  editable: z.boolean(),
  /** Why it cannot play, or null (Hype Train events are not received yet). */
  problem: z.string().max(300).nullable(),
  /** S-10 "Main line" and "Second line"; an empty second line is hidden. Variables in braces. */
  mainLine: z.string().max(ALERTS_LIMITS.maxLineLength),
  secondLine: z.string().max(ALERTS_LIMITS.maxLineLength),
  /** The Wishlist gift's four wordings (ALERT_WORDINGS), which it has in place of a second line; missing for every other alert. */
  wordings: alertWordingsSchema(ALERTS_LIMITS.maxLineLength).optional(),
  /** S-10 "Show what the viewer wrote". Off: {message} (and a reward's {input}) are left blank. */
  showMessage: z.boolean(),
  sound: alertSoundSchema,
  /** 0 to 1 (S-10 shows 70%). */
  volume: z.number().min(0).max(1),
  duration: alertDurationSchema,
  /** Donation variations compare money in this currency, S-06's "Your currency"; null for other alerts. */
  currency: z
    .string()
    .regex(/^[A-Z]{3}$/)
    .nullable(),
  variations: z.array(alertVariationSchema).max(ALERTS_LIMITS.maxVariations),
  /** S-10 "Read aloud" (decision record 40): read after the animation, before the next alert; null or missing when off. */
  readAloud: alertReadAloudSchema.nullable().optional(),
  /**
   * "Only from" (S-10; decision records 60 and 92): for an alert type with an `onlyFor` of its own (Big heist, Raid, Cheer
   * and Donation), the least it plays for, its variations included; null for any amount, and for every other type. Kept in
   * the alert's rule as an amount check on the event's `onlyFor.field`. A donation's is in the alert's `currency`, and one
   * paid in another currency always plays, as with a service's smallest amount.
   */
  onlyFor: z.number().min(0).max(ALERTS_LIMITS.maxAmount).nullable().optional(),
  /** The highest number a variation of this alert was ever given, so none is used twice. */
  variationsMade: variationNumberSchema.optional(),
  /** When it last changed: what a save made from this version sends as `readAt`. */
  updated: z.number().int().nonnegative().optional(),
});
export type Alert = z.output<typeof alertSchema>;

/** One S-09 row. */
export const alertRowSchema = z.object({
  id: alertIdSchema,
  type: alertTypeSchema,
  name: z.string().min(1).max(100),
  enabled: z.boolean(),
  builtIn: z.boolean(),
  editable: z.boolean(),
  problem: z.string().max(300).nullable(),
  /** The sound that will play with the theme on stream now, or null for none. */
  sound: z.object({ name: z.string().max(80) }).nullable(),
  variations: z.object({ count: z.number().int().min(0).max(ALERTS_LIMITS.maxVariations), by: z.enum(VARIATION_BASES).nullable() }),
  /** Its "Only from" (S-09: "A heist crew takes home 5,000 Coins or more"); null for any amount, missing for a type with none. */
  onlyFor: z.number().min(0).max(ALERTS_LIMITS.maxAmount).nullable().optional(),
  /** The currency a donation's is in. */
  currency: z
    .string()
    .regex(/^[A-Z]{3}$/)
    .optional(),
});
export type AlertRow = z.output<typeof alertRowSchema>;

export const alertsListSchema = z.object({
  alerts: z.array(alertRowSchema).max(1000),
  /** S-01 "8 of 9 switched on". */
  enabledCount: z.number().int().min(0),
});
export type AlertsList = z.output<typeof alertsListSchema>;

const animationOptionSchema = z.object({
  id: animationIdSchema,
  name: z.string().max(80),
  group: z.enum(ANIMATION_GROUPS),
  set: z.string().max(32).nullable(),
  forAlert: alertTypeSchema.nullable(),
  durationMs: z.number().int().positive(),
  variables: z.array(z.string().max(32)).max(32),
  /** The words its main and second line start with (S-10's defaults when it is picked); null where it has no such line. */
  lines: z.object({ main: z.string().max(500).nullable(), second: z.string().max(500).nullable() }),
  /** Whether "Set a time" can change how long it stays. */
  lengthAdjustable: z.boolean(),
  /** The sound that comes with it. */
  sound: z.object({ id: z.string().max(64), name: z.string().max(80) }).nullable(),
  builtIn: z.boolean(),
});

const alertTypeInfoSchema = z.object({
  key: alertTypeSchema,
  label: z.string().max(40),
  summary: z.string().max(120),
  plays: z.string().max(200),
  icon: z.enum(ALERT_ICONS),
  events: z.array(z.string().max(64)).max(8),
  supported: z.boolean(),
  problem: z.string().max(300).nullable(),
  variationBy: z.enum(VARIATION_BASES).nullable(),
  variables: z.array(z.object({ name: z.string().max(32), description: z.string().max(120) })).max(20),
  startsOn: z.boolean(),
  sample: z.record(z.string().max(32), z.union([z.string().max(500), z.number()])),
  /** The Wishlist gift's wordings, in order, each with its name and the words it starts with; absent for the others. */
  wordings: z
    .array(z.object({ key: z.enum(WISHLIST_WORDINGS), label: z.string().max(40), words: z.string().max(200) }))
    .max(WISHLIST_WORDINGS.length)
    .optional(),
  /** "Only from": what it compares, starts at (null: empty, any amount) and may go down to; absent for alerts without one. */
  onlyFor: z.object({ field: z.string().max(32), start: z.number().min(0).nullable(), min: z.number().min(0) }).optional(),
});

/** `alerts.catalogue`: everything the Alerts screens offer, which does not change while they are open. */
export const alertsCatalogueSchema = z.object({
  types: z.array(alertTypeInfoSchema).max(40),
  /** S-10's animation picker, by tab. */
  groups: z.array(z.object({ id: z.enum(ANIMATION_GROUPS), label: z.string().max(40), animations: z.array(animationOptionSchema).max(500) })).max(10),
  /** S-10's sound list: ShowSteward's own sounds (`{ source: "library", id }`). */
  sounds: z.array(z.object({ id: z.string().max(64), name: z.string().max(80) })).max(500),
  /**
   * The streamer's own sound files in the media library (`{ source: "file", asset }`), as they were
   * when the catalogue was asked for; `assets.list` with kind "sound" gives the current list.
   */
  soundFiles: z
    .array(z.object({ asset: assetIdSchema, name: z.string().max(80), durationMs: z.number().int().min(0).nullable(), streamSafety: z.enum(STREAM_SAFETY) }))
    .max(ASSET_LIMITS.maxAssets),
  /** S-10 "Choose a file…": whether it can be used yet, and why not. */
  soundFile: z.object({ available: z.boolean(), reason: z.string().max(300).nullable() }),
  limits: z.object({
    maxVariations: z.number().int(),
    maxLineLength: z.number().int(),
    minDurationMs: z.number().int(),
    maxDurationMs: z.number().int(),
    maxAmount: z.number(),
  }),
});
export type AlertsCatalogue = z.output<typeof alertsCatalogueSchema>;

/** Sample values from the window (S-10 "Sample viewer", S-11 "Test"); shape and size only. */
export const alertSampleSchema = z.object({
  user: z.string().max(100).optional(),
  amount: z.number().min(0).max(ALERTS_LIMITS.maxAmount).optional(),
  message: z.string().max(1000).optional(),
  months: z.number().int().min(1).max(1000).optional(),
  tier: z.union([z.literal(1), z.literal(2), z.literal(3)]).optional(),
  viewers: z.number().int().min(0).max(10_000_000).optional(),
  currency: z
    .string()
    .regex(/^[A-Z]{3}$/)
    .optional(),
  reward: z.string().max(45).optional(),
  level: z.number().int().min(1).max(100).optional(),
  streak: z.number().int().min(1).max(100_000).optional(),
  badge: z.number().int().min(1).max(100_000_000).optional(),
  gifter: z.string().max(100).optional(),
  kind: z.enum(["gift", "prime"]).optional(),
  tierName: z.string().max(100).optional(),
  items: z.number().int().min(1).max(100_000).optional(),
  item: z.string().max(200).optional(),
  wording: z.enum(WISHLIST_WORDINGS).optional(),
  surprise: z.boolean().optional(),
  won: z.number().int().min(0).max(ALERTS_LIMITS.maxAmount).optional(),
  bet: z.number().int().min(0).max(ALERTS_LIMITS.maxAmount).optional(),
  crew: z.number().int().min(1).max(500).optional(),
  winners: z.string().max(500).optional(),
  points: z.string().max(30).optional(),
});

// ---- Params: shape and size only ----

const ROOM = 4;

/** `alerts.save`: no id adds an alert of `type` (S-01 "Add an alert"); an id changes that alert. Missing fields keep their saved value. */
export const alertInputSchema = z.object({
  id: alertIdSchema.optional(),
  type: alertTypeSchema.optional(),
  enabled: z.boolean().optional(),
  mainLine: z
    .string()
    .max(ALERTS_LIMITS.maxLineLength * ROOM)
    .optional(),
  secondLine: z
    .string()
    .max(ALERTS_LIMITS.maxLineLength * ROOM)
    .optional(),
  /** Any of the Wishlist gift's four wordings; those left out keep what they say. */
  wordings: alertWordingsSchema(ALERTS_LIMITS.maxLineLength * ROOM)
    .partial()
    .optional(),
  showMessage: z.boolean().optional(),
  sound: alertSoundSchema.optional(),
  volume: z.number().optional(),
  duration: z.discriminatedUnion("mode", [z.object({ mode: z.literal("animation") }), z.object({ mode: z.literal("fixed"), ms: z.number() })]).optional(),
  currency: z.string().max(8).nullable().optional(),
  variations: z
    .array(
      z.object({
        min: z.number(),
        max: z.number().nullable(),
        /** The one it had. Left out for a new one. */
        number: variationNumberSchema.optional(),
      }),
    )
    .max(ALERTS_LIMITS.maxVariations * ROOM)
    .optional(),
  /** S-10 "Read aloud"; null switches it off, missing keeps what the alert has. */
  readAloud: alertReadAloudSchema.nullable().optional(),
  /** "Only from" (Raid, Cheer, Donation and Big heist); null for any amount, missing keeps what the alert has. */
  onlyFor: z.number().nullable().optional(),
});
export type AlertInput = z.output<typeof alertInputSchema>;

export const alertTargetSchema = z.object({ id: alertIdSchema });

/** The play an alert would send for a sample (`alerts.preview`), for the window's own player. */
export const alertPreviewSchema = z.object({
  animation: animationIdSchema,
  lane: z.enum(ANIMATION_LANES),
  variables: z.record(z.string().max(32), z.string().max(500)),
  text: z.record(z.string().max(40), z.string().max(500)),
  durationMs: z.number().int().positive(),
  sound: z.object({ asset: assetIdSchema, volume: z.number().min(0).max(1) }).nullable(),
  /** The animation's own sounds aren't heard: the alert has another, or none. */
  silent: z.boolean().optional(),
  /** The S-11 line used (1 is the top), or null for the main alert. */
  variation: z.number().int().min(1).nullable(),
  /** What its card says, as with a play on stream. */
  card: animationPlayCardSchema.omit({ look: true }).optional(),
});
export type AlertPreview = z.output<typeof alertPreviewSchema>;

/** A test by event kind, for what has no alert's id to hand, such as the dashboard's Test menu (D-21, which draws some of them). */
export const TEST_ALERT_KINDS = [
  "follow",
  "sub",
  "resub",
  "gift",
  "gift-single",
  "cheer",
  "raid",
  "donation",
  "membership",
  "shop-order",
  "commission",
  "chat-gift",
  "wishlist-gift",
] as const;
export type TestAlertKind = (typeof TEST_ALERT_KINDS)[number];

/**
 * `alerts.test`: an alert by id with a sample (S-10 "Test in OBS", S-09 and S-11 "Test"), or the older test by event kind.
 * `onlyIfOpen` (W-09): with no overlay page open to show it nothing is sent, and `noPage` says so. Without it the alert waits a few
 * seconds for a page, so it could still come up after the screen had said that nothing played.
 */
export const alertTestParamsSchema = z.union([
  z.object({ id: alertIdSchema, sample: alertSampleSchema.optional(), onlyIfOpen: z.boolean().optional() }),
  z.object({ kind: z.enum(TEST_ALERT_KINDS) }),
]);

export const alertTestResultSchema = z.object({
  played: z.array(z.object({ ruleId: z.string().max(64), name: z.string().max(100) })).max(1000),
  skipped: z.array(z.object({ ruleId: z.string().max(64), name: z.string().max(100), reason: z.string().max(1000) })).max(1000),
  message: z.string().max(1000),
  noPage: z.literal(true).optional(),
});

/** The group labels in S-10's tab order, for windows that list groups without the catalogue. */
export const ALERT_PICKER_GROUPS: readonly { id: AnimationGroup; label: string }[] = (
  ["celebrations", "alert-sets", "command-reactions", "text-and-transitions", "mine"] as const
).map((id) => ({ id, label: ANIMATION_GROUP_LABELS[id] }));
