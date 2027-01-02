/**
 * What every alert gives a look of its own (decision 72, S-O68): its class, its own values, and what `{number}` is. In plain
 * lists with no code of their own, like widget-look-rules.ts, as the checker in an exported theme page reads them too.
 * alert-look-rules.unit.test.ts holds them to the alerts themselves (ALERT_TYPES).
 */
import type { AnyAlertKey } from "./animation-catalogue.js";
import { oneLine } from "./one-line.js";
import type { LookItem } from "./widget-look-rules.js";

export interface AlertLookKind {
  /** What `{alert}` says. */
  readonly label: string;
  /** On the look for this alert: `.cheer`. */
  readonly className: string;
  /** Its own values, beside the five every alert has. Empty for any other alert. */
  readonly values: readonly string[];
  /** Which of them `{number}` and `--number` are; null for an alert with no number. */
  readonly number: string | null;
}

const kind = (label: string, className: string, values: string, number: string | null = null): AlertLookKind => ({
  label,
  className,
  values: values.split(" "),
  number,
});

/** In the order the Alerts screen has them. */
export const ALERT_LOOK_KINDS = {
  follow: kind("Follow", "follow", "user"),
  subscription: kind("Subscription", "sub", "user tier"),
  resub: kind("Resub", "resub", "user months tier message", "months"),
  gift: kind("Gift subs", "gift", "user amount count tier recipient", "amount"),
  cheer: kind("Cheer", "cheer", "user amount bits message", "amount"),
  raid: kind("Raid", "raid", "user viewers", "viewers"),
  donation: kind("Donation", "donation", "user amount currency message service charity coffees", "amount"),
  membership: kind("Membership", "membership", "user tier amount message service", "amount"),
  "shop-order": kind("Shop order", "order", "user items amount message service", "amount"),
  commission: kind("Commission", "commission", "user amount message service", "amount"),
  "chat-gift": kind("Gift to chat", "chat-gift", "user count item amount service", "count"),
  "wishlist-gift": kind("Wishlist gift", "wishlist-gift", "user item amount picture service"),
  reward: kind("Channel reward", "reward", "user reward input"),
  "hype-train": kind("Hype Train", "hype", "train train_big train_note level top", "level"),
  "catch-up": kind("Catch-up", "catch-up", "summary names total followers subs giftedSubs bits donations wishlistGifts", "total"),
  "watch-streak": kind("Watch streak", "streak", "user streak message", "streak"),
  "sub-upgrade": kind("Sub upgrade", "upgrade", "user kind tier gifter"),
  "pay-it-forward": kind("Pay it forward", "forward", "user gifter recipient"),
  "bits-badge": kind("Bits badge", "badge", "user badge message", "badge"),
  "mod-anniversary": kind("Mod anniversary", "mod", "user months", "months"),
  "twitch-reward": kind("Twitch's own reward", "twitch-reward", "user reward input emote"),
  "power-up": kind("Power-up", "power-up", "user power_up bits amount emote message", "bits"),
  "slots-jackpot": kind("Slots jackpot", "jackpot", "user won bet currency", "won"),
  "big-heist": kind("Big heist", "heist", "user won currency crew winners", "won"),
} as const satisfies Readonly<Record<AnyAlertKey, AlertLookKind>>;

/** Those not called by their label alone. */
const NOUNS: Partial<Record<AnyAlertKey, string>> = {
  gift: "gift of subs",
  "hype-train": "Hype Train alert",
  "twitch-reward": "reward",
};
/** One of them in a sentence, as in "BlockByBlockBea's raid" and "a donation". */
export const alertNoun = (alert: AnyAlertKey): string => NOUNS[alert] ?? ALERT_LOOK_KINDS[alert].label.toLowerCase();
/** Those that don't only get an "s" at the end. */
const PLURALS: Partial<Record<AnyAlertKey, string>> = {
  gift: "gifts of subs",
  "chat-gift": "gifts to chat",
  "pay-it-forward": "pay it forward alerts",
  "mod-anniversary": "mod anniversaries",
};
/** All of them, as in "Your HTML doesn't show raids". */
export const alertNouns = (alert: AnyAlertKey): string => PLURALS[alert] ?? `${alertNoun(alert)}s`;

/** The three lines, as they are written for the alert, its name and its number: a look made with these works for all of them. */
export const ALERT_LOOK_WORDS = {
  title: "The big line: usually who it is for",
  main: "The main line, as it is written for the alert",
  second: "The second line, often what the viewer wrote",
  alert: 'The alert\'s name, such as "Cheer"',
  number: "Its number: bits, money, months or viewers. Empty for an alert that has none",
} as const;

/** The alerts' own values, each with what it is. */
export const ALERT_LOOK_VALUES = {
  user: "Who it is for",
  amount: "How much, or how many",
  bits: "How many bits",
  message: "What they wrote",
  months: "How many months",
  tier: "The sub tier, or the membership's name",
  count: "How many",
  recipient: "Who the gift went to",
  viewers: "How many came along",
  currency: "The money's code, or your points' name",
  service: "Where it came from, such as Ko-fi",
  charity: "The charity, for a fundraiser",
  coffees: "How many coffees, on Buy Me a Coffee. Empty on any other service",
  items: "What they bought",
  item: "What they bought",
  picture: "The address of the item's picture. Empty when there is none",
  reward: "The reward's name",
  input: "What they typed for the reward",
  emote: "The emote",
  power_up: "Which power-up",
  train: "What the Hype Train did",
  train_big: "The Hype Train's big line",
  train_note: "The Hype Train's small line",
  level: "The Hype Train's level",
  top: "Who gave the Hype Train the most",
  streak: "Streams in a row",
  kind: "What the sub was before: a gift or Prime",
  gifter: "Who gifted the sub first",
  badge: "Which bits badge",
  won: "What was won",
  bet: "What they put in",
  crew: "How many went on the heist",
  winners: "Who got out of the heist",
  summary: "Everything that was missed, in one line",
  names: "Who they were",
  total: "How many alerts were missed",
  followers: "How many followed",
  subs: "How many subscribed",
  giftedSubs: "How many subs were gifted",
  donations: "How much was donated",
  wishlistGifts: "How many wishlist gifts",
} as const;

/** The kinds the Catch-up's card counts, in its order: the value each is in, and its words for one and for more. */
export const MISSED_KINDS = [
  ["followers", "follower", "followers"],
  ["subs", "sub", "subs"],
  ["giftedSubs", "gifted sub", "gifted subs"],
  ["bits", "bit", "bits"],
  ["donations", "donation", "donations"],
  ["wishlistGifts", "wishlist gift", "wishlist gifts"],
] as const;

/** The card a look for alerts is drawn on, whatever the animation: it is sized for each. */
export const ALERT_LOOK_BOX = { width: 960, height: 360 } as const;
/** The stage an alert plays on, for the Studio's picture of one. */
export const ALERT_STAGE = { width: 1920, height: 1080 } as const;
/** A name with more letters than this puts `.long-name` on the look. */
export const LONG_NAME_LETTERS = 14;
/** The three moments. One is always on. */
export const ALERT_MOMENTS = ["coming-in", "on-show", "going-out"] as const;
export type AlertMoment = (typeof ALERT_MOMENTS)[number];

/**
 * A look's own way in and out, by its CSS, in place of the animation's: how long each takes, ms. Off unless it is there.
 * The editor starts at 600 for both.
 */
export interface LookOwnWay {
  readonly inMs: number;
  readonly outMs: number;
}
export const LOOK_OWN_WAY = { minMs: 100, maxMs: 3_000, startMs: 600 } as const;

/** The number in words an alert says, for `--number`: 1204.5 from "£1,204.50". 0 without one. */
export function numberIn(words: string): number {
  const digits = /[0-9][0-9,]*(?:\.[0-9]+)?/.exec(words)?.[0].replaceAll(",", "");
  const value = Number(digits ?? 0);
  return Number.isFinite(value) ? value : 0;
}

/** The values this alert has, each on one line as in the built-in card, and no others: the rest of an event is no business of a look's. Null, one that is none of ShowSteward's alerts (a theme page's), has none. */
export const alertCardValues = (alert: AnyAlertKey | null, variables: Readonly<Record<string, string>>): Record<string, string> =>
  Object.fromEntries(
    (alert ? ALERT_LOOK_KINDS[alert].values : []).map((name) => [name, oneLine(Object.hasOwn(variables, name) ? variables[name]! : "").slice(0, 500)]),
  );

/** One alert's three lines as its built-in card has them, and which of its variations it is. */
export interface AlertLines {
  readonly title: string;
  readonly main: string;
  readonly second: string;
  readonly variation?: number | null;
}

/** The Catch-up's columns: how many of each kind there were. */
function missedIn(values: Readonly<Record<string, string>>): LookItem[] {
  const there = MISSED_KINDS.flatMap(([name, one, many]) => {
    const count = numberIn(values[name] ?? "");
    return count > 0 ? [{ name, amount: count.toLocaleString("en-GB"), what: count === 1 ? one : many }] : [];
  });
  return there.map(({ name, ...texts }, i) => ({ key: name, texts, vars: { "--from-middle": Math.abs(2 * i - there.length + 1) }, classes: [], pulse: [] }));
}

/** What a look is told of one alert (S-O68). A value another alert has and this one hasn't is empty. */
export function alertCardNow(
  { alert, values }: { readonly alert: AnyAlertKey | null; readonly values: Readonly<Record<string, string>> },
  { title: line, main, second, variation }: AlertLines,
): { texts: Record<string, string>; vars: Record<string, number>; classes: string[]; lists: { missed: LookItem[] } } {
  const kind = alert === null ? null : ALERT_LOOK_KINDS[alert];
  // The Catch-up's own card has columns of numbers in place of a big line.
  const columns = line.trim() === "";
  const title = columns ? (values.summary ?? "") : line;
  const number = (kind?.number && values[kind.number]) || "";
  const tier = /^Tier ([123])$/.exec(values.tier ?? "")?.[1];
  return {
    texts: { ...values, title, main, second, alert: kind?.label ?? "", number },
    vars: { "--number": numberIn(number) },
    classes: [
      ...(kind ? [kind.className] : []),
      ...(second.trim() === "" ? [] : ["has-message"]),
      ...([...title.trim()].length > LONG_NAME_LETTERS ? ["long-name"] : []),
      ...(tier ? [`tier-${tier}`] : []),
      ...(variation ? [`variation-${variation}`] : []),
    ],
    lists: { missed: alert === "catch-up" && columns ? missedIn(values) : [] },
  };
}

/**
 * What `hides` says of an alert (LookFrame, LookSummary). HTML can be fine for a cheer and show nothing for a raid, for a big cheer or
 * for one sub tier alone, so an alert goes by its kind with the classes its HTML can tell it apart by.
 */
const APART = /^(?:tier|variation)-\d+$/;
/** "raid", "sub tier-2", "cheer variation-1"; "" for a sound's small alert. */
export const sortOf = (kind: string, classes: readonly string[]): string => [kind, ...classes.filter((c) => APART.test(c)).sort()].join(" ").trim();
/** Every one of a kind. */
export const allOf = (kind: string): string => `${kind} *`;
export const isHidden = (hides: readonly string[], kind: string, classes: readonly string[]): boolean =>
  hides.length > 0 && (hides.includes(sortOf(kind, classes)) || (kind !== "" && hides.includes(allOf(kind))));

/** A look's own way in and out, made shorter where the alert has no room for both. */
export function ownWayIn({ inMs, outMs }: LookOwnWay, lengthMs: number): LookOwnWay {
  const share = Math.min(1, lengthMs / (inMs + outMs));
  return { inMs: Math.round(inMs * share), outMs: Math.round(outMs * share) };
}

/** The names of the alerts that have this value, in the list's order. */
export const alertsWith = (value: string): string[] =>
  Object.values(ALERT_LOOK_KINDS).flatMap((k: AlertLookKind) => (k.values.includes(value) ? [k.label] : []));
