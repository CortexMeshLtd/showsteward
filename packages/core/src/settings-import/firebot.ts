/**
 * Reading Firebot's settings (decision record 39, W-20, X-17), only from what Firebot itself shares:
 *
 * - a Firebot Setup file (.firebotsetup), made in Firebot from File › Firebot Setups › Create
 *   Firebot Setup: JSON with `components` holding `commands`, `timers`, `counters`, `currencies`
 *   and `events` (lists). Older or hand-made files may have the lists at the top level; both are read.
 * - quotes from Firebot's local API (GET /quotes) or the CSV file its Quotes page saves
 *   (ID, Text, Originator, Creator, Category, Created);
 * - viewer points from its local API (GET /currency, GET /viewers/export) while Firebot is open;
 * - who is in each of the streamer's own viewer roles, from its local API (GET /customRoles) while Firebot is open.
 *
 * Firebot's profile folder is never read. Variables are translated to ShowSteward's ($user becomes
 * {user}, $arg[1] becomes {1}, $arg[all] becomes {input}); anything ShowSteward can't fill in is
 * named with the plain reason. Nothing here becomes more open than it was in Firebot: a command
 * limited to one of the streamer's own viewer roles becomes Mods, or anyone with that role once it
 * comes across as one of theirs (decision record 63), Mods only when it doesn't, and a limit
 * ShowSteward doesn't have keeps the command out.
 *
 * The streamer's own viewer roles come from the Setup file's `viewerRoles` (each with an id and a
 * name). Who is in each comes from Firebot's GET /customRoles (VIEW5-1), which lists each role's id and its viewers
 * with their Twitch ids. With Firebot closed they come with nobody in them, and the preview says so.
 *
 * Pure: no files and no network (importer.ts reads them and passes the contents in).
 */
import { ALERTS_LIMITS, onlyFromWords, REGULARS_LIMITS, type AlertTypeKey, type ImportProblem } from "@showsteward/protocol";
import type { CommandPermission } from "../commands/index.js";
import { firebotTtsToReadAloud } from "../read-aloud/index.js";
import { sameRoleName } from "../regulars/index.js";
import { MAX_QUOTE_LENGTH, MAX_QUOTES, type Quote } from "./stores.js";
import {
  andList,
  clip,
  emptyIncoming,
  plural,
  type Incoming,
  type IncomingAlert,
  type IncomingCommand,
  type IncomingCounter,
  type IncomingCurrency,
  type IncomingQuotes,
  type IncomingRole,
  type RoleMember,
  type IncomingTimed,
  type Outcome,
} from "./model.js";

type Obj = Record<string, unknown>;

const isObj = (v: unknown): v is Obj => typeof v === "object" && v !== null && !Array.isArray(v);
const s = (v: unknown): string => (typeof v === "string" ? v : "");
const num = (v: unknown): number | null =>
  typeof v === "number" && Number.isFinite(v) ? v : typeof v === "string" && v.trim() !== "" && Number.isFinite(Number(v)) ? Number(v) : null;

/**
 * Twitch allows 500 characters in one chat message; ShowSteward sends a longer reply as up to three
 * (chat/text.ts splitChatText, cut at spaces), so a reply is kept well under 1,500 characters.
 */
export const CHAT_LIMIT = 500;
export const MAX_REPLY_TEMPLATE = 1400;

// ---- Variables ----

export type VariableUse = "command" | "timed" | "alert";

/** What a Firebot variable becomes, by use. A function gets the variable's [argument]. */
type Translation = string | ((arg: string | null) => string | null);

const ARG = (arg: string | null): string | null => {
  if (arg === null) return null;
  const a = arg.trim().toLowerCase();
  if (a === "all") return "{input}";
  return /^[1-9]$/.test(a) ? `{${a}}` : null;
};

const COMMAND_VARS: Readonly<Record<string, Translation>> = {
  user: "{user}",
  username: "{user}",
  userdisplayname: "{user}",
  arg: ARG,
  target: "{1}",
  game: "{game}",
  uptime: "{uptime}",
};
const TIMED_VARS: Readonly<Record<string, Translation>> = { game: "{game}", uptime: "{uptime}" };
const ALERT_VARS: Readonly<Record<string, Translation>> = {
  user: "{user}",
  username: "{user}",
  userdisplayname: "{user}",
  cheerbitsamount: "{amount}",
  submonths: "{months}",
  subtype: "{tier}",
  giftcount: "{amount}",
  giftsubcount: "{amount}",
  raidviewercount: "{viewers}",
  cheermessage: "{message}",
  submessage: "{message}",
  giftreceiveruser: "{recipient}",
  hypetrainlevel: "{level}",
};

/** Why a variable can't come across, for the ones streamers use most. */
const KNOWN_GAPS: Readonly<Record<string, string>> = {
  quote: "ShowSteward's quote book answers !quote itself, so a reply can't pick a quote",
  currency: "ShowSteward can't show viewer points in a reply yet",
  randomnumber: "ShowSteward has no random number in replies",
  randomviewer: "ShowSteward has no random viewer in replies",
  followage: "ShowSteward can't say how long someone has followed in a reply",
  accountcreationdate: "ShowSteward can't say when an account was made in a reply",
  streamer: "ShowSteward has no variable for your own name",
  readapi: "ShowSteward doesn't read web addresses in replies",
  readfile: "ShowSteward doesn't read files in replies",
  customvariable: "ShowSteward has no custom variables",
};

export interface Translated {
  text: string;
  /** Plain reasons for each variable changed ("$user becomes {user}."). */
  changes: string[];
  /** Variables ShowSteward can't fill in, as written ("$quote"). */
  unknown: string[];
  /** Why the first unknown one can't come across. */
  reason: string | null;
}

const VARIABLE = /\$([A-Za-z][A-Za-z0-9_]*)(?:\[([^\]]*)\])?/g;

/**
 * Translates Firebot's variables to ShowSteward's. `counters` maps a counter name (lower case) to
 * its ShowSteward id, for $counter[Deaths] -> {counter_deaths}. A brace that is text becomes {{ or }}.
 */
export function translateVariables(input: string, use: VariableUse, counters: ReadonlyMap<string, string> = new Map()): Translated {
  const table = use === "command" ? COMMAND_VARS : use === "timed" ? TIMED_VARS : ALERT_VARS;
  const changes: string[] = [];
  const unknown: string[] = [];
  let reason: string | null = null;
  const braces = input.replace(/\{/g, "{{").replace(/\}/g, "}}");
  const text = braces.replace(VARIABLE, (whole: string, rawName: string, arg: string | undefined) => {
    const name = rawName.toLowerCase();
    const argument = arg === undefined ? null : arg;
    let out: string | null;
    if (name === "counter" && argument !== null) {
      const id = counters.get(argument.trim().toLowerCase());
      out = id ? `{counter_${id}}` : null;
      if (!out && !reason) reason = `There's no counter called "${argument.trim()}" coming across, so ${whole} can't be filled in`;
    } else {
      const t = table[name];
      out = typeof t === "function" ? t(argument) : (t ?? null);
    }
    if (out === null) {
      unknown.push(whole);
      if (!reason) {
        const gap = KNOWN_GAPS[name];
        reason = gap
          ? `It uses ${whole}: ${gap}`
          : name === "arg"
            ? `It uses ${whole}: ShowSteward can fill in the first nine words after the command, or all of them`
            : `It uses ${whole}, which ShowSteward can't fill in`;
      }
      return whole;
    }
    const line =
      name === "arg" && /^[1-9]$/.test((argument ?? "").trim())
        ? `${whole}, the ${ordinal(Number(argument))} word typed after the command, becomes ${out}.`
        : name === "arg"
          ? `${whole}, everything typed after the command, becomes ${out}.`
          : name === "target"
            ? `${whole} becomes ${out}, the first word typed after the command.`
            : `${whole} becomes ${out}.`;
    if (!changes.includes(line)) changes.push(line);
    return out;
  });
  return { text, changes, unknown, reason };
}

const ORDINALS = ["first", "second", "third", "fourth", "fifth", "sixth", "seventh", "eighth", "ninth"];
const ordinal = (n: number): string => ORDINALS[n - 1] ?? `${n}th`;

// ---- Effects ----

interface EffectView {
  type: string;
  /** Chat text, for a chat effect. */
  message: string | null;
  /** Shown text, for a show-text effect. */
  shown: string | null;
}

function effectsOf(value: unknown): EffectView[] {
  const holder = isObj(value) ? value.list : value;
  if (!Array.isArray(holder)) return [];
  return holder.filter(isObj).map((e) => ({
    type: s(e.type).toLowerCase(),
    message: typeof e.message === "string" ? e.message : null,
    shown: typeof e.text === "string" ? e.text : null,
  }));
}

const isChat = (e: EffectView): boolean => e.type === "firebot:chat" && e.message !== null && e.message.trim() !== "";
/** Firebot's "Text to speech": it becomes a Read aloud step (decision record 40). */
const isTts = (e: EffectView): boolean => /tts|text-to-speech|texttospeech/.test(e.type);
/** W-22's words for a command that reads aloud in Firebot. */
const TTS_COMES_ACROSS = "It gets a Read aloud step in your default voice. Firebot's own voice settings don't come across.";

/** What a Firebot effect is, in words, and why ShowSteward leaves it out. */
function effectWords(type: string): { what: string; why: string } {
  if (/tts|text-to-speech|texttospeech/.test(type)) return { what: "reads the message aloud", why: "Firebot's text to speech only comes across on commands" };
  if (/script|run-program|runprogram|custom-js/.test(type)) return { what: "runs a custom script", why: "ShowSteward doesn't run scripts from other apps." };
  if (/discord/.test(type)) return { what: "posts to Discord", why: "Posting to Discord isn't something ShowSteward does" };
  if (/sound|audio/.test(type)) return { what: "plays a sound", why: "Sounds from other apps aren't copied" };
  if (/video|image|gif/.test(type)) return { what: "shows a picture or video", why: "Pictures and videos from other apps aren't copied" };
  if (/clip/.test(type)) return { what: "makes a clip", why: "Making a clip from a command is ShowSteward's own !clip" };
  if (/marker/.test(type)) return { what: "adds a stream marker", why: "Adding a marker from a command is ShowSteward's own !marker" };
  if (/streamtitle|stream-title/.test(type)) return { what: "changes the stream title", why: "Changing the title from a command is ShowSteward's own !title" };
  if (/streamgame|stream-game|category/.test(type))
    return { what: "changes the category", why: "Changing the category from a command is ShowSteward's own !game" };
  if (/currency/.test(type)) return { what: "changes viewer points", why: "Changing viewer points from a command doesn't come across" };
  if (/counter/.test(type)) return { what: "changes a counter", why: "Changing a counter from a command doesn't come across; the counter has its own command" };
  if (/showtext|show-text/.test(type)) return { what: "shows text on stream", why: "Showing text on stream from a command doesn't come across" };
  return { what: "does something else", why: "It uses a Firebot effect ShowSteward doesn't have" };
}

// ---- Permissions ----

const ROLE_LEVEL: Readonly<Record<string, CommandPermission>> = {
  viewer: "everyone",
  everyone: "everyone",
  follower: "followers",
  sub: "subscribers",
  subscriber: "subscribers",
  tier1: "subscribers",
  vip: "vips",
  mod: "moderators",
  moderator: "moderators",
  broadcaster: "broadcaster",
  streamer: "broadcaster",
};
/** Firebot's roles for one tier of subs. ShowSteward's "Subs" is every tier, which would be more open. */
const TIER_ROLES: Readonly<Record<string, string>> = { tier2: "Tier 2 subs", tier3: "Tier 3 subs" };
const LEVEL_ORDER: readonly CommandPermission[] = ["everyone", "followers", "subscribers", "vips", "moderators", "broadcaster"];
const LEVEL_WORDS: Readonly<Record<CommandPermission, string>> = {
  everyone: "everyone",
  followers: "followers",
  subscribers: "subs",
  vips: "VIPs",
  moderators: "mods",
  broadcaster: "you",
};

interface PermissionRead {
  permission: CommandPermission;
  /** A custom viewer role, or one tier of subs, became Mods only. */
  widened: boolean;
  /** Names of the custom roles left out, when known. */
  customRoles: string[];
  /** The custom roles coming across that may use it, by key and name (decision record 63), and how many are in each. */
  brought: { key: string; name: string; people?: number }[];
  /** Only custom roles or tiers of subs could use it: none of the five levels. */
  onlyOwn: boolean;
  /** Tiers of subs on their own ("Tier 3 subs"). */
  tiers: string[];
  /** It was limited to while the channel is live. */
  liveOnly: boolean;
  /** A limit ShowSteward doesn't have, which would make it more open if left out. */
  unsupported: string | null;
}

/** A role coming across, by Firebot's id for it. `people`: how many come in it; missing when Firebot wasn't read. */
export type BroughtRoles = ReadonlyMap<string, { key: string; name: string; people?: number }>;

/**
 * `bringing`: the streamer's own roles coming across, by Firebot's id. A command limited to one keeps it as "Or anyone
 * with" beside the level (S-13), when it has one limit of who can use it: two must both pass, which roles can't say.
 */
function readPermissions(command: Obj, roleNames: ReadonlyMap<string, string>, bringing: BroughtRoles = new Map()): PermissionRead {
  const data = isObj(command.restrictionData) ? command.restrictionData : null;
  const restrictions = Array.isArray(data?.restrictions) ? data.restrictions.filter(isObj) : [];
  let permission: CommandPermission = "everyone";
  let widened = false;
  let liveOnly = false;
  let onlyOwn = false;
  const customRoles: string[] = [];
  const brought: { key: string; name: string; people?: number }[] = [];
  const tiers: string[] = [];
  const oneLimit = restrictions.filter((r) => s(r.type).toLowerCase() === "firebot:permissions").length === 1;
  let unsupported: string | null = null;
  /** Every limit must pass, so the strictest one read so far stands. */
  const limitTo = (level: CommandPermission): void => {
    if (LEVEL_ORDER.indexOf(level) > LEVEL_ORDER.indexOf(permission)) permission = level;
  };
  // "all" (or not said) is every limit at once, which is how they are read here. One limit is the same either way.
  const mode = s(data?.mode).toLowerCase() || "all";
  if (restrictions.length > 0 && mode !== "all" && !(mode === "any" && restrictions.length === 1))
    unsupported = mode === "any" ? "any one of its limits is enough" : "its limits are turned round";
  if (restrictions.length > 0 && data?.invertCondition === true) unsupported = "its limits are turned round";
  for (const r of restrictions) {
    const type = s(r.type).toLowerCase();
    if (r.invertCondition === true) unsupported ??= "a limit turned round";
    else if (type === "firebot:permissions") {
      const kind = s(r.mode).toLowerCase() || "roles";
      if (kind !== "roles") {
        unsupported ??= kind.startsWith("viewer") ? "only one viewer can use it" : kind.startsWith("rank") ? "viewer ranks" : "who can use it";
        continue;
      }
      const ids = (Array.isArray(r.roleIds) ? r.roleIds : []).map((id) => s(id)).filter((id) => id !== "");
      const known = ids.map((id) => ROLE_LEVEL[id.toLowerCase()]).filter((l): l is CommandPermission => l !== undefined);
      const left = ids.filter((id) => ROLE_LEVEL[id.toLowerCase()] === undefined);
      for (const id of left) {
        const tier = TIER_ROLES[id.toLowerCase()];
        const role = oneLimit ? bringing.get(id) : undefined;
        if (tier) tiers.push(tier);
        else if (role) {
          if (!brought.some((b) => b.key === role.key)) brought.push(role);
        } else customRoles.push(roleNames.get(id) ?? "one of your own roles");
      }
      if (known.length > 0) {
        // The most open known role it allowed; a custom role beside it is left out, which is stricter, unless it comes across.
        limitTo(LEVEL_ORDER[Math.min(...known.map((l) => LEVEL_ORDER.indexOf(l)))] ?? "moderators");
      } else if (left.length > 0) {
        // Mods, the nearest stricter level, or anyone with a role that comes across: the closest the five buttons allow.
        limitTo("moderators");
        onlyOwn = true;
        widened = brought.length === 0;
      } else unsupported ??= "no one is ticked for it";
    } else if (type === "firebot:only-when-live" || type === "firebot:livestream" || type === "firebot:stream-live") liveOnly = true;
    else unsupported ??= type.replace(/^firebot:/, "").replace(/[-_]/g, " ") || "a limit";
  }
  // Open to everyone already: a role adds nothing.
  if (permission === "everyone") brought.length = 0;
  return { permission, widened, customRoles, brought, onlyOwn, tiers, liveOnly, unsupported };
}

/** "Regulars", "Regulars or Artists". */
function orList(items: readonly string[]): string {
  if (items.length <= 1) return items[0] ?? "";
  return `${items.slice(0, -1).join(", ")} or ${items[items.length - 1]}`;
}

/** W-22's reasons for who can use a command, when it was limited to roles of the streamer's own or tiers of subs. */
function permissionWhy(perms: PermissionRead): string[] {
  const out: string[] = [];
  const names = perms.brought.map((b) => b.name);
  const quoted = (list: readonly string[]): string => andList(list.map((r) => `"${r}"`));
  if (names.length > 0) {
    const one = names.length === 1;
    // With who is in them in Firebot (VIEW5-1), when Firebot was open; with nobody otherwise.
    if (perms.brought.every((b) => (b.people ?? 0) > 0))
      out.push(
        `${andList(names)} ${one ? "comes across as one of your roles, with who is in it" : "come across as your roles, with who is in them"} in Firebot.`,
      );
    else
      out.push(
        `${andList(names)} ${one ? "comes across as one of your roles, with nobody in it yet" : "come across as your roles, not all with people in them"}: give ${one ? "it" : "them"} to people in Viewers.`,
      );
    out.push(
      perms.onlyOwn
        ? `Who can use it becomes Mods, or anyone with ${orList(names)}: the closest the five buttons allow, so mods and you can use it too.`
        : `Who can use it is ${LEVEL_WORDS[perms.permission]}, or anyone with ${orList(names)}, as in Firebot.`,
    );
    const left = [...perms.tiers, ...perms.customRoles];
    if (left.length > 0) out.push(`${quoted(left)} ${left.length === 1 ? "is" : "are"} left out, so no one new can use it.`);
    return out;
  }
  if (perms.widened)
    out.push(
      `ShowSteward has no ${perms.customRoles.length > 0 ? "custom roles" : "level for one tier of subs"}. It goes to Mods, the nearest stricter level, so no one new can use it.`,
    );
  else if (perms.customRoles.length > 0)
    out.push(`ShowSteward has no custom roles, so only ${LEVEL_WORDS[perms.permission]} can use it; ${quoted(perms.customRoles)} is left out.`);
  return out;
}

// ---- The Setup file ----

export type SetupRead = { ok: true; components: Obj; roleNames: Map<string, string> } | { ok: false; problem: ImportProblem };

const LIST_KEYS = ["commands", "timers", "counters", "currencies", "events"] as const;

/**
 * Checks a Setup file's bytes: a zip (a Firebot backup), not JSON (damaged), JSON that isn't a
 * Setup file, or a layout ShowSteward doesn't know (from a newer Firebot).
 */
export function readSetupFile(bytes: Uint8Array, fileName: string): SetupRead {
  const problem = (code: ImportProblem["code"]): SetupRead => ({ ok: false, problem: { part: "setup", code, fileName } });
  if (bytes.length >= 2 && bytes[0] === 0x50 && bytes[1] === 0x4b) return problem("not-setup");
  let parsed: unknown;
  try {
    parsed = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes).replace(/^\uFEFF/, ""));
  } catch {
    return problem("damaged");
  }
  if (!isObj(parsed)) return problem("not-setup");
  const components = isObj(parsed.components) ? parsed.components : LIST_KEYS.some((k) => k in parsed) ? parsed : null;
  if (!components) return problem("not-setup");
  // A key ShowSteward reads that isn't a list: laid out by a Firebot newer than ShowSteward knows.
  if (LIST_KEYS.some((k) => k in components && !Array.isArray(components[k]))) return problem("newer");
  const roleNames = new Map<string, string>();
  for (const role of Array.isArray(components.viewerRoles) ? components.viewerRoles.filter(isObj) : []) {
    if (typeof role.id === "string" && typeof role.name === "string") roleNames.set(role.id, role.name);
  }
  return { ok: true, components, roleNames };
}

const listOf = (components: Obj, key: string): Obj[] => (Array.isArray(components[key]) ? (components[key] as unknown[]).filter(isObj) : []);

const COMMAND_NAME = /^[a-z0-9_]{1,50}$/;
const triggerName = (trigger: string): string => trigger.trim().replace(/^!/, "").toLowerCase();

function outcomeOf(changes: readonly string[]): Outcome {
  return changes.length > 0 ? "changed" : "same";
}

/** "!lurk": "Replies "$user is lurking, enjoy!"". */
function commandTheirs(effects: EffectView[]): string {
  const chat = effects.filter(isChat);
  const parts: string[] = [];
  if (chat.length > 0) {
    const reply = chat.map((e) => e.message ?? "").join(" ");
    parts.push(reply.length > 90 ? `Replies with ${reply.length} characters` : `Replies "${clip(reply, 90)}"`);
  }
  for (const e of effects.filter((e) => !isChat(e))) {
    const w = effectWords(e.type).what;
    if (!parts.includes(w)) parts.push(w);
  }
  const first = parts.length > 0 ? parts.join(", and ") : "Does nothing ShowSteward can see";
  return clip(first.charAt(0).toUpperCase() + first.slice(1), 200);
}

/** `bringing`: the streamer's own roles coming across, by Firebot's id (firebotRoles). */
export function firebotCommands(
  components: Obj,
  roleNames: ReadonlyMap<string, string>,
  counters: ReadonlyMap<string, string>,
  bringing: BroughtRoles = new Map(),
): IncomingCommand[] {
  const out: IncomingCommand[] = [];
  const seen = new Set<string>();
  listOf(components, "commands").forEach((c, i) => {
    const key = `command:${i}`;
    const trigger = s(c.trigger);
    const name = triggerName(trigger);
    const effects = effectsOf(c.effects);
    const perms = readPermissions(c, roleNames, bringing);
    const base: Omit<IncomingCommand, "outcome" | "why" | "theirs"> = {
      key,
      name: name.slice(0, 50),
      aliases: [],
      reply: "",
      permission: perms.permission,
      cooldownSeconds: 0,
      userCooldownSeconds: 0,
      enabled: c.active !== false,
      liveOnly: c.onlyTriggerWhenChannelIsLive === true || perms.liveOnly,
      modsSkipCooldown: true,
      widened: perms.widened,
      ...(perms.brought.length > 0 ? { roles: perms.brought.map((b) => b.key) } : {}),
    };
    const onlyFor = [...perms.tiers, ...[...perms.brought.map((b) => b.name), ...perms.customRoles].map((r) => `the custom role "${r}"`)];
    const theirs = perms.onlyOwn ? `Only ${andList(onlyFor)} can use it` : commandTheirs(effects);
    const cant = (why: string): void => void out.push({ ...base, theirs, outcome: "cant", why: [why] });
    if (c.type === "system") return cant("It's one of Firebot's own commands.");
    if (c.triggerIsRegex === true) return cant("It answers to a pattern of words, which ShowSteward's commands don't do.");
    if (!COMMAND_NAME.test(name)) return cant("ShowSteward command names are one word of letters, digits or _.");
    if (seen.has(name)) return cant(`Another command from Firebot is also called !${name}.`);
    seen.add(name);
    if (perms.unsupported) return cant(`It has a limit ShowSteward doesn't have (${perms.unsupported}), so it would be open to more people.`);

    const why: string[] = [];
    const chat = effects.filter(isChat);
    const tts = effects.filter(isTts);
    const others = effects.filter((e) => !isChat(e) && !isTts(e));
    if (chat.length === 0 && tts.length === 0) {
      const first = others[0];
      return cant(first ? effectWords(first.type).why.replace(/([^.])$/, "$1.") : "It has nothing ShowSteward can do.");
    }
    const tt = tts[0];
    const readAloud = tt ? firebotTtsToReadAloud({ type: tt.type, text: tt.shown }) : null;
    const raw = chat.map((e) => e.message ?? "").join(" ");
    const t = translateVariables(raw.trim(), "command", counters);
    if (t.unknown.length > 0) return cant(`${t.reason ?? "It uses a variable ShowSteward can't fill in"}.`);
    why.push(...t.changes);
    if (chat.length > 1) why.push(`Its ${chat.length} chat messages are sent as one reply.`);
    for (const e of others) {
      const w = effectWords(e.type);
      const kept = chat.length > 0 ? "The chat reply comes across." : "Reading it aloud comes across.";
      const line = `${kept} ${w.why.replace(/[.]$/, "")}, so that part is left out.`;
      if (!why.includes(line)) why.push(line);
    }
    if (t.text.length > MAX_REPLY_TEMPLATE) return cant(`Its reply is ${t.text.length} characters, more than ShowSteward sends for one command.`);
    if (t.text.length > CHAT_LIMIT)
      why.push(`Twitch allows 500 characters in one message, so it is sent as ${Math.ceil(t.text.length / CHAT_LIMIT)} messages.`);
    if (/^[/.]/.test(t.text.trim())) return cant("Its reply starts with / or ., which Twitch would treat as a chat command.");
    if (readAloud) why.push(TTS_COMES_ACROSS);
    why.push(...permissionWhy(perms));
    const aliases: string[] = [];
    for (const a of Array.isArray(c.aliases) ? c.aliases : []) {
      const alias = triggerName(s(a));
      if (!alias || alias === name) continue;
      if (!COMMAND_NAME.test(alias)) {
        why.push(`The other name ${s(a)} isn't one word, so it is left out.`);
        continue;
      }
      if (aliases.length < 10 && !aliases.includes(alias)) aliases.push(alias);
    }
    if (Array.isArray(c.subCommands) && c.subCommands.length > 0) why.push("Its extra commands (like !" + name + " add) don't come across.");
    const cooldown = isObj(c.cooldown) ? c.cooldown : {};
    const global = Math.max(0, Math.min(86_400, Math.round(num(cooldown.global) ?? 0)));
    const user = Math.max(0, Math.min(86_400, Math.round(num(cooldown.user) ?? 0)));
    out.push({
      ...base,
      aliases,
      reply: t.text,
      readAloud,
      cooldownSeconds: global,
      userCooldownSeconds: user,
      theirs,
      outcome: outcomeOf(why),
      why,
    });
  });
  return out;
}

export function firebotTimers(components: Obj): IncomingTimed[] {
  return listOf(components, "timers").map((t, i) => {
    const key = `timed:${i}`;
    const name = clip(s(t.name).trim() || `Timer ${i + 1}`, 100);
    const effects = effectsOf(t.effects);
    const chat = effects.filter(isChat);
    const seconds = Math.max(60, Math.round(num(t.interval) ?? 900));
    const lines = Math.max(0, Math.round(num(t.requiredChatLines) ?? 0));
    const minutes = Math.min(1440, Math.max(1, Math.round(seconds / 60)));
    const theirs = `Every ${plural(minutes, "minute", "minutes")}, ${lines > 0 ? `after ${plural(lines, "chat line", "chat lines")}` : "any chat"}`;
    const base: Omit<IncomingTimed, "outcome" | "why"> = {
      key,
      name,
      messages: [],
      intervalMinutes: minutes,
      minChatLines: Math.max(1, Math.min(1000, lines)),
      onlyWhenLive: t.onlyWhenLive !== false,
      atStreamStart: false,
      enabled: t.active !== false,
      theirs,
    };
    if (chat.length === 0) {
      const first = effects[0];
      return { ...base, outcome: "cant" as const, why: [first ? `${effectWords(first.type).why.replace(/[.]$/, "")}.` : "It has no chat message."] };
    }
    const why: string[] = [];
    const messages: string[] = [];
    for (const e of chat.slice(0, 20)) {
      const tr = translateVariables((e.message ?? "").trim(), "timed");
      if (tr.unknown.length > 0) return { ...base, outcome: "cant" as const, why: [`${tr.reason ?? "It uses a variable ShowSteward can't fill in"}.`] };
      for (const c of tr.changes) if (!why.includes(c)) why.push(c);
      if (tr.text.length > CHAT_LIMIT) return { ...base, outcome: "cant" as const, why: ["Its message is longer than one chat message."] };
      messages.push(tr.text);
    }
    if (chat.length > 1) why.push(`Firebot posted its ${chat.length} messages together; ShowSteward posts them in turn, one each time.`);
    if (effects.length > chat.length) why.push("Only the chat message comes across; the rest of what it did is left out.");
    if (lines === 0) why.push("Firebot posted it with no chat at all; ShowSteward waits for 1 chat line, so it doesn't post to an empty room.");
    if (seconds % 60 !== 0) why.push(`ShowSteward counts whole minutes, so it posts every ${plural(minutes, "minute", "minutes")}.`);
    return { ...base, messages, outcome: outcomeOf(why), why };
  });
}

export function firebotCounters(components: Obj): IncomingCounter[] {
  return listOf(components, "counters").map((c, i) => {
    const name = clip(s(c.name).trim() || `Counter ${i + 1}`, 40);
    const value = Math.round(num(c.value) ?? 0);
    const minimum = num(c.minimum);
    const maximum = num(c.maximum);
    const min = minimum === null ? Math.min(0, value) : Math.min(Math.round(minimum), value);
    const why: string[] = ["Shown on stream only if you add it there."];
    if (maximum !== null) why.push(`ShowSteward's counters have no highest value, so Firebot's ${maximum} is left out.`);
    return {
      key: `counter:${i}`,
      name,
      value: Math.max(-999_999_999, Math.min(999_999_999, value)),
      min: Math.max(-999_999_999, min),
      theirs: `${value}${minimum !== null ? ` · lowest ${minimum}` : ""}${maximum !== null ? ` · highest ${maximum}` : ""}`,
      outcome: maximum !== null ? "changed" : "same",
      why,
    };
  });
}

/** Currency settings from the Setup file or the local API's /currency (a list, or an object by id). */
export function firebotCurrencies(raw: unknown): IncomingCurrency[] {
  const items = Array.isArray(raw) ? raw.filter(isObj) : isObj(raw) ? Object.values(raw).filter(isObj) : [];
  return items.map((c, i) => {
    const name = clip(s(c.name).trim() || `Points ${i + 1}`, 40);
    const amount = Math.max(0, Math.round(num(c.payout) ?? 0));
    const every = Math.max(1, Math.min(1440, Math.round(num(c.interval) ?? 5)));
    const why: string[] = [];
    if (isObj(c.bonus) && Object.values(c.bonus).some((v) => (num(v) ?? 0) > 0)) why.push("Firebot's extra points for some viewer roles don't come across.");
    if ((num(c.offline) ?? 0) > 0) why.push("Points earned while you are offline don't come across.");
    return {
      key: `points:${i}`,
      sourceId: s(c.id) || name,
      name,
      earn: { amount, everyMinutes: every },
      balances: null,
      theirs: `${amount} every ${plural(every, "minute", "minutes")} watched`,
      outcome: why.length > 0 ? "changed" : "same",
      why,
    };
  });
}

/**
 * Adds the local API's viewer export to the currencies: each viewer's balance by their Twitch id. The export gives a
 * balance as `{ id, name, amount }`; Firebot's other answers, and its documentation, give the number alone. Both are read.
 */
export function withBalances(currencies: IncomingCurrency[], viewers: unknown): IncomingCurrency[] {
  const list = Array.isArray(viewers) ? viewers.filter(isObj) : isObj(viewers) ? Object.values(viewers).filter(isObj) : [];
  return currencies.map((c) => {
    const balances: { userId: string; login: string; name: string; points: number }[] = [];
    for (const v of list) {
      const userId = s(v._id ?? v.id);
      if (!/^[0-9A-Za-z_-]{1,64}$/.test(userId)) continue;
      const amounts = isObj(v.currency) ? v.currency : {};
      const held = amounts[c.sourceId];
      const points = Math.round(num(isObj(held) ? held.amount : held) ?? 0);
      if (points <= 0) continue;
      const login = s(v.username).toLowerCase();
      balances.push({
        userId,
        login: /^[a-z0-9_]{1,25}$/.test(login) ? login : "",
        name: clip(s(v.displayName) || s(v.username), 64),
        points: Math.min(points, 1_000_000_000_000),
      });
      if (balances.length >= 200_000) break;
    }
    const viewersWord = plural(balances.length, "viewer", "viewers");
    return {
      ...c,
      balances,
      theirs: `${viewersWord} · ${c.theirs}`,
      why: [...c.why, "Viewers are matched by their Twitch account, so a name change doesn't lose their points."],
    };
  });
}

// ---- Alerts (Firebot's events) ----

const EVENT_TARGETS: Readonly<Record<string, { label: string; targets: AlertTypeKey[] }>> = {
  follow: { label: "Follow", targets: ["follow"] },
  sub: { label: "Sub", targets: ["subscription", "resub"] },
  "subs-gifted": { label: "Gifted sub", targets: ["gift"] },
  "community-subs-gifted": { label: "Community subs gifted", targets: ["gift"] },
  cheer: { label: "Cheer", targets: ["cheer"] },
  raid: { label: "Incoming raid", targets: ["raid"] },
  "hype-train-start": { label: "Hype Train started", targets: ["hype-train"] },
  "channel-reward-redemption": { label: "Channel reward redeemed", targets: ["reward"] },
  "viewer-arrived": { label: "Viewer arrived", targets: [] },
};

const VIEWER_ARRIVED = 'ShowSteward has no alert for this. A rule can do it: "Someone chats", with the check "The viewer\'s first message this stream".';

const stripHtml = (text: string): string =>
  text
    .replace(/<br\s*\/?>/gi, " ")
    .replace(/<[^>]*>/g, "")
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/\s+/g, " ")
    .trim();

/** Its filters for an amount ("Raid Viewer Count is greater than 5"), as "Only from". Any other is left out. */
const AMOUNT_FILTERS: Readonly<Record<string, string>> = { raid: "firebot:raid-viewer-count", cheer: "firebot:cheerbitsamount" };
function firebotFrom(eventId: string, data: unknown): number | null {
  if (!isObj(data) || !Array.isArray(data.filters)) return null;
  const filters = data.filters.filter(isObj);
  // "Any of these" with another beside it can pass for less.
  if (s(data.mode) === "inclusive" && filters.length > 1) return null;
  const from = filters.flatMap((f) => {
    const value = Number(f.value);
    if (f.type !== AMOUNT_FILTERS[eventId] || !Number.isInteger(value)) return [];
    if (f.comparisonType === "greater than or equal to") return [value];
    return f.comparisonType === "greater than" ? [value + 1] : [];
  });
  const least = Math.max(0, ...from);
  return least >= 1 && least <= ALERTS_LIMITS.maxAmount ? least : null;
}

export function firebotAlerts(components: Obj): IncomingAlert[] {
  const events = [...listOf(components, "events")];
  for (const group of listOf(components, "eventGroups")) events.push(...(Array.isArray(group.events) ? group.events.filter(isObj) : []));
  const out: IncomingAlert[] = [];
  events.forEach((e, i) => {
    const source = s(e.sourceId).toLowerCase();
    const eventId = s(e.eventId).toLowerCase();
    if (source && source !== "twitch") return;
    const known = EVENT_TARGETS[eventId];
    const label = known?.label ?? clip(s(e.name).trim() || eventId || `Event ${i + 1}`, 60);
    const enabled = e.active !== false;
    if (!known || known.targets.length === 0) {
      out.push({
        key: `alert:${i}`,
        theirs: label,
        targets: [],
        enabled,
        words: null,
        note: eventId === "viewer-arrived" ? VIEWER_ARRIVED : "ShowSteward has no alert for this.",
      });
      return;
    }
    const effects = effectsOf(e.effects);
    const raw = effects.find((x) => x.shown !== null && x.shown.trim() !== "")?.shown ?? effects.find(isChat)?.message ?? null;
    let words: string | null = null;
    let note = enabled ? "" : "Off in Firebot, so off here";
    if (raw !== null) {
      const t = translateVariables(stripHtml(raw), "alert");
      if (t.unknown.length > 0) note = `${t.reason ?? "Its words use something ShowSteward can't fill in"}, so ShowSteward's own words are kept.`;
      else if (t.text.length > 200) note = "Its words are longer than an alert's line, so ShowSteward's own words are kept.";
      else words = t.text;
    }
    const from = firebotFrom(eventId, e.filterData);
    if (from !== null)
      note = [note.replace(/\.$/, ""), `Only from ${onlyFromWords(eventId === "raid" ? "viewers" : "bits", from)}, as in Firebot`].filter(Boolean).join(". ");
    out.push({ key: `alert:${i}`, theirs: label, targets: [...known.targets], enabled, words, note, ...(from === null ? {} : { from }) });
  });
  return out;
}

// ---- Quotes ----

/** The local API's quotes: [{ _id, text, originator, creator, game, createdAt }]. */
export function firebotQuotesFromApi(raw: unknown): Quote[] {
  const list = Array.isArray(raw) ? raw.filter(isObj) : isObj(raw) && Array.isArray(raw.quotes) ? raw.quotes.filter(isObj) : [];
  return tidyQuotes(
    list.map((q) => ({
      id: num(q._id ?? q.id),
      text: s(q.text),
      by: s(q.originator),
      addedBy: s(q.creator),
      game: s(q.game),
      at: q.createdAt,
    })),
  );
}

/** Splits CSV text into rows, with quoted fields ("a, b" and "" inside quotes). */
export function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = "";
  let quoted = false;
  const src = text.replace(/^\uFEFF/, "");
  for (let i = 0; i < src.length; i++) {
    const ch = src[i];
    if (quoted) {
      if (ch === '"') {
        if (src[i + 1] === '"') {
          field += '"';
          i++;
        } else quoted = false;
      } else field += ch;
    } else if (ch === '"') quoted = true;
    else if (ch === ",") {
      row.push(field);
      field = "";
    } else if (ch === "\n" || ch === "\r") {
      if (ch === "\r" && src[i + 1] === "\n") i++;
      row.push(field);
      if (row.some((f) => f !== "")) rows.push(row);
      row = [];
      field = "";
    } else field += ch;
  }
  row.push(field);
  if (row.some((f) => f !== "")) rows.push(row);
  return rows;
}

export type CsvRead = { ok: true; quotes: Quote[] } | { ok: false; problem: ImportProblem };

/** Firebot's quotes CSV: ID, Text, Originator, Creator, Category, Created. */
export function firebotQuotesFromCsv(bytes: Uint8Array, fileName: string): CsvRead {
  let text: string;
  try {
    text = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  } catch {
    return { ok: false, problem: { part: "quotes", code: "damaged", fileName } };
  }
  const rows = parseCsv(text);
  const header = (rows[0] ?? []).map((h) => h.trim().toLowerCase());
  const at = (name: string): number => header.indexOf(name);
  if (at("text") < 0) return { ok: false, problem: { part: "quotes", code: "not-setup", fileName } };
  const col = (row: string[], name: string): string => (at(name) >= 0 ? (row[at(name)] ?? "") : "");
  const quotes = tidyQuotes(
    rows.slice(1).map((r) => ({
      id: num(col(r, "id")),
      text: col(r, "text"),
      by: col(r, "originator"),
      addedBy: col(r, "creator"),
      game: col(r, "category"),
      at: col(r, "created"),
    })),
  );
  return { ok: true, quotes };
}

function tidyQuotes(raw: { id: number | null; text: string; by: string; addedBy: string; game: string; at: unknown }[]): Quote[] {
  const out: Quote[] = [];
  const used = new Set<number>();
  for (const q of raw) {
    const text = q.text.replace(/\s+/g, " ").trim().slice(0, MAX_QUOTE_LENGTH);
    if (!text) continue;
    let id = q.id !== null && Number.isInteger(q.id) && q.id >= 1 && q.id <= 10_000_000 && !used.has(q.id) ? q.id : 0;
    if (!id) {
      id = 1;
      while (used.has(id)) id++;
    }
    used.add(id);
    const when = typeof q.at === "number" ? q.at : typeof q.at === "string" && q.at.trim() ? Date.parse(q.at) : NaN;
    out.push({
      id,
      text,
      by: clip(q.by, 100),
      addedBy: clip(q.addedBy, 100),
      game: clip(q.game, 200),
      at: Number.isFinite(when) && when > 0 ? Math.round(when) : null,
    });
    if (out.length >= MAX_QUOTES) break;
  }
  return out.sort((a, b) => a.id - b.id);
}

export function quotesItem(quotes: Quote[], from: "firebot" | "csv"): IncomingQuotes {
  return {
    key: "quotes:0",
    quotes,
    theirs: from === "csv" ? "From Firebot's quotes file, with who said them, the game and the date" : "With who said them, the game and the date",
    outcome: "same",
    why: ["Numbers are kept, so !quote 17 still finds the same quote."],
  };
}

// ---- All of it ----

const TWITCH_ID = /^\d{1,20}$/;

/** Who is in each role, by Firebot's id for the role. `byNameOnly`: people Firebot keeps with no Twitch id, who can't come. */
export type RoleMembers = ReadonlyMap<string, { people: RoleMember[]; byNameOnly: number }>;

/**
 * Firebot's GET /customRoles (VIEW5-1): a list of `{ id, name, viewers }`, each viewer `{ id, username, displayName }`
 * with `id` the viewer's Twitch user id. A viewer kept as a name alone (an older Firebot) has no Twitch id, so is counted
 * and left out: a name can't be matched to an account safely.
 */
export function firebotRoleMembers(raw: unknown): RoleMembers {
  const out = new Map<string, { people: RoleMember[]; byNameOnly: number }>();
  if (!Array.isArray(raw)) return out;
  for (const r of raw.slice(0, 500)) {
    if (!isObj(r) || typeof r.id !== "string" || r.id === "") continue;
    const people: RoleMember[] = [];
    const seen = new Set<string>();
    let byNameOnly = 0;
    for (const v of (Array.isArray(r.viewers) ? r.viewers : []).slice(0, REGULARS_LIMITS.people)) {
      const id = isObj(v) ? (typeof v.id === "number" && Number.isSafeInteger(v.id) ? String(v.id) : s(v.id)) : "";
      if (!TWITCH_ID.test(id)) {
        if (typeof v === "string" || isObj(v)) byNameOnly++;
        continue;
      }
      if (seen.has(id)) continue;
      seen.add(id);
      const o = v as Obj;
      const login = s(o.username).trim().toLowerCase().slice(0, REGULARS_LIMITS.name);
      people.push({ id, login, name: (s(o.displayName).trim() || login).slice(0, REGULARS_LIMITS.name * 4) });
    }
    out.set(r.id, { people, byNameOnly });
  }
  return out;
}

/**
 * The streamer's own viewer roles from the Setup file (decision record 63), each name once. Two of the same name are
 * one role; `byId` gives each of Firebot's ids the role it is. `members`: who is in each in Firebot (VIEW5-1), or
 * null when Firebot couldn't be asked; the roles then come with nobody in them, and say why.
 */
export function firebotRoles(
  roleNames: ReadonlyMap<string, string>,
  members: RoleMembers | null = null,
): { roles: IncomingRole[]; byId: Map<string, { key: string; name: string; people?: number }> } {
  const roles: IncomingRole[] = [];
  const keys = new Map<string, string>();
  const ids = new Map<string, string[]>();
  for (const [id, raw] of roleNames) {
    const tidy = raw.replace(/\s+/g, " ").trim();
    if (tidy === "") continue;
    const name = tidy.slice(0, ROLE_NAME_MAX).trimEnd();
    const same = roles.find((r) => sameRoleName(r.name, name));
    if (same) {
      keys.set(id, same.key);
      ids.get(same.key)?.push(id);
      continue;
    }
    const key = `role:${roles.length}`;
    const why: string[] = [];
    if (name !== tidy) why.push(`Its name is cut to ${ROLE_NAME_MAX} letters, the most a role's name can be.`);
    roles.push({ key, name, theirs: "", outcome: "changed", why, usedBy: [] });
    keys.set(id, key);
    ids.set(key, [id]);
  }
  for (const role of roles) {
    if (!members) {
      role.why.push(WHO_IS_IN_IT_CLOSED);
      continue;
    }
    // Two of Firebot's roles of the same name are one here: everyone in either.
    const people = new Map<string, RoleMember>();
    let byNameOnly = 0;
    for (const id of ids.get(role.key) ?? []) {
      const m = members.get(id);
      for (const p of m?.people ?? []) if (!people.has(p.id)) people.set(p.id, p);
      byNameOnly += m?.byNameOnly ?? 0;
    }
    role.members = [...people.values()];
    const n = role.members.length;
    role.why.push(
      n > 0
        ? `A role of yours in Viewers, with the ${plural(n, "person", "people")} in it in Firebot.`
        : "A role of yours in Viewers. Nobody is in it in Firebot.",
    );
    if (byNameOnly > 0)
      role.why.push(
        `${plural(byNameOnly, "person", "people")} in it ${byNameOnly === 1 ? "is" : "are"} kept by Firebot with a name only, not their Twitch account, so ${byNameOnly === 1 ? "doesn't" : "don't"} come: give it to them in Viewers.`,
      );
  }
  const byId = new Map<string, { key: string; name: string; people?: number }>();
  for (const [id, key] of keys) {
    const role = roles.find((r) => r.key === key)!;
    byId.set(id, { key, name: role.name, ...(role.members ? { people: role.members.length } : {}) });
  }
  return { roles, byId };
}

const ROLE_NAME_MAX = REGULARS_LIMITS.roleName;
const WHO_IS_IN_IT_CLOSED =
  "A role of yours in Viewers, with nobody in it yet: Firebot wasn't open, so who is in it there can't come across. Open Firebot and read again, or give it to people in Viewers.";

export interface FirebotParts {
  setup: SetupRead | null;
  /** W-20 "Your viewer roles": the roles made in Firebot come across (decision record 63). Missing: they do. */
  roles?: boolean;
  quotes: { quotes: Quote[]; from: "firebot" | "csv" } | null;
  /** The local API's currencies and viewers, when read. */
  points: { currencies: unknown; viewers: unknown } | null;
  /** The local API's GET /customRoles (VIEW5-1): who is in each role. Null or missing: Firebot couldn't be asked. */
  roleMembers?: unknown;
  problems: ImportProblem[];
}

/** Counter names (lower case) to the ShowSteward id each will have, for $counter[...]. */
export type CounterIds = ReadonlyMap<string, string>;

export function firebotIncoming(parts: FirebotParts, counterIds: (names: string[]) => CounterIds): Incoming {
  const incoming = emptyIncoming("firebot");
  incoming.problems.push(...parts.problems);
  if (parts.setup && !parts.setup.ok) incoming.problems.push(parts.setup.problem);
  if (parts.setup?.ok) {
    const { components, roleNames } = parts.setup;
    incoming.counters = firebotCounters(components);
    const ids = counterIds(incoming.counters.map((c) => c.name));
    const members = parts.roleMembers === undefined || parts.roleMembers === null ? null : firebotRoleMembers(parts.roleMembers);
    const roles = parts.roles === false ? { roles: [], byId: new Map<string, { key: string; name: string }>() } : firebotRoles(roleNames, members);
    incoming.commands = firebotCommands(components, roleNames, ids, roles.byId);
    incoming.roles = roles.roles.map((r) => {
      const usedBy = incoming.commands.filter((c) => c.outcome !== "cant" && c.roles?.includes(r.key)).map((c) => `!${c.name}`);
      return { ...r, usedBy, theirs: usedBy.length > 0 ? clip(`Used by ${andList(usedBy)}`, 200) : "Not used by a command" };
    });
    incoming.timed = firebotTimers(components);
    incoming.currencies = firebotCurrencies(components.currencies);
    incoming.alerts = firebotAlerts(components);
    const nothing =
      incoming.counters.length +
        incoming.commands.length +
        incoming.timed.length +
        incoming.currencies.length +
        incoming.alerts.length +
        incoming.roles.length ===
      0;
    if (nothing) incoming.problems.push({ part: "setup", code: "nothing", fileName: null });
  }
  if (parts.quotes) incoming.quotes = quotesItem(parts.quotes.quotes, parts.quotes.from);
  if (parts.points) {
    const fromApi = firebotCurrencies(parts.points.currencies);
    // The Setup file's settings, when it had them; the local API's otherwise.
    const base =
      incoming.currencies.length > 0
        ? incoming.currencies.map((c) => ({ ...c, sourceId: fromApi.find((a) => a.name === c.name)?.sourceId ?? c.sourceId }))
        : fromApi;
    incoming.currencies = withBalances(base, parts.points.viewers);
  }
  return incoming;
}
