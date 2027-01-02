/**
 * The rule editor's words (S-17): what each trigger, check and step says on its block, the "In plain
 * words" line under the name, and the lines of a test's result. Pure, so it is tested alone.
 *
 * Labels for events and actions come from `rules.catalogue` (the Core's own words); these add the
 * mock-up's phrasing for the ones the editor knows ("A donation arrives", "Lower the music").
 */
import { spell } from "@showsteward/ui";
import {
  actionChildren,
  AD_BREAK_SOON_EVENT,
  DONATION_EVENTS,
  DONATION_PROVIDER_WORDS,
  DONATION_PROVIDERS,
  donationServiceName,
  DONOR_EVENTS,
  BUILTIN_REWARD_EVENT,
  EVERY_DAY,
  POWER_UP_EVENT,
  TWITCH_BUILTIN_REWARD_WORDS,
  TWITCH_BUILTIN_REWARDS,
  SUPPORTER_EVENTS,
  SHOW_EVENTS,
  isShowEvent,
  lowerFirst,
  TWITCH_GOAL_WORDS,
  TWITCH_POWER_UP_WORDS,
  TWITCH_POWER_UPS,
  wheelIdSchema,
  GOAL_REACHED_EVENT,
  type ActionNode,
  type AmountField,
  type Condition,
  type DonationProviderId,
  type RuleTestResult,
  type Trigger,
  type WhileRunning,
} from "@showsteward/protocol";
import type { ShowStewardBridge } from "../../bridge/api.js";
import { timeOfDay } from "../clock.js";
import { currencyWords, priceWords, UNKNOWN_CURRENCY, type PointsGame } from "../points/points-format.js";
import { LIGHTS_ACTIONS, LIGHTS_HEADING, lightsMenuItems, lightsPlainWords, lightsStepDetail, lightsStepTitle } from "./lights-words.js";
import { MUSIC_ACTIONS, MUSIC_MENU, musicStepDetail, musicStepTitle } from "./music-words.js";
import { OBS_MENU, OBS_MORE_ACTIONS, obsStepDetail, obsStepTitle } from "./obs-words.js";
import { POLL_ACTIONS, POLL_MENU, pollStepDetail, pollStepTitle } from "./poll-words.js";
import { READ_ALOUD_ACTIONS, READ_ALOUD_MENU, readAloudStepDetail, readAloudStepTitle } from "./read-aloud-words.js";
import { discordMenuItems, discordPlainWords, discordStepDetail, discordStepTitle } from "./discord-step-words.js";
import { hasWebRequest, WEB_PROGRAM_ACTIONS, WEB_PROGRAM_MENU, webProgramPlainWords, webProgramStepDetail, webProgramStepTitle } from "./web-program-words.js";
import { getIn, reportPath, stepNumber, topStepIndex, type CheckKind, type NodePath, type RuleDraft } from "./rule-form.js";
import { dateLocale, weekdayDayMonthWords } from "../language.js";

/** Names the editor looks up: event and action labels, animations, scenes' rules, rewards. */
export interface RuleLabels {
  events: ReadonlyMap<string, string>;
  actions: ReadonlyMap<string, string>;
  animationName: (id: string) => string | undefined;
  ruleName: (id: string) => string | undefined;
  rewardTitle: (id: string) => string | undefined;
  /** What a widget on the overlay is called, and a layout, for "Show or hide a widget" (decision record 48). */
  widgetName?: (id: string) => string | undefined;
  layoutName?: (id: string) => string | undefined;
  /** One of the streamer's playlists, for "Play a playlist or a track". */
  playlistName?: (id: string) => string | undefined;
  /** A sound's name: one of ShowSteward's (by id) or one of the streamer's files (by asset id). */
  soundName?: (sound: { source: "library"; id: string } | { source: "file"; asset: string }) => string | undefined;
  /** A wheel's name, from what a "Spin a wheel" step holds: its id, or an older step's name. */
  wheelName?: (ref: string) => string | undefined;
  /** Decision 68: a saved giveaway's name, for "Run a giveaway". */
  giveawayName?: (id: string) => string | undefined;
  /** Decision record 55: a show of the running order, and one of its parts, for the running order's triggers. */
  showName?: (id: string) => string | undefined;
  partName?: (show: string, part: string) => string | undefined;
  /** The name of the currency a game is played with (decision record 60), for the big wins' "won" and "bet". */
  gameCurrency?: (game: PointsGame) => string | undefined;
  /** A counter's name, from what a counter step holds: its id or its name (UX-119). */
  counterName?: (ref: string) => string | undefined;
  /** One of the streamer's own roles, for a check's "Or anyone with" (decision record 63). */
  roleName?: (id: string) => string | undefined;
}

export const NO_LABELS: RuleLabels = {
  events: new Map(),
  actions: new Map(),
  animationName: () => undefined,
  ruleName: () => undefined,
  rewardTitle: () => undefined,
};

const clip = (text: string, max: number): string => (text.length > max ? `${text.slice(0, max - 1)}…` : text);
const count = (n: number): string => n.toLocaleString("en-GB");

/** "30 seconds", "1 minute", "2 hours 5 minutes". */
export function durationWords(seconds: number): string {
  const s = Math.max(0, Math.round(seconds));
  if (s < 60) return s === 1 ? "1 second" : `${s} seconds`;
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const rest = s % 60;
  const part = (n: number, one: string): string => (n === 0 ? "" : n === 1 ? `1 ${one}` : `${n} ${one}s`);
  return [part(h, "hour"), part(m, "minute"), part(rest, "second")].filter(Boolean).join(" ");
}

/** A wait, which may be part of a second: "0.5 seconds". */
export const waitWords = (seconds: number): string => {
  const tenths = Math.round(seconds * 10) / 10;
  return tenths < 10 && !Number.isInteger(tenths) ? `${tenths} seconds` : durationWords(seconds);
};

// ---- Decision record 38 (S-17-triggers): the five shared chat moments, shout-outs in, title or
// category changes and Twitch's creator goals. Kept apart so other menu additions merge cleanly. ----
const DECISION_38_TRIGGER_WORDS: Readonly<Record<string, string>> = {
  "twitch.watch_streak": "Someone shares a watch streak",
  "twitch.sub.upgraded": "Someone upgrades a gifted or Prime sub",
  "twitch.pay_it_forward": "Someone pays a gifted sub forward",
  "twitch.bits_badge": "Someone shares a new bits badge",
  "twitch.mod_anniversary": "A mod shares their mod anniversary",
  "twitch.shoutout.received": "Another channel shouts you out",
  "twitch.channel.updated": "The title or category changes",
  "twitch.goal.begin": "A Twitch goal starts",
  "twitch.goal.progress": "A Twitch goal moves on",
  "twitch.goal.end": "A Twitch goal ends",
};

/** Decision record 51: what else donors pay for, beside donations; decision record 65 adds Fourthwall's gifts to chat. */
const DONOR_TRIGGER_WORDS: Readonly<Record<string, string>> = {
  [DONATION_EVENTS.membership]: "Someone joins or renews a membership",
  [DONATION_EVENTS["shop-order"]]: "Someone buys from your shop",
  [DONATION_EVENTS.commission]: "Someone commissions you",
  [DONATION_EVENTS["chat-gift"]]: "Someone buys gifts for chat on Fourthwall",
};
/** Decision 110: gifts from the streamer's wishlist, which are no donations. On Buy Me a Coffee viewers pay towards one (decision 111). */
const WISHLIST_TRIGGER_WORDS: Readonly<Record<string, string>> = {
  [DONATION_EVENTS["wishlist-gift"]]: "A viewer buys a wishlist gift",
  [DONATION_EVENTS["wishlist-chip-in"]]: "A viewer chips in for a gift",
  [DONATION_EVENTS["wishlist-funded"]]: "A wishlist gift is fully funded",
};
/** Decision record 65 (S-17-triggers "Supporters"): what supporters on Patreon, Fourthwall and Buy Me a Coffee do that is no payment. */
const SUPPORTER_TRIGGER_WORDS: Readonly<Record<string, string>> = {
  [SUPPORTER_EVENTS.changed]: "A member changes tier",
  [SUPPORTER_EVENTS.ended]: "A membership ends",
  [SUPPORTER_EVENTS.drawStarted]: "A gift draw starts on Fourthwall",
  [SUPPORTER_EVENTS.drawEnded]: "A gift draw ends on Fourthwall",
};
/** The membership trigger with "Paid again" chosen has a menu entry of its own (S-17-triggers). */
export const PAID_AGAIN_WORDS = "Someone pays again for a membership";
/** S-17's "From" for a donation: any service, or one of them by name. */
export const SERVICE_CHOICES: readonly { value: "" | DonationProviderId; label: string }[] = [
  { value: "", label: "Any service" },
  ...DONATION_PROVIDERS.map((value) => ({ value, label: DONATION_PROVIDER_WORDS[value] })),
];
/** The services each trigger with a "From" can come from: only those that send it. null: the trigger has no "From". */
const FROM_SERVICES: Readonly<Record<string, readonly DonationProviderId[]>> = {
  [DONATION_EVENTS.donation]: DONATION_PROVIDERS.filter((p) => p !== "patreon" && p !== "throne"),
  [DONATION_EVENTS.membership]: ["kofi", "patreon", "fourthwall", "bmac"],
  [DONATION_EVENTS["shop-order"]]: ["kofi", "fourthwall", "bmac"],
  [SUPPORTER_EVENTS.changed]: ["patreon", "fourthwall", "bmac"],
  [SUPPORTER_EVENTS.ended]: ["patreon", "fourthwall", "bmac"],
};
export function fromChoices(event: string, current?: DonationProviderId): { value: "" | DonationProviderId; label: string }[] | null {
  const services = FROM_SERVICES[event];
  if (!services) return null;
  // One chosen before that no longer sends it stays, so the trigger is not changed behind the streamer's back.
  const shown = current && !services.includes(current) ? [...services, current] : services;
  return [{ value: "", label: "Any service" }, ...shown.map((value) => ({ value, label: DONATION_PROVIDER_WORDS[value] }))];
}
/** S-17-triggers "Payments" for "Someone joins or renews a membership". */
export const PAID_CHOICES: readonly { value: "any" | "new" | "again"; label: string }[] = [
  { value: "any", label: "Any payment" },
  { value: "new", label: "New members" },
  { value: "again", label: "Paid again" },
];

/** Decision record 48: before an ad break, and after it. */
const AD_TRIGGER_WORDS: Readonly<Record<string, string>> = {
  [AD_BREAK_SOON_EVENT]: "An ad break is about to start",
  "twitch.ad_break.ended": "An ad break ends",
};
export const AD_EVENTS: readonly string[] = [AD_BREAK_SOON_EVENT, "twitch.ad_break.started", "twitch.ad_break.ended"];

/** Decision record 58 (S-44): "The wheel lands", with the result. */
const WHEEL_TRIGGER_WORDS: Readonly<Record<string, string>> = {
  "wheel.landed": "The wheel lands",
};

/** Decision 68: a giveaway's moments (S-17), each with the giveaway and, for a viewer's, who. */
export const GIVEAWAY_TRIGGER_WORDS: Readonly<Record<string, string>> = {
  "giveaway.opened": "A giveaway opens",
  "giveaway.entered": "Someone enters a giveaway",
  "giveaway.closed": "A giveaway's entries close",
  "giveaway.drawn": "A giveaway winner is drawn",
  "giveaway.accepted": "A giveaway winner is accepted",
  "giveaway.cancelled": "A giveaway is cancelled",
};

/** Decision record 55: the running order's moments (S-17), sent by the running order itself. */
export const SHOW_TRIGGER_WORDS: Readonly<Record<string, string>> = {
  [SHOW_EVENTS.started]: "The show starts",
  [SHOW_EVENTS.partStarted]: "A part of the show starts",
  [SHOW_EVENTS.ended]: "The show ends",
};

/** Decision record 60: viewer points' two big wins, sent by the points engine. */
const POINTS_TRIGGER_WORDS: Readonly<Record<string, string>> = {
  "points.slots_jackpot": "Someone hits the slots jackpot",
  "points.big_heist": "A heist crew takes home a big win",
};

/** S-O16: a goal bar with a target of its own is reached ("Goal reached"). */
const GOAL_BAR_TRIGGER_WORDS: Readonly<Record<string, string>> = {
  [GOAL_REACHED_EVENT]: "A goal bar reaches its target",
};
/** Gap fixes 2026-12-22 (S-17-builtin): Twitch's own rewards and Power-ups. */
const BUILTIN_TRIGGER_WORDS: Readonly<Record<string, string>> = {
  [BUILTIN_REWARD_EVENT]: "Someone uses one of Twitch's own rewards",
  [POWER_UP_EVENT]: "Someone uses a Power-up",
};
/** S-17-builtin's "Which" for Twitch's own rewards: any of them, or one. */
export const BUILTIN_CHOICES: readonly { value: string; label: string }[] = [
  { value: "", label: "Any of them" },
  ...TWITCH_BUILTIN_REWARDS.map((value) => ({ value, label: TWITCH_BUILTIN_REWARD_WORDS[value] })),
];
/** S-17-builtin's "Which" for Power-ups: any of them, or one. */
export const POWER_UP_CHOICES: readonly { value: string; label: string }[] = [
  { value: "", label: "Any Power-up" },
  ...TWITCH_POWER_UPS.map((value) => ({ value, label: TWITCH_POWER_UP_WORDS[value] })),
];

/** The mock-up's phrasing for triggers; other events use the Core's label. */
const TRIGGER_WORDS: Readonly<Record<string, string>> = {
  ...DECISION_38_TRIGGER_WORDS,
  ...BUILTIN_TRIGGER_WORDS,
  "twitch.follow": "Someone follows",
  "twitch.sub": "Someone subscribes",
  "twitch.resub": "Someone resubscribes",
  "twitch.gift.single": "Someone gifts a sub",
  "twitch.gift.batch": "Someone gifts several subs",
  "twitch.cheer": "Someone cheers",
  "twitch.raid": "Someone raids you",
  "twitch.raid.outgoing": "You raid another channel",
  "twitch.reward.redeemed": "A channel point reward is redeemed",
  "twitch.reward.updated": "A redemption is completed or refunded",
  "twitch.hype_train.begin": "A Hype Train starts",
  "twitch.hype_train.progress": "A Hype Train moves on",
  "twitch.hype_train.level_up": "A Hype Train reaches a new level",
  "twitch.hype_train.end": "A Hype Train ends",
  "twitch.ban": "A viewer is banned or timed out",
  ...AD_TRIGGER_WORDS,
  "twitch.ad_break.started": "An ad break starts",
  "chat.message": "Someone chats",
  "chat.command": "Someone types a command",
  "stream.started": "The stream goes live",
  "stream.ended": "The stream ends",
  "donation.received": "A donation arrives",
  ...DONOR_TRIGGER_WORDS,
  ...WISHLIST_TRIGGER_WORDS,
  ...SUPPORTER_TRIGGER_WORDS,
  "timer.fired": "On a timer",
  "manual.fired": "You play it by hand",
  "alerts.catch_up": "Held alerts are caught up in one",
  ...WHEEL_TRIGGER_WORDS,
  ...POINTS_TRIGGER_WORDS,
  ...GOAL_BAR_TRIGGER_WORDS,
  ...GIVEAWAY_TRIGGER_WORDS,
  ...SHOW_TRIGGER_WORDS,
};

/** The trigger's own words, without its options ("Someone types a command"), for menus. */
export function eventWords(event: string, labels: Pick<RuleLabels, "events">): string {
  const words = TRIGGER_WORDS[event] ?? labels.events.get(event);
  return words === undefined ? event : spell(words);
}

export function triggerTitle(t: Trigger, labels: RuleLabels): string {
  if (t.event === "chat.command" && t.command?.name) return `Someone types !${t.command.name}`;
  if (t.event === "timer.fired" && t.timer) return timerTitle(t.timer);
  if (t.event === "twitch.reward.redeemed" && t.reward?.id) {
    const title = labels.rewardTitle(t.reward.id);
    return title ? `"${title}" is redeemed` : "A channel point reward is redeemed";
  }
  if (t.event === "twitch.reward.updated" && t.reward?.id) {
    const title = labels.rewardTitle(t.reward.id);
    return title ? `A "${title}" redemption is completed or refunded` : "A redemption is completed or refunded";
  }
  if (t.event === DONATION_EVENTS.donation && t.from) return `A ${donationServiceName(t.from)} donation arrives`;
  const supporter = supporterTitle(t);
  if (supporter) return supporter;
  // Decision record 38.
  if (t.event === "twitch.channel.updated" && t.watch) return t.watch === "title" ? "The title changes" : "The category changes";
  if (t.event === AD_BREAK_SOON_EVENT && t.before) return `An ad break is ${durationWords(t.before)} away`;
  if (t.event === BUILTIN_REWARD_EVENT && t.builtin) return `Someone uses "${TWITCH_BUILTIN_REWARD_WORDS[t.builtin]}"`;
  if (t.event === POWER_UP_EVENT && t.powerUp) return `Someone uses "${TWITCH_POWER_UP_WORDS[t.powerUp]}"`;
  const show = showTitle(t, labels);
  if (show) return show;
  return eventWords(t.event, labels);
}

/** Decision record 55: "The show "Friday" starts", "The part "Gameplay" of "Friday" starts". Null without a show it can name. */
function showTitle(t: Trigger, labels: RuleLabels): string | null {
  if (!isShowEvent(t.event) || !t.show) return null;
  const show = labels.showName?.(t.show);
  if (!show) return null;
  if (t.event === SHOW_EVENTS.started) return `The show "${show}" starts`;
  if (t.event === SHOW_EVENTS.ended) return `The show "${show}" ends`;
  const part = t.part ? labels.partName?.(t.show, t.part) : undefined;
  return part ? `The part "${part}" of "${show}" starts` : `A part of "${show}" starts`;
}

// ---- Gap fixes 2026-12-22 (S-17-timers): a timer at a time of day, or once. ----

const DAY_SHORT = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"] as const;
const DAY_LONG = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"] as const;
const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"] as const;
/** S-17-timers' day buttons, Monday first as the UK week starts. */
export const WEEK_DAYS: readonly { day: number; short: string; long: string }[] = [1, 2, 3, 4, 5, 6, 0].map((day) => ({
  day,
  short: DAY_SHORT[day]!,
  long: DAY_LONG[day]!,
}));

/** "every day", "on weekdays", "at weekends", "on Monday, Wednesday and Friday". */
export function daysWords(days: readonly number[]): string {
  const set = new Set(days);
  if (set.size === 7) return "every day";
  const weekdays = [1, 2, 3, 4, 5];
  if (set.size === 5 && weekdays.every((d) => set.has(d))) return "on weekdays";
  if (set.size === 2 && set.has(0) && set.has(6)) return spell("at weekends");
  const names = WEEK_DAYS.filter((d) => set.has(d.day)).map((d) => d.long);
  if (names.length === 0) return "on no days";
  return `on ${names.length === 1 ? names[0] : `${names.slice(0, -1).join(", ")} and ${names.at(-1)}`}`;
}

/** "Sunday 31 January 2027" (with the year only when it is not this year). */
export function dateWords(date: string, now: number = Date.now()): string {
  const [y, m, d] = date.split("-").map(Number);
  const at = new Date(y ?? 1970, (m ?? 1) - 1, d ?? 1);
  const sameYear = at.getFullYear() === new Date(now).getFullYear();
  // Written out by hand: Chromium and Node put a comma after the day in different places.
  return weekdayDayMonthWords(DAY_LONG[at.getDay()] ?? "", at.getDate(), MONTHS[at.getMonth()] ?? "", sameYear ? undefined : at.getFullYear());
}

/** The timer trigger's title: "Every 10 minutes", "Every day at 19:30", "Once, on Sunday 31 January at 20:00". */
export function timerTitle(timer: NonNullable<Trigger["timer"]>, now?: number): string {
  if (timer.mode === "daily" && timer.time) {
    const days = daysWords(timer.days ?? EVERY_DAY);
    return `${days.charAt(0).toUpperCase()}${days.slice(1)} at ${timer.time}`;
  }
  if (timer.mode === "once" && timer.time && timer.date) return `Once, on ${dateWords(timer.date, now)} at ${timer.time}`;
  return `Every ${durationWords(timer.intervalSeconds)}`;
}

/** When a one-off timer's moment is, in ms on this PC's clock; null when it has none. */
export function onceAt(timer: NonNullable<Trigger["timer"]>): number | null {
  if (timer.mode !== "once" || !timer.time || !timer.date) return null;
  const [y, m, d] = timer.date.split("-").map(Number);
  const [h, min] = timer.time.split(":").map(Number);
  return new Date(y ?? 1970, (m ?? 1) - 1, d ?? 1, h ?? 0, min ?? 0).getTime();
}

/** The help line under the timer's fields (S-17-timers), true of what the timer runner does. */
export function timerHelp(timer: NonNullable<Trigger["timer"]>, now: number = Date.now()): string {
  const live = "It runs whether or not you are live; add the check The stream is live to run it only then.";
  if (timer.mode === "once") {
    const at = onceAt(timer);
    if (at !== null && at <= now) return "That time has passed, so it won't run. Choose a later one.";
    return `It runs once, by this PC's clock, if ShowSteward is open then. ${live}`;
  }
  if (timer.mode === "daily") return `By this PC's clock, while ShowSteward is open. ${live}`;
  return live;
}

export function triggerDetail(t: Trigger, labels: RuleLabels): string | null {
  if (isShowEvent(t.event)) return showDetail(t, labels);
  if (t.command) return t.command.aliases.length ? `Also ${t.command.aliases.map((a) => `!${a}`).join(", ")}` : null;
  if (t.timer) return !t.timer.mode && t.timer.atStreamStart ? "Also when the stream starts" : null;
  if (t.event === "twitch.reward.redeemed" || t.event === "twitch.reward.updated") return t.reward?.id ? null : "Any reward";
  if (FROM_SERVICES[t.event]) return t.from ? null : "From any service";
  if (t.event === BUILTIN_REWARD_EVENT) return t.builtin ? null : "Any of them";
  if (t.event === POWER_UP_EVENT) return t.powerUp ? null : "Any Power-up";
  return decision38Detail(t);
}

/** Decision record 55: what the running order's triggers are narrowed to, or that what they name has gone. */
function showDetail(t: Trigger, labels: RuleLabels): string | null {
  if (!t.show) return t.event === SHOW_EVENTS.partStarted ? "Any show, any part" : "Any show";
  // Only once the shows are known: before then nothing is said.
  if (!labels.showName) return null;
  if (!labels.showName(t.show)) return "The show it names has been deleted. Choose another.";
  if (t.event !== SHOW_EVENTS.partStarted) return null;
  if (!t.part) return "Any part";
  return labels.partName?.(t.show, t.part) ? null : "The part it names has been taken out of the show. Choose another.";
}

/** Decision record 65: a membership trigger's payments and service, and the shop and supporter triggers with their service. */
function supporterTitle(t: Trigger): string | null {
  const from = t.from ? donationServiceName(t.from) : null;
  switch (t.event) {
    case DONATION_EVENTS.membership:
      if (t.paid === "again") return from ? `Someone pays again for a ${from} membership` : PAID_AGAIN_WORDS;
      if (t.paid === "new") return from ? `Someone becomes a ${from} member` : "Someone becomes a member";
      return from ? `Someone joins or renews a ${from} membership` : null;
    case DONATION_EVENTS["shop-order"]:
      return from ? `Someone buys from your ${from} shop` : null;
    case SUPPORTER_EVENTS.changed:
      return from ? `A ${from} member changes tier` : null;
    case SUPPORTER_EVENTS.ended:
      return from ? `A ${from} membership ends` : null;
    default:
      return null;
  }
}

/** S-17's "From" for "Someone upgrades a gifted or Prime sub". */
export const UPGRADE_CHOICES: readonly { value: "either" | "gift" | "prime"; label: string }[] = [
  { value: "either", label: "Either" },
  { value: "gift", label: "Gifted sub" },
  { value: "prime", label: "Prime" },
];
/** S-17's "Watch" for "The title or category changes". */
export const WATCH_CHOICES: readonly { value: "title" | "category" | "either"; label: string }[] = [
  { value: "title", label: "Title" },
  { value: "category", label: "Category" },
  { value: "either", label: "Either" },
];
/** S-17's "Goal" for the three goal triggers: any goal, or one kind. */
export const GOAL_CHOICES: readonly { value: string; label: string }[] = [
  { value: "", label: "Any goal" },
  { value: "follow", label: TWITCH_GOAL_WORDS.follow },
  { value: "subscription", label: TWITCH_GOAL_WORDS.subscription },
  { value: "new_subscription", label: TWITCH_GOAL_WORDS.new_subscription },
  { value: "new_bit", label: TWITCH_GOAL_WORDS.new_bit },
  { value: "new_cheerer", label: TWITCH_GOAL_WORDS.new_cheerer },
];
export const GOAL_EVENTS: readonly string[] = ["twitch.goal.begin", "twitch.goal.progress", "twitch.goal.end"];
/** Fourthwall's gift draws: about no one viewer, so no {user}. */
export const DRAW_EVENTS: readonly string[] = [SUPPORTER_EVENTS.drawStarted, SUPPORTER_EVENTS.drawEnded];

/** The help line under a decision record 38 trigger's fields (S-17-triggers), or null. */
export function triggerHelp(event: string, paid?: Trigger["paid"]): string | null {
  if (event === DONATION_EVENTS.membership)
    return paid === "again"
      ? "Gives {user}, {tier} and {amount}. Renewals play no alert by themselves."
      : "Ko-fi, Patreon, Fourthwall and Buy Me a Coffee. Gives {user}, {tier}, {amount} and {joined}. Only a new member plays the Membership alert.";
  if (event === DONATION_EVENTS.commission) return "On Ko-fi or Buy Me a Coffee. Gives {user}, {amount} and {message}.";
  if (event === SUPPORTER_EVENTS.changed)
    return "Upgrades and downgrades on Patreon, and changes on Fourthwall and Buy Me a Coffee. Gives {user}, {tier}, {amount} and {change}.";
  if (event === SUPPORTER_EVENTS.ended) return spell("Cancelled on Patreon or Buy Me a Coffee, or expired on Fourthwall. Gives {user} and {tier}.");
  if (event === SUPPORTER_EVENTS.drawStarted) return "Fourthwall runs the draw. Gives {item}, {count} and {duration}, how long it runs.";
  if (event === SUPPORTER_EVENTS.drawEnded) return "Fourthwall runs the draw. Gives {item}, {count} and {winners}, the winners' names.";
  if (event === DONATION_EVENTS["chat-gift"]) return "A viewer bought gifts that Fourthwall gives away in chat. Gives {user}, {count}, {item} and {amount}.";
  if (event === DONATION_EVENTS["wishlist-gift"])
    return 'On Throne. Gives {user}, {item} and {amount}, what it cost. A surprise has no {amount}, and its {item} is "a surprise gift".';
  if (event === DONATION_EVENTS["wishlist-chip-in"])
    return "On Throne or Buy Me a Coffee, for a gift that viewers pay for together. Gives {user}, {item} and {amount}, what they put in.";
  if (event === DONATION_EVENTS["wishlist-funded"])
    return "On Throne or Buy Me a Coffee, once viewers have paid for all of it. Gives {item}. It is from nobody in particular, so there is no {user}.";
  if (event === "twitch.channel.updated") return "On Twitch, by you, a mod, a rule, or Twitch's own site.";
  if (GOAL_EVENTS.includes(event)) return "Gives {goal}, {current} and {target}. Goals are made on Twitch, in your Creator Dashboard.";
  if (event === "twitch.sub.upgraded") return "Gives {user}, {kind} and {tier}.";
  if (event === AD_BREAK_SOON_EVENT) return "Only for ads Twitch has scheduled. An ad you run yourself starts straight away.";
  if (event === "twitch.ad_break.ended") return "Counted from how long Twitch says the break is. It also runs if the stream ends during the ads.";
  if (event === GOAL_REACHED_EVENT)
    return "Any goal bar with a target of its own, once each time it fills. Gives {goal}, {current} and {target}. Twitch goals have triggers of their own.";
  if (event === BUILTIN_REWARD_EVENT)
    return "Gives {user}, {reward}, {cost} and {input} (the message, for Highlight my message and a sub-only message), or {emote} for an emote. Twitch decides which of these your channel has.";
  if (event === POWER_UP_EVENT) return "Gives {user}, {power_up}, {bits}, {message} and {emote}. Bits spent on a Power-up are not a cheer.";
  // Decision record 55.
  if (event === SHOW_EVENTS.started) return "When a show of your running order starts, however it was started. Gives {show}.";
  if (event === SHOW_EVENTS.partStarted)
    return "The first part too, and a part you go back to. Gives {show} and {part}. A rule started here can't move the show itself.";
  if (event === SHOW_EVENTS.ended) return "However the show ended. Not when a rehearsal is stopped part way. Gives {show} and {part}, the part it was in.";
  return null;
}

function decision38Detail(t: Trigger): string | null {
  if (t.event === "twitch.shoutout.received") return "Any channel. Gives {user} (the channel) and {viewers} (how many saw it).";
  if (GOAL_EVENTS.includes(t.event)) return t.goal ? `${TWITCH_GOAL_WORDS[t.goal]} goal` : "Any goal";
  if (t.event === "twitch.sub.upgraded") return t.upgrade === "gift" ? "From a gifted sub" : t.upgrade === "prime" ? "From Prime" : "A gifted or Prime sub";
  return null;
}

const ROLE_WORDS: Readonly<Record<string, string>> = {
  everyone: "anyone",
  broadcaster: "you",
  moderator: "a mod",
  vip: "a VIP",
  subscriber: "a sub",
  follower: "a follower",
};

const FIELD_WORDS: Readonly<Record<AmountField, string>> = {
  amount: "amount",
  bits: "bits",
  count: "number of subs gifted",
  viewers: "number of raiders",
  months: "months subscribed",
  tier: "sub tier",
  cost: "reward's cost",
  streak: "watch streak",
  badge: "bits badge",
  won: "number won",
  bet: "number bet",
};

export const AMOUNT_LABELS: Readonly<Record<AmountField, string>> = {
  amount: "Amount of money",
  bits: "Bits",
  count: "Subs gifted",
  viewers: "Raiders",
  months: "Months subscribed",
  tier: "Sub tier",
  cost: "Reward's cost",
  streak: "Watch streak",
  badge: "Bits badge",
  won: "Won",
  bet: "Bet",
};

/** The big wins' triggers, and the game each is played in. */
const POINTS_TRIGGER_GAMES: Readonly<Record<string, PointsGame>> = { "points.slots_jackpot": "slots", "points.big_heist": "heist" };

/**
 * The name of the points a rule's "won" and "bet" are in: its big-win triggers' games' currency, when they
 * share one. Undefined when it isn't known, or two games use different currencies.
 */
export function pointsNameOf(triggers: readonly Pick<Trigger, "event">[], labels: Pick<RuleLabels, "gameCurrency">): string | undefined {
  const names = new Set<string | undefined>();
  for (const t of triggers) {
    const game = POINTS_TRIGGER_GAMES[t.event];
    if (game) names.add(labels.gameCurrency?.(game));
  }
  return names.size === 1 ? [...names][0] : undefined;
}

/** "Coins won", "Bits", "Amount of money": what an amount check compares, with the points' name for a big win. */
export function amountLabel(field: AmountField, points?: string): string {
  if (field !== "won" && field !== "bet") return AMOUNT_LABELS[field];
  const name = points ?? UNKNOWN_CURRENCY;
  return `${name.charAt(0).toUpperCase()}${name.slice(1)} ${field}`;
}

/** The words after an amount check's number: "bits", "Coins won" (the streamer's name as they wrote it). */
export function amountUnit(field: AmountField, points?: string): string {
  return field === "won" || field === "bet" ? `${points ?? UNKNOWN_CURRENCY} ${field}` : AMOUNT_LABELS[field].toLowerCase();
}

/** The amount check's own words: "number of Coins won". */
const fieldWords = (field: AmountField, points: string | undefined): string =>
  field === "won" || field === "bet" ? `number of ${points ?? UNKNOWN_CURRENCY} ${field}` : (FIELD_WORDS[field] ?? field);

export const TEXT_LABELS: Readonly<Record<string, string>> = {
  message: "The message",
  args: "The words after the command",
  input: "What the viewer typed for the reward",
};

/** "£10", "£2.50", "100": money in its currency when there is one. */
export function amountWords(value: number, currency: string | null): string {
  if (!currency) return count(value);
  try {
    return new Intl.NumberFormat("en-GB", { style: "currency", currency, minimumFractionDigits: Number.isInteger(value) ? 0 : 2 }).format(value);
  } catch {
    return `${count(value)} ${currency}`;
  }
}

const listWords = (items: readonly string[], last = "or"): string =>
  items.length <= 1 ? (items[0] ?? "") : `${items.slice(0, -1).join(", ")} ${last} ${items[items.length - 1] ?? ""}`;

/**
 * A check's words. `points`: the name of the points a big win's "won" and "bet" are in (pointsNameOf). `roleName`:
 * the streamer's own roles' names, for "or has Friend" (S-17-roles).
 */
export function conditionTitle(c: Condition, points?: string, roleName?: (id: string) => string | undefined): string {
  switch (c.kind) {
    case "live":
      return c.when === "live" ? "The stream is live" : "The stream is offline";
    case "role": {
      if (c.anyOf.includes("everyone")) return "Anyone";
      const who = listWords(c.anyOf.filter((r) => r !== "broadcaster").map((r) => ROLE_WORDS[r] ?? r));
      const tier = c.minTier && c.minTier > 1 ? ` (Tier ${c.minTier} or above)` : "";
      const own = c.ownRoles ?? [];
      const named = own.flatMap((id) => roleName?.(id) ?? []);
      // A role whose name isn't known here (not read yet) is still a role.
      const has = own.length === 0 ? "" : named.length > 0 ? listWords(named) : "one of your roles";
      if (who && has) return `The viewer is ${who}${tier}, or has ${has}`;
      if (has) return `The viewer has ${has}`;
      return who ? `The viewer is ${who}${tier}` : "Only you";
    }
    case "cooldown":
      return `At most once every ${durationWords(c.seconds)}${c.per === "user" ? " for each viewer" : ""}`;
    case "amount": {
      const what = fieldWords(c.field, points);
      const n = (v: number): string => (c.field === "tier" ? `Tier ${v}` : amountWords(v, c.currency));
      const head = `The ${what} is`;
      if (c.min !== null && c.max !== null) return c.min === c.max ? `${head} ${n(c.min)}` : `${head} ${n(c.min)} to ${n(c.max)}`;
      return c.min !== null ? `${head} ${n(c.min)} or more` : `${head} ${n(c.max ?? 0)} or less`;
    }
    case "chatActivity":
      return `At least ${count(c.minMessages)} chat ${c.minMessages === 1 ? "line" : "lines"} ${c.withinMinutes === null ? "since it last ran" : `in the last ${durationWords(c.withinMinutes * 60)}`}`;
    case "text": {
      const what = TEXT_LABELS[c.field] ?? "The message";
      const how = { exact: "is", startsWith: "starts with", contains: "contains", word: "has the word", pattern: "matches" }[c.mode];
      return `${what} ${how} "${clip(c.value, 40)}"`;
    }
    case "field":
      if (c.field === "provider" && typeof c.equals === "string") return `${detailLabel(c.field)} is ${donationServiceName(c.equals)}`;
      return `${detailLabel(c.field)} is ${typeof c.equals === "string" ? `"${clip(c.equals, 40)}"` : String(c.equals)}`;
    case "timeOfDay":
      return `The time is between ${c.from} and ${c.to}`;
    case "obsScene": {
      const names = listWords(c.scenes.map((x) => `"${clip(x, 40)}"`));
      if (!names) return "The OBS scene is…";
      return c.is ? `The OBS scene is ${names}` : `The OBS scene is not ${names}`;
    }
    case "firstChat":
      return "It is the viewer's first message this stream";
    case "firstTimeChatter":
      return "It is their first time in your chat";
    // Decision record 60: a command's price (S-13), shown as a check.
    case "points":
      return `Has ${priceWords(c.amount, currencyWords(c.currency))}`;
    case "any":
      return c.conditions.length ? `Any of: ${c.conditions.map((x) => lowerFirst(conditionTitle(x, points, roleName))).join("; ")}` : "Any of: (no checks yet)";
    case "all":
      return c.conditions.length ? `All of: ${c.conditions.map((x) => lowerFirst(conditionTitle(x, points, roleName))).join("; ")}` : "All of: (no checks yet)";
    case "not":
      if (c.condition.kind === "any")
        return c.condition.conditions.length
          ? `None of: ${c.condition.conditions.map((x) => lowerFirst(conditionTitle(x, points, roleName))).join("; ")}`
          : "None of: (no checks yet)";
      return `Not: ${lowerFirst(conditionTitle(c.condition, points, roleName))}`;
  }
}

const DETAIL_LABELS: Readonly<Record<string, string>> = {
  provider: "The donation service",
  charity: "The charity it went to",
  tier: "The membership's tier",
  // Decision record 65.
  item: "What was bought",
  change: "Whether they moved up or down",
  why: "Why it ended (cancelled or expired)",
  winnersText: "Who won the draw",
  first: "They just became a member (not a renewal)",
  items: "How many things they bought",
  isGift: "The sub was gifted",
  "reward.title": "The reward's name",
  status: "The redemption's status",
  permanent: "It is a ban (not a timeout)",
  automatic: "Twitch started the ad",
  atStreamStart: "It is the post at stream start",
  from: "Where it was played from",
  level: "The Hype Train's level",
  trainType: "The Hype Train's kind",
  // Decision record 38.
  kind: "The sub it was (gift or prime)",
  titleChanged: "The title changed",
  categoryChanged: "The category changed",
  goalType: "The goal's kind",
  achieved: "The goal was reached",
  // Decision record 58.
  "wheel.name": "The wheel's name",
  result: "What the wheel landed on",
  shown: "Viewers saw it land",
  // Decision 68.
  "giveaway.name": "The giveaway's name",
  "giveaway.prize": "The prize",
  via: "How they entered",
  // Decision record 55.
  "show.name": "The show's name",
  "part.name": "The part's name",
  "part.number": "Which part it is: 1 for the first",
  parts: "How many parts the show has",
  // S-O16: "Goal reached".
  name: "The goal bar's name",
  counts: "What the goal bar counts",
};

export function detailLabel(field: string): string {
  const words = DETAIL_LABELS[field];
  return words !== undefined ? spell(words) : field ? `The event's ${field}` : "A detail of the event";
}

export const CHECK_MENU: readonly { kind: CheckKind; label: string }[] = [
  { kind: "live", label: "The stream is live (or offline)" },
  { kind: "role", label: "The viewer is a sub, VIP or mod" },
  { kind: "amount", label: "The amount" },
  { kind: "text", label: "The message contains" },
  { kind: "cooldown", label: "A cooldown" },
  { kind: "chatActivity", label: "Chat has been active" },
  { kind: "field", label: "A detail of the event" },
  { kind: "timeOfDay", label: "The time of day" },
  { kind: "obsScene", label: "The OBS scene" },
  { kind: "firstChat", label: "The viewer's first message this stream" },
  { kind: "firstTimeChatter", label: "First time in your chat" },
  { kind: "group", label: "A group: all, any or none of these" },
];

/** A group check's three ways (S-17, nested checks). */
export const GROUP_MODES: readonly { value: "all" | "any" | "none"; label: string }[] = [
  { value: "all", label: "All of these" },
  { value: "any", label: "Any of these" },
  { value: "none", label: "None of these" },
];

/** What a running rule does when it is triggered again (S-17 Running). */
export const WHILE_RUNNING_CHOICES: readonly { value: WhileRunning; label: string }[] = [
  { value: "queue", label: "Wait its turn" },
  { value: "parallel", label: "Run alongside" },
  { value: "ignore", label: "Ignore the new one" },
];

export const LANE_WORDS: Readonly<Record<string, string>> = { alerts: "Alerts lane", effects: "Full-screen effects lane" };

const str = (v: unknown): string => (typeof v === "string" ? v : "");

/** A counter step's counter: its name, looked up from the id or name the step holds (UX-119); as held when not found. */
function counterWords(ref: unknown, labels: Pick<RuleLabels, "counterName">): string {
  const held = str(ref).trim();
  return held ? `"${labels.counterName?.(held) ?? held}"` : "a counter";
}

/** A step's title, as on its block: "Play "Confetti burst"", "Send a chat message", "Wait 8 seconds". */
export function stepTitle(node: ActionNode, labels: RuleLabels): string {
  switch (node.type) {
    case "wait":
      return `Wait ${waitWords(node.ms / 1000)}`;
    case "set":
      return `Set {${node.name}}`;
    case "sequence":
      return "These, in order";
    case "parallel":
      return "At the same time";
    case "random":
      return "One of these, at random";
    case "first":
      return "The first that fits";
    case "action":
      break;
  }
  const p = node.params;
  const named = (id: string, fallback: string): string => (id ? `"${labels.animationName(id) ?? id}"` : fallback);
  switch (node.action) {
    case "overlay.animation":
      return `Play ${named(str(p.animation), "an animation")}`;
    case "overlay.animation.hide":
      return `Hide ${named(str(p.animation), "an animation")}`;
    case "chat.send":
      return "Send a chat message";
    case "chat.command-reply":
      return "Reply in chat";
    case "chat.next-message":
      return "Post the next message from a list";
    case "obs.switch-scene":
      return str(p.scene) ? `Switch OBS to "${str(p.scene)}"` : "Switch the OBS scene";
    case "obs.set-source-visible":
      return `${p.visible === false ? "Hide" : "Show"} ${str(p.source) ? `"${str(p.source)}"` : "an OBS source"}`;
    case "obs.set-muted":
      return `${p.muted === false ? "Unmute" : "Mute"} ${str(p.input) ? `"${str(p.input)}"` : "an OBS audio source"}`;
    case "alerts.mute-sounds":
      return p.to === "mute" ? "Mute alert sounds" : p.to === "unmute" ? "Turn alert sounds back on" : "Mute or unmute alert sounds";
    case "alerts.hold":
      return "Hold alerts";
    case "alerts.release":
      return p.how === "one-by-one"
        ? "Let held alerts play one by one"
        : p.how === "queues-setting"
          ? "Let held alerts play, as set in Taking turns"
          : "Let held alerts play: catch up in one";
    case "alerts.sound-volume":
      return `Set ${p.category === "effects" ? "Effect sounds" : "Alert sounds"} to ${typeof p.volume === "number" ? `${p.volume}%` : "?"}`;
    case "counter.add":
      return `Add ${typeof p.amount === "number" || typeof p.amount === "string" ? p.amount : 1} to ${counterWords(p.counter, labels)}`;
    case "counter.subtract":
      return `Take ${typeof p.amount === "number" || typeof p.amount === "string" ? p.amount : 1} from ${counterWords(p.counter, labels)}`;
    case "counter.set":
      return `Set ${counterWords(p.counter, labels)} to ${typeof p.value === "number" || typeof p.value === "string" ? p.value : 0}`;
    case "counter.reset":
      return `Reset ${counterWords(p.counter, labels)}`;
    case "counter.show": {
      const which = counterWords(p.counter, labels);
      return p.to === "on" ? `Show ${which} on stream` : p.to === "off" ? `Hide ${which} on stream` : `Show or hide ${which} on stream`;
    }
    case "wheel.spin": {
      // The step keeps the wheel's id (WHEEL4-7), shown by its name. One whose wheel has gone isn't shown as its id.
      const ref = str(p.wheel);
      const name = ref ? (labels.wheelName?.(ref) ?? (wheelIdSchema.safeParse(ref).success ? null : ref)) : null;
      return name ? `Spin "${name}"` : "Spin a wheel";
    }
    // Decision 68: giveaways and the Coins raffle.
    case "giveaway.run": {
      const name = str(p.giveaway) ? labels.giveawayName?.(str(p.giveaway)) : undefined;
      return name ? `Run the giveaway "${name}"` : "Run a giveaway";
    }
    case "giveaway.close":
      return "Close giveaway entries";
    case "giveaway.draw":
      return "Draw a giveaway winner";
    case "raffle.start":
      return typeof p.pot === "number" ? `Start a Coins raffle for ${p.pot.toLocaleString("en-GB")}` : "Start a Coins raffle";
    case "overlay.countdown.start":
      return `Start ${str(p.countdown) ? `"${str(p.countdown)}"` : "a countdown"}`;
    case "overlay.widget.show": {
      const what = p.widget === "*" ? "the whole overlay" : (str(p.widget) && labels.widgetName?.(str(p.widget))) || "something on the overlay";
      return `${p.to === "on" ? "Show" : p.to === "off" ? "Hide" : "Show or hide"} ${what}`;
    }
    case "overlay.emote-wall":
      return p.to === "on" ? "Turn the emote wall on" : p.to === "off" ? "Turn the emote wall off" : "Turn the emote wall on or off";
    case "rule.run": {
      const id = str(p.rule);
      // A rule that is gone has no name to show; the note on its step says so.
      const name = id ? labels.ruleName(id) : undefined;
      return name ? `Run "${name}"` : "Run a command or another rule";
    }
    case "sound.play": {
      const sound = soundParam(p.sound);
      const name = sound ? labels.soundName?.(sound) : undefined;
      return name ? `Play the sound "${name}"` : "Play a sound";
    }
    case "twitch.shoutout":
      return p.who === "channel" ? (str(p.channel).trim() ? `Shout out ${str(p.channel).trim()}` : "Shout out a channel") : "Shout out the viewer";
    case "twitch.reward-done":
      return p.status === "canceled" ? "Refund the reward" : "Mark the reward as done";
    case "chat.pin":
      return "Pin a chat message";
    case "twitch.shield-mode":
      return p.to === "off" ? "Turn shield mode off" : p.to === "toggle" ? "Turn shield mode on or off" : "Turn shield mode on";
    case "chat.highlight.show":
      return "Show the chat message on stream";
    case "chat.highlight.hide":
      return "Hide the chat highlight";
    // Decision record 55: the running order.
    case "show.start":
      return "Start the show";
    case "show.next":
      return "Next part of the show";
    case "show.back":
      return "Back to the part before";
    case "show.end":
      return "End the show";
    // Decision record 58: raid welcome (D-46).
    case "raid.welcome":
      return "Welcome the last raid";
    // Decision record 38.
    case "twitch.set-title":
      return str(p.title).trim() ? `Set the stream title to "${clip(str(p.title).trim(), 60)}"` : "Set the stream title";
    case "twitch.set-category":
      return str(p.category).trim() ? `Set the category to "${clip(str(p.category).trim(), 60)}"` : "Set the category";
    case "twitch.clip":
      return "Make a clip";
    case "twitch.marker":
      return "Add a stream marker";
    // Decision record 60: a command's price (S-13), taken once everything else let it run.
    case "points.take":
      return typeof p.amount === "number" ? `Take ${priceWords(p.amount, currencyWords(str(p.currency) || "coins"))}` : "Take viewer points";
    default:
      // Decision record 38: OBS filters, sources, recording and the instant replay (obs-words.ts);
      // decision record 40: polls and predictions (poll-words.ts) and Read aloud (read-aloud-words.ts);
      // music (music-words.ts).
      return (
        // Decision record 63: lights and other apps (lights-words.ts).
        lightsStepTitle(node) ??
        // Decision record 63: Web request and Run a program (web-program-words.ts).
        webProgramStepTitle(node) ??
        // Decision record 34: Post to Discord (discord-step-words.ts).
        discordStepTitle(node) ??
        readAloudStepTitle(node) ??
        obsStepTitle(node) ??
        pollStepTitle(node) ??
        musicStepTitle(node, labels.playlistName) ??
        labels.actions.get(node.action) ??
        node.action
      );
  }
}

function soundParam(v: unknown): { source: "library"; id: string } | { source: "file"; asset: string } | null {
  if (typeof v !== "object" || v === null) return null;
  const s = v as { source?: unknown; id?: unknown; asset?: unknown };
  if (s.source === "library" && typeof s.id === "string" && s.id) return { source: "library", id: s.id };
  if (s.source === "file" && typeof s.asset === "string" && s.asset) return { source: "file", asset: s.asset };
  return null;
}

/** "8 seconds" for an animation step given a length. */
const lengthWords = (ms: unknown): string => (typeof ms === "number" ? ` · ${durationWords(ms / 1000)}` : "");

/** The small line under a step's title, or null. */
export function stepDetail(node: ActionNode, labels: RuleLabels): string | null {
  if (node.type === "set") return node.template ? `To "${clip(node.template, 60)}"` : "To nothing yet";
  if (node.type === "parallel") return `${node.branches.length} ${node.branches.length === 1 ? "group" : "groups"} start together`;
  if (node.type === "random") return `${node.choices.length} choices`;
  if (node.type === "first") return `${node.cases.length} ${node.cases.length === 1 ? "case" : "cases"}${node.otherwise ? ", and otherwise" : ""}`;
  if (node.type === "sequence") return node.stopOnError ? "Stops at the first that fails" : null;
  if (node.type !== "action") return null;
  const obsDetail = obsStepDetail(node);
  if (obsDetail !== undefined) return obsDetail;
  // Decision record 63: lights and other apps (lights-words.ts).
  const lightsDetail = lightsStepDetail(node);
  if (lightsDetail !== undefined) return lightsDetail;
  const pollDetail = pollStepDetail(node);
  if (pollDetail !== undefined) return pollDetail;
  const musicDetail = musicStepDetail(node);
  if (musicDetail !== undefined) return musicDetail;
  const readDetail = readAloudStepDetail(node);
  if (readDetail !== undefined) return readDetail;
  const webDetail = webProgramStepDetail(node);
  if (webDetail !== undefined) return webDetail;
  const discordDetail = discordStepDetail(node);
  if (discordDetail !== undefined) return discordDetail;
  const p = node.params;
  switch (node.action) {
    case "overlay.animation": {
      const lane = LANE_WORDS[str(p.lane) || "alerts"] ?? "Alerts lane";
      const sound = typeof p.sound === "object" && p.sound !== null && (p.sound as { source?: unknown }).source === "none" ? " · no sound" : "";
      return `${lane}${lengthWords(p.durationMs)}${sound}${p.wait === false ? " · carries on without waiting" : ""}`;
    }
    case "sound.play":
      return `${p.bus === "alerts" ? "Alert sounds" : "Effect sounds"} volume${p.wait === false ? " · carries on without waiting" : ""}`;
    case "twitch.shoutout":
      return "On Twitch, while you are live";
    case "twitch.reward-done":
      return "Only for rewards made in ShowSteward";
    case "chat.pin":
      return p.message === "new" ? (str(p.text) ? `Sends and pins "${clip(str(p.text), 80)}"` : "No message yet") : "The message that started it";
    case "twitch.shield-mode":
      return p.to === "toggle" ? "The other way round from now · with the settings you chose on Twitch" : "With the settings you chose for it on Twitch";
    case "chat.highlight.show":
      return "The message that started the rule, in the chat highlight spot";
    case "chat.highlight.hide":
      return "Takes the chat highlight off the overlay";
    case "show.start":
      return "The running order picked on the dashboard · asks you first when something needs a look, or to go live";
    case "show.end":
      return "Asks you first when parts are left, or when it ends the stream";
    case "raid.welcome":
      return "What Welcome them does, with the ticks set on the Raid welcome page";
    // Decision record 38.
    case "twitch.set-title":
      return "On Twitch · up to 140 characters";
    case "twitch.set-category":
      return "On Twitch · picked from Twitch's list";
    case "twitch.clip":
      return "On Twitch, while you are live · later actions can use {clip_url}";
    case "twitch.marker":
      return str(p.note).trim() ? `Note: "${clip(str(p.note).trim(), 60)}" · on Twitch, while you are live` : "No note · on Twitch, while you are live";
    case "overlay.animation.hide":
      return "If it stays until hidden";
    case "chat.send":
    case "chat.command-reply":
      return str(p.text) ? `"${clip(str(p.text), 80)}"` : "No message yet";
    case "chat.next-message":
      return Array.isArray(p.messages) ? `${p.messages.length} ${p.messages.length === 1 ? "message" : "messages"}, in turn` : null;
    case "obs.switch-scene":
      return null;
    case "obs.set-source-visible": {
      const where = str(p.scene) ? `In "${str(p.scene)}"` : "";
      const time = typeof p.forMs === "number" ? `for ${durationWords(p.forMs / 1000)}, then back` : "";
      return [where, time].filter(Boolean).join(", ") || null;
    }
    case "overlay.widget.show": {
      const layout = str(p.layout);
      const where =
        p.widget === "*" || !str(p.widget) ? "" : layout ? `On the ${labels.layoutName?.(layout) ?? "chosen"} layout` : "On every layout that has it";
      const time = typeof p.forMs === "number" ? `for ${durationWords(p.forMs / 1000)}, then back` : "";
      const line = [where, time].filter(Boolean).join(", ");
      return line ? line.charAt(0).toUpperCase() + line.slice(1) : null;
    }
    case "rule.run":
      return p.wait === false ? "Carries on without waiting" : "Waits for it to finish";
    case "giveaway.run":
      return str(p.giveaway) && !labels.giveawayName?.(str(p.giveaway)) ? "The giveaway it runs has been deleted" : null;
    case "giveaway.draw":
      return "Draws at once; the winner waits for you to accept on the dashboard";
    case "raffle.start": {
      const pot = typeof p.pot === "number" ? null : "With the raffle's own pot";
      const time = typeof p.seconds === "number" ? `Open for ${durationWords(p.seconds)}` : null;
      return [pot, time].filter(Boolean).join(", ") || null;
    }
    case "overlay.countdown.start":
      return typeof p.seconds === "number" ? `For ${durationWords(p.seconds)}` : str(p.seconds) ? `For ${str(p.seconds)} seconds` : null;
    default:
      return labels.actions.has(node.action) || KNOWN_ACTIONS.has(node.action) ? null : "Not in this copy of ShowSteward";
  }
}

const KNOWN_ACTIONS = new Set([
  "overlay.animation",
  "overlay.animation.hide",
  "chat.send",
  "chat.command-reply",
  "chat.next-message",
  "obs.switch-scene",
  "obs.set-source-visible",
  "obs.set-muted",
  "alerts.mute-sounds",
  "alerts.sound-volume",
  "alerts.hold",
  "alerts.release",
  "counter.add",
  "counter.subtract",
  "counter.set",
  "counter.reset",
  "counter.show",
  // Decision record 58: wheels.
  "wheel.spin",
  // Decision 68: giveaways and the Coins raffle.
  "giveaway.run",
  "giveaway.close",
  "giveaway.draw",
  "raffle.start",
  "overlay.countdown.start",
  "overlay.emote-wall",
  "overlay.widget.show",
  "rule.run",
  "log",
  "sound.play",
  "twitch.shoutout",
  "twitch.reward-done",
  "chat.pin",
  "chat.highlight.show",
  "chat.highlight.hide",
  // Decision record 40: shield mode (D-34).
  "twitch.shield-mode",
  // Decision record 55: the running order.
  "show.start",
  "show.next",
  "show.back",
  "show.end",
  // Decision record 58: raid welcome (D-46).
  "raid.welcome",
  // Decision record 38's OBS actions (obs-words.ts).
  ...OBS_MORE_ACTIONS,
  // Decision record 38.
  "twitch.set-title",
  "twitch.set-category",
  "twitch.clip",
  "twitch.marker",
  // Decision record 40's polls and predictions (poll-words.ts).
  ...POLL_ACTIONS,
  // Decision record 40's Read aloud (read-aloud-words.ts).
  ...READ_ALOUD_ACTIONS,
  // Music (music-words.ts).
  ...MUSIC_ACTIONS,
  // Decision record 60: a command's price.
  "points.take",
  // Decision record 63: lights and other apps (lights-words.ts).
  ...LIGHTS_ACTIONS,
  // Decision record 63: Web request and Run a program (web-program-words.ts).
  ...WEB_PROGRAM_ACTIONS,
  // Decision record 34: Post to Discord (discord-step-words.ts).
  "discord.post",
]);

/** Why "Show a chat message on stream" cannot be used in a rule no chat message starts. */
export const CHAT_MESSAGE_NEEDS_CHAT = "Only for a rule started by a chat message or command.";

/**
 * "Add an action" (S-17): the mock-up's groups, with only the actions this copy has. The mock-up's
 * actions that ShowSteward cannot do from a rule yet are listed with the reason, so they are not
 * missed, and cannot be chosen.
 */
export interface ActionMenuItem {
  action: string;
  label: string;
  /** Not possible yet: why. */
  unavailable?: string;
  /** Can be chosen; a short line under it. */
  note?: string;
  /** Shows a "New" tag until it has been used once. */
  isNew?: boolean;
}

/** Why "Mark a reward as done" cannot be used in a rule with no reward trigger. */
export const REWARD_DONE_NEEDS_REWARD = "Only for a rule started by a channel point reward.";

/**
 * `rewardDoneWhy`: null when "Mark a reward as done" can work in this rule, or why not (no reward
 * trigger, or its reward was made on Twitch).
 */
export function actionMenu(
  installed: ReadonlySet<string>,
  hasCommand: boolean,
  rewardDoneWhy: string | null = REWARD_DONE_NEEDS_REWARD,
  /** A chat message or command starts the rule: "Show a chat message on stream" can show it. */
  hasChat = hasCommand,
  /** Decision record 63: why each app's step can't be chosen yet (not connected), or null when it can; and decision record 34's Discord. */
  apps: { hue: string | null; ha: string | null; discord?: string | null } = { hue: null, ha: null },
): { heading: string; items: ActionMenuItem[]; column: number }[] {
  const pick = (action: string, label: string): ActionMenuItem[] => (installed.has(action) ? [{ action, label }] : []);
  const missing = (action: string, label: string, why: string): ActionMenuItem => ({ action, label, unavailable: why });
  const fresh = (items: ActionMenuItem[]): ActionMenuItem[] => items.map((item) => ({ ...item, isNew: true }));
  return [
    {
      heading: "On stream",
      items: [
        ...pick("overlay.animation", "Play an animation"),
        ...pick("overlay.animation.hide", "Hide an animation that stays"),
        ...pick("sound.play", "Play a sound on its own"),
        ...READ_ALOUD_MENU.flatMap((m): ActionMenuItem[] => (installed.has(m.action) ? [{ action: m.action, label: m.label, isNew: m.isNew }] : [])),
        ...(installed.has("chat.highlight.show")
          ? [
              hasChat
                ? { action: "chat.highlight.show", label: "Show a chat message on stream" }
                : missing("chat.highlight.show", "Show a chat message on stream", CHAT_MESSAGE_NEEDS_CHAT),
            ]
          : []),
        ...pick("chat.highlight.hide", "Hide the chat highlight"),
        ...pick("chat.send", "Send a chat message"),
        ...(hasCommand ? pick("chat.command-reply", "Reply to the command") : []),
        ...pick("chat.next-message", "Post the next message from a list"),
        ...pick("chat.pin", "Pin a chat message"),
        ...fresh(pick("overlay.widget.show", "Show or hide a widget")),
        ...pick("overlay.emote-wall", "Emote wall on or off"),
        ...OBS_MENU.onStream.flatMap((m) => pick(m.action, m.label)),
      ],
    },
    {
      heading: "Alert sounds",
      items: [...pick("alerts.mute-sounds", "Mute or unmute alert sounds"), ...pick("alerts.sound-volume", "Set the Alert or Effect sounds volume")],
    },
    {
      heading: "Held alerts",
      items: [...pick("alerts.hold", "Hold alerts"), ...pick("alerts.release", "Let held alerts play")],
    },
    {
      heading: "Music",
      items: MUSIC_MENU.flatMap((m) => pick(m.action, m.label)),
    },
    {
      heading: "OBS",
      items: [
        ...pick("obs.switch-scene", "Switch scene"),
        ...pick("obs.set-source-visible", "Show or hide a source"),
        ...pick("obs.set-muted", "Mute or unmute an audio source"),
        ...OBS_MENU.obs.flatMap((m) => pick(m.action, m.label)),
      ],
    },
    {
      heading: "OBS recording",
      items: OBS_MENU.recording.flatMap((m): ActionMenuItem[] =>
        installed.has(m.action) ? [{ action: m.action, label: m.label, ...("note" in m ? { note: m.note } : {}) }] : [],
      ),
    },
    {
      heading: "Twitch",
      items: [
        ...pick("twitch.shoutout", "Shout out a channel"),
        ...fresh(pick("raid.welcome", "Welcome the last raid")),
        ...(installed.has("twitch.reward-done")
          ? [
              rewardDoneWhy === null
                ? { action: "twitch.reward-done", label: "Mark a reward as done" }
                : missing("twitch.reward-done", "Mark a reward as done", rewardDoneWhy),
            ]
          : []),
        // Decision record 38.
        ...fresh(pick("twitch.set-title", "Set the stream title")),
        ...fresh(pick("twitch.set-category", "Set the category")),
        ...fresh(pick("twitch.clip", "Make a clip")),
        ...fresh(pick("twitch.marker", "Add a stream marker")),
      ],
    },
    // Decision record 40 (S-17): shield mode in its own group.
    { heading: "Chat safety", items: [...pick("twitch.shield-mode", "Turn shield mode on or off")] },
    {
      // Decision record 40 (S-17): polls and predictions, after Twitch.
      heading: "Polls and predictions",
      items: POLL_MENU.flatMap((m): ActionMenuItem[] =>
        installed.has(m.action) ? [{ action: m.action, label: m.label, ...(m.note ? { note: m.note } : {}) }] : [],
      ),
    },
    {
      heading: "Counters",
      items: [
        ...pick("counter.add", "Add to a counter"),
        ...pick("counter.subtract", "Take away from a counter"),
        ...pick("counter.set", "Set a counter"),
        ...pick("counter.reset", "Reset a counter"),
        ...pick("counter.show", "Show or hide a counter on stream"),
        ...pick("overlay.countdown.start", "Start a countdown"),
      ],
    },
    // Decision record 63 (S-17-lights): after Counters.
    {
      heading: LIGHTS_HEADING,
      items: [
        ...lightsMenuItems(installed, apps),
        ...WEB_PROGRAM_MENU.flatMap((m) => fresh(pick(m.action, m.label))),
        // Decision record 34 (S-17-discord): after Run a program.
        ...discordMenuItems(installed, apps.discord ?? null),
      ],
    },
    // Decision record 58 (S-44).
    { heading: "Wheels", items: fresh(pick("wheel.spin", "Spin a wheel")) },
    // Decision 68 (S-17): after Wheels.
    {
      heading: "Giveaways",
      items: [
        ...fresh(pick("giveaway.run", "Run a giveaway")),
        ...fresh(pick("giveaway.close", "Close giveaway entries")),
        ...fresh(pick("giveaway.draw", "Draw a giveaway winner")),
        ...fresh(pick("raffle.start", "Start a Coins raffle")),
      ],
    },
    {
      heading: "Running order",
      items: [
        ...fresh(pick("show.start", "Start the show")),
        ...fresh(pick("show.next", "Next part of the show")),
        ...fresh(pick("show.back", "Back to the part before")),
        ...fresh(pick("show.end", "End the show")),
      ],
    },
    { heading: "Other", items: [...pick("rule.run", "Run a command or another rule")] },
  ]
    .filter((group) => group.items.length > 0)
    .map((group) => ({ ...group, column: menuColumn(group.heading, "action") }));
}

/** "In plain words: when a donation arrives, if the amount is £10 or more and the stream is live, play "Confetti burst" and send a chat message." */
export function plainWords(draft: Pick<RuleDraft, "triggers" | "checks" | "checksMode" | "actions">, labels: RuleLabels): string {
  if (draft.triggers.length === 0) return "Add a trigger to say when this rule runs.";
  const when = listWords(draft.triggers.map((t) => lowerFirst(triggerTitle(t, labels))));
  const points = pointsNameOf(draft.triggers, labels);
  const checks = draft.checks.map((c) => lowerFirst(conditionTitle(c, points, labels.roleName)));
  const only = checks.length ? `, if ${listWords(checks, draft.checksMode === "any" ? "or" : "and")}` : "";
  const top = draft.actions.type === "sequence" ? draft.actions.steps : [draft.actions];
  const does = top.slice(0, 4).map((s) => lightsPlainWords(s) ?? webProgramPlainWords(s) ?? discordPlainWords(s) ?? lowerFirst(stepTitle(s, labels)));
  const more = top.length > 4 ? ` and ${top.length - 4} more` : "";
  const what = does.length ? `${listWords(does, "and")}${more}` : "do nothing yet";
  return `In plain words: when ${when}${only}, ${what}.`;
}

// ---- One line for a list (UX-060): Automation's rules (S-16) and the commands list (S-12) say
// what a rule or a command does in the rule editor's own words. ----

/** "Someone raids you, cheers, gifts several subs, 3 more": the first triggers, in the editor's words. */
export function triggersLine(triggers: readonly Trigger[], labels: RuleLabels, shown = 3): string {
  const titles = triggers.map((t) => triggerTitle(t, labels));
  const [first] = titles;
  if (first === undefined) return "No trigger yet";
  const someone = first.startsWith("Someone ");
  const next = titles.slice(1, shown).map((t) => (someone && t.startsWith("Someone ") ? t.slice("Someone ".length) : lowerFirst(t)));
  const more = titles.length - Math.min(shown, titles.length);
  return [first, ...next, ...(more > 0 ? [`${more} more`] : [])].join(", ");
}

/** "if live", "if the amount is £10 or more, 2 more checks": the first check and how many more. Empty with none. */
export function checksLine(conditions: readonly Condition[], points?: string, roleName?: (id: string) => string | undefined): string {
  const [first] = conditions;
  if (!first) return "";
  const head = first.kind === "live" ? (first.when === "live" ? "if live" : "if offline") : `if ${lowerFirst(conditionTitle(first, points, roleName))}`;
  const more = conditions.length - 1;
  return more > 0 ? `${head}, ${more} more ${more === 1 ? "check" : "checks"}` : head;
}

/** Every action in the steps, groups opened, in order. */
function actionsIn(steps: readonly ActionNode[]): Extract<ActionNode, { type: "action" }>[] {
  const out: Extract<ActionNode, { type: "action" }>[] = [];
  const walk = (node: ActionNode): void => {
    if (node.type === "action") out.push(node);
    else actionChildren(node).forEach(walk);
  };
  steps.forEach(walk);
  return out;
}

const CHAT_STEPS = new Set(["chat.send", "chat.command-reply", "chat.next-message", "chat.pin"]);
const many = (n: number, one: string, several: string): string => (n === 1 ? one : `${count(n)} ${several}`);

/**
 * What the steps hold, by kind, most telling first: '"Confetti burst", a sound, 4 chat messages, Read
 * aloud, 2 OBS scenes, music', then any other step in its own words.
 */
export function stepKinds(steps: readonly ActionNode[], labels: RuleLabels): string[] {
  const actions = actionsIn(steps);
  const of = (test: (a: Extract<ActionNode, { type: "action" }>) => boolean): Extract<ActionNode, { type: "action" }>[] => actions.filter(test);
  const kinds: string[] = [];
  const animations = of((a) => a.action === "overlay.animation");
  const names = [...new Set(animations.map((a) => str(a.params.animation)))];
  if (animations.length > 0) {
    const name = names.length === 1 && names[0] ? labels.animationName(names[0]) : undefined;
    kinds.push(names.length === 1 ? (name ? `"${name}"` : many(animations.length, "an animation", "animations")) : `${count(names.length)} animations`);
  }
  const sounds = of((a) => a.action === "sound.play").length;
  if (sounds > 0) kinds.push(many(sounds, "a sound", "sounds"));
  const chat = of((a) => CHAT_STEPS.has(a.action)).length;
  if (chat > 0) kinds.push(many(chat, "a chat message", "chat messages"));
  if (of((a) => READ_ALOUD_ACTIONS.includes(a.action)).length > 0) kinds.push("Read aloud");
  const scenes = of((a) => a.action === "obs.switch-scene").length;
  if (scenes > 0) kinds.push(many(scenes, "an OBS scene", "OBS scenes"));
  if (of((a) => MUSIC_ACTIONS.includes(a.action)).length > 0) kinds.push("music");
  const grouped = (a: Extract<ActionNode, { type: "action" }>): boolean =>
    ["overlay.animation", "sound.play", "obs.switch-scene"].includes(a.action) ||
    CHAT_STEPS.has(a.action) ||
    READ_ALOUD_ACTIONS.includes(a.action) ||
    MUSIC_ACTIONS.includes(a.action);
  for (const a of actions) {
    if (grouped(a)) continue;
    const words = lowerFirst(stepTitle(a, labels));
    if (!kinds.includes(words)) kinds.push(words);
  }
  return kinds;
}

/**
 * What a list of steps does, in one line. Up to three steps (waits included) are named one by one
 * ('Send a chat message, wait 2 seconds, switch OBS to "Live Scene"'); more are counted as the
 * editor numbers them, waits left out, then summed up by kind ("14 steps: …"). `lead` is the count.
 */
export function stepsLine(steps: readonly ActionNode[], labels: RuleLabels): { lead: string; text: string } {
  if (steps.length === 0) return { lead: "", text: "Does nothing yet" };
  if (steps.length <= 3 && steps.every((s) => s.type === "action" || s.type === "wait")) {
    return { lead: "", text: steps.map((s, i) => (i === 0 ? stepTitle(s, labels) : lowerFirst(stepTitle(s, labels)))).join(", ") };
  }
  const numbered = steps.filter((s) => s.type !== "wait").length;
  const lead = `${count(numbered)} ${numbered === 1 ? "step" : "steps"}:`;
  return { lead, text: `${lead} ${stepKinds(steps, labels).join(", ")}` };
}

/** The steps at the top of a rule's actions: a sequence's steps, or the one step. */
export const topSteps = (actions: ActionNode): readonly ActionNode[] => (actions.type === "sequence" ? actions.steps : [actions]);

/** S-17 "Ran 4 times. Last run: Tuesday at 21:14, all four actions finished." */
export function statsLine(
  stats: { runs: number; lastRunAt: number | null; lastResult: { status: string; actionsRun: number; failures: number } | null },
  now: number,
): string {
  if (stats.runs <= 0 || stats.lastRunAt === null) return "It has not run yet.";
  const ran = stats.runs === 1 ? "Ran once." : `Ran ${count(stats.runs)} times.`;
  const at = new Date(stats.lastRunAt);
  const sameDay = new Date(now).toDateString() === at.toDateString();
  const time = timeOfDay(at);
  const day = sameDay
    ? "today"
    : now - stats.lastRunAt < 7 * 86_400_000
      ? at.toLocaleDateString(dateLocale(), { weekday: "long" })
      : at.toLocaleDateString(dateLocale(), { day: "numeric", month: "long" });
  const r = stats.lastResult;
  const how = !r
    ? ""
    : r.status === "cancelled"
      ? ", stopped before the end"
      : r.failures > 0
        ? `, ${r.failures === 1 ? "one action" : `${r.failures} actions`} failed`
        : `, ${r.actionsRun === 1 ? "its action" : `all ${r.actionsRun} actions`} finished`;
  return `${ran} Last run: ${day} at ${time}${how}.`;
}

/** One line of a test's result (S-17 "rule-result"). */
export interface TestLine {
  look: "done" | "failed" | "wait" | "skipped";
  text: string;
  /** "0.5 s", or empty. */
  time: string;
}

const seconds = (ms: number): string => `${(Math.max(0, ms) / 1000).toFixed(1)} s`;

/** The result of "Test this rule" as the mock-up lists it: the trigger, each check, then each step with its time. */
export function testLines(
  result: RuleTestResult,
  draft: Pick<RuleDraft, "triggers" | "checks" | "checksMode" | "actions">,
  labels: RuleLabels,
  triggerIndex: number,
): TestLine[] {
  const lines: TestLine[] = [];
  const trigger = draft.triggers[triggerIndex];
  if (trigger && (result.fired || result.checks.length > 0))
    lines.push({ look: "done", text: `Trigger matched: ${lowerFirst(triggerTitle(trigger, labels))}`, time: "" });
  for (const check of result.checks) {
    const c = draft.checksMode === "any" ? undefined : draft.checks[check.index];
    const title = c
      ? lowerFirst(conditionTitle(c, pointsNameOf(draft.triggers, labels), labels.roleName))
      : draft.checksMode === "any"
        ? "one of the checks"
        : `check ${check.index + 1}`;
    lines.push(
      check.pass ? { look: "done", text: `Check passed: ${title}`, time: "" } : { look: "failed", text: `Check failed: ${check.reason ?? title}`, time: "" },
    );
  }
  for (const step of result.report?.steps ?? []) {
    const time = seconds(step.endMs ?? step.startMs);
    if (step.type === "wait") {
      lines.push({ look: "wait", text: `Waited ${waitWords(Math.max(0, (step.endMs ?? step.startMs) - step.startMs) / 1000)}`, time });
      continue;
    }
    const path: NodePath = reportPath(step.path);
    const node = getIn(draft.actions, path) as ActionNode | undefined;
    const at = topStepIndex(draft.actions, path);
    const top = at === null ? null : stepNumber(draft.actions, at);
    const title = node ? stepTitle(node, labels) : (labels.actions.get(step.action ?? "") ?? step.action ?? "An action");
    const head = top === null ? title : `${top} · ${title}`;
    if (step.status === "failed") lines.push({ look: "failed", text: `${head}: ${step.reason ?? "it failed"}`, time });
    else if (step.status === "cancelled") lines.push({ look: "skipped", text: `${head}: stopped`, time });
    // What the action said it did reads better than its name ("3 · Chat: \"Thank you …\"").
    else lines.push({ look: "done", text: step.note ? (top === null ? step.note : `${top} · ${step.note}`) : head, time });
  }
  if (!result.fired && result.checks.length === 0 && result.reason) lines.push({ look: "failed", text: result.reason, time: "" });
  return lines;
}

/** The kinds of viewer a "role" check can tick, as the mock-up names them. */
export const ROLE_CHOICES: readonly { role: "subscriber" | "vip" | "moderator" | "follower"; label: string }[] = [
  { role: "follower", label: "Followers" },
  { role: "subscriber", label: "Subs" },
  { role: "vip", label: "VIPs" },
  { role: "moderator", label: "Mods" },
];

/** The variables a message in this rule can use, from its triggers: {user}, {amount}, … */
export function variablesFor(triggers: readonly Trigger[]): string[] {
  // A title or category change and a Twitch goal have no viewer, so no {user} (S-17-triggers).
  const noViewer =
    triggers.length > 0 &&
    triggers.every(
      (t) =>
        t.event === "twitch.channel.updated" ||
        GOAL_EVENTS.includes(t.event) ||
        AD_EVENTS.includes(t.event) ||
        t.event === GOAL_REACHED_EVENT ||
        t.event === DONATION_EVENTS["wishlist-funded"] ||
        DRAW_EVENTS.includes(t.event) ||
        isShowEvent(t.event),
    );
  const out = new Set<string>(noViewer ? [] : ["user"]);
  for (const t of triggers) {
    switch (t.event) {
      case "donation.received":
        ["amount", "currency", "message", "service", "charity"].forEach((v) => out.add(v));
        break;
      case "donation.membership":
        ["tier", "joined", "amount", "currency", "message", "service"].forEach((v) => out.add(v));
        break;
      case "donation.shop_order":
        ["items", "amount", "currency", "message", "service"].forEach((v) => out.add(v));
        break;
      case "donation.commission":
        ["amount", "currency", "message", "service"].forEach((v) => out.add(v));
        break;
      // Decision record 65.
      case "donation.chat_gift":
        ["count", "item", "amount", "currency", "service"].forEach((v) => out.add(v));
        break;
      // Decision 110.
      case "wishlist.gift":
      case "wishlist.chip_in":
        ["item", "amount", "currency", "service"].forEach((v) => out.add(v));
        break;
      case "wishlist.funded":
        ["item", "service"].forEach((v) => out.add(v));
        break;
      case "supporter.membership_changed":
        ["tier", "amount", "currency", "change", "service"].forEach((v) => out.add(v));
        break;
      case "supporter.membership_ended":
        ["tier", "service"].forEach((v) => out.add(v));
        break;
      case "supporter.gift_draw_started":
        ["item", "count", "duration"].forEach((v) => out.add(v));
        break;
      case "supporter.gift_draw_ended":
        ["item", "count", "winners"].forEach((v) => out.add(v));
        break;
      case "twitch.cheer":
        ["bits", "amount", "message"].forEach((v) => out.add(v));
        break;
      case "twitch.resub":
        ["months", "tier", "message"].forEach((v) => out.add(v));
        break;
      case "twitch.sub":
        out.add("tier");
        break;
      case "twitch.gift.batch":
      case "twitch.gift.single":
        ["count", "tier", "amount"].forEach((v) => out.add(v));
        break;
      case "twitch.raid":
      case "twitch.raid.outgoing":
        out.add("viewers");
        break;
      case "twitch.reward.redeemed":
        ["reward", "cost", "input"].forEach((v) => out.add(v));
        break;
      // Gap fixes 2026-12-22 (the engine's eventVariables gives the same).
      case BUILTIN_REWARD_EVENT:
        ["reward", "cost", "input", "emote"].forEach((v) => out.add(v));
        break;
      case POWER_UP_EVENT:
        ["power_up", "bits", "amount", "message", "emote"].forEach((v) => out.add(v));
        break;
      case "wheel.landed":
        ["result", "wheel"].forEach((v) => out.add(v));
        break;
      // Decision 68: {giveaway} is its name, {prize} the prize; {count} how many are in, {place} which winner.
      case "giveaway.opened":
        ["giveaway", "prize"].forEach((v) => out.add(v));
        break;
      case "giveaway.entered":
      case "giveaway.closed":
      case "giveaway.cancelled":
        ["giveaway", "prize", "count"].forEach((v) => out.add(v));
        break;
      case "giveaway.drawn":
      case "giveaway.accepted":
        ["giveaway", "prize", "place"].forEach((v) => out.add(v));
        break;
      // Decision record 55: {show} is the show's name, {part} the part's (the one it was in, when it ends).
      case SHOW_EVENTS.started:
        out.add("show");
        break;
      case SHOW_EVENTS.partStarted:
      case SHOW_EVENTS.ended:
        ["show", "part"].forEach((v) => out.add(v));
        break;
      case "chat.message":
        out.add("message");
        break;
      case "chat.command":
        ["args", "1", "2"].forEach((v) => out.add(v));
        break;
      case "alerts.catch_up":
        ["summary", "names", "total", "followers", "subs", "giftedSubs", "bits", "donations"].forEach((v) => out.add(v));
        break;
      // Decision record 38 (the engine's eventVariables gives the same).
      case "twitch.watch_streak":
        ["streak", "message"].forEach((v) => out.add(v));
        break;
      case "twitch.sub.upgraded":
        ["kind", "tier"].forEach((v) => out.add(v));
        break;
      case "twitch.pay_it_forward":
        ["gifter", "recipient"].forEach((v) => out.add(v));
        break;
      case "twitch.bits_badge":
        ["badge", "message"].forEach((v) => out.add(v));
        break;
      case "twitch.mod_anniversary":
        out.add("months");
        break;
      // Decision record 60 (the engine's pointsVariables gives the same).
      case "points.slots_jackpot":
        ["won", "bet", "currency"].forEach((v) => out.add(v));
        break;
      case "points.big_heist":
        ["won", "currency", "crew", "winners"].forEach((v) => out.add(v));
        break;
      case "twitch.shoutout.received":
        out.add("viewers");
        break;
      case "twitch.channel.updated":
        ["title", "category", "old_category", "old_title"].forEach((v) => out.add(v));
        break;
      case "twitch.goal.begin":
      case "twitch.goal.progress":
      case "twitch.goal.end":
        ["goal", "current", "target"].forEach((v) => out.add(v));
        break;
      case GOAL_REACHED_EVENT:
        ["goal", "current", "target", "amount"].forEach((v) => out.add(v));
        break;
      // Decision record 48.
      case AD_BREAK_SOON_EVENT:
        ["ad_left", "ad_in", "ad_length"].forEach((v) => out.add(v));
        break;
      case "twitch.ad_break.started":
        ["ad_left", "ad_length"].forEach((v) => out.add(v));
        break;
      case "twitch.ad_break.ended":
        out.add("ad_length");
        break;
      default:
        if (t.event.startsWith("twitch.hype_train.")) out.add("level");
    }
  }
  return [...out];
}

// ---- Decision record 38 (S-17-triggers, S-17-actions): the menus in three columns, and "New". ----

/**
 * Which of the three columns a menu group sits in, as the mock-ups lay them out: triggers in
 * Viewers | Twitch | Chat and Stream and you; actions in On stream and Twitch | OBS | the rest.
 */
const TRIGGER_COLUMNS: Readonly<Record<string, number>> = { Viewers: 0, Supporters: 0, Twitch: 1, Chat: 2, "Stream and you": 2 };
const ACTION_COLUMNS: Readonly<Record<string, number>> = {
  "On stream": 0,
  Twitch: 0,
  OBS: 1,
  "OBS recording": 1,
  "Running order": 1,
  "Alert sounds": 2,
  "Held alerts": 2,
  Music: 2,
  Counters: 2,
  "Lights and other apps": 2,
  Wheels: 2,
  Giveaways: 2,
  Other: 2,
  Arrange: 2,
};
export function menuColumn(heading: string, menu: "trigger" | "action"): number {
  return (menu === "trigger" ? TRIGGER_COLUMNS : ACTION_COLUMNS)[heading] ?? 2;
}

/** The action menu's columns: "Twitch" sits under "On stream" (S-17-actions). */
const ACTION_HEADING_ORDER = [
  "On stream",
  "Twitch",
  "OBS",
  "OBS recording",
  "Running order",
  "Alert sounds",
  "Held alerts",
  "Music",
  "Counters",
  // Decision record 63 (S-17-lights).
  "Lights and other apps",
  "Wheels",
  "Giveaways",
  "Other",
  "Arrange",
];
export function columnOrder<G extends { heading: string | null }>(groups: readonly G[]): G[] {
  const at = (g: G): number => {
    const i = ACTION_HEADING_ORDER.indexOf(g.heading ?? "");
    return i < 0 ? ACTION_HEADING_ORDER.length : i;
  };
  return [...groups].sort((a, b) => at(a) - at(b));
}

/** The trigger menu's order within each group, as S-17-triggers lists it. Other events follow, by their kind. */
const TRIGGER_MENU: readonly { heading: string; events: readonly string[] }[] = [
  {
    heading: "Viewers",
    events: [
      "twitch.follow",
      "twitch.sub",
      "twitch.resub",
      "twitch.gift.single",
      "twitch.gift.batch",
      "twitch.cheer",
      ...DONOR_EVENTS.filter((e) => e !== DONATION_EVENTS.membership),
      ...Object.keys(WISHLIST_TRIGGER_WORDS),
      "twitch.raid",
      "twitch.watch_streak",
      "twitch.sub.upgraded",
      "twitch.pay_it_forward",
      "twitch.bits_badge",
      "twitch.mod_anniversary",
    ],
  },
  // Decision record 65: Patreon and Fourthwall, with Ko-fi's memberships.
  { heading: "Supporters", events: [DONATION_EVENTS.membership, ...Object.keys(SUPPORTER_TRIGGER_WORDS)] },
  {
    heading: "Twitch",
    events: [
      "twitch.shoutout.received",
      "twitch.channel.updated",
      "twitch.goal.begin",
      "twitch.goal.progress",
      "twitch.goal.end",
      "twitch.reward.redeemed",
      "twitch.reward.updated",
      BUILTIN_REWARD_EVENT,
      POWER_UP_EVENT,
      "twitch.hype_train.begin",
      "twitch.hype_train.progress",
      "twitch.hype_train.level_up",
      "twitch.hype_train.end",
      AD_BREAK_SOON_EVENT,
      "twitch.ad_break.started",
      "twitch.ad_break.ended",
      "twitch.raid.outgoing",
    ],
  },
  { heading: "Chat", events: ["chat.message", "chat.command", "twitch.ban"] },
  {
    heading: "Stream and you",
    events: ["stream.started", "stream.ended", "timer.fired", "manual.fired", "alerts.catch_up", "wheel.landed", GOAL_REACHED_EVENT],
  },
  { heading: "Viewer points", events: ["points.slots_jackpot", "points.big_heist"] },
  // Decision 68.
  { heading: "Giveaways", events: Object.keys(GIVEAWAY_TRIGGER_WORDS) },
  // Decision record 55.
  { heading: "Running order", events: Object.keys(SHOW_TRIGGER_WORDS) },
];

/** The trigger menu's groups, in the mock-up's order; only events the Core offers. */
export function triggerMenuGroups<E extends { type: string }>(events: readonly E[]): { heading: string; column: number; events: E[] }[] {
  const known = new Set(TRIGGER_MENU.flatMap((g) => g.events));
  return TRIGGER_MENU.map((g) => {
    const listed = g.events.flatMap((type) => events.filter((e) => e.type === type));
    const rest = events.filter(
      (e) =>
        !known.has(e.type) &&
        (g.heading === "Twitch"
          ? e.type.startsWith("twitch.")
          : g.heading === "Chat"
            ? e.type.startsWith("chat.")
            : g.heading === "Stream and you" && !e.type.startsWith("twitch.") && !e.type.startsWith("chat.")),
    );
    return { heading: g.heading, column: menuColumn(g.heading, "trigger"), events: [...listed, ...rest] };
  }).filter((g) => g.events.length > 0);
}

/** Triggers new in decision records 38, 48, 51, 58, 60 and 110: they say "New" in the menu until used once. */
export const NEW_TRIGGERS: ReadonlySet<string> = new Set([
  ...Object.keys(DECISION_38_TRIGGER_WORDS),
  ...Object.keys(AD_TRIGGER_WORDS),
  ...Object.keys(DONOR_TRIGGER_WORDS),
  ...Object.keys(WISHLIST_TRIGGER_WORDS),
  ...Object.keys(SUPPORTER_TRIGGER_WORDS),
  ...Object.keys(WHEEL_TRIGGER_WORDS),
  ...Object.keys(POINTS_TRIGGER_WORDS),
  ...Object.keys(GOAL_BAR_TRIGGER_WORDS),
  ...Object.keys(BUILTIN_TRIGGER_WORDS),
  ...Object.keys(GIVEAWAY_TRIGGER_WORDS),
  ...Object.keys(SHOW_TRIGGER_WORDS),
]);

/** Where the menus remember which new entries have been used ("New until you have used them once"). */
export const USED_NEW_ENTRIES_KEY = "showsteward.rules.usedNewEntries";

/** The used entries as saved, or none when the saved text cannot be read. */
export function readUsedEntries(saved: string | null): Set<string> {
  try {
    const list: unknown = saved ? JSON.parse(saved) : [];
    return new Set(Array.isArray(list) ? list.filter((x): x is string => typeof x === "string").slice(0, 200) : []);
  } catch {
    return new Set();
  }
}

/** The names of the rules with a step that runs this one ("Run another rule"). */
export function rulesThatRun(id: string, rules: readonly { id: string; name: string; actions: ActionNode }[]): string[] {
  const runs = (node: ActionNode): boolean =>
    node.type === "action" ? node.action === "rule.run" && node.params.rule === id : actionChildren(node).some(runs);
  return rules.filter((r) => r.id !== id && runs(r.actions)).map((r) => r.name);
}

/** The same, asked of the Core before one is deleted. None when it does not answer: the delete then says why. */
export function whoRuns(bridge: Pick<ShowStewardBridge, "request">, id: string): Promise<string[]> {
  return bridge.request("rules.list", {}).then(
    (r) =>
      rulesThatRun(
        id,
        r.rules.map((v) => v.rule),
      ),
    () => [],
  );
}

/** '"Raid welcome" runs it, and that step will stop working.', or nothing when no rule does. */
export function runByWords(users: readonly string[]): string {
  if (users.length === 0) return "";
  const named = users.slice(0, 3).map((n) => `"${n}"`);
  const more = users.length - named.length;
  const last = more > 0 ? `${more} more` : named.pop();
  const list = named.length > 0 ? `${named.join(", ")} and ${last}` : last;
  return users.length === 1 ? `${list} runs it, and that step will stop working.` : `${list} run it, and those steps will stop working.`;
}

/** What "Delete this rule?" says, with the rules that run it. */
export const deleteRuleWords = (users: readonly string[]): string =>
  [runByWords(users), "The rule and how often it ran are removed. You can switch a rule off instead if you might want it back."].filter(Boolean).join(" ");

/** Variables later steps can use because an earlier step made them: "Make a clip" gives {clip_url}. */
export function stepVariables(actions: ActionNode): string[] {
  let clipStep = false;
  // Decision record 63: a web request gives {reply}, put first (S-17-web).
  const reply = hasWebRequest(actions);
  const walk = (node: ActionNode): void => {
    if (node.type === "action" && node.action === "twitch.clip") clipStep = true;
    else if (node.type === "sequence") node.steps.forEach(walk);
    else if (node.type === "parallel") node.branches.forEach(walk);
    else if (node.type === "random") node.choices.forEach((c) => walk(c.action));
    else if (node.type === "first") {
      node.cases.forEach((c) => walk(c.action));
      if (node.otherwise) walk(node.otherwise);
    }
  };
  walk(actions);
  return [...(reply ? ["reply"] : []), ...(clipStep ? ["clip_url"] : [])];
}

/** S-17-triggers' "This trigger gives:" row, for the newer triggers only; null for the others. */
export function triggerGives(triggers: readonly Trigger[]): string[] | null {
  if (!triggers.some((t) => NEW_TRIGGERS.has(t.event) || t.event === "twitch.ad_break.started")) return null;
  return variablesFor(triggers);
}
