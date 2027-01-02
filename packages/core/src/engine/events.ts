/**
 * The engine's view of events. The typed catalogue (payload schemas) lives in
 * `@showsteward/protocol` (event-catalogue.ts) and reaches the bus as an `EventCatalogue` port, so
 * this module never needs zod. The few payload fields the engine reads (who, roles, amounts, text)
 * are read defensively here, so an event type the engine has never heard of is simply "no data".
 */
import {
  AD_BREAK_SOON_EVENT,
  AMOUNT_FIELDS,
  CATCH_UP_EVENT,
  catchUpVariables,
  cutWords,
  DONATION_PROVIDER_WORDS,
  DONOR_WORDS_MAX,
  donorPayment,
  isDonationProvider,
  isSupporterEvent,
  isWishlistEvent,
  SUPPORTER_EVENTS,
  isDonorEvent,
  isShowEvent,
  membershipJoined,
  PLAIN_MEMBER,
  type CatchUpPayload,
  COUNTDOWN_VARIABLE,
  secondsLeft,
  TEXT_FIELDS,
  type AmountField,
  type Result,
  type RuleRoleName,
  type StreamEvent,
  type TextField,
  TWITCH_GOAL_WORDS,
  type TwitchGoalType,
  TWITCH_POWER_UP_WORDS,
  type TwitchPowerUp,
  WHEEL_LANDED_EVENT,
  WISHLIST_MESSAGES_ON_STREAM,
  wishlistGift,
  wishlistItemFirst,
  GOAL_REACHED_EVENT,
  POINTS_EVENTS,
} from "@showsteward/protocol";

export { AMOUNT_FIELDS, TEXT_FIELDS, type AmountField, type TextField };

/** Event types the engine itself reacts to. They match the protocol catalogue's names. */
export const ENGINE_EVENTS = {
  chatMessage: "chat.message",
  chatCommand: "chat.command",
  streamStarted: "stream.started",
  streamEnded: "stream.ended",
  timerFired: "timer.fired",
  manualFired: "manual.fired",
  rewardRedeemed: "twitch.reward.redeemed",
} as const;

/**
 * What `stream.started` says (stream-status decides it, once): whether this is a new stream, rather
 * than the last one back after a drop, and whether ShowSteward only found it already running. What
 * starts afresh with each stream goes by `newStream`; what is done as the stream goes live ("at
 * stream start" messages, rules on "The stream goes live") is left out when it is `late`.
 */
export function streamStartOf(event: Pick<StreamEvent, "payload">): { newStream: boolean; late: boolean } {
  const p = isObj(event.payload) ? event.payload : {};
  return { newStream: p.newStream !== false, late: p.late === true };
}

/** Validates an event's payload by its type. The protocol package's `eventCatalogue` fits. */
export interface EventCatalogue {
  check(type: string, payload: unknown): Result<unknown>;
}

/** Roles a rule can ask about: the four chat badges, plus following (which is often unknown). */
export type ViewerRoleName = RuleRoleName;
const BADGE_ROLES: readonly ViewerRoleName[] = ["broadcaster", "moderator", "vip", "subscriber"];

/** The person an event is about, as far as the payload says. */
export interface EventPerson {
  id: string;
  login: string;
  displayName: string;
  /** Badge roles. Undefined when the event does not carry them (only chat events do). */
  roles: readonly ViewerRoleName[] | undefined;
  subTier: number | undefined;
  /** Undefined when not known. */
  isFollower: boolean | undefined;
}

type Obj = Record<string, unknown>;

const isObj = (v: unknown): v is Obj => typeof v === "object" && v !== null && !Array.isArray(v);
const str = (v: unknown): string | undefined => (typeof v === "string" ? v : undefined);
const num = (v: unknown): number | undefined => (typeof v === "number" && Number.isFinite(v) ? v : undefined);

export function payloadOf(event: StreamEvent): Obj {
  return isObj(event.payload) ? event.payload : {};
}

/** The event's `user`, or null (anonymous cheers and gifts, timers, ...). */
export function personOf(event: StreamEvent): EventPerson | null {
  const user = payloadOf(event).user;
  if (!isObj(user)) return null;
  const id = str(user.id);
  if (!id) return null;
  const login = str(user.login) ?? "";
  const roles = Array.isArray(user.roles) ? user.roles.filter((r): r is ViewerRoleName => BADGE_ROLES.includes(r as ViewerRoleName)) : undefined;
  const isFollower = typeof user.isFollower === "boolean" ? user.isFollower : undefined;
  return { id, login, displayName: str(user.displayName) || login, roles, subTier: num(user.subTier), isFollower };
}

export interface EventAmount {
  value: number;
  /** Set for money only. */
  currency: string | undefined;
}

export function amountOf(event: StreamEvent, field: AmountField): EventAmount | null {
  const p = payloadOf(event);
  if (field === "amount") {
    const money = p.amount;
    if (!isObj(money)) return null;
    const value = num(money.value);
    return value === undefined ? null : { value, currency: str(money.currency) };
  }
  if (field === "cost") {
    const value = isObj(p.reward) ? num(p.reward.cost) : undefined;
    return value === undefined ? null : { value, currency: undefined };
  }
  // A single gifted sub is a gift of one.
  if (field === "count" && event.type === "twitch.gift.single") return { value: 1, currency: undefined };
  const value = num(p[field]);
  return value === undefined ? null : { value, currency: undefined };
}

/** Money as viewers read it, in its own currency: "£5.00" (O-02). No conversion. */
export function formatMoney(value: number, currency: string): string {
  try {
    return new Intl.NumberFormat("en-GB", { style: "currency", currency }).format(value);
  } catch {
    return `${value.toFixed(2)} ${currency}`;
  }
}

export function textOf(event: StreamEvent, field: TextField): string | null {
  const p = payloadOf(event);
  switch (field) {
    case "message":
      return str(p.text) ?? str(p.message) ?? null;
    case "args":
      return str(p.argsText) ?? null;
    case "input":
      return str(p.input) ?? null;
  }
}

/** A top-level payload value for the simple "field equals" condition (strings, numbers, booleans, null). */
export function fieldOf(event: StreamEvent, path: string): unknown {
  let node: unknown = payloadOf(event);
  for (const part of path.split(".")) {
    if (!isObj(node) || !Object.hasOwn(node, part)) return undefined;
    node = node[part];
  }
  return node;
}

const TIER_NAMES: Record<number, string> = { 1: "Tier 1", 2: "Tier 2", 3: "Tier 3" };

/**
 * The Hype Train alert's words (decision record 40, O-20): one row in Alerts plays as it starts
 * ("Hype Train / All aboard! / Cheer or sub to fill the bar") and as it ends ("Hype Train ended /
 * Level 4 / thank you tin_can_tom, alexplays and everyone", or "New Hype Train record / Level 6 /
 * the best this channel has had"). {top}: the top cheerer and top gifter.
 */
export function hypeTrainVariables(type: string, p: Readonly<Record<string, unknown>>): Record<string, string> {
  const level = num(p.level);
  const names = [str(p.topBits), str(p.topSubs)].filter((n): n is string => n !== undefined && n !== "");
  const top = [...new Set(names)];
  const topWords = top.length === 2 ? `${top[0]} and ${top[1]}` : (top[0] ?? "");
  if (type === "twitch.hype_train.end") {
    const record = p.record === true;
    return {
      train: record ? "New Hype Train record" : "Hype Train ended",
      train_big: level !== undefined ? `Level ${level}` : "",
      train_note: record ? "the best this channel has had" : top.length > 0 ? `thank you ${top.join(", ")} and everyone` : "thank you everyone",
      top: topWords,
    };
  }
  return {
    train: "Hype Train",
    train_big: type === "twitch.hype_train.begin" ? "All aboard!" : level !== undefined ? `Level ${level}` : "",
    train_note: type === "twitch.hype_train.begin" ? "Cheer or sub to fill the bar" : "",
    top: topWords,
  };
}

/**
 * Text variables an event offers to templates: {user}, {amount}, {currency}, {months}, ...
 *
 * {amount} is "bits, subs gifted or money, depending on the alert" (S-10): money as viewers read it
 * ("£5.00", as O-02 and every mock-up sample shows), else bits, else the subs gifted. A single
 * gifted sub has {count} 1.
 */
/**
 * The moment an ad event counts down to, ms since the Unix epoch: when the ad is due, or when the
 * one that has started ends. Null for any other event.
 */
export function adCountdownTo(event: Pick<StreamEvent, "type" | "timestamp" | "payload">): number | null {
  const p = isObj(event.payload) ? event.payload : {};
  if (event.type === AD_BREAK_SOON_EVENT) return num(p.startsAt) ?? event.timestamp + (num(p.before) ?? 0) * 1000;
  if (event.type === "twitch.ad_break.started") return event.timestamp + (num(p.durationSeconds) ?? 0) * 1000;
  return null;
}

/** "90 seconds", "2 minutes": as a chat message says it. */
const lengthWords = (seconds: number): string => {
  const whole = seconds >= 60 && seconds % 60 === 0;
  const n = whole ? seconds / 60 : seconds;
  return `${n} ${whole ? "minute" : "second"}${n === 1 ? "" : "s"}`;
};

/**
 * Decision record 38's events: {streak}, {badge}, {kind} and {gifter} for the shared moments,
 * {title}, {category}, {old_title} and {old_category} for a channel update, and {goal}, {current}
 * and {target} for a Twitch goal. {user} and {viewers} come from the common fields.
 * Decision record 48: {ad_in} (how long until it starts) and {ad_length} for an ad break, in words.
 * Decision record 49: {ad_left}, the seconds until it starts or, once it has, until it ends.
 */
function moreTwitchVariables(event: StreamEvent, p: Obj): Record<string, string> {
  const vars: Record<string, string> = {};
  const count = (v: unknown): string | undefined => (num(v) === undefined ? undefined : (v as number).toLocaleString("en-GB"));
  switch (event.type) {
    case "twitch.watch_streak":
      vars.streak = String(num(p.streak) ?? "");
      break;
    case "twitch.bits_badge":
      vars.badge = count(p.badge) ?? "";
      break;
    case "twitch.sub.upgraded":
      vars.kind = p.kind === "prime" ? "Prime sub" : "gifted sub";
      vars.gifter = isObj(p.gifter) ? (str(p.gifter.displayName) ?? "") : "an anonymous gifter";
      break;
    case "twitch.pay_it_forward":
      vars.gifter = isObj(p.gifter) ? (str(p.gifter.displayName) ?? "") : "an anonymous gifter";
      if (!isObj(p.recipient)) vars.recipient = "the community";
      break;
    // Twitch's own rewards and Power-ups (gap fixes 2026-12-22): {emote}, and a Power-up's name as {power_up}.
    case "twitch.reward.builtin":
      vars.emote = isObj(p.emote) ? (str(p.emote.name) ?? "") : "";
      break;
    case "twitch.power_up":
      vars.power_up = typeof p.kind === "string" ? (TWITCH_POWER_UP_WORDS[p.kind as TwitchPowerUp] ?? "") : "";
      vars.emote = isObj(p.emote) ? (str(p.emote.name) ?? "") : "";
      break;
    case "twitch.channel.updated":
      vars.title = str(p.title) ?? "";
      vars.category = isObj(p.category) ? (str(p.category.name) ?? "") : "";
      vars.old_title = str(p.oldTitle) ?? "";
      vars.old_category = str(p.oldCategory) ?? "";
      break;
    case "twitch.goal.begin":
    case "twitch.goal.progress":
    case "twitch.goal.end":
      vars.goal = str(p.description) || (typeof p.goalType === "string" ? (TWITCH_GOAL_WORDS[p.goalType as TwitchGoalType] ?? "") : "");
      vars.current = count(p.current) ?? "";
      vars.target = count(p.target) ?? "";
      break;
    case "twitch.ad_break.soon":
    case "twitch.ad_break.started":
    case "twitch.ad_break.ended":
      if (num(p.before) !== undefined) vars.ad_in = lengthWords(num(p.before)!);
      {
        const to = adCountdownTo(event);
        if (to !== null) vars[COUNTDOWN_VARIABLE] = String(secondsLeft(to, event.timestamp));
      }
      vars.ad_length = lengthWords(num(p.durationSeconds) ?? 0);
      break;
  }
  return vars;
}

/**
 * A payment from a donor (decision record 51): {user} and {donor}, {service} ("Ko-fi"), {charity},
 * {coffees} ("" but for Buy Me a Coffee's),
 * and for a membership {tier} (its name, or "Member") and {joined}, for a shop order {items}. Its
 * {amount} and {message} come from the common fields.
 */
function donorVariables(event: StreamEvent): Record<string, string> {
  const payment = donorPayment(event);
  if (!payment) return {};
  return {
    user: cutWords(payment.donorName, DONOR_WORDS_MAX),
    donor: cutWords(payment.donorName, DONOR_WORDS_MAX),
    service: payment.service,
    charity: payment.charity,
    coffees: payment.coffees === null ? "" : payment.coffees.toLocaleString("en-GB"),
    ...(payment.kind === "membership" ? { tier: cutWords(payment.tier, DONOR_WORDS_MAX) || PLAIN_MEMBER, joined: membershipJoined(payment.first) } : {}),
    ...(payment.kind === "shop-order" ? { items: String(payment.items) } : {}),
    ...(payment.kind === "chat-gift" ? { count: String(payment.items), item: cutWords(payment.item, DONOR_WORDS_MAX) } : {}),
  };
}

/**
 * A gift from the wishlist (decision 110): {user} and {donor}, {item}, {service} and {picture}, where its picture is on the
 * overlay's address. One that is fully funded is from nobody. Its {amount} comes from the common fields; a surprise has none.
 */
function wishlistVariables(event: StreamEvent): Record<string, string> {
  const gift = wishlistGift(event);
  if (!gift) return {};
  const who = cutWords(gift.donorName ?? "", DONOR_WORDS_MAX);
  return {
    user: who,
    donor: who,
    item: gift.wording === "funded" ? wishlistItemFirst(gift) : gift.item,
    service: gift.service,
    picture: gift.picture,
    message: WISHLIST_MESSAGES_ON_STREAM ? gift.message : "",
  };
}

/** "alexplays, mossy_owl and Rookwood". */
const joinNames = (names: readonly string[]): string => (names.length <= 1 ? (names[0] ?? "") : `${names.slice(0, -1).join(", ")} and ${names.at(-1)!}`);
const CHANGE_WORDS: Readonly<Record<string, string>> = { up: "moved up", down: "moved down", other: "changed" };

/**
 * Decision record 65's supporter events: {user} and {donor} (already "Someone" when names are hidden),
 * {service}, {tier}, {change} ("moved up"), {why}, and for gift draws {item}, {count}, {duration} and {winners}.
 */
function supporterVariables(event: StreamEvent, p: Obj): Record<string, string> {
  const vars: Record<string, string> = {};
  const provider = str(p.provider);
  if (provider !== undefined && isDonationProvider(provider)) vars.service = DONATION_PROVIDER_WORDS[provider];
  const who = str(p.donorName);
  if (who !== undefined) {
    vars.user = cutWords(who, DONOR_WORDS_MAX);
    vars.donor = vars.user;
  }
  const tier = str(p.tier);
  if (tier !== undefined) vars.tier = cutWords(tier, DONOR_WORDS_MAX) || PLAIN_MEMBER;
  const change = str(p.change);
  if (change !== undefined) vars.change = CHANGE_WORDS[change] ?? "changed";
  const why = str(p.why);
  if (why !== undefined) vars.why = why;
  const item = str(p.item);
  if (item !== undefined) vars.item = cutWords(item, DONOR_WORDS_MAX);
  if (event.type === SUPPORTER_EVENTS.drawStarted) vars.duration = lengthWords(num(p.durationSeconds) ?? 0);
  const winners = str(p.winnersText);
  if (winners !== undefined) vars.winners = winners;
  return vars;
}

/** A big win's words (decision record 60): its numbers with commas, its currency's name, its crew and winners. */
export function pointsVariables(p: Readonly<Record<string, unknown>>): Record<string, string> {
  const vars: Record<string, string> = {};
  for (const field of ["won", "bet"] as const) {
    const n = num(p[field]);
    if (n !== undefined) vars[field] = n.toLocaleString("en-GB");
  }
  const crew = num(p.crew);
  if (crew !== undefined) vars.crew = String(crew);
  const currency = str(p.currency);
  if (currency !== undefined) vars.currency = currency;
  // Joined here from the names one by one, so each can be covered first (run-words.ts, PTS5-3).
  const names = Array.isArray(p.winnerNames) ? p.winnerNames.filter((n): n is string => typeof n === "string") : null;
  const winners = names && names.length > 0 ? joinNames(names).slice(0, 500) : str(p.winners);
  if (winners !== undefined) vars.winners = winners;
  return vars;
}

export function eventVariables(event: StreamEvent): Record<string, string> {
  const p = payloadOf(event);
  const vars: Record<string, string> = {};
  const set = (name: string, value: unknown): void => {
    if (typeof value === "string") vars[name] = value;
    else if (typeof value === "number" && Number.isFinite(value)) vars[name] = String(value);
  };
  const person = personOf(event);
  vars.user = person?.displayName ?? (isDonorEvent(event.type) ? (str(p.donorName) ?? "") : "Anonymous");
  if (person) set("login", person.login);
  set("donor", p.donorName);
  set("message", str(p.text) ?? p.message);
  for (const field of ["bits", "months", "streakMonths", "count", "viewers", "durationSeconds", "cumulativeTotal", "level"]) set(field, p[field]);
  const tier = num(p.tier);
  if (tier !== undefined) vars.tier = TIER_NAMES[tier] ?? String(tier);
  if (event.type === "twitch.gift.single") vars.count = "1";
  if (isObj(p.amount)) {
    const value = num(p.amount.value);
    const currency = str(p.amount.currency);
    if (value !== undefined) vars.amount = currency ? formatMoney(value, currency) : Number.isInteger(value) ? String(value) : value.toFixed(2);
    set("currency", currency);
  } else if (vars.bits !== undefined) {
    vars.amount = vars.bits;
  } else if (vars.count !== undefined) {
    vars.amount = vars.count;
  }
  if (isObj(p.recipient)) set("recipient", p.recipient.displayName);
  if (isObj(p.reward)) {
    set("reward", p.reward.title);
    set("cost", p.reward.cost);
  }
  set("input", p.input);
  set("command", p.command);
  set("args", p.argsText);
  if (Array.isArray(p.args)) {
    p.args.slice(0, 9).forEach((arg, i) => set(String(i + 1), arg));
  }
  Object.assign(vars, moreTwitchVariables(event, p));
  if (isDonorEvent(event.type)) Object.assign(vars, donorVariables(event));
  if (isWishlistEvent(event.type)) Object.assign(vars, wishlistVariables(event));
  if (isSupporterEvent(event.type)) Object.assign(vars, supporterVariables(event, p));
  if (event.type.startsWith("twitch.hype_train.")) Object.assign(vars, hypeTrainVariables(event.type, p));
  // "Catch up in one" (O-09): {summary}, {names}, {total}, each kind's count and the cards' columns.
  // The bus checked the payload against the catalogue on its way in.
  if (event.type === CATCH_UP_EVENT && Array.isArray(p.kinds) && Array.isArray(p.names)) Object.assign(vars, catchUpVariables(p as unknown as CatchUpPayload));
  // "The wheel lands" (S-44): {result}, and {wheel}, its name.
  if (event.type === WHEEL_LANDED_EVENT) {
    set("result", p.result);
    if (isObj(p.wheel)) set("wheel", p.wheel.name);
  }
  // Giveaways (decision 68): {giveaway}, its name, {prize}, and {place} for a winner ("2" of 3). {count} is common.
  if (event.type.startsWith("giveaway.")) {
    if (isObj(p.giveaway)) {
      set("giveaway", p.giveaway.name);
      set("prize", p.giveaway.prize);
    }
    set("place", p.place);
  }
  // The running order's events (decision record 55): {show}, the show's name, and {part}, the part's.
  if (isShowEvent(event.type)) {
    if (isObj(p.show)) set("show", p.show.name);
    if (isObj(p.part)) set("part", p.part.name);
  }
  // "Goal reached" (S-O16): {goal}, the bar's name, and {current} and {target} as it shows them ("£100", "500").
  // {amount} and {currency} come from the common fields.
  if (event.type === GOAL_REACHED_EVENT) {
    set("goal", p.name);
    const currency = isObj(p.amount) ? str(p.amount.currency) : undefined;
    const shown = (v: unknown): string => {
      const n = num(v);
      return n === undefined ? "" : currency ? formatMoney(n, currency) : n.toLocaleString("en-GB");
    };
    vars.current = shown(isObj(p.amount) ? p.amount.value : undefined);
    vars.target = shown(p.target);
  }
  // Viewer points' big wins (S-10-wins): {won} and {bet} as viewers read numbers ("6,400"), {currency}
  // the currency's name ("Coins"), {crew} how many got away and {winners} their names.
  if (event.type === POINTS_EVENTS.slotsJackpot || event.type === POINTS_EVENTS.bigHeist) Object.assign(vars, pointsVariables(p));
  return vars;
}
