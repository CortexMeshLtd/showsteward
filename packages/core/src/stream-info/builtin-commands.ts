/**
 * The built-in chat commands (decision record 38, S-12 "Built in", S-29): !title, !game, !clip,
 * !marker, !song (S-M12), !permit (S-35) and !schedule (S-40). They can be switched off and given other names, not deleted.
 *
 *   !title            replies with the title                      (who can ask: everyone by default)
 *   !title <words>    changes the title and replies                (who can change it: mods by default)
 *   !game             replies with the category; !game <name> changes it to Twitch's closest match
 *   !clip             makes a clip, then replies with its link     (subs, VIPs and mods; one a minute)
 *   !marker [note]    adds a stream marker                          (mods)
 *   !song             replies with what viewers can hear             (everyone)
 *   !permit <name>    lets that viewer's next link through           (mods; only while the Links filter is on)
 *   !schedule         replies with the next stream on the schedule    (everyone)
 *   !watchtime        replies with how long the asker has watched     (everyone; off in a new copy)
 *   !firstseen        replies with the asker's first day here          (everyone; off in a new copy)
 *   !messages         replies with how many messages the asker sent    (everyone; off in a new copy)
 *
 * The last three (decision record 63, S-29 "About themselves") read only the asker's own record in Viewers
 * (S-46): never a note or a role, and a name after the command is ignored, so nobody can look anyone else up.
 * Their wait is for each person: asking again within it gets no reply.
 *
 * "Or anyone with" (decision record 63, S-29 as in S-13): each built-in can pick the streamer's own roles beside its
 * level. They widen who may do what `who` allows, never narrow it; !title's and !game's "Who can ask" is a level only.
 * Only roles that exist here are kept or count, and deleting a role takes it out of them all (`dropRole`).
 *
 * Someone who may not use a command gets no reply. The streamer always may. A change within the
 * wait, and a !clip while a clip is being made or within the wait, is ignored without a reply, so
 * one moment makes one clip. !clip and !marker work only while live. A refusal from Twitch is the
 * reply, in plain words, and nothing changes.
 *
 * "Two commands can't share a name": while one of the streamer's own commands (or any rule started
 * by a chat command) answers to the same word, the built-in stands aside for that word and S-12
 * asks which to keep. Keeping the built-in switches the other off; keeping theirs switches the
 * built-in off (or drops the alias).
 *
 * It listens to the bus's `chat.command` events, which the engine makes from chat messages, so
 * ShowSteward's own messages never run it. Test events do nothing.
 */
import {
  BUILTIN_CHANGE_LEVELS,
  BUILTIN_COMMAND_IDS,
  BUILTIN_LIMITS,
  BUILTIN_LOOKUP_IDS,
  BUILTIN_USE_LEVELS,
  firstSeenWords,
  longDate,
  REGULARS_LIMITS,
  SCHEDULE_REPLY,
  scheduleReply,
  type BuiltinCommand,
  type BuiltinCommandId,
  type BuiltinCommandSaveParams,
  type BuiltinCommandsList,
  type BuiltinLookupId,
  type StreamEvent,
  watchTimeWords,
} from "@showsteward/protocol";
import { CHAT_COMMAND_REFUSAL, looksLikeChatCommand } from "../chat/index.js";
import { wordTakenMessage, type CommandWords } from "../commands/index.js";
import { counterRoleAllows } from "../counters/index.js";
import {
  payloadOf,
  personOf,
  renderTemplate,
  type DeliveryMeta,
  type EventBus,
  type EventPerson,
  type FollowerCheck,
  type RuleStore,
} from "../engine/index.js";
import type { Clock, Logger } from "../ports/index.js";
import type { ForChat } from "../schedule/index.js";
import { defineArea, type Settings } from "../settings/index.js";
import { formatPosition, StreamInfoError, type StreamInfoService } from "./stream-info.js";

/** What is stored for each built-in: the settings, the uses and the last use. */
type Stored = Omit<BuiltinCommand, "id" | "name" | "clashes">;

export interface BuiltinCommandsSettings {
  commands: Record<BuiltinCommandId, Stored>;
}

export const BUILTIN_DEFAULTS: Readonly<Record<BuiltinCommandId, Stored>> = {
  title: {
    enabled: true,
    aliases: ["settitle"],
    who: "moderators",
    roles: [],
    askBy: "everyone",
    reply: "Title changed to: {title}",
    askReply: "{title}",
    waitSeconds: 10,
    alsoMarker: false,
    uses: 0,
    lastUsed: null,
  },
  game: {
    enabled: true,
    aliases: ["category"],
    who: "moderators",
    roles: [],
    askBy: "everyone",
    reply: "Category is now {game}",
    askReply: "{game}",
    waitSeconds: 10,
    alsoMarker: false,
    uses: 0,
    lastUsed: null,
  },
  clip: {
    enabled: true,
    aliases: [],
    who: "subscribers",
    roles: [],
    askBy: "everyone",
    reply: "Clipped by {user}: {clip_url}",
    askReply: "",
    waitSeconds: 60,
    alsoMarker: false,
    uses: 0,
    lastUsed: null,
  },
  marker: {
    enabled: true,
    aliases: [],
    who: "moderators",
    roles: [],
    askBy: "everyone",
    reply: "Marker added at {uptime}",
    askReply: "",
    waitSeconds: 0,
    alsoMarker: false,
    uses: 0,
    lastUsed: null,
  },
  song: {
    enabled: true,
    aliases: [],
    who: "everyone",
    roles: [],
    askBy: "everyone",
    reply: "Now playing: {title} by {artist}",
    askReply: "",
    waitSeconds: 10,
    alsoMarker: false,
    uses: 0,
    lastUsed: null,
  },
  permit: {
    enabled: true,
    aliases: [],
    who: "moderators",
    roles: [],
    askBy: "everyone",
    reply: "",
    askReply: "",
    waitSeconds: 0,
    alsoMarker: false,
    uses: 0,
    lastUsed: null,
  },
  schedule: {
    enabled: true,
    aliases: [],
    who: "everyone",
    roles: [],
    askBy: "everyone",
    reply: SCHEDULE_REPLY,
    askReply: "",
    waitSeconds: 10,
    alsoMarker: false,
    uses: 0,
    lastUsed: null,
  },
  // S-29 "About themselves": off in a new copy, 2 minutes for each person.
  watchtime: {
    enabled: false,
    aliases: [],
    who: "everyone",
    roles: [],
    askBy: "everyone",
    reply: "{user}, you've watched for {watchtime} since {firstseen}.",
    askReply: "{user}, there's no watch time for you yet. It's counted while the stream is live.",
    waitSeconds: 120,
    alsoMarker: false,
    uses: 0,
    lastUsed: null,
  },
  firstseen: {
    enabled: false,
    aliases: [],
    who: "everyone",
    roles: [],
    askBy: "everyone",
    reply: "{user}, you've been here since {firstseen}. That's {streams} streams so far.",
    askReply: "",
    waitSeconds: 120,
    alsoMarker: false,
    uses: 0,
    lastUsed: null,
  },
  messages: {
    enabled: false,
    aliases: [],
    who: "everyone",
    roles: [],
    askBy: "everyone",
    reply: "{user}, you've sent {messages} messages here.",
    askReply: "",
    waitSeconds: 120,
    alsoMarker: false,
    uses: 0,
    lastUsed: null,
  },
};

/** S-29 "Click to insert", for each command's replies. */
export const BUILTIN_VARIABLES: Readonly<Record<BuiltinCommandId, string[]>> = {
  title: ["title", "user", "game"],
  game: ["game", "user"],
  clip: ["user", "clip_url"],
  marker: ["uptime", "user"],
  song: ["title", "artist", "album", "user"],
  permit: ["viewer", "user"],
  schedule: ["next_stream", "title", "game", "user"],
  watchtime: ["user", "watchtime", "firstseen", "streams", "messages"],
  firstseen: ["user", "firstseen", "streams", "watchtime", "messages"],
  messages: ["user", "messages", "streams", "firstseen", "watchtime"],
};

const isLookup = (id: BuiltinCommandId): id is BuiltinLookupId => (BUILTIN_LOOKUP_IDS as readonly string[]).includes(id);

/** !song while viewers hear no music: nothing is playing, or only the streamer hears it. */
export const NO_SONG = "No music is playing on stream right now.";

/** !schedule with nothing to come, and before Twitch has said what there is. */
export const NO_STREAM = "No stream is on the schedule right now.";
export const SCHEDULE_NOT_READ = "The schedule can't be read from Twitch right now.";

/** Between two answers to the same question ("!title", "!game", or "!clip" off stream), whoever asks. */
export const ANSWER_WAIT_MS = 10_000;

const WORD = /^[a-z0-9_]{1,50}$/;
/** A role id's shape (protocol ownRoleIdSchema). */
const OWN_ROLE_ID = /^[a-z0-9-]{1,40}$/;
type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj => typeof v === "object" && v !== null && !Array.isArray(v);

/** !clip, !song, !schedule and the lookups pick from BUILTIN_USE_LEVELS; the others from BUILTIN_CHANGE_LEVELS. */
const whoLevels = (id: BuiltinCommandId): readonly string[] =>
  id === "clip" || id === "song" || id === "schedule" || isLookup(id) ? BUILTIN_USE_LEVELS : BUILTIN_CHANGE_LEVELS;

/** A command word as typed in S-29: lower case, without "!". Null when it cannot be one. */
export function commandWord(value: string): string | null {
  const word = value.trim().replace(/^!+/, "").toLowerCase();
  return WORD.test(word) ? word : null;
}

function readStored(id: BuiltinCommandId, value: unknown): Stored {
  const d = BUILTIN_DEFAULTS[id];
  if (!isObj(value)) return { ...d, aliases: [...d.aliases], roles: [] };
  const text = (v: unknown, fallback: string): string => (typeof v === "string" ? v.slice(0, BUILTIN_LIMITS.maxReplyLength) : fallback);
  const aliases = Array.isArray(value.aliases)
    ? [...new Set(value.aliases.flatMap((a) => (typeof a === "string" ? (commandWord(a) ?? []) : [])))]
        .filter((a) => a !== id)
        .slice(0, BUILTIN_LIMITS.maxAliases)
    : [...d.aliases];
  const last = isObj(value.lastUsed) && typeof value.lastUsed.by === "string" && typeof value.lastUsed.at === "number" ? value.lastUsed : null;
  return {
    enabled: typeof value.enabled === "boolean" ? value.enabled : d.enabled,
    aliases,
    who: typeof value.who === "string" && whoLevels(id).includes(value.who) ? value.who : d.who,
    // Ids only, each once: whether each role exists here is asked where it is used and when it is saved.
    roles: Array.isArray(value.roles)
      ? [...new Set(value.roles.filter((r): r is string => typeof r === "string" && OWN_ROLE_ID.test(r)))].slice(0, REGULARS_LIMITS.roles)
      : [],
    askBy: typeof value.askBy === "string" && (BUILTIN_USE_LEVELS as readonly string[]).includes(value.askBy) ? (value.askBy as Stored["askBy"]) : d.askBy,
    reply: text(value.reply, d.reply),
    askReply: text(value.askReply, d.askReply),
    waitSeconds:
      typeof value.waitSeconds === "number" && Number.isInteger(value.waitSeconds) && value.waitSeconds >= 0
        ? Math.min(value.waitSeconds, BUILTIN_LIMITS.maxWaitSeconds)
        : d.waitSeconds,
    alsoMarker: typeof value.alsoMarker === "boolean" ? value.alsoMarker : d.alsoMarker,
    uses: typeof value.uses === "number" && Number.isInteger(value.uses) && value.uses >= 0 ? value.uses : 0,
    lastUsed: last ? { by: String(last.by).slice(0, 64), at: Math.max(0, Math.trunc(Number(last.at))) } : null,
  };
}

export function parseBuiltinCommandsSettings(data: unknown): BuiltinCommandsSettings {
  const commands = isObj(data) && isObj(data.commands) ? data.commands : {};
  return { commands: Object.fromEntries(BUILTIN_COMMAND_IDS.map((id) => [id, readStored(id, commands[id])])) as BuiltinCommandsSettings["commands"] };
}

/** What !firstseen said until version 2: with a day only known as "before", it came out as "first here on before 11 Jan 2026". */
const FIRST_SEEN_REPLY_V1 = "{user}, you were first here on {firstseen}. That's {streams} streams so far.";

/** Version 1 to 2: !firstseen's starting reply reads right for a "before" day too. Any other reply is the streamer's own, and stays. */
function newFirstSeenReply(data: unknown): unknown {
  if (!isObj(data) || !isObj(data.commands)) return data;
  const { firstseen } = data.commands;
  if (!isObj(firstseen) || firstseen.reply !== FIRST_SEEN_REPLY_V1) return data;
  return { ...data, commands: { ...data.commands, firstseen: { ...firstseen, reply: BUILTIN_DEFAULTS.firstseen.reply } } };
}

/** The `builtin-commands` settings area. */
export const builtinCommandsArea = defineArea<BuiltinCommandsSettings>({
  name: "builtin-commands",
  version: 2,
  migrations: [{ from: 1, migrate: newFirstSeenReply }],
  defaults: parseBuiltinCommandsSettings({}),
  parse: parseBuiltinCommandsSettings,
  forExport: ({ commands }) => ({
    commands: Object.fromEntries(Object.entries(commands).map(([id, command]) => [id, { ...command, lastUsed: null }])) as BuiltinCommandsSettings["commands"],
  }),
});

export class BuiltinCommandsError extends Error {
  constructor(
    readonly code: "invalid" | "not-found",
    message: string,
  ) {
    super(message);
    this.name = "BuiltinCommandsError";
  }
}

export interface BuiltinCommandsDeps {
  settings: Settings;
  rules: Pick<RuleStore, "list" | "update" | "setEnabled" | "subscribe">;
  /** Every command word in use: a built-in doesn't take a counter's word. One of the streamer's own commands may (S-12 asks). */
  words?: Pick<CommandWords, "taken">;
  info: StreamInfoService;
  bus: Pick<EventBus, "subscribe">;
  /**
   * Sends a reply as an automatic message (the bot account if there is one), as a reply to `replyTo`. `pretend`: a
   * rehearsal's pretend audience asked (D-47), so it never reaches Twitch. `typed`: the streamer's own line, not filled in.
   */
  reply(text: string, replyTo: string | null, pretend: boolean, typed?: string): Promise<void>;
  /** When the stream went live (ms since the Unix epoch), or null when it is not live. */
  liveSince: () => number | null;
  /** {game} and {uptime} as chat replies have them. */
  channelVariables?: () => Record<string, string>;
  /** The music viewers can hear now; null when there is none. */
  song?: () => { title: string; artist: string; album: string } | null;
  /** What is next on the Twitch schedule. */
  schedule?: () => ForChat;
  followerCheck?: FollowerCheck;
  /** The Links filter (S-35): while it is off there is nothing to let through, so !permit does nothing and stands in nobody's way. */
  links?: { on: () => boolean; permit: (name: string, by: string) => void };
  /**
   * A change made from chat, and who made it, for the dashboard's Activity (S-12: "listed in Activity
   * with who did it"; S-29: "Activity lists each one with who asked"). `value`: the new title, the
   * new category, the marker's note, the viewer let through; "" for a clip.
   */
  noteChange?: (note: { command: Exclude<BuiltinCommandId, "song" | "schedule" | BuiltinLookupId>; by: string; value: string }) => void;
  /**
   * S-29 "About themselves": what Viewers (S-46) has on the person who asked, in the signed-in channel; null when
   * nothing. Never a note or a role.
   */
  viewerFacts?: (userId: string) => { firstSeen: number | null; before: boolean; streams: number; watchMinutes: number; messages: number } | null;
  /**
   * The streamer's own roles (Viewers, S-46): which a person has in the signed-in channel, and a role's name (null
   * when there is no such role here). Without it no role is kept or lets anyone in.
   */
  ownRoles?: { of(userId: string): readonly string[]; name(id: string): string | null };
  clock: Clock;
  logger: Logger;
}

export interface BuiltinCommands {
  list(): BuiltinCommandsList;
  save(params: BuiltinCommandSaveParams): Promise<BuiltinCommand>;
  /** S-12's answer to "which one to keep". */
  resolveClash(id: BuiltinCommandId, word: string, keep: "builtin" | "mine"): Promise<BuiltinCommandsList>;
  /** S-46's question before deleting a role: the built-ins that pick it ("!title"). */
  usesRole(roleId: string): string[];
  /** Takes a deleted role out of every built-in that picks it, in one save; their levels stay as they were. */
  dropRole(roleId: string): Promise<void>;
  /** Called after every change (settings, uses, or a clash appearing). Returns an unsubscribe function. */
  subscribe(listener: () => void): () => void;
  /** Starts listening to chat. Returns a function that stops. */
  start(): () => void;
}

/** Whether a person is at `level` or above. "broadcaster" is the streamer alone. */
async function allows(level: string, person: EventPerson, followerCheck?: FollowerCheck): Promise<boolean> {
  if ((person.roles ?? []).includes("broadcaster")) return true;
  if (level === "broadcaster") return false;
  return counterRoleAllows(level as Parameters<typeof counterRoleAllows>[0], person, followerCheck);
}

export function createBuiltinCommands(deps: BuiltinCommandsDeps): BuiltinCommands {
  const log = deps.logger.child("builtin-commands");
  const now = (): number => deps.clock.now().getTime();
  const listeners = new Set<() => void>();
  /** When each command last answered a question, or that it needs a live stream. */
  const lastAnswer: Partial<Record<BuiltinCommandId, number>> = {};
  const lastChange: Partial<Record<BuiltinCommandId, number>> = {};
  /** The lookups' wait, for each person: "<id>:<user id>" -> when they last got an answer. */
  const lastAsked = new Map<string, number>();
  let clipping = false;

  const stored = (): BuiltinCommandsSettings["commands"] => deps.settings.get(builtinCommandsArea).commands;
  const works = (id: BuiltinCommandId): boolean => stored()[id].enabled && (id !== "permit" || deps.links?.on() === true);
  const notify = (): void => {
    for (const listener of listeners) listener();
  };

  /** The picked roles that exist here: one from a backup or another computer that has no such role counts for nothing. */
  const rolesHere = (roles: readonly string[]): string[] => {
    const own = deps.ownRoles;
    return own ? roles.filter((r) => own.name(r) !== null) : [];
  };
  /** `who`'s level, or one of the roles under "Or anyone with": they widen it, never narrow it. */
  async function mayUse(s: Stored, person: EventPerson): Promise<boolean> {
    const roles = rolesHere(s.roles);
    if (roles.length > 0 && deps.ownRoles) {
      const has = deps.ownRoles.of(person.id);
      if (roles.some((r) => has.includes(r))) return true;
    }
    return allows(s.who, person, deps.followerCheck);
  }

  /** The words of the streamer's own enabled rules started by a chat command, with the rule. */
  function ownWords(): Map<string, { ruleId: string; ruleName: string }> {
    const words = new Map<string, { ruleId: string; ruleName: string }>();
    for (const rule of deps.rules.list()) {
      if (!rule.enabled) continue;
      for (const trigger of rule.triggers) {
        if (!trigger.command) continue;
        for (const word of [trigger.command.name, ...trigger.command.aliases])
          if (!words.has(word)) words.set(word, { ruleId: rule.id, ruleName: rule.name.slice(0, 100) });
      }
    }
    return words;
  }

  function view(id: BuiltinCommandId, words = ownWords()): BuiltinCommand {
    const s = stored()[id];
    const clashes = works(id) ? [id, ...s.aliases].flatMap((word) => (words.has(word) ? [{ word, ...words.get(word)! }] : [])) : [];
    return { id, name: id, ...s, aliases: [...s.aliases], roles: [...s.roles], clashes };
  }

  async function write(id: BuiltinCommandId, change: (s: Stored) => Stored): Promise<void> {
    await deps.settings.update(builtinCommandsArea, (current) => ({ commands: { ...current.commands, [id]: change(current.commands[id]) } }));
  }

  /** The built-in a typed word starts, unless it is switched off or one of the streamer's own commands has the word. */
  function commandFor(word: string): BuiltinCommandId | null {
    const words = ownWords();
    if (words.has(word)) return null;
    for (const id of BUILTIN_COMMAND_IDS) {
      const s = stored()[id];
      if (works(id) && (word === id || s.aliases.includes(word))) return id;
    }
    return null;
  }

  function used(id: BuiltinCommandId, by: string): Promise<void> {
    return write(id, (s) => ({ ...s, uses: s.uses + 1, lastUsed: { by: by.slice(0, 64), at: now() } }));
  }

  function withinWait(id: BuiltinCommandId): boolean {
    const wait = stored()[id].waitSeconds * 1000;
    const last = lastChange[id];
    return wait > 0 && last !== undefined && now() - last < wait;
  }

  /** Anyone may ask, so an answer is not given again at once: viewers cannot fill chat with them. */
  function answeredJustNow(id: BuiltinCommandId): boolean {
    const last = lastAnswer[id];
    if (last !== undefined && now() - last < ANSWER_WAIT_MS) return true;
    lastAnswer[id] = now();
    return false;
  }

  async function onCommand(event: StreamEvent, pretend: boolean): Promise<void> {
    const p = payloadOf(event);
    if (typeof p.command !== "string") return;
    const id = commandFor(p.command.toLowerCase());
    const person = personOf(event);
    if (!id || !person) return;
    const s = stored()[id];
    const args = typeof p.argsText === "string" ? p.argsText.trim() : "";
    const messageId = typeof p.messageId === "string" ? p.messageId : null;
    const channelVars = deps.channelVariables?.() ?? {};
    const say = async (template: string, vars: Record<string, string>): Promise<void> => {
      const text = renderTemplate(template, { ...channelVars, user: person.displayName, ...vars }).trim();
      if (text) await deps.reply(text, messageId, pretend, template);
    };
    const refusal = async (err: unknown): Promise<void> => {
      const text = err instanceof StreamInfoError ? err.message : "That did not work.";
      if (err instanceof StreamInfoError && err.code === "busy") return;
      await deps.reply(text, messageId, pretend);
    };

    if (id === "title" || id === "game") {
      if (!args) {
        if (!(await allows(s.askBy, person, deps.followerCheck)) || answeredJustNow(id)) return;
        if (id === "title") await say(s.askReply, { title: await deps.info.title() });
        else {
          const category = await deps.info.category();
          await say(s.askReply || "{game}", { game: category?.name ?? "" });
        }
        return;
      }
      if (!(await mayUse(s, person))) {
        log.debug("a viewer who may not use a built-in command tried to", { command: id });
        return;
      }
      if (withinWait(id)) return;
      lastChange[id] = now();
      if (id === "title") {
        try {
          const title = await deps.info.setTitle(args);
          log.info("title changed from chat", { by: person.login });
          deps.noteChange?.({ command: "title", by: person.displayName, value: title });
          await used(id, person.displayName);
          await say(s.reply, { title });
        } catch (err) {
          delete lastChange[id];
          await refusal(err);
        }
        return;
      }
      const before = await deps.info.category();
      try {
        const { category, exact } = await deps.info.setCategory(args);
        log.info("category changed from chat", { by: person.login });
        deps.noteChange?.({ command: "game", by: person.displayName, value: category.name });
        await used(id, person.displayName);
        const reply = renderTemplate(s.reply, { ...channelVars, user: person.displayName, game: category.name }).trim();
        const text = exact ? reply : `No exact match for "${args.slice(0, 60)}", so Twitch's closest is used. ${reply}`.trim();
        if (text) await deps.reply(text, messageId, pretend, s.reply);
      } catch (err) {
        delete lastChange[id];
        if (err instanceof StreamInfoError && err.code === "invalid" && err.message.startsWith("Twitch has no category"))
          await deps.reply(`${err.message}${before ? ` The category is still ${before.name}.` : ""}`, messageId, pretend);
        else await refusal(err);
      }
      return;
    }

    if (!(await mayUse(s, person))) return;
    if (isLookup(id)) {
      // Only ever about who asked: a name after it is ignored. The wait is theirs alone.
      const key = `${id}:${person.id}`;
      const last = lastAsked.get(key);
      if (last !== undefined && now() - last < s.waitSeconds * 1000) return;
      lastAsked.set(key, now());
      if (lastAsked.size > 5_000) for (const [k, at] of lastAsked) if (now() - at >= BUILTIN_LIMITS.maxWaitSeconds * 1000) lastAsked.delete(k);
      const facts = deps.viewerFacts?.(person.id) ?? null;
      const vars = {
        watchtime: watchTimeWords(facts?.watchMinutes ?? 0),
        // Somebody with no record yet has been here since today.
        firstseen: firstSeenWords(facts?.firstSeen ?? now(), facts?.before ?? false),
        streams: (facts?.streams ?? 0).toLocaleString("en-GB"),
        messages: (facts?.messages ?? 0).toLocaleString("en-GB"),
      };
      if (id === "watchtime" && (facts === null || facts.watchMinutes === 0)) await say(s.askReply, vars);
      else await say(s.reply, vars);
      await used(id, person.displayName);
      return;
    }
    if (id === "song") {
      // Everyone may ask, so one answer does for everyone who asks within the wait.
      if (withinWait(id)) return;
      lastChange[id] = now();
      const song = deps.song?.() ?? null;
      if (!song) await deps.reply(NO_SONG, messageId, pretend);
      // Many files name no artist: "Now playing: Tidewater by" reads as broken.
      else if (song.artist === "" && s.reply === BUILTIN_DEFAULTS.song.reply) await say("Now playing: {title}", { title: song.title });
      else await say(s.reply, song);
      await used(id, person.displayName);
      return;
    }
    if (id === "schedule") {
      if (withinWait(id)) return;
      lastChange[id] = now();
      const next = deps.schedule?.() ?? { kind: "unknown" };
      const away = next.kind !== "unknown" && next.holidayUntil !== null ? `On holiday until ${longDate(next.holidayUntil)}. ` : "";
      if (next.kind === "stream") await say(away + scheduleReply(s.reply, next), { next_stream: next.when, title: next.title, game: next.game });
      else await deps.reply(next.kind === "unknown" ? SCHEDULE_NOT_READ : away.trim() || NO_STREAM, messageId, pretend);
      await used(id, person.displayName);
      return;
    }
    if (id === "permit") {
      const viewer = (args.split(/\s+/)[0] ?? "").replace(/^@/, "").slice(0, 64);
      if (viewer === "" || withinWait(id)) return;
      lastChange[id] = now();
      // The chat line reads "link allowed by you" for the streamer, as "Let them post it" makes it.
      deps.links?.permit(viewer, (person.roles ?? []).includes("broadcaster") ? "you" : person.displayName);
      log.info("a link was allowed from chat", { by: person.login });
      deps.noteChange?.({ command: "permit", by: person.displayName, value: viewer });
      await used(id, person.displayName);
      await say(s.reply, { viewer });
      return;
    }
    if (deps.liveSince() === null) {
      if (answeredJustNow(id)) return;
      await deps.reply(id === "clip" ? "Clips work only while the stream is live." : "Stream markers work only while the stream is live.", messageId, pretend);
      return;
    }

    if (id === "clip") {
      // One moment makes one clip: a !clip while one is being made, or within the wait, is ignored.
      if (clipping || withinWait(id)) return;
      clipping = true;
      lastChange[id] = now();
      try {
        const marker = s.alsoMarker ? deps.info.addMarker(`Clip by ${person.displayName}`).catch(() => null) : null;
        // The streamer's own !clip is theirs; anybody else's is chat's, which Discord doesn't post (DISC4-2).
        const clip = await deps.info.createClip((person.roles ?? []).includes("broadcaster") ? "streamer" : "chat");
        await marker;
        log.info("clip made from chat", { by: person.login });
        deps.noteChange?.({ command: "clip", by: person.displayName, value: "" });
        await used(id, person.displayName);
        await say(s.reply, { clip_url: clip.url });
      } catch (err) {
        await refusal(err);
      } finally {
        clipping = false;
      }
      return;
    }

    if (withinWait(id)) return;
    lastChange[id] = now();
    try {
      const marker = await deps.info.addMarker(args);
      log.info("stream marker added from chat", { by: person.login });
      deps.noteChange?.({ command: "marker", by: person.displayName, value: args });
      await used(id, person.displayName);
      const since = deps.liveSince();
      const position = marker.positionSeconds ?? (since === null ? 0 : (now() - since) / 1000);
      await say(s.reply, { uptime: formatPosition(position) });
    } catch (err) {
      await refusal(err);
    }
  }

  const service: BuiltinCommands = {
    list() {
      const words = ownWords();
      return {
        commands: BUILTIN_COMMAND_IDS.map((id) => view(id, words)),
        variables: Object.fromEntries(BUILTIN_COMMAND_IDS.map((id) => [id, [...BUILTIN_VARIABLES[id]]])) as BuiltinCommandsList["variables"],
      };
    },

    async save(params) {
      const id = params.id;
      const before = stored()[id];
      const next: Stored = { ...before, aliases: [...before.aliases] };
      if (params.enabled !== undefined) next.enabled = params.enabled;
      if (params.aliases !== undefined) {
        const words: string[] = [];
        for (const raw of params.aliases) {
          const word = commandWord(raw);
          if (!word) throw new BuiltinCommandsError("invalid", `"${raw.slice(0, 30)}" cannot be a command: use letters, digits and _ only.`);
          if (word === id) continue;
          const other = BUILTIN_COMMAND_IDS.find((o) => o !== id && (o === word || stored()[o].aliases.includes(word)));
          if (other) throw new BuiltinCommandsError("invalid", `!${word} is already the built-in !${other}.`);
          if (!words.includes(word)) words.push(word);
        }
        if (words.length > BUILTIN_LIMITS.maxAliases)
          throw new BuiltinCommandsError("invalid", `A command can have up to ${BUILTIN_LIMITS.maxAliases} other names.`);
        next.aliases = words;
      }
      if (params.who !== undefined) {
        if (!whoLevels(id).includes(params.who)) throw new BuiltinCommandsError("invalid", "Choose who can use it from the list.");
        next.who = params.who;
      }
      if (params.roles !== undefined) {
        if (params.roles.some((r) => !OWN_ROLE_ID.test(r)))
          throw new BuiltinCommandsError("invalid", "One of the roles isn't one of yours. Choose it again from the list.");
        // A role deleted in another window meanwhile is left out, and so is one this computer doesn't have.
        next.roles = rolesHere([...new Set(params.roles)]).slice(0, REGULARS_LIMITS.roles);
      }
      if (params.askBy !== undefined) {
        if (!(BUILTIN_USE_LEVELS as readonly string[]).includes(params.askBy)) throw new BuiltinCommandsError("invalid", "Choose who can ask from the list.");
        next.askBy = params.askBy as Stored["askBy"];
      }
      for (const field of ["reply", "askReply"] as const) {
        const value = params[field];
        if (value === undefined) continue;
        if (value.length > BUILTIN_LIMITS.maxReplyLength)
          throw new BuiltinCommandsError("invalid", `A reply can be up to ${BUILTIN_LIMITS.maxReplyLength} characters.`);
        if (field === "reply" && value.trim() === "" && id !== "marker" && id !== "permit")
          throw new BuiltinCommandsError("invalid", "The reply cannot be empty.");
        if (field === "askReply" && id === "watchtime" && value.trim() === "") throw new BuiltinCommandsError("invalid", "The reply cannot be empty.");
        if (looksLikeChatCommand(value)) throw new BuiltinCommandsError("invalid", CHAT_COMMAND_REFUSAL);
        next[field] = value;
      }
      if (params.waitSeconds !== undefined) {
        const wait = params.waitSeconds;
        if (!Number.isInteger(wait) || wait < 0 || wait > BUILTIN_LIMITS.maxWaitSeconds)
          throw new BuiltinCommandsError("invalid", "The wait must be a whole number of seconds, up to a day.");
        next.waitSeconds = wait;
      }
      if (params.alsoMarker !== undefined) next.alsoMarker = params.alsoMarker;
      if (next.enabled) {
        // Only words it did not answer to before: anything else about it can always be changed.
        const fresh = [id, ...next.aliases].filter((w) => !before.enabled || (w !== id && !before.aliases.includes(w)));
        const taken = deps.words?.taken(fresh, { kinds: ["counter", "wheel"] });
        if (taken) throw new BuiltinCommandsError("invalid", wordTakenMessage(taken));
      }
      await write(id, () => next);
      log.info("built-in command changed", { command: id });
      return view(id);
    },

    async resolveClash(id, rawWord, keep) {
      const word = commandWord(rawWord);
      const clash = word ? view(id).clashes.find((c) => c.word === word) : undefined;
      if (!word || !clash) throw new BuiltinCommandsError("not-found", "Those two commands no longer share a name.");
      if (keep === "builtin") {
        await deps.rules.setEnabled(clash.ruleId, false);
        log.info("a command sharing a built-in's name was switched off", { command: id, rule: clash.ruleId });
      } else if (word === id) {
        await write(id, (s) => ({ ...s, enabled: false }));
      } else {
        await write(id, (s) => ({ ...s, aliases: s.aliases.filter((a) => a !== word) }));
      }
      notify();
      return service.list();
    },

    usesRole(roleId) {
      return BUILTIN_COMMAND_IDS.filter((id) => stored()[id].roles.includes(roleId)).map((id) => `!${id}`);
    },

    async dropRole(roleId) {
      if (!BUILTIN_COMMAND_IDS.some((id) => stored()[id].roles.includes(roleId))) return;
      await deps.settings.update(builtinCommandsArea, (current) => ({
        commands: Object.fromEntries(
          BUILTIN_COMMAND_IDS.map((id) => {
            const c = current.commands[id];
            return [id, c.roles.includes(roleId) ? { ...c, roles: c.roles.filter((r) => r !== roleId) } : c];
          }),
        ) as BuiltinCommandsSettings["commands"],
      }));
      log.info("a deleted role was taken out of the built-in commands");
    },

    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },

    start() {
      const stopRules = deps.rules.subscribe(() => notify());
      const stopSettings = deps.settings.subscribe(builtinCommandsArea, notify);
      const stopChat = deps.bus.subscribe(
        (event: StreamEvent, meta: DeliveryMeta) => {
          if (meta.test) return;
          return onCommand(event, meta.rehearsal === true).catch((err: unknown) => {
            log.warn("a built-in command did not work", { error: err instanceof Error ? err.message : String(err) });
          });
        },
        { types: ["chat.command"] },
      );
      return () => {
        stopRules();
        stopSettings();
        stopChat();
      };
    },
  };
  return service;
}
