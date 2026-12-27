/**
 * Named counters (roadmap 6a.14, decision record 31) as the streamer defines them, kept in the
 * `counters` settings area. The first use is a death counter; the same feature serves any count.
 *
 * Like the Core's other settings areas they are checked by hand-written parsers (the Core has no
 * zod). Each parser fills in defaults and drops unknown keys. Every error message is a sentence a
 * streamer can read, e.g. `Counter "Deaths": the step must be a whole number from 1 to 1000.`
 */
import { COUNTER_CHANGE_SOURCES, COUNTER_ROLES, oneLine, type CounterChangeSource, type CounterRole } from "@showsteward/protocol";
import { looksLikeChatCommand } from "../chat/index.js";
import { defineArea } from "../settings/index.js";

export const COUNTERS_SCHEMA_VERSION = 1;
export const MAX_COUNTERS = 50;

export const COUNTER_LIMITS = {
  /** The highest and lowest value any counter can hold (nine digits fit any overlay). */
  maxValue: 999_999_999,
  minValue: -999_999_999,
  /** The most one press, command or rule can add or take away. */
  maxStep: 1000,
  maxAmount: 1_000_000,
  /** The name on the Counters screen and the label shown on stream. */
  name: 40,
  label: 40,
  /** A chat command, without the "!". */
  command: 50,
  reply: 300,
  maxWaitSeconds: 600,
} as const;

/** A change from chat waits this long after the last change, unless the streamer chooses otherwise (decision 36). */
export const DEFAULT_WAIT_SECONDS = 5;

/**
 * A counter's id: a lower-case letter, then up to 23 lower-case letters, digits or _. Short and
 * plain so it can also name a template value (`{counter_deaths}`, at most 32 characters).
 */
export const COUNTER_ID = /^[a-z][a-z0-9_]{0,23}$/;

export interface Counter {
  id: string;
  /** What the streamer calls it on the Counters screen and in rules: "Deaths". Unique, case ignored. */
  name: string;
  /** The text shown on stream next to the number, e.g. "Deaths". May be empty. */
  label: string;
  value: number;
  /** How much one add or subtract changes it when no amount is given. */
  step: number;
  /** The lowest it may go. Subtract and set stop here, and Reset goes here. */
  min: number;
  /** S-28 "Start each stream at": the value it takes when the stream starts; null leaves it. */
  startAt: number | null;
  /** S-28 "Change it from chat". */
  chat: CounterChatSettings;
  /** The last change (D-27 "Last:"); null before the first. */
  last: CounterLastChange | null;
  /** D-27 "Show in compact mode": a row with − and + in the dashboard's compact strip (D-03). On to start with. */
  inCompact: boolean;
}

/** The counter's own chat command: `!deaths`, `!deaths +`, `!deaths -`, `!deaths 20`. */
export interface CounterChatSettings {
  enabled: boolean;
  /** Lower case, without the "!". */
  command: string;
  /** Who can add, take away and set it. The streamer always can. */
  changeBy: CounterRole;
  /** Who gets a reply to the plain command. */
  askBy: CounterRole;
  /** {count}, {user}, {label}. Empty: no reply. */
  reply: string;
  waitSeconds: number;
}

export interface CounterLastChange {
  kind: "add" | "subtract" | "set" | "reset";
  /** The new value minus the old. */
  delta: number;
  to: number;
  /** A viewer's display name for a change from chat; null otherwise. */
  by: string | null;
  via: CounterChangeSource;
  /** Milliseconds since the Unix epoch. */
  at: number;
}

export interface CountersSettings {
  counters: Counter[];
}

/** What callers give to create a counter: a name, plus anything else. No id makes one from the name. */
export type CounterInput = Partial<Omit<Counter, "chat">> & Pick<Counter, "name"> & { chat?: Partial<CounterChatSettings> };

export class CountersValidationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "CountersValidationError";
  }
}

type Obj = Record<string, unknown>;

const bad = (message: string): never => {
  throw new CountersValidationError(message);
};

function obj(value: unknown, what: string): Obj {
  if (typeof value !== "object" || value === null || Array.isArray(value)) bad(`${what} must be an object.`);
  return value as Obj;
}

function wholeNumber(value: unknown, fallback: number, min: number, max: number, what: string): number {
  if (value === undefined) return fallback;
  if (!Number.isInteger(value) || (value as number) < min || (value as number) > max) bad(`${what} must be a whole number from ${min} to ${max}.`);
  return value as number;
}

export function counterName(value: unknown, what = "The name"): string {
  if (typeof value !== "string") return bad(`${what} must be text.`);
  const name = oneLine(value).trim();
  if (!name) bad(`${what} cannot be empty.`);
  if (name.length > COUNTER_LIMITS.name) bad(`${what} must be at most ${COUNTER_LIMITS.name} characters.`);
  return name;
}

function counterLabel(value: unknown, fallback: string): string {
  if (value === undefined) return fallback;
  if (typeof value !== "string") return bad("The text shown on stream must be text.");
  const label = oneLine(value).trim();
  if (label.length > COUNTER_LIMITS.label) bad(`The text shown on stream must be at most ${COUNTER_LIMITS.label} characters.`);
  return label;
}

const COMMAND = /^[a-z0-9_]{1,50}$/;

/** "!Deaths" -> "deaths". */
export function counterCommand(value: unknown): string {
  if (typeof value !== "string") return bad("The chat command must be text.");
  const command = value.trim().replace(/^!/, "").toLowerCase();
  if (!COMMAND.test(command)) bad("The chat command must be 1 to 50 letters, digits or _ with no spaces, such as deaths.");
  return command;
}

/** A command made from a name: "Boss attempts" -> "bossattempts"; null when nothing is left. */
export function commandFromName(name: string): string | null {
  const command = name
    .toLowerCase()
    .replace(/[^a-z0-9_]+/g, "")
    .slice(0, COUNTER_LIMITS.command);
  return command || null;
}

const PLACEHOLDERS = ["count", "user", "label"];
const TOKEN = /\{\{|\}\}|\{([A-Za-z0-9_]{1,32})\}/g;

function counterReply(value: unknown, fallback: string): string {
  if (value === undefined) return fallback;
  if (typeof value !== "string") return bad("The reply must be text.");
  const reply = oneLine(value).trim();
  if (reply.length > COUNTER_LIMITS.reply) bad(`The reply must be at most ${COUNTER_LIMITS.reply} characters.`);
  if (looksLikeChatCommand(reply)) bad("The reply cannot start with / or . because Twitch would treat it as a chat command.");
  for (const match of reply.matchAll(TOKEN)) {
    const name = match[1];
    if (name !== undefined && !PLACEHOLDERS.includes(name) && !/^counter_[a-z][a-z0-9_]{0,23}$/.test(name))
      bad(`The reply uses {${name}}, which ShowSteward cannot fill in here. You can use {count}, {user} and {label}. Write {{ or }} for a brace.`);
  }
  return reply;
}

function role(value: unknown, fallback: CounterRole, what: string): CounterRole {
  if (value === undefined) return fallback;
  if (!COUNTER_ROLES.includes(value as CounterRole)) bad(`${what} must be one of ${COUNTER_ROLES.join(", ")}.`);
  return value as CounterRole;
}

function flag(value: unknown, fallback: boolean, what: string): boolean {
  if (value === undefined) return fallback;
  if (typeof value !== "boolean") bad(`${what} must be on or off (true or false).`);
  return value as boolean;
}

/** The chat settings a counter starts with: on, the command from its name, mods change it, everyone asks. */
export function defaultCounterChat(name: string): CounterChatSettings {
  const command = commandFromName(name);
  return {
    enabled: command !== null,
    command: command ?? "counter",
    changeBy: "moderators",
    askBy: "everyone",
    reply: `${name.slice(0, COUNTER_LIMITS.reply - 20)} so far: {count}`,
    waitSeconds: DEFAULT_WAIT_SECONDS,
  };
}

export function parseCounterChat(value: unknown, name: string): CounterChatSettings {
  const fallback = defaultCounterChat(name);
  if (value === undefined) return fallback;
  const c = obj(value, "The chat settings");
  return {
    enabled: flag(c.enabled, fallback.enabled, "Change it from chat"),
    command: c.command === undefined ? fallback.command : counterCommand(c.command),
    changeBy: role(c.changeBy, fallback.changeBy, "Who can change it"),
    askBy: role(c.askBy, fallback.askBy, "Who can ask for the count"),
    reply: counterReply(c.reply, fallback.reply),
    waitSeconds: wholeNumber(c.waitSeconds, fallback.waitSeconds, 0, COUNTER_LIMITS.maxWaitSeconds, "The wait between changes"),
  };
}

const KINDS = ["add", "subtract", "set", "reset"] as const;

function parseLast(value: unknown): CounterLastChange | null {
  if (value === undefined || value === null) return null;
  const l = obj(value, "The last change");
  const { minValue, maxValue } = COUNTER_LIMITS;
  if (!KINDS.includes(l.kind as CounterLastChange["kind"])) bad("The last change has no valid kind.");
  if (!COUNTER_CHANGE_SOURCES.includes(l.via as CounterChangeSource)) bad("The last change says nothing valid about where it came from.");
  if (l.by !== null && (typeof l.by !== "string" || l.by.length > 64)) bad("The last change's name must be text of up to 64 characters.");
  return {
    kind: l.kind as CounterLastChange["kind"],
    delta: wholeNumber(l.delta, 0, minValue - maxValue, maxValue - minValue, "The last change's amount"),
    to: wholeNumber(l.to, 0, minValue, maxValue, "The last change's value"),
    by: (l.by as string | null) ?? null,
    via: l.via as CounterChangeSource,
    at: wholeNumber(l.at, 0, 0, Number.MAX_SAFE_INTEGER, "The last change's time"),
  };
}

export function isCounterId(value: unknown): value is string {
  return typeof value === "string" && COUNTER_ID.test(value);
}

/** Keeps a value inside the counter's own floor and the global ceiling. */
export function clampValue(value: number, min: number): number {
  return Math.min(COUNTER_LIMITS.maxValue, Math.max(min, COUNTER_LIMITS.minValue, Math.trunc(value)));
}

/** Checks one counter and returns it in normal form. A value outside the limits is brought inside them. */
export function parseCounter(value: unknown): Counter {
  const c = obj(value, "A counter");
  if (!isCounterId(c.id)) bad("The counter has no valid id. An id is a lower-case letter followed by up to 23 lower-case letters, digits or _.");
  const name = counterName(c.name);
  const { minValue, maxValue, maxStep } = COUNTER_LIMITS;
  const min = wholeNumber(c.min, 0, minValue, maxValue, "The lowest value");
  const raw = wholeNumber(c.value, min, minValue, maxValue, "The value");
  const startAt = c.startAt === undefined || c.startAt === null ? null : wholeNumber(c.startAt, 0, minValue, maxValue, "Start each stream at");
  return {
    id: c.id as string,
    name,
    label: counterLabel(c.label, name),
    value: clampValue(raw, min),
    step: wholeNumber(c.step, 1, 1, maxStep, "The step"),
    min,
    startAt: startAt === null ? null : clampValue(startAt, min),
    chat: parseCounterChat(c.chat, name),
    last: parseLast(c.last),
    inCompact: flag(c.inCompact, true, "Show in compact mode"),
  };
}

/** Prefixes an item's error with which item it is: `Counter "Deaths": the step must be ...`. */
function within<T>(prefix: string, parse: () => T): T {
  try {
    return parse();
  } catch (err) {
    if (err instanceof CountersValidationError) {
      const message = err.message;
      throw new CountersValidationError(`${prefix}: ${message.charAt(0).toLowerCase()}${message.slice(1)}`);
    }
    throw err;
  }
}

/** The whole list: each counter valid, ids unique, names unique (case ignored). */
export function parseCounterList(value: unknown): Counter[] {
  if (!Array.isArray(value)) bad("The counters must be a list.");
  const items = value as unknown[];
  if (items.length > MAX_COUNTERS) bad(`ShowSteward keeps at most ${MAX_COUNTERS} counters.`);
  const counters = items.map((c, i) => {
    const name = typeof c === "object" && c !== null ? (c as Obj).name : undefined;
    const prefix = typeof name === "string" && oneLine(name).trim() ? `Counter "${oneLine(name).trim().slice(0, COUNTER_LIMITS.name)}"` : `Counter ${i + 1}`;
    return within(prefix, () => parseCounter(c));
  });
  const ids = new Set<string>();
  const names = new Set<string>();
  const commands = new Set<string>();
  for (const counter of counters) {
    if (ids.has(counter.id)) bad(`Counter "${counter.name}": its id is used by another counter.`);
    ids.add(counter.id);
    const key = counter.name.toLowerCase();
    if (names.has(key)) bad(`There are two counters called "${counter.name}". Each counter needs its own name.`);
    names.add(key);
    if (counter.chat.enabled) {
      if (commands.has(counter.chat.command))
        bad(`Counter "${counter.name}": another counter already uses !${counter.chat.command}. Each counter needs its own command.`);
      commands.add(counter.chat.command);
    }
  }
  return counters;
}

export function parseCountersSettings(data: unknown): CountersSettings {
  const d = obj(data, "The counters settings");
  return { counters: parseCounterList(d.counters ?? []) };
}

/** "Boss attempts!" -> "boss_attempts"; a name with no letters gets a "counter" start. */
export function idFromName(name: string, taken: ReadonlySet<string>): string {
  let base = name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "");
  if (!/^[a-z]/.test(base)) base = `counter${base ? `_${base}` : ""}`;
  base = base.slice(0, 24).replace(/_+$/, "");
  if (!taken.has(base)) return base;
  for (let n = 2; ; n++) {
    const suffix = `_${n}`;
    const id = `${base.slice(0, 24 - suffix.length)}${suffix}`;
    if (!taken.has(id)) return id;
  }
}

/**
 * The `counters` settings area. The integrator registers it with the Core's other areas
 * (packages/core/src/app/areas.ts, `coreAreas`). A count is saved here, so it survives a restart.
 */
export const countersArea = defineArea<CountersSettings>({
  name: "counters",
  version: COUNTERS_SCHEMA_VERSION,
  defaults: { counters: [] },
  parse: parseCountersSettings,
  forExport: ({ counters }) => ({ counters: counters.map((c) => ({ ...c, last: c.last && { ...c.last, by: null } })) }),
});
