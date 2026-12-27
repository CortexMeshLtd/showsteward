/**
 * Chat commands and timed messages in the simple form of the Commands and Automation screens
 * (S-12, S-13, S-16; roadmap tasks 6.1 and 6.4). They are stored as rules in the rule store, of
 * kind "command" and "timer" (decision record 4); compile.ts turns this form into a rule and reads
 * it back. The `commands` settings area keeps only what every command shares (V1's cooldowns
 * between any two commands) and which built-in commands were offered.
 *
 * The parsers fill in defaults and drop unknown keys. Every error message is a sentence a
 * streamer can read, e.g. `Command !discord: the reply cannot be empty.`
 */
import {
  builtInAnimation,
  builtInSound,
  commandPriceSchema,
  readAloudStepSchema,
  type AlertSound,
  type CommandPrice,
  type ReadAloudStep,
} from "@showsteward/protocol";
import { looksLikeChatCommand } from "../chat/index.js";
import { parseActionNode, parseCondition, parseTrigger, type ActionNode, type Condition, type Trigger, type WhileRunning } from "../engine/index.js";
import { defineArea } from "../settings/index.js";

export const COMMANDS_SCHEMA_VERSION = 3;
export const MAX_COMMANDS = 200;
export const MAX_ALIASES = 10;
export const MAX_TIMED_MESSAGES = 50;
/** Most messages one timed message rotates through. */
export const MAX_ROTATION = 20;
/** One chat message. A reply that grows past it with placeholders is split by the chat module. */
export const MAX_REPLY_LENGTH = 500;
export const MAX_COOLDOWN_SECONDS = 24 * 60 * 60;
export const MAX_INTERVAL_MINUTES = 24 * 60;
export const MAX_MIN_CHAT_LINES = 1000;

/** Defaults for a new command: a short wait between any two uses, a longer one per viewer. */
export const DEFAULT_COOLDOWN_SECONDS = 10;
export const DEFAULT_USER_COOLDOWN_SECONDS = 30;
export const DEFAULT_INTERVAL_MINUTES = 15;
export const DEFAULT_MIN_CHAT_LINES = 5;
/** Command groups (S-12 "Commands in groups"): how many, and a group's name. */
export const MAX_COMMAND_GROUPS = 20;
export const MAX_GROUP_NAME_LENGTH = 40;

/**
 * Who may use a command (S-13). Each level includes the ones after it; the broadcaster and
 * moderators can always use every command. "followers" asks Twitch whether the viewer follows.
 */
export const COMMAND_PERMISSIONS = ["everyone", "followers", "subscribers", "vips", "moderators", "broadcaster"] as const;
export type CommandPermission = (typeof COMMAND_PERMISSIONS)[number];

export interface ChatCommand {
  /** The rule's id: 1 to 64 letters, digits, - or _. */
  id: string;
  /** Lower case, without the "!": "discord". */
  name: string;
  /** Other names that run it, lower case, without "!" (S-13 "Also works as"). */
  aliases: string[];
  /** What ShowSteward says; "" for none, allowed when the command plays an animation or a sound. */
  reply: string;
  permission: CommandPermission;
  /**
   * S-13 "Or anyone with" (decision record 63): the streamer's own roles, by id, that may also use it. They widen
   * `permission`, never narrow it, and are kept while it is "everyone", where they add nothing. Missing for none.
   */
  roles?: string[];
  /** Seconds between any two uses. 0 for none. */
  cooldownSeconds: number;
  /** Seconds before the same viewer can use it again. 0 for none. */
  userCooldownSeconds: number;
  enabled: boolean;
  /** S-13 "Play an animation": a library animation, in the Full-screen effects lane; null for none. */
  animation: string | null;
  /**
   * S-13 "Sound", with "Play an animation": the sound that comes with the animation (the default),
   * one of ShowSteward's own, one of the streamer's sound files, or none. Shaped as an alert's (S-10).
   */
  sound: CommandSound;
  /** The sound's volume, 0 to 1 (S-13 as S-10). */
  soundVolume: number;
  /** S-13 "Mods skip the cooldown" (V1's modsSkip): moderators and the broadcaster skip it, but still start it. */
  modsSkipCooldown: boolean;
  /** S-13 "Only while I'm live". */
  liveOnly: boolean;
  /** S-13 "Read aloud" (decision record 40): read after the animation; null for none. */
  readAloud: ReadAloudStep | null;
  /**
   * S-13 "Costs points" (decision record 60): taken from whoever typed it, once everything else has let it run.
   * Off but kept, so switching it on again brings it back. Null for none.
   */
  price: CommandPrice | null;
  /**
   * The command's own steps, in order, its price taken away (UX-001): what it does. Missing: made from
   * the form's animation, reply and Read aloud (compile.ts formSteps). Given, those three are read from it.
   */
  steps?: ActionNode[];
  /** What else starts it besides its chat command (a hotkey, a deck button, another event). */
  extraTriggers?: Trigger[];
  /** Checks of its own beyond what its settings make, kept as they are, before the price's. */
  extraChecks?: Condition[];
  /** Kept from its rule as the rule editor left them; never sent by a window. */
  kept?: CommandKept;
  /**
   * S-13 "Group": the id of the group it is in (S-12 "Commands in groups"), or null for none. Missing (a
   * command read from elsewhere, such as an import) leaves the group its rule has.
   */
  group?: string | null;
  /** In a group: who can use it is the group's ("Use the group's"). Default on. */
  groupWho?: boolean;
  /** In a group: its two cooldowns are the group's. Default on. */
  groupWait?: boolean;
}

/**
 * A group of commands (S-12 "Commands in groups"): a name, a switch, and what its commands use unless they
 * set their own: who can use them and the two cooldowns. Kept in the `commands` settings area; which group a
 * command is in is kept on its rule (compile.ts commandTags).
 */
export interface CommandGroup {
  /** "g-" and up to 22 letters, digits, - or _. */
  id: string;
  /** "Raid tools": 1 to 40 characters, different from the other groups' (ignoring case). */
  name: string;
  /** Off: none of its commands run, whatever their own switches say. */
  enabled: boolean;
  permission: CommandPermission;
  /** "Or anyone with": the streamer's own roles. Missing for none. */
  roles?: string[];
  cooldownSeconds: number;
  userCooldownSeconds: number;
}

/** What a command's rule keeps that its editor does not show: Running, and a name given in the rule editor. */
export interface CommandKept {
  whileRunning: WhileRunning;
  alsoPlayAlert: boolean;
  /** The rule's own name when it is not "!name"; null for "!name". */
  ruleName: string | null;
  /** Its steps' "if a step fails, stop" (Running in the rule editor). */
  stopOnError: boolean;
}

/** S-13 "Sound": the same choices as an alert's (S-10). */
export type CommandSound = AlertSound;

export interface TimedMessage {
  id: string;
  /** A label for the screen: "Socials reminder". */
  name: string;
  enabled: boolean;
  /** Posted in turn, one each time the interval comes round. */
  messages: string[];
  intervalMinutes: number;
  /** Chat lines from viewers needed since the last post, so it never talks to an empty room. 0 posts regardless. */
  minChatLines: number;
  /** Post only while the stream is live (S-16 "Timers only run while you are live"; V1's default). */
  onlyWhenLive: boolean;
  /** Also post when the stream starts, whatever the chat lines (V1). */
  atStreamStart: boolean;
}

/** The `commands` settings area (version 3). */
export interface CommandsSettings {
  /** Command groups (version 3), in the order they were made. */
  groups: CommandGroup[];
  /** Seconds between any two commands (V1's "cooldown"). 0 is off. */
  sharedCooldownSeconds: number;
  /** Seconds before the same viewer can use any command again (V1's "userCooldown"). 0 is off. */
  sharedUserCooldownSeconds: number;
  /** Built-in commands already offered (the `!commands` list), so a deleted one is not put back. */
  builtInsOffered: string[];
  /**
   * Version 1 kept every command and timed message here. Moved into the rule store the first time
   * the module starts after the update, then emptied.
   */
  legacy: { commands: unknown[]; timedMessages: unknown[] } | null;
  /**
   * There only while the shared cooldowns are being changed. The commands' rules are another file, so
   * a stop between the two saves is finished the next time ShowSteward starts.
   */
  changing?: true;
}

/** What callers give to save a command: the name, plus anything else to change. No id adds a new one. */
export type ChatCommandInput = Partial<Omit<ChatCommand, "sound">> &
  Pick<ChatCommand, "name"> & {
    /** A plain id is one of ShowSteward's own sounds; null is the animation's own (version 1 of the form). */
    sound?: CommandSound | string | null;
  };
export type TimedMessageInput = Partial<TimedMessage> & Pick<TimedMessage, "name" | "messages">;

/**
 * Placeholders a command reply may use (S-13 "Variables you can use"). {game} is the stream's
 * category as Twitch last said, {uptime} how long the stream has been live, {count} how many times
 * the command has been used, {input} the words after the command. {song} and {song_artist} are the
 * music viewers can hear, or nothing. {top_cheerer}, {top_gifter} and
 * {top_donation} are this stream's tops (O-13), "name (amount)", or nothing before anyone. {next_stream}
 * is when the next stream on the Twitch schedule is, or nothing.
 */
export const COMMAND_PLACEHOLDERS: readonly string[] = [
  "user",
  "login",
  "input",
  "count",
  "game",
  "uptime",
  "args",
  "command",
  "commands",
  "song",
  "song_artist",
  "top_cheerer",
  "top_gifter",
  "top_donation",
  "next_stream",
  "1",
  "2",
  "3",
  "4",
  "5",
  "6",
  "7",
  "8",
  "9",
];
/** A timed message has no viewer, so only what is known about the stream can be filled in. */
export const TIMED_MESSAGE_PLACEHOLDERS: readonly string[] = [
  "commands",
  "game",
  "uptime",
  "song",
  "song_artist",
  "top_cheerer",
  "top_gifter",
  "top_donation",
  "next_stream",
];

export class CommandsValidationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "CommandsValidationError";
  }
}

type Obj = Record<string, unknown>;

const bad = (message: string): never => {
  throw new CommandsValidationError(message);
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

function flag(value: unknown, fallback: boolean, what: string): boolean {
  if (value === undefined) return fallback;
  if (typeof value !== "boolean") bad(`${what} must be on or off (true or false).`);
  return value as boolean;
}

const ID = /^[A-Za-z0-9_-]{1,64}$/;
const COMMAND_NAME = /^[a-z0-9_]{1,50}$/;
const TOKEN = /\{\{|\}\}|\{([A-Za-z0-9_]{1,32})\}/g;

export function isDefinitionId(value: unknown): value is string {
  return typeof value === "string" && ID.test(value);
}

/** "!Discord" -> "discord". */
function commandName(value: unknown, what: string): string {
  if (typeof value !== "string") return bad(`${what} must be text.`);
  const name = value.trim().replace(/^!/, "").toLowerCase();
  if (!COMMAND_NAME.test(name)) bad(`${what} must be 1 to 50 letters, digits or _ with no spaces, such as discord.`);
  return name;
}

/** The chat module refuses to send these by itself; kept here for the commands module's callers. */
export { CHAT_COMMAND_REFUSAL, looksLikeChatCommand } from "../chat/index.js";

/** A counter's value (decision 36): {counter_deaths}. The engine fills it in for every rule. */
const COUNTER_PLACEHOLDER = /^counter_[a-z][a-z0-9_]{0,23}$/;

/** Placeholders in a template that are not in `allowed` (nor a counter's), in order, without repeats. */
export function unknownPlaceholders(template: string, allowed: readonly string[]): string[] {
  const unknown = new Set<string>();
  for (const match of template.matchAll(TOKEN)) {
    const name = match[1];
    if (name !== undefined && !allowed.includes(name) && !COUNTER_PLACEHOLDER.test(name)) unknown.add(name);
  }
  return [...unknown];
}

function placeholderList(allowed: readonly string[]): string {
  const named = allowed.filter((p) => !/^\d$/.test(p)).map((p) => `{${p}}`);
  const numbered = allowed.some((p) => /^\d$/.test(p)) ? ["{1} to {9} (single words after the command)"] : [];
  const all = [...named, ...numbered];
  return all.length <= 1 ? (all[0] ?? "") : `${all.slice(0, -1).join(", ")} and ${all[all.length - 1]}`;
}

/** A chat message template: not too long, no chat commands, only known placeholders. Empty only when `optional`. */
function messageText(value: unknown, allowed: readonly string[], what: string, optional = false): string {
  if (value === undefined && optional) return "";
  if (typeof value !== "string") return bad(`${what} must be text.`);
  const text = value.trim();
  if (!text) return optional ? "" : bad(`${what} cannot be empty.`);
  if (text.length > MAX_REPLY_LENGTH) bad(`${what} must be at most ${MAX_REPLY_LENGTH} characters.`);
  if (looksLikeChatCommand(text)) bad(`${what} cannot start with / or . because Twitch would treat it as a chat command.`);
  const unknown = unknownPlaceholders(text, allowed);
  if (unknown.length > 0) {
    const first = `{${unknown[0] ?? ""}}`;
    bad(`${what} uses ${first}, which ShowSteward cannot fill in here. You can use ${placeholderList(allowed)}. Write {{ or }} for a brace.`);
  }
  return text;
}

function label(value: unknown, what: string): string {
  if (typeof value !== "string" || !value.trim()) return bad(`${what} cannot be empty.`);
  const text = value.trim();
  if (text.length > 100) bad(`${what} must be at most 100 characters.`);
  return text;
}

function id(value: unknown, what: string): string {
  if (!isDefinitionId(value)) bad(`${what} has no valid id.`);
  return value as string;
}

function libraryId(value: unknown, exists: (id: string) => unknown, what: string): string | null {
  if (value === undefined || value === null || value === "") return null;
  if (typeof value !== "string" || value.length > 64) return bad(`${what} must name one of ShowSteward's own.`);
  if (!exists(value)) bad(`There is no ${what.toLowerCase()} called "${value}" in this copy of ShowSteward.`);
  return value;
}

/** Same as the protocol's asset ids. */
const ASSET_ID = /^(?!.*\.\.)[a-z0-9][a-z0-9._-]{0,127}$/;

/**
 * S-13 "Sound". A plain id is one of ShowSteward's own sounds (how version 1 of the form kept it);
 * nothing is the animation's own. A sound file must still be in the media library (`soundFiles`).
 */
/** S-13 "Sound" in normal form: a plain id is one of ShowSteward's own, null or "" the animation's own. */
export function commandSound(value: unknown, soundFiles: ((asset: string) => unknown) | undefined): CommandSound {
  if (value === undefined || value === null || value === "") return { source: "animation" };
  if (typeof value === "string") return { source: "library", id: libraryId(value, builtInSound, "Sound") ?? "" };
  const s = obj(value, "The sound");
  if (s.source === "animation" || s.source === "none") return { source: s.source };
  if (s.source === "library") {
    const found = libraryId(s.id, builtInSound, "Sound");
    return found ? { source: "library", id: found } : bad("The sound must name one of ShowSteward's own.");
  }
  if (s.source === "file") {
    if (typeof s.asset !== "string" || !ASSET_ID.test(s.asset)) bad("The sound must name a sound file in your media library.");
    if (!soundFiles) bad("Sound files cannot be used yet: ShowSteward has no media library to keep them in. Choose another sound or No sound.");
    if (!soundFiles?.(s.asset as string)) bad("That sound file is no longer in your media library. Choose another sound, or No sound.");
    return { source: "file", asset: s.asset as string };
  }
  return bad("The sound must be the animation's own, one of ShowSteward's, one of your sound files, or No sound.");
}

function volume(value: unknown): number {
  if (value === undefined) return 1;
  if (typeof value !== "number" || !Number.isFinite(value) || value < 0 || value > 1) bad("The volume must be from 0% to 100%.");
  return value as number;
}

/**
 * Checks one command and returns it in normal form. Throws CommandsValidationError. `animations`
 * says whether an animation id exists (default: the built-ins only; the Core adds the streamer's own);
 * `soundFiles` whether one of the streamer's sound files is in the media library (default: none can be used).
 */
export function parseCommand(value: unknown, animations: (id: string) => unknown = builtInAnimation, soundFiles?: (asset: string) => unknown): ChatCommand {
  const c = obj(value, "A command");
  const name = commandName(c.name, "The command name");
  if (c.aliases !== undefined && !Array.isArray(c.aliases)) bad("The other names must be a list.");
  const rawAliases = (c.aliases ?? []) as unknown[];
  if (rawAliases.length > MAX_ALIASES) bad(`A command can have at most ${MAX_ALIASES} other names.`);
  const aliases = [...new Set(rawAliases.map((a) => commandName(a, "Each other name")))].filter((a) => a !== name);
  const permission = c.permission === undefined ? "everyone" : c.permission;
  if (!COMMAND_PERMISSIONS.includes(permission as CommandPermission)) bad(`Who can use it must be one of ${COMMAND_PERMISSIONS.join(", ")}.`);
  const roles = ownRoles(c.roles);
  const steps = c.steps === undefined ? undefined : commandSteps(c.steps);
  const animation = steps ? (typeof c.animation === "string" ? c.animation : null) : libraryId(c.animation, animations, "Animation");
  const sound = commandSound(c.sound, soundFiles);
  const readAloud = steps ? ((c.readAloud as ReadAloudStep | null | undefined) ?? null) : readAloudStep(c.readAloud, COMMAND_PLACEHOLDERS);
  // With its own steps a command needs no reply: each step was checked as it was made.
  const reply = steps
    ? typeof c.reply === "string"
      ? c.reply.slice(0, MAX_REPLY_LENGTH)
      : ""
    : messageText(c.reply, COMMAND_PLACEHOLDERS, "The reply", animation !== null || readAloud !== null);
  const extras = {
    ...(steps ? { steps } : {}),
    ...(c.extraTriggers !== undefined ? { extraTriggers: listOf(c.extraTriggers, 8, "The other triggers", parseTrigger) } : {}),
    ...(c.extraChecks !== undefined ? { extraChecks: listOf(c.extraChecks, 20, "The checks", parseCondition) } : {}),
    ...(isKept(c.kept) ? { kept: c.kept } : {}),
  };
  return {
    ...extras,
    id: id(c.id, "The command"),
    name,
    aliases,
    reply,
    permission: permission as CommandPermission,
    ...(roles.length > 0 ? { roles } : {}),
    cooldownSeconds: wholeNumber(c.cooldownSeconds, DEFAULT_COOLDOWN_SECONDS, 0, MAX_COOLDOWN_SECONDS, "The cooldown"),
    userCooldownSeconds: wholeNumber(c.userCooldownSeconds, DEFAULT_USER_COOLDOWN_SECONDS, 0, MAX_COOLDOWN_SECONDS, "The cooldown for each viewer"),
    enabled: flag(c.enabled, true, "On or off"),
    animation,
    sound,
    soundVolume: volume(c.soundVolume),
    modsSkipCooldown: flag(c.modsSkipCooldown, true, "Mods skip the cooldown"),
    liveOnly: flag(c.liveOnly, false, "Only while I'm live"),
    readAloud,
    price: commandPrice(c.price),
    ...commandGroupFields(c),
  };
}

/** A command's group, and whether it uses the group's who and cooldowns (both, unless it says not). */
function commandGroupFields(c: Obj): Pick<ChatCommand, "group" | "groupWho" | "groupWait"> {
  if (c.group === undefined) return {};
  if (c.group === null) return { group: null };
  if (!isGroupId(c.group)) return bad("That group no longer exists. Choose another.");
  return { group: c.group, groupWho: flag(c.groupWho, true, "Use the group's"), groupWait: flag(c.groupWait, true, "Use the group's") };
}

/** The streamer's own roles a command can pick (protocol REGULARS_LIMITS.roles), and a role id's shape. */
const MAX_OWN_ROLES = 50;
const OWN_ROLE_ID = /^[a-z0-9-]{1,40}$/;

/** S-13 "Or anyone with": role ids, each once. */
function ownRoles(value: unknown): string[] {
  if (value === undefined || value === null) return [];
  if (!Array.isArray(value)) return bad("The roles must be a list.");
  if (value.length > MAX_OWN_ROLES) bad(`A command can pick at most ${MAX_OWN_ROLES} roles.`);
  for (const r of value) if (typeof r !== "string" || !OWN_ROLE_ID.test(r)) bad("One of the roles isn't one of yours. Choose it again from the list.");
  return [...new Set(value as string[])];
}

/** Most steps at the top of a command's list (protocol COMMAND_STEPS_MAX). */
export const MAX_COMMAND_STEPS = 100;

/** A command's own steps (UX-001): one at least, each one a step the engine can read. */
function commandSteps(value: unknown): ActionNode[] {
  if (!Array.isArray(value)) return bad("The steps must be a list.");
  if (value.length === 0) bad("A command needs at least one step: add what it should do.");
  if (value.length > MAX_COMMAND_STEPS) bad(`A command can have at most ${MAX_COMMAND_STEPS} steps.`);
  const steps = value.map((step, i) => {
    try {
      return parseActionNode(step);
    } catch (err) {
      return bad(`Step ${i + 1} can't be used: ${err instanceof Error ? err.message : "it is not valid"}`);
    }
  });
  steps.forEach((step, i) => chatTexts(step, i + 1));
  return steps;
}

/**
 * The words of each chat step, checked as the old form checked its reply: Twitch would run one that starts with / or .
 * as a chat command, and one too long is cut. Placeholders are not checked: a step added in the rule editor may use
 * its other triggers' words.
 */
function chatTexts(node: ActionNode, n: number): void {
  if (node.type === "sequence") return node.steps.forEach((s) => chatTexts(s, n));
  if (node.type === "parallel") return node.branches.forEach((s) => chatTexts(s, n));
  if (node.type !== "action" || (node.action !== "chat.command-reply" && node.action !== "chat.send")) return;
  const what = node.action === "chat.command-reply" ? `Step ${n}, Reply in chat` : `Step ${n}, the chat message`;
  const text = typeof node.params.text === "string" ? node.params.text.trim() : "";
  if (!text) bad(`${what}: write what it says, or remove the step.`);
  if (text.length > MAX_REPLY_LENGTH) bad(`${what} must be at most ${MAX_REPLY_LENGTH} characters.`);
  if (looksLikeChatCommand(text)) bad(`${what} cannot start with / or . because Twitch would treat it as a chat command.`);
}

function listOf<T>(value: unknown, max: number, what: string, parse: (v: unknown) => T): T[] {
  if (!Array.isArray(value) || value.length > max) return bad(`${what} must be a list of at most ${max}.`);
  return value.map((v) => {
    try {
      return parse(v);
    } catch (err) {
      return bad(`${what}: ${err instanceof Error ? err.message : "one can't be read"}`);
    }
  });
}

const isKept = (v: unknown): v is CommandKept =>
  typeof v === "object" &&
  v !== null &&
  typeof (v as CommandKept).whileRunning === "string" &&
  typeof (v as CommandKept).alsoPlayAlert === "boolean" &&
  ((v as CommandKept).ruleName === null || typeof (v as CommandKept).ruleName === "string") &&
  typeof (v as CommandKept).stopOnError === "boolean";

/** S-13 "Costs points": null or missing for none. */
export function commandPrice(value: unknown): CommandPrice | null {
  if (value === undefined || value === null) return null;
  const parsed = commandPriceSchema.safeParse(value);
  if (!parsed.success) bad(`Costs points: ${parsed.error.issues[0]?.message ?? "it can't be read."}`);
  return parsed.data!;
}

/** S-13 "Read aloud": null or missing for none. "Words of my own" may use the command's placeholders and can't be empty. */
export function readAloudStep(value: unknown, allowed: readonly string[]): ReadAloudStep | null {
  if (value === undefined || value === null) return null;
  const parsed = readAloudStepSchema.safeParse(value);
  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    return bad(`Read aloud: ${issue?.path.join(".") || "the step"} ${issue?.message ?? "is not valid"}.`);
  }
  const step = parsed.data;
  const text = step.text.trim();
  if (step.read === "words") {
    if (!text) bad("Read aloud: the words to read cannot be empty.");
    const unknown = unknownPlaceholders(text, allowed);
    if (unknown.length > 0) bad(`Read aloud uses {${unknown[0] ?? ""}}, which ShowSteward cannot fill in here. You can use ${placeholderList(allowed)}.`);
  }
  return { ...step, text };
}

/** Checks one timed message and returns it in normal form. Throws CommandsValidationError. */
export function parseTimedMessage(value: unknown): TimedMessage {
  const t = obj(value, "A timed message");
  if (!Array.isArray(t.messages)) bad("The messages must be a list.");
  const raw = t.messages as unknown[];
  if (raw.length === 0) bad("A timed message needs at least one message.");
  if (raw.length > MAX_ROTATION) bad(`A timed message can rotate through at most ${MAX_ROTATION} messages.`);
  return {
    id: id(t.id, "The timed message"),
    name: label(t.name, "The name"),
    enabled: flag(t.enabled, true, "On or off"),
    messages: raw.map((m, i) => messageText(m, TIMED_MESSAGE_PLACEHOLDERS, raw.length === 1 ? "The message" : `Message ${i + 1}`)),
    intervalMinutes: wholeNumber(t.intervalMinutes, DEFAULT_INTERVAL_MINUTES, 1, MAX_INTERVAL_MINUTES, "How often it posts (in minutes)"),
    minChatLines: wholeNumber(t.minChatLines, DEFAULT_MIN_CHAT_LINES, 0, MAX_MIN_CHAT_LINES, "The chat lines needed between posts"),
    onlyWhenLive: flag(t.onlyWhenLive, true, "Only while live"),
    atStreamStart: flag(t.atStreamStart, true, "Post when the stream starts"),
  };
}

/** Prefixes an item's error with which item it is: "Command !discord: the reply cannot be empty." */
export function within<T>(prefix: string, parse: () => T): T {
  try {
    return parse();
  } catch (err) {
    if (err instanceof CommandsValidationError) {
      const message = err.message;
      throw new CommandsValidationError(`${prefix}: ${message.charAt(0).toLowerCase()}${message.slice(1)}`);
    }
    throw err;
  }
}

/** "Command !discord" for messages, from whatever name the value has. */
export function commandLabel(value: unknown): string {
  const name = typeof value === "object" && value !== null ? (value as Obj).name : undefined;
  const clean = typeof name === "string" ? name.trim().replace(/^!/, "").toLowerCase() : "";
  return COMMAND_NAME.test(clean) ? `Command !${clean}` : "This command";
}

function cooldown(value: unknown, what: string): number {
  return wholeNumber(value, 0, 0, MAX_COOLDOWN_SECONDS, what);
}

/** The shared command settings, from a window or the settings file. */
export function parseSharedSettings(
  value: unknown,
  base?: Pick<CommandsSettings, "sharedCooldownSeconds" | "sharedUserCooldownSeconds">,
): Pick<CommandsSettings, "sharedCooldownSeconds" | "sharedUserCooldownSeconds"> {
  const s = obj(value, "The command settings");
  return {
    sharedCooldownSeconds:
      s.sharedCooldownSeconds === undefined && base ? base.sharedCooldownSeconds : cooldown(s.sharedCooldownSeconds, "The wait between any two commands"),
    sharedUserCooldownSeconds:
      s.sharedUserCooldownSeconds === undefined && base
        ? base.sharedUserCooldownSeconds
        : cooldown(s.sharedUserCooldownSeconds, "The wait before a viewer can use any command again"),
  };
}

export function parseCommandsSettings(data: unknown): CommandsSettings {
  const d = obj(data, "The commands settings");
  const shared = parseSharedSettings(d);
  const offered = d.builtInsOffered ?? [];
  if (!Array.isArray(offered) || offered.length > 50 || !offered.every(isDefinitionId)) bad("builtInsOffered must be a list of ids.");
  let legacy: CommandsSettings["legacy"] = null;
  if (d.legacy !== undefined && d.legacy !== null) {
    const l = obj(d.legacy, "The commands kept from an earlier version");
    const list = (v: unknown, max: number, what: string): unknown[] => {
      if (v === undefined) return [];
      if (!Array.isArray(v) || v.length > max) return bad(`${what} must be a list of at most ${max}.`);
      return v;
    };
    legacy = {
      commands: list(l.commands, MAX_COMMANDS, "The earlier commands"),
      timedMessages: list(l.timedMessages, MAX_TIMED_MESSAGES, "The earlier timed messages"),
    };
  }
  return {
    ...shared,
    groups: commandGroups(d.groups),
    builtInsOffered: [...new Set(offered as string[])],
    legacy,
    ...(d.changing === true ? { changing: true } : {}),
  };
}

const GROUP_ID = /^g-[A-Za-z0-9_-]{1,22}$/;

export function isGroupId(value: unknown): value is string {
  return typeof value === "string" && GROUP_ID.test(value);
}

/** One group, from a window or the settings file. Throws CommandsValidationError. */
export function parseCommandGroup(value: unknown): CommandGroup {
  const g = obj(value, "A group");
  if (!isGroupId(g.id)) bad("That group's id is not valid.");
  if (typeof g.name !== "string") bad("The group's name must be text.");
  const name = (g.name as string).trim().replace(/\s+/g, " ");
  if (name.length === 0) bad("Give the group a name.");
  if (name.length > MAX_GROUP_NAME_LENGTH) bad(`A group's name can be at most ${MAX_GROUP_NAME_LENGTH} characters.`);
  const permission = g.permission === undefined ? "everyone" : g.permission;
  if (!COMMAND_PERMISSIONS.includes(permission as CommandPermission)) bad(`Who can use them must be one of ${COMMAND_PERMISSIONS.join(", ")}.`);
  const roles = ownRoles(g.roles);
  return {
    id: g.id as string,
    name,
    enabled: flag(g.enabled, true, "On or off"),
    permission: permission as CommandPermission,
    ...(roles.length > 0 ? { roles } : {}),
    cooldownSeconds: wholeNumber(g.cooldownSeconds, 0, 0, MAX_COOLDOWN_SECONDS, "The cooldown"),
    userCooldownSeconds: wholeNumber(g.userCooldownSeconds, 0, 0, MAX_COOLDOWN_SECONDS, "The cooldown for each viewer"),
  };
}

/** The groups: at most 20, no two with the same id or name. */
export function commandGroups(value: unknown): CommandGroup[] {
  if (value === undefined) return [];
  if (!Array.isArray(value) || value.length > MAX_COMMAND_GROUPS) return bad(`The groups must be a list of at most ${MAX_COMMAND_GROUPS}.`);
  const groups = value.map((g) => parseCommandGroup(g));
  const ids = new Set<string>();
  const names = new Set<string>();
  for (const g of groups) {
    if (ids.has(g.id)) bad("Two groups have the same id.");
    if (names.has(g.name.toLowerCase())) bad(`There is already a group called ${g.name}.`);
    ids.add(g.id);
    names.add(g.name.toLowerCase());
  }
  return groups;
}

/** Version 2 to 3: command groups, none yet. An older ShowSteward then can't drop them by saving over them. */
export function addCommandGroups(data: unknown): unknown {
  const d = typeof data === "object" && data !== null && !Array.isArray(data) ? (data as Obj) : {};
  return { ...d, groups: [] };
}

/**
 * Version 1 to 2: the commands and timed messages move to the rule store as rules. A settings
 * migration can change only its own area, so they are kept here under `legacy` and moved by the
 * commands module when it starts. The shared cooldowns are new and start off.
 */
export function keepLegacyDefinitions(data: unknown): unknown {
  const d = typeof data === "object" && data !== null && !Array.isArray(data) ? (data as Obj) : {};
  const commands = Array.isArray(d.commands) ? d.commands : [];
  const timedMessages = Array.isArray(d.timedMessages) ? d.timedMessages : [];
  return {
    sharedCooldownSeconds: 0,
    sharedUserCooldownSeconds: 0,
    groups: [],
    builtInsOffered: [],
    legacy: commands.length > 0 || timedMessages.length > 0 ? { commands, timedMessages } : null,
  };
}

/** The `commands` settings area. Registered with the Core's other areas in app/areas.ts. */
export const commandsArea = defineArea<CommandsSettings>({
  name: "commands",
  version: COMMANDS_SCHEMA_VERSION,
  defaults: { sharedCooldownSeconds: 0, sharedUserCooldownSeconds: 0, groups: [], builtInsOffered: [], legacy: null },
  parse: parseCommandsSettings,
  migrations: [
    { from: 1, migrate: keepLegacyDefinitions },
    { from: 2, migrate: addCommandGroups },
  ],
});
