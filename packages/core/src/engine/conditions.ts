/**
 * Conditions (task 5.2): pure functions over the event and a snapshot of engine state. No clock,
 * no side effects: the engine passes `now` and records cooldowns itself when a rule fires.
 *
 * A failed condition says why in plain words, for the activity view ("On cooldown for 12 more
 * seconds"). A passed cooldown returns the keys the engine must start when the rule fires.
 *
 * The specification of each condition is the table in conditions.unit.test.ts.
 */
import { DONATION_EVENTS, type StreamEvent } from "@showsteward/protocol";
import { amountOf, fieldOf, personOf, textOf, type EventPerson } from "./events.js";
import type { Condition, TextMatchMode } from "./rules.js";
import type { ChatterRecord } from "./seen-chatters.js";

/** Longest text a text condition looks at; anything after is ignored. Keeps matching cheap. */
export const MAX_MATCH_TEXT = 2000;

export interface ConditionState {
  /** Null until ShowSteward knows whether the stream is live. */
  live: boolean | null;
  /** Times (ms) of chat messages that count as activity, oldest first. */
  chatTimes: readonly number[];
  /** Cooldown key -> when it last started (ms). */
  cooldowns: ReadonlyMap<string, number>;
  /** When this rule last ran (ms), or null. */
  lastRunAt: number | null;
  /** When the engine started (ms): "since it last ran" counts from here for a rule that has not run. */
  startedAt: number;
  /** OBS's current program scene; null when OBS is not connected (or not set up). */
  obsScene?: string | null;
  /** Viewers who have chatted this stream (since it went live, or since ShowSteward started). */
  chatters?: Pick<ReadonlySet<string>, "has">;
  /** Chat message ids that were a viewer's first message this stream. */
  firstMessages?: ReadonlySet<string>;
  /** Chat message ids that were the first time ShowSteward saw the viewer in your chat, ever. */
  firstTimeMessages?: ReadonlySet<string>;
  /**
   * Who ShowSteward has seen in your chat (seen-chatters.ts), for "First time in your chat".
   * Undefined when it keeps no record.
   */
  chatterRecord?: Pick<ChatterRecord, "seen" | "neverFirstTime">;
  /**
   * Minutes since local midnight, for "Time of day". The engine passes the streamer's local time;
   * tests pass it directly.
   */
  minuteOfDay?: number;
  /**
   * What a viewer has in a currency, for "Costs points" (decision record 60). Null when viewer points are off or
   * the currency has gone: the command is free then. Undefined when ShowSteward keeps no points (tests).
   */
  pointsBalance?: (userId: string, currency: string) => number | null;
  /**
   * The streamer's own roles (decision record 63), for a role check's "Or anyone with": the ones somebody has in
   * the signed-in channel, and a role's name for the words (null when it has gone). Undefined when ShowSteward
   * keeps no roles (tests): then nobody has one.
   */
  ownRoles?: { of(userId: string): readonly string[]; name(id: string): string | null };
}

export interface ConditionInput {
  event: StreamEvent;
  ruleId: string;
  now: number;
  state: ConditionState;
  /** Another rule runs this one ("Run another rule"). */
  byRule?: boolean;
}

export type ConditionResult = { pass: true; cooldownKeys: string[] } | { pass: false; reason: string };

const pass = (cooldownKeys: string[] = []): ConditionResult => ({ pass: true, cooldownKeys });
const no = (reason: string): ConditionResult => ({ pass: false, reason });

const ROLE_WORDS: Record<string, string> = {
  broadcaster: "the broadcaster",
  moderator: "moderators",
  vip: "VIPs",
  subscriber: "subscribers",
  follower: "followers",
  everyone: "everyone",
};

/** Joins words as "a, b or c". */
function orList(words: readonly string[]): string {
  return words.length <= 1 ? (words[0] ?? "") : `${words.slice(0, -1).join(", ")} or ${words[words.length - 1]}`;
}

function hasRole(person: EventPerson, role: string): boolean {
  return person.roles?.includes(role as never) ?? false;
}

/** Nobody did it: an ad break, a timer, the stream starting. An anonymous cheer or a donation is somebody's. */
const nobodys = (event: StreamEvent): boolean => {
  const p = event.payload;
  return typeof p === "object" && p !== null && !("user" in p) && !("donorName" in p);
};
/** Run by another of the streamer's rules, for something nobody did. */
const streamersOwn = (input: ConditionInput): boolean => input.byRule === true && nobodys(input.event);

function checkRole(c: Extract<Condition, { kind: "role" }>, input: ConditionInput, person: EventPerson | null): ConditionResult {
  if (c.anyOf.includes("everyone")) return pass();
  // "Mods only" says which viewers may type it. The streamer's own rule running it when an ad starts is the streamer.
  if (!person) return streamersOwn(input) ? pass() : no("Nobody to check: this event has no viewer.");
  if (hasRole(person, "broadcaster")) return pass();
  for (const role of c.anyOf) {
    if (role === "subscriber") {
      if (hasRole(person, "subscriber") && (c.minTier === null || (person.subTier ?? 0) >= c.minTier)) return pass();
    } else if (role === "follower") {
      if (person.isFollower === true) return pass();
      if (person.isFollower === undefined && c.ifFollowerUnknown === "allow") return pass();
    } else if (hasRole(person, role)) {
      return pass();
    }
  }
  // "Or anyone with": the streamer's own roles widen who passes, never narrow it.
  const own = c.ownRoles ?? [];
  if (own.length > 0 && input.state.ownRoles) {
    const has = input.state.ownRoles.of(person.id);
    if (own.some((r) => has.includes(r))) return pass();
  }
  const who = c.anyOf.map((r) => (r === "subscriber" && c.minTier !== null ? `tier ${c.minTier}+ subscribers` : (ROLE_WORDS[r] ?? r)));
  const named = own.flatMap((r) => input.state.ownRoles?.name(r) ?? []);
  if (named.length > 0) who.push(`anyone with ${orList(named)}`);
  // Every role picked has gone, and nothing was ticked: only the streamer passes (S-17).
  if (who.length === 0) return no("Only for the broadcaster.");
  return no(`Only for ${orList(who)}.`);
}

/** The key a cooldown is stored under, or null when it is per viewer and there is no viewer. */
export function cooldownKey(c: Extract<Condition, { kind: "cooldown" }>, ruleId: string, person: EventPerson | null): string | null {
  const scope = c.key ?? ruleId;
  if (c.per === "rule") return `rule:${scope}`;
  return person ? `user:${scope}:${person.id}` : null;
}

function checkCooldown(c: Extract<Condition, { kind: "cooldown" }>, input: ConditionInput, person: EventPerson | null): ConditionResult {
  const key = cooldownKey(c, input.ruleId, person);
  if (key === null) return pass();
  // Bypassing roles skip the wait but still start it (V1: a mod's command still starts the cooldown).
  if (person && c.bypass.some((role) => hasRole(person, role) || (role === "follower" && person.isFollower === true))) return pass([key]);
  // The streamer's own rule, with nobody else behind it, waits no more than the streamer typing it would.
  if (!person && streamersOwn(input) && c.bypass.some((role) => role === "broadcaster" || role === "moderator")) return pass([key]);
  const last = input.state.cooldowns.get(key);
  const remaining = last === undefined ? 0 : last + c.seconds * 1000 - input.now;
  if (remaining > 0) {
    const seconds = Math.ceil(remaining / 1000);
    const unit = seconds === 1 ? "second" : "seconds";
    return no(c.per === "user" ? `This viewer is on cooldown for ${seconds} more ${unit}.` : `On cooldown for ${seconds} more ${unit}.`);
  }
  return pass([key]);
}

function checkAmount(c: Extract<Condition, { kind: "amount" }>, event: StreamEvent): ConditionResult {
  const amount = amountOf(event, c.field);
  if (!amount) return no(`This event has no ${c.field} to compare.`);
  if (c.currency !== null && amount.currency !== c.currency) return no(`Paid in ${amount.currency ?? "an unknown currency"}, not ${c.currency}.`);
  const what = describeAmount(c.field, amount.value, amount.currency);
  if (c.min !== null && amount.value < c.min) return no(`${what} is below the minimum of ${c.min}.`);
  if (c.max !== null && amount.value > c.max) return no(`${what} is above the maximum of ${c.max}.`);
  return pass();
}

function describeAmount(field: string, value: number, currency: string | undefined): string {
  switch (field) {
    case "amount":
      return `${value} ${currency ?? ""}`.trim();
    case "tier":
      return `Tier ${value}`;
    case "cost":
      return `A cost of ${value}`;
    case "count":
      return `${value} gifted`;
    default:
      return `${value} ${field}`;
  }
}

function checkLive(c: Extract<Condition, { kind: "live" }>, live: boolean | null): ConditionResult {
  if (live === null) return no("ShowSteward does not know yet whether you are live.");
  if (c.when === "live") return live ? pass() : no("Only while you are live.");
  return live ? no("Only while you are offline.") : pass();
}

function checkChatActivity(c: Extract<Condition, { kind: "chatActivity" }>, input: ConditionInput): ConditionResult {
  const { state, now } = input;
  // Messages in the window, or strictly after the last run (one at the same moment was before it), or since the engine started.
  const counts =
    c.withinMinutes !== null
      ? (t: number) => t >= now - (c.withinMinutes ?? 0) * 60_000
      : state.lastRunAt !== null
        ? (t: number) => t > (state.lastRunAt ?? 0)
        : (t: number) => t >= state.startedAt;
  let count = 0;
  for (let i = state.chatTimes.length - 1; i >= 0 && counts(state.chatTimes[i] ?? 0); i--) count++;
  if (count >= c.minMessages) return pass();
  const span = c.withinMinutes !== null ? `in the last ${c.withinMinutes} minute${c.withinMinutes === 1 ? "" : "s"}` : "since it last ran";
  return no(`Chat is too quiet: ${count} message${count === 1 ? "" : "s"} ${span}, needs ${c.minMessages}.`);
}

/** "18:30" -> 1110. The schema has already checked the shape. */
export function clockMinutes(time: string): number {
  const [h = "0", m = "0"] = time.split(":");
  return Number(h) * 60 + Number(m);
}

/** From "from" (inclusive) to "to" (exclusive), across midnight when "to" is earlier. */
export function inTimeWindow(minute: number, from: string, to: string): boolean {
  const start = clockMinutes(from);
  const end = clockMinutes(to);
  return start < end ? minute >= start && minute < end : minute >= start || minute < end;
}

function checkTimeOfDay(c: Extract<Condition, { kind: "timeOfDay" }>, state: ConditionState): ConditionResult {
  if (state.minuteOfDay === undefined) return no("ShowSteward does not know the time.");
  return inTimeWindow(state.minuteOfDay, c.from, c.to) ? pass() : no(`Only between ${c.from} and ${c.to}.`);
}

function checkObsScene(c: Extract<Condition, { kind: "obsScene" }>, state: ConditionState): ConditionResult {
  const scene = state.obsScene ?? null;
  if (scene === null) return no("OBS is not connected, so ShowSteward cannot tell the scene.");
  const listed = c.scenes.includes(scene);
  const names = orList(c.scenes.map((s) => `"${s.slice(0, 60)}"`));
  if (c.is) return listed ? pass() : no(`The OBS scene is "${scene.slice(0, 60)}", not ${names}.`);
  return listed ? no(`The OBS scene is "${scene.slice(0, 60)}".`) : pass();
}

/** The id a chat message is known by: its Twitch message id, which a command made from it carries too. */
export function chatMessageKey(event: StreamEvent): string {
  const id = (event.payload as { messageId?: unknown } | null)?.messageId;
  return typeof id === "string" && id !== "" ? id : event.id;
}

function checkFirstChat(input: ConditionInput, person: EventPerson | null): ConditionResult {
  const { event, state } = input;
  if (event.type !== "chat.message" && event.type !== "chat.command") return no("This event is not a chat message.");
  if (!person) return no("Nobody to check: this event has no viewer.");
  if (hasRole(person, "broadcaster")) return no("You are never a first-time chatter on your own channel.");
  if (state.firstMessages?.has(chatMessageKey(event)) === true) return pass();
  // A test message, or one the engine has not seen: first when the viewer has not chatted.
  return state.chatters?.has(person.id) === true ? no("This viewer has already chatted this stream.") : pass();
}

function checkFirstTimeChatter(input: ConditionInput, person: EventPerson | null): ConditionResult {
  const { event, state } = input;
  if (event.type !== "chat.message" && event.type !== "chat.command") return no("This event is not a chat message.");
  if (!person) return no("Nobody to check: this event has no viewer.");
  if (hasRole(person, "broadcaster")) return no("You are never a first-time chatter on your own channel.");
  const never = state.chatterRecord?.neverFirstTime(person) ?? null;
  if (never !== null) return no(never);
  if (state.firstTimeMessages?.has(chatMessageKey(event)) === true) return pass();
  // A test message, or one the engine has not recorded: first when ShowSteward has not seen them.
  return state.chatterRecord?.seen(person.id) === true ? no("ShowSteward has seen this viewer in your chat before.") : pass();
}

const WORD_CHAR = /[\p{L}\p{N}_]/u;

function containsWord(text: string, word: string): boolean {
  if (!word) return false;
  for (let at = text.indexOf(word); at !== -1; at = text.indexOf(word, at + 1)) {
    const before = text[at - 1];
    const after = text[at + word.length];
    if ((before === undefined || !WORD_CHAR.test(before)) && (after === undefined || !WORD_CHAR.test(after))) return true;
  }
  return false;
}

/**
 * A safe pattern: `*` is any run of characters (including none), `?` is any one character, and
 * everything else is itself. It matches the whole text. There is no regular expression, so a
 * pattern cannot hang: the work is at most text length times pattern length.
 */
export function wildcardMatch(text: string, pattern: string): boolean {
  let t = 0;
  let p = 0;
  let star = -1;
  let resume = 0;
  while (t < text.length) {
    if (p < pattern.length && (pattern[p] === "?" || pattern[p] === text[t])) {
      t++;
      p++;
    } else if (p < pattern.length && pattern[p] === "*") {
      star = p++;
      resume = t;
    } else if (star !== -1) {
      p = star + 1;
      t = ++resume;
    } else {
      return false;
    }
  }
  while (pattern[p] === "*") p++;
  return p === pattern.length;
}

/** Text matching on its own, for the text condition and anything else that needs it. */
export function textMatches(text: string, mode: TextMatchMode, value: string, caseSensitive: boolean): boolean {
  let subject = text.slice(0, MAX_MATCH_TEXT);
  let wanted = value;
  if (!caseSensitive) {
    subject = subject.toLowerCase();
    wanted = wanted.toLowerCase();
  }
  switch (mode) {
    case "exact":
      return subject.trim() === wanted.trim();
    case "startsWith":
      return subject.trimStart().startsWith(wanted);
    case "contains":
      return subject.includes(wanted);
    case "word":
      return containsWord(subject, wanted.trim());
    case "pattern":
      return wildcardMatch(subject.trim(), wanted.trim());
  }
}

const MODE_WORDS: Record<TextMatchMode, string> = {
  exact: "is not exactly",
  startsWith: "does not start with",
  contains: "does not contain",
  word: "does not contain the word",
  pattern: "does not match",
};

function checkText(c: Extract<Condition, { kind: "text" }>, event: StreamEvent): ConditionResult {
  const text = textOf(event, c.field);
  if (text === null) return no("This event has no text to check.");
  return textMatches(text, c.mode, c.value, c.caseSensitive) ? pass() : no(`The text ${MODE_WORDS[c.mode]} "${c.value.slice(0, 60)}".`);
}

function show(value: unknown): string {
  if (value === undefined) return "missing";
  if (typeof value === "string") return `"${value.slice(0, 60)}"`;
  if (value === null || typeof value === "number" || typeof value === "boolean") return String(value);
  return "not a single value";
}

/** "Costs points": whoever typed it has the price. Free with points off, or with nobody behind the event. */
function checkPoints(c: Extract<Condition, { kind: "points" }>, input: ConditionInput, person: EventPerson | null): ConditionResult {
  if (!person || !input.state.pointsBalance) return pass();
  const balance = input.state.pointsBalance(person.id, c.currency);
  if (balance === null || balance >= c.amount) return pass();
  return no(`${person.displayName || person.login} has ${balance.toLocaleString("en-GB")}, and it costs ${c.amount.toLocaleString("en-GB")}.`);
}

/** Evaluates one condition. Never throws. */
export function evaluateCondition(c: Condition, input: ConditionInput): ConditionResult {
  switch (c.kind) {
    case "role":
      return checkRole(c, input, personOf(input.event));
    case "cooldown":
      return checkCooldown(c, input, personOf(input.event));
    case "amount":
      return checkAmount(c, input.event);
    case "live":
      return checkLive(c, input.state.live);
    case "chatActivity":
      return checkChatActivity(c, input);
    case "text":
      return checkText(c, input.event);
    case "field": {
      const value = fieldOf(input.event, c.field);
      if (value !== c.equals && c.field === "first" && c.equals === true && input.event.type === DONATION_EVENTS.membership)
        return no("A renewal. This plays for new members only.");
      return value === c.equals ? pass() : no(`${c.field} is ${show(value)}, not ${show(c.equals)}.`);
    }
    case "timeOfDay":
      return checkTimeOfDay(c, input.state);
    case "obsScene":
      return checkObsScene(c, input.state);
    case "firstChat":
      return checkFirstChat(input, personOf(input.event));
    case "firstTimeChatter":
      return checkFirstTimeChatter(input, personOf(input.event));
    case "points":
      return checkPoints(c, input, personOf(input.event));
    case "all":
      return evaluateConditions(c.conditions, input);
    case "any": {
      if (c.conditions.length === 0) return pass();
      let first: string | null = null;
      for (const child of c.conditions) {
        const result = evaluateCondition(child, input);
        if (result.pass) return result;
        first ??= result.reason;
      }
      return no(c.conditions.length === 1 ? (first ?? "") : `None of the choices held (first: ${first ?? ""})`);
    }
    case "not": {
      const result = evaluateCondition(c.condition, input);
      // A cooldown under "not" never starts: the rule ran because the inner condition failed.
      return result.pass ? no("A condition that must not hold did hold.") : pass();
    }
  }
}

/** All conditions must hold; stops at the first that fails. Cooldown keys of every passed cooldown are collected. */
export function evaluateConditions(conditions: readonly Condition[], input: ConditionInput): ConditionResult {
  const keys: string[] = [];
  for (const c of conditions) {
    const result = evaluateCondition(c, input);
    if (!result.pass) return result;
    keys.push(...result.cooldownKeys);
  }
  return pass(keys);
}
