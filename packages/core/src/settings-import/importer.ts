/**
 * Bringing settings across from Firebot or Intermission V1 (decision record 39; W-19 to W-25, S-30,
 * X-17): the Core's side of the `settingsImport.*` methods.
 *
 * - detect: Firebot is open when its own local connection answers (http://localhost:7472, read
 *   only); V1's settings file is found where V1 keeps it. Nothing else on the PC is looked at.
 * - read: reads only what the streamer chose (a Setup file, a quotes CSV, V1's file) and, while
 *   Firebot is open, its quotes, currencies and viewer export. Nothing is written to Firebot or V1.
 *   The result is kept as one session until it is brought in or read again.
 * - apply: everything that can come across does, with the streamer's choice for each name clash
 *   and alert, or nothing does. From the Studio a backup is taken first. What will be added and what
 *   is there now is recorded before the first change, so "Take it all out again" (undo.ts) can put it
 *   back. One read comes in once, however often the button is pressed.
 *
 * Commands arrive as rules in the rule store, as the Commands screen makes them (compile.ts); a
 * reply longer than one chat message is sent as more than one, and the command then opens in the
 * rule editor. Alerts are ShowSteward's own, switched on or off with the other app's words, with
 * ShowSteward's own sounds: no sound, picture or script of the other app is copied.
 *
 * From V1 (decision record 59, v1-import.ts) the whole set-up comes: each command's video is copied
 * from V1's program (its app archive, or V1's own folder) into the media library as an animation of
 * the streamer's own; an alert set and theme called Intermission; layouts where V1's pages sat in
 * OBS, with the overlay added to those scenes (findV1, places, place); and V1's sources hidden on
 * request (hideV1). An earlier import from V1 is updated in place, not added again. undoPreview says
 * what Take it all out again will do before the yes.
 */
import { randomUUID } from "node:crypto";
import os from "node:os";
import { readFile, stat } from "node:fs/promises";
import path from "node:path";
import {
  IMPORT_EARLIER_KEPT,
  IMPORT_SOURCE_NAMES,
  REGULARS_LIMITS,
  ROLE_COLOURS,
  SETTINGS_IMPORT_LIMITS,
  type OwnRole,
  type AnyAlertKey,
  type AppMethodHandlers,
  type ClashChoice,
  type ImportEarlier,
  type ImportProblem,
  type ImportRecordView,
  setAnimationFor,
  type SettingsImportApply,
  type SettingsImportDetect,
  type SettingsImportPlaces,
  type SettingsImportUndoPreview,
  type V1Program,
  type SettingsImportPreview,
  type SettingsImportRead,
} from "@showsteward/protocol";
import { ALERT_TAG, alertRuleInput, switchAnimation, type Alerts } from "../alerts/index.js";
import {
  COMMAND_REPLY_ACTION,
  commandRuleParts,
  commandTags,
  COMMANDS_LIST_ID,
  createCommandWords,
  MAX_ALIASES,
  MAX_COMMANDS,
  MAX_TIMED_MESSAGES,
  parseCommand,
  parseTimedMessage,
  readCommand,
  readTimed,
  ruleWords,
  sharedCooldownsOf,
  timedRuleParts,
  wordTakenMessage,
  type ChatCommand,
  type CommandWordKind,
  type Commands,
  type CommandWords,
  type TimedMessage,
} from "../commands/index.js";
import { commandFromName, idFromName, MAX_COUNTERS, type Counters } from "../counters/index.js";
import type { Rule, RuleStore } from "../engine/index.js";
import { IpcMethodError } from "../ipc/index.js";
import type { Clock, Logger } from "../ports/index.js";
import { ownRolesArea, sameRoleName, viewerRecordsArea, type KeptPerson, type ViewerRecords } from "../regulars/index.js";
import type { Settings } from "../settings/index.js";
import type { BuiltinCommands } from "../stream-info/index.js";
import { firebotIncoming, firebotQuotesFromApi, firebotQuotesFromCsv, readSetupFile, type FirebotParts } from "./firebot.js";
import { andList, clip, plural, thousands, type Incoming, type RoleMember } from "./model.js";
import { buildPlan, capital, listText, type Existing, type Plan, type PlanClash } from "./plan.js";
import {
  currencyIdFromName,
  quotesArea,
  quotesForChannel,
  settingsImportArea,
  viewerPointsArea,
  type Currency,
  type DoneLine,
  type GaveRole,
  type KeptBalance,
  type ImportRecord,
  type ImportUndo,
  type LeftLine,
  type ObsWaiting,
  type Quote,
  type V1Undo,
} from "./stores.js";
import { newCurrency, pointsForChannel } from "../points/index.js";
import { isNotSaved, marksOf, parseFacts, ruleFacts, ruleMark, takeOut, type KeptItem, type TakenOut } from "./undo.js";
import { createV1Import, emptyV1Undo, megabytes, type V1ImportDeps } from "./v1-import.js";
import { findV1Videos, type V1Videos } from "./v1-program.js";
import { readV1File, V1_COMMANDS, v1Incoming, type V1Parts } from "./v1.js";

/** Firebot's local connection, read only. */
export const FIREBOT_URL = "http://localhost:7472/api/v1";

export type FetchJson = (url: string, timeoutMs: number) => Promise<unknown>;

export interface SettingsImportDeps {
  /** Opened, with quotesArea, viewerPointsArea and settingsImportArea registered. */
  settings: Pick<Settings, "get" | "set" | "backupNow">;
  rules: Pick<RuleStore, "list" | "get" | "addMany" | "update" | "updateMany" | "remove" | "setEnabled">;
  commands: Pick<Commands, "listCommands" | "listTimedMessages" | "settings" | "saveSettings">;
  counters: Pick<Counters, "list" | "create" | "update" | "set" | "remove">;
  /** The built-in !title, !game, !clip and !marker: a command of the same name is asked about. */
  builtins?: Pick<BuiltinCommands, "list" | "save">;
  /** Every command word in use. Default: the rules', the counters' and the built-ins' above. */
  words?: CommandWords;
  alerts: Pick<Alerts, "list" | "get" | "save" | "useSet">;
  clock: Clock;
  logger: Logger;
  /** Firebot's local API (FIREBOT_URL); null never contacts Firebot (tests and builds of the Core that must not). */
  firebotUrl: string | null;
  /** Where V1 keeps its settings file (v1.ts defaultV1ConfigFile); null: not looked for. */
  v1ConfigFile: string | null;
  /** Where V1 installs itself, with its command videos (v1-program.ts defaultV1ProgramDir); null or missing: not looked for. */
  v1ProgramDir?: string | null;
  /**
   * What V1's videos, set, theme and places need (decision record 59). Missing: V1's commands come
   * without their videos, and nothing else is made (the importer's own tests).
   */
  v1?: Omit<V1ImportDeps, "alerts" | "commands" | "rules" | "logger" | "newId" | "tempDir"> & { tempDir?: string };
  /** GET a JSON document. Default: Node's fetch, with no redirects. */
  fetchJson?: FetchJson;
  newId?: () => string;
  /** The signed-in channel's Twitch user id: the quotes and points brought across go with it (lesson 41). */
  channel?: () => string | null;
  /** The profile in use, and the names of them all (S-02): an import is taken out of the one it came into (REL-13). */
  profiles?: () => { current: string; names: ReadonlyMap<string, string> };
  /** Saves the balances viewer points holds in memory, so an import reads them as they are now (PTS5-14). */
  flushPoints?: () => Promise<void>;
  /** Saves the people Viewers holds in memory, before an import gives them roles or takes them off again (VIEW5-1). */
  flushViewers?: () => Promise<void>;
}

export interface SettingsImporter {
  detect(): Promise<SettingsImportDetect>;
  read(params: SettingsImportRead): Promise<SettingsImportPreview>;
  apply(params: SettingsImportApply): Promise<ImportRecordView>;
  last(): ImportRecordView | null;
  /** The imports before the last one that are still in, newest first (UX-116). */
  earlier(): ImportEarlier[];
  undo(): Promise<{ removed: number; message: string }>;
  listText(session?: string): { text: string; source: "firebot" | "v1" };
  /** W-21 "Choose V1's folder". */
  findV1(folder: string): Promise<V1Program & { message: string | null }>;
  /** W-27, S-49: where V1's pages sat in OBS. */
  places(): Promise<SettingsImportPlaces>;
  /** S-25 "Place them": the places, after an import from V1 that left them for later. */
  place(params: { read: string; scenes: readonly string[] }): Promise<{ problem: string | null; last: ImportRecordView }>;
  /** W-25 "Hide these in OBS". */
  hideV1(): Promise<{ hidden: number; problem: string | null; last: ImportRecordView }>;
  /** S-30 "Take it all out again", before the yes. */
  undoPreview(): Promise<SettingsImportUndoPreview>;
  /** OBS has connected: what "Take it all out again" left for it is done now. */
  obsConnected(): Promise<void>;
  /** Once settings are open: notes the look before a switch to the import's theme (IMP5-8). Returns the stop. */
  start(): () => void;
  /** An import, a take-out or its last steps in OBS are under way: they change the set-up in use part by part (S-02 waits). */
  busy(): boolean;
}

const fail = (message: string): never => {
  throw new IpcMethodError("bad_request", message);
};

const defaultFetchJson: FetchJson = async (url, timeoutMs) => {
  const res = await fetch(url, { signal: AbortSignal.timeout(timeoutMs), redirect: "error", headers: { accept: "application/json" } });
  if (!res.ok) throw new Error(`Firebot answered ${res.status}`);
  return res.json();
};

interface Session {
  id: string;
  incoming: Incoming;
  plan: Plan;
  readAt: Date;
  /** It has come in: what asking again answers. */
  done: ImportRecordView | null;
  /** From V1: the videos found, and the parts asked for. */
  v1: { videos: V1Videos; parts: V1Parts } | null;
}

/** Commands and timed messages an earlier import from V1 brought (before decision record 59: switched off, with no animation), by name. */
interface Adopted {
  /** By the command's name now: V1's own, or the one Keep both gave it then (!hype2). */
  commands: Map<string, string>;
  /** V1's name to the name Keep both gave it in the earlier import. */
  renamed: Map<string, string>;
  timed: Map<string, string>;
  ids: Set<string>;
  /**
   * The ones the streamer changed since that import (its `added:` mark differs), with the marks it left: what they
   * changed stays theirs, and the marks go forward so a take-out still keeps them (IMP5-4).
   */
  yours: Map<string, { added: string; facts: string | undefined }>;
}
const NO_ADOPTED: Adopted = { commands: new Map(), renamed: new Map(), timed: new Map(), ids: new Set(), yours: new Map() };

/**
 * An earlier import's command coming in again, which the streamer changed since: each part they changed stays as they
 * have it, the rest comes from V1 (IMP5-4). "all": it all stays as theirs, when the parts can't be told apart (a record
 * from before they were kept, or one built in the rule editor).
 */
function keepYourCommand(incoming: ChatCommand, rule: Rule, facts: string | undefined): ChatCommand | "all" {
  const view = readCommand(rule, sharedCooldownsOf(rule));
  const was = parseFacts(facts);
  const is = ruleFacts(rule);
  if (!view.simple || was?.kind !== "command" || is?.kind !== "command") return "all";
  const now = view.command;
  const out: ChatCommand = { ...incoming, price: now.price ?? incoming.price };
  if (was.enabled !== is.enabled) out.enabled = now.enabled;
  if (was.wait !== is.wait) out.cooldownSeconds = now.cooldownSeconds;
  if (was.userWait !== is.userWait) out.userCooldownSeconds = now.userCooldownSeconds;
  if (was.who !== is.who) {
    out.permission = now.permission;
    if (now.roles && now.roles.length > 0) out.roles = now.roles;
    else delete out.roles;
  }
  if (was.words !== is.words) out.aliases = now.aliases;
  if (was.does !== is.does)
    Object.assign(out, { reply: now.reply, animation: now.animation, sound: now.sound, soundVolume: now.soundVolume, readAloud: now.readAloud });
  if (was.when !== is.when) Object.assign(out, { modsSkipCooldown: now.modsSkipCooldown, liveOnly: now.liveOnly });
  return out;
}

/** As keepYourCommand, for a timed message. */
function keepYourTimed(incoming: TimedMessage, rule: Rule, facts: string | undefined): TimedMessage | "all" {
  const view = readTimed(rule);
  const was = parseFacts(facts);
  const is = ruleFacts(rule);
  if (!view.editable || was?.kind !== "timer" || is?.kind !== "timer") return "all";
  const now = view.timed;
  const out: TimedMessage = { ...incoming };
  if (was.enabled !== is.enabled) out.enabled = now.enabled;
  if (was.every !== is.every) out.intervalMinutes = now.intervalMinutes;
  if (was.says !== is.says) out.messages = now.messages;
  if (was.when !== is.when) Object.assign(out, { minChatLines: now.minChatLines, onlyWhenLive: now.onlyWhenLive, atStreamStart: now.atStreamStart });
  return out;
}

const BUILT_IN_WORDS: Readonly<Record<string, string>> = {
  commands: "Lists your commands",
  clip: "Makes a Twitch clip and replies with the link",
  marker: "Adds a stream marker",
  title: "Changes the title (mods) or says it (everyone)",
  game: "Changes the category (mods) or says it (everyone)",
};

/** Owners of a chat word that aren't commands, so an incoming command can't take their word (the quote book first). */
const NOT_COMMAND_KINDS: readonly CommandWordKind[] = ["quote", "wheel", "points", "game", "giveaway"];

/** A quote as it was seen: one added since has a new number, time or text (QUOTE5-2). */
const quoteKey = (q: unknown): string => {
  const o = (q ?? {}) as { id?: unknown; at?: unknown; text?: unknown };
  return `${String(o.id)}\u0000${String(o.at)}\u0000${String(o.text)}`;
};

/** Somebody given a role by an import who isn't kept in Viewers yet: no dates, no counts, until they are seen (as regulars.ts newPerson). */
function bareViewer(m: RoleMember): KeptPerson {
  return {
    id: m.id,
    login: m.login.slice(0, REGULARS_LIMITS.name),
    name: m.name.slice(0, REGULARS_LIMITS.name * 4),
    note: "",
    firstSeen: null,
    before: false,
    lastHere: null,
    previous: null,
    streams: 0,
    chatStreams: 0,
    lastStream: null,
    banned: false,
    watchMinutes: 0,
    messages: 0,
    firstChat: null,
    streamMinutes: 0,
    streamMessages: 0,
    roles: [],
  };
}

async function readBytes(file: string): Promise<Uint8Array | "missing" | "too-big"> {
  try {
    const info = await stat(file);
    if (!info.isFile()) return "missing";
    if (info.size > SETTINGS_IMPORT_LIMITS.maxFileBytes) return "too-big";
    return new Uint8Array(await readFile(file));
  } catch {
    return "missing";
  }
}

export function createSettingsImporter(deps: SettingsImportDeps): SettingsImporter {
  const log = deps.logger.child("settings-import");
  /**
   * The quotes and viewer points with the signed-in channel's book and balances where they are read and changed
   * (lesson 41), whether or not the swap has been saved yet: what is brought across goes to that channel.
   */
  const quotesHere = () => quotesForChannel(deps.settings.get(quotesArea), deps.channel?.() ?? null);
  const pointsHere = () => pointsForChannel(deps.settings.get(viewerPointsArea), deps.channel?.() ?? null);
  const fetchJson = deps.fetchJson ?? defaultFetchJson;
  const newId = deps.newId ?? (() => randomUUID());
  let roleSeq = 0;
  /** A role id nobody has used, in the shape Viewers makes them (regulars.ts): "r-", the time and a count. */
  const newRoleId = (taken: ReadonlySet<string>): string => {
    for (;;) {
      const id = `r-${deps.clock.now().getTime().toString(36)}-${(roleSeq++).toString(36)}`;
      if (!taken.has(id)) return id;
    }
  };
  let session: Session | null = null;
  const words =
    deps.words ??
    createCommandWords({ rules: () => deps.rules.list(), counters: () => deps.counters.list(), builtins: () => deps.builtins?.list().commands ?? [] });

  /**
   * Who has a word a command coming across can't take over, or null: the quote book, a wheel, viewer points, a game
   * or giveaways (they are not commands, so S-30 has no clash to ask about). Without this a Firebot !quote came
   * across and won over the quote book, which stands aside for a command of the streamer's with its word.
   */
  const notCommandsOwner = (word: string) => words.owner(word, { kinds: NOT_COMMAND_KINDS });

  /** The preview's check (lesson 24): such a command is left out, and such another name is dropped, each saying why. */
  function leaveOutOthersWords(commands: Incoming["commands"]): Incoming["commands"] {
    return commands.map((c) => {
      if (c.outcome === "cant") return c;
      const owner = notCommandsOwner(c.name);
      if (owner) return { ...c, outcome: "cant" as const, why: [`${wordTakenMessage({ word: c.name, owner }).replace(/\.$/, "")}, so it is left out.`] };
      const lost = c.aliases.flatMap((word) => {
        const has = notCommandsOwner(word);
        return has ? [{ word, owner: has }] : [];
      });
      if (lost.length === 0) return c;
      return {
        ...c,
        aliases: c.aliases.filter((a) => !lost.some((l) => l.word === a)),
        outcome: c.outcome === "same" ? ("changed" as const) : c.outcome,
        why: [...c.why, ...lost.map((l) => `${wordTakenMessage(l).replace(/\.$/, "")}, so that name is left out.`)],
      };
    });
  }

  const v1 = deps.v1
    ? createV1Import({
        ...deps.v1,
        tempDir: deps.v1.tempDir ?? os.tmpdir(),
        alerts: deps.alerts,
        commands: deps.commands,
        rules: deps.rules,
        logger: deps.logger,
        newId,
      })
    : null;

  /**
   * For S-30's list before the yes: the take-out first puts the alerts back on the set they had
   * (V1Import.beforeTakeOut), so an alert only moved to the import's set by "Switch to Intermission"
   * is not one changed since. Undefined when the alerts are not on the import's set.
   */
  function switchedBack(undo: ImportUndo): ((rule: Rule) => Rule) | undefined {
    const own = undo.v1;
    const now = deps.alerts.list().set;
    const set = own && v1 ? v1.setsOf(own).find((s) => s.id === now) : undefined;
    if (!own || !v1 || !set) return undefined;
    // As the take-out will: the set used before, or the built-in one when that has gone (IMP5-7).
    const back = v1.alertsBackTo(own)[0] ?? set.from;
    return (rule) => {
      if (rule.kind !== "alert") return rule;
      try {
        const alert = deps.alerts.get(rule.id);
        const to = setAnimationFor(back, alert.type);
        if (!alert.editable || !to || alert.animation === to.id) return rule;
        const input = alertRuleInput(switchAnimation(alert, to, setAnimationFor(set.from, alert.type)));
        // As the alerts' own save writes it (alerts.ts update): the streamer's own tags stay.
        const ownTags = rule.meta.tags.filter((t) => t !== ALERT_TAG && !t.startsWith("alert:"));
        return { ...rule, ...input, meta: { ...rule.meta, ...input.meta, tags: [...(input.meta?.tags ?? []), ...ownTags] } };
      } catch {
        return rule;
      }
    };
  }

  /** The name of the profile a record's import came into, while another one is in use; null when it is this one, or gone. */
  function otherProfile(record: ImportRecord): string | null {
    const profiles = deps.profiles?.();
    if (!profiles || !record.profile || record.profile === profiles.current) return null;
    return profiles.names.get(record.profile) ?? null;
  }
  /** Stops with what to do when the last import is in another profile: from here its commands would be passed over without a word. */
  function onlyHere(record: ImportRecord): void {
    const name = otherProfile(record);
    if (name !== null) fail(`This came into your profile "${name}". Switch to that profile first.`);
  }

  /**
   * What an earlier import from V1 brought, while it can still be taken out: a new import from V1
   * updates those commands and timed messages in place (giving each its video) instead of adding
   * them again or asking about their names.
   */
  function adopted(): Adopted {
    const r = deps.settings.get(settingsImportArea).last;
    if (!r || r.source !== "v1" || r.undone || otherProfile(r) !== null) return NO_ADOPTED;
    const out: Adopted = { commands: new Map(), renamed: new Map(), timed: new Map(), ids: new Set(), yours: new Map() };
    const views = deps.commands.listCommands();
    const timers = deps.commands.listTimedMessages();
    const added = r.undo.addedRules.map((id) => views.find((v) => v.id === id && v.editable && !v.builtIn)).filter((c) => c !== undefined);
    for (const c of added) {
      if (V1_COMMANDS.includes(c.name) && !out.commands.has(c.name)) {
        out.commands.set(c.name, c.id);
        out.ids.add(c.id);
      }
    }
    // Kept as another name then (Keep both gave !hype2 beside the streamer's own !hype): that one is updated, under its name.
    for (const c of added) {
      const base = /^(.+?)\d+$/.exec(c.name)?.[1];
      if (!base || out.ids.has(c.id) || !V1_COMMANDS.includes(base) || out.commands.has(base) || out.renamed.has(base)) continue;
      out.commands.set(c.name, c.id);
      out.renamed.set(base, c.name);
      out.ids.add(c.id);
    }
    for (const id of r.undo.addedRules) {
      if (out.ids.has(id)) continue;
      const t = timers.find((v) => v.id === id && v.editable);
      if (t && (t.name === "Reminder" || t.name === "Ko-fi message") && !out.timed.has(t.name)) {
        out.timed.set(t.name, id);
        out.ids.add(id);
      }
    }
    for (const id of out.ids) {
      const added = r.undo.after?.[`added:${id}`];
      const rule = deps.rules.get(id);
      if (added !== undefined && rule && ruleMark(rule) !== added) out.yours.set(id, { added, facts: r.undo.after?.[`facts:${id}`] });
    }
    return out;
  }

  const firebot = async (route: string, timeoutMs: number): Promise<unknown> => {
    if (!deps.firebotUrl) throw new Error("Firebot is not looked for");
    return fetchJson(`${deps.firebotUrl}${route}`, timeoutMs);
  };

  const firebotOpen = async (): Promise<boolean> => {
    if (!deps.firebotUrl) return false;
    try {
      await firebot("/currencies", 1500);
      return true;
    } catch {
      return false;
    }
  };

  // ---- What is here now ----

  /** `skip`: rules a new import updates in place (an earlier import's from V1), so their names are free. */
  function existing(skip: ReadonlySet<string> = new Set()): Existing {
    const commandRules = new Set(deps.commands.listCommands().map((c) => c.id));
    /** Nothing else starts it: no other word, and no other event. */
    const oneWord = (id: string): boolean => {
      const rule = deps.rules.get(id);
      return rule !== null && rule.triggers.length === 1 && ruleWords(rule).length === 1;
    };
    const asRule = (name: string): string => `your rule "${clip(name, 60)}"`;
    const commands: Existing["commands"] = deps.commands.listCommands().map((c) => {
      const parts: string[] = [];
      if (c.builtIn) parts.push(BUILT_IN_WORDS[c.name] ?? "ShowSteward's own");
      else if (!c.editable) parts.push("Changed in the rule editor");
      else {
        if (c.animation) parts.push(c.sound.source === "none" ? "Plays an animation" : "Plays an animation with its sound");
        if (c.reply) parts.push(`Replies "${clip(c.reply, 60)}"`);
        if (c.cooldownSeconds > 0) parts.push(`${c.cooldownSeconds} s wait`);
      }
      if (c.uses > 0) parts.push(`used ${plural(c.uses, "time", "times")}`);
      if (!c.enabled) parts.push("switched off");
      return {
        id: c.id,
        what: "rule" as const,
        name: c.name,
        aliases: [...c.aliases],
        builtIn: c.builtIn,
        enabled: c.enabled,
        rule: { called: c.editable ? `your !${c.name}` : asRule(deps.rules.get(c.id)?.name ?? `!${c.name}`), plain: c.editable, oneWord: oneWord(c.id) },
        mine: clip(parts.join(" · ") || "A command", 200),
      };
    });
    // Rules made in the rule editor that answer to a chat command count too.
    for (const rule of deps.rules.list()) {
      if (commandRules.has(rule.id)) continue;
      for (const t of rule.triggers) {
        if (t.command)
          commands.push({
            id: rule.id,
            what: "rule",
            name: t.command.name,
            aliases: [...t.command.aliases],
            builtIn: false,
            enabled: rule.enabled,
            rule: { called: asRule(rule.name), plain: false, oneWord: oneWord(rule.id) },
            mine: "Made in the rule editor",
          });
      }
    }
    for (const c of deps.counters.list()) {
      if (c.chat.enabled)
        commands.push({
          id: c.id,
          what: "counter",
          name: c.chat.command,
          aliases: [],
          builtIn: false,
          enabled: true,
          mine: `The command of your counter ${clip(c.name, 60)}`,
        });
    }
    for (const b of deps.builtins?.list().commands ?? []) {
      if (b.enabled)
        commands.push({
          id: b.id,
          what: "builtin",
          name: b.id,
          aliases: [...b.aliases],
          builtIn: true,
          enabled: true,
          mine: BUILT_IN_WORDS[b.id] ?? "ShowSteward's own",
        });
    }
    const timed = deps.commands.listTimedMessages().map((t) => ({
      id: t.id,
      name: t.name,
      mine: `Every ${plural(t.intervalMinutes, "minute", "minutes")}${t.editable ? "" : " · changed in the rule editor"}${t.enabled ? "" : " · switched off"}`,
      custom: !t.editable,
    }));
    const counters = deps.counters.list().map((c) => ({
      id: c.id,
      name: c.name,
      mine: `${thousands(c.value)}${c.chat.enabled ? ` · !${c.chat.command}` : ""}`,
    }));
    const quotes = quotesHere().quotes.length;
    // A new copy's Coins, which nobody has any of yet, is no clash: the first currency that comes in takes its place.
    const kept = pointsHere().currencies;
    const fresh = kept.length === 1 && kept[0]!.balances.every((b) => b.points === 0);
    const currencies = (fresh ? [] : kept).map((c) => ({
      id: c.id,
      name: c.name,
      mine: `${plural(c.balances.length, "viewer", "viewers")} · ${c.earn.amount} every ${plural(c.earn.everyMinutes, "minute", "minutes")} watched`,
    }));
    const roles = deps.settings.get(ownRolesArea).roles.map((r) => ({ id: r.id, name: r.name }));
    return { commands: commands.filter((c) => !skip.has(c.id)), timed: timed.filter((t) => !skip.has(t.id)), counters, quotes, currencies, roles };
  }

  // ---- Reading ----

  async function readFirebot(params: Extract<SettingsImportRead, { source: "firebot" }>): Promise<Incoming> {
    const parts: FirebotParts = { setup: null, roles: params.roles !== false, quotes: null, points: null, problems: [] };
    const problem = (p: ImportProblem): void => void parts.problems.push(p);
    if (params.setupFile) {
      const name = path.basename(params.setupFile);
      const bytes = await readBytes(params.setupFile);
      if (bytes === "missing") problem({ part: "setup", code: "unreadable", fileName: name });
      else if (bytes === "too-big") problem({ part: "setup", code: "not-setup", fileName: name });
      else parts.setup = readSetupFile(bytes, name);
    }
    const needsFirebot = params.quotes === "firebot" || params.points;
    const open = needsFirebot ? await firebotOpen() : false;
    if (params.quotes === "firebot") {
      if (!open) problem({ part: "quotes", code: "firebot-closed", fileName: null });
      else {
        try {
          parts.quotes = { quotes: firebotQuotesFromApi(await firebot("/quotes", 30_000)), from: "firebot" };
        } catch {
          problem({ part: "quotes", code: "firebot-closed", fileName: null });
        }
      }
    } else if (params.quotes === "csv" && params.quotesFile) {
      const name = path.basename(params.quotesFile);
      const bytes = await readBytes(params.quotesFile);
      if (bytes === "missing") problem({ part: "quotes", code: "unreadable", fileName: name });
      else if (bytes === "too-big") problem({ part: "quotes", code: "not-setup", fileName: name });
      else {
        const csv = firebotQuotesFromCsv(bytes, name);
        if (csv.ok) parts.quotes = { quotes: csv.quotes, from: "csv" };
        else problem(csv.problem);
      }
    }
    if (params.points) {
      if (!open) problem({ part: "points", code: "firebot-closed", fileName: null });
      else {
        try {
          const currencies = await firebot("/currencies", 15_000);
          const viewers = await firebot("/viewers/export", 60_000);
          parts.points = { currencies, viewers };
        } catch {
          problem({ part: "points", code: "firebot-closed", fileName: null });
        }
      }
    }
    // Who is in each of the streamer's own roles (VIEW5-1). Asked whether or not the check above was made: a closed
    // Firebot answers at once, and the roles then come with nobody in them and say why.
    if (parts.roles !== false && parts.setup?.ok && parts.setup.roleNames.size > 0 && deps.firebotUrl) {
      try {
        parts.roleMembers = await firebot("/customRoles", 15_000);
      } catch {
        parts.roleMembers = null;
      }
    }
    const taken = new Set(deps.counters.list().map((c) => c.id));
    return firebotIncoming(parts, (names) => {
      const ids = new Map<string, string>();
      const here = new Map(deps.counters.list().map((c) => [c.name.toLowerCase(), c.id] as const));
      for (const name of names) {
        const id = here.get(name.toLowerCase()) ?? idFromName(name, taken);
        taken.add(id);
        ids.set(name.toLowerCase(), id);
      }
      for (const [name, id] of here) if (!ids.has(name)) ids.set(name, id);
      return ids;
    });
  }

  async function readV1(params: Extract<SettingsImportRead, { source: "v1" }>, videos: V1Videos): Promise<Incoming> {
    const file = params.file ?? deps.v1ConfigFile;
    const found = new Set(v1 ? videos.videos.map((v) => v.name) : []);
    if (!file) return v1Incoming(null, params.parts, { part: "v1", code: "v1-missing", fileName: null }, found);
    const name = path.basename(file);
    const bytes = await readBytes(file);
    if (bytes === "missing") return v1Incoming(null, params.parts, { part: "v1", code: params.file ? "unreadable" : "v1-missing", fileName: name }, found);
    if (bytes === "too-big") return v1Incoming(null, params.parts, { part: "v1", code: "not-setup", fileName: name }, found);
    return v1Incoming(readV1File(bytes, name), params.parts, null, found);
  }

  const programOf = (videos: V1Videos): V1Program => ({ found: videos.found, folder: videos.folder, videos: videos.videos.length, bytes: videos.bytes });

  // ---- Bringing it in ----

  function chosen(plan: Plan, choices: SettingsImportApply["choices"]): Map<string, { choice: ClashChoice; newName: string }> {
    const out = new Map<string, { choice: ClashChoice; newName: string }>();
    const given = new Map(choices.map((c) => [c.key, c] as const));
    const preview = plan.preview;
    const usedNew = new Map<string, Set<string>>();
    for (const [key, clash] of plan.clashes) {
      const c = given.get(key);
      const choice = c?.choice ?? clash.start;
      if (choice === "keep-both" && !clash.canKeepBoth) fail(`${clash.name} can't be kept twice.`);
      let newName = (c?.newName ?? clash.newName).trim();
      if (choice === "keep-both" && clash.kind !== "quotes") {
        const kindTaken =
          clash.kind === "command"
            ? preview.taken.command
            : clash.kind === "counter"
              ? preview.taken.counter
              : clash.kind === "timed"
                ? preview.taken.timed
                : preview.taken.points;
        const own = usedNew.get(clash.kind) ?? new Set<string>();
        usedNew.set(clash.kind, own);
        if (clash.kind === "command") {
          newName = newName.replace(/^!/, "").toLowerCase();
          if (!/^[a-z0-9_]{1,50}$/.test(newName)) fail(`!${newName || "…"} can't be a command name: use one word of letters, digits or _.`);
          // The starting name was chosen free; any other must not be taken.
          if (`!${newName}` !== clash.newName && kindTaken.includes(newName)) fail(`That name is used by !${newName}.`);
          if (own.has(newName)) fail(`That name is used by !${newName}.`);
          own.add(newName);
        } else {
          if (!newName) fail(`${clash.name} needs a new name.`);
          const lowerName = newName.toLowerCase();
          if (newName !== clash.newName && kindTaken.includes(lowerName)) fail(`That name is used by ${newName}.`);
          if (own.has(lowerName)) fail(`That name is used by ${newName}.`);
          own.add(lowerName);
        }
      }
      out.set(key, { choice, newName });
    }
    return out;
  }

  function ruleSnapshot(rule: Rule): unknown {
    return JSON.parse(JSON.stringify(rule)) as unknown;
  }

  function recordView(r: ImportRecord): ImportRecordView {
    return {
      source: r.source,
      at: r.at,
      from: r.from,
      lines: r.lines,
      leftBehind: r.leftBehind.slice(0, 2000),
      summary: r.summary,
      backup: r.backup,
      canUndo: !r.undone,
      ...(r.source === "v1" ? { v1: r.undo.v1 && v1 ? v1.view(r.undo.v1) : null } : {}),
    };
  }

  // ---- Bringing it in, or taking it out ----

  /** What an import will do, worked out before anything changes, with everything needed to undo it. */
  interface Work {
    counterChanges: { id: string; min: number; value: number }[];
    counterAdds: { id: string; name: string; value: number; min: number; command: boolean }[];
    switchOff: { undoId: string; run: () => Promise<unknown> }[];
    ruleChanges: Parameters<typeof deps.rules.updateMany>[0][number][];
    ruleAdds: Parameters<typeof deps.rules.addMany>[0][number][];
    quotes: Quote[] | null;
    currencies: Currency[] | null;
    /** S-50's banner: the first currency that came in. */
    pointsIn: ImportRecord["points"];
    /** The streamer's own viewer roles made (decision record 63), before the commands that pick them. */
    roles: OwnRole[];
    /** Who is in each role in Firebot (VIEW5-1), given it in Viewers once the roles are made: the role's id here. */
    gives: { role: string; name: string; people: RoleMember[] }[];
    /** `sound`: one of ShowSteward's own sounds for it (from V1: the set's). */
    alerts: { type: AnyAlertKey; enabled: boolean; words: string | null; silent: boolean; sound: string | null; ids: string[] }[];
    undo: ImportUndo;
    left: LeftLine[];
    lines: DoneLine[];
    summary: string[];
    counts: { commands: number; timed: number; counters: number; quotes: number; alerts: number; roles: number };
    /** ShowSteward alerts switched, by kind (V1's Ko-fi row is four). */
    alertTypes: { all: number; on: number };
  }

  /**
   * `ctx.undo` is filled in as it is worked out. `ctx.animations`: the animation made for each of
   * V1's commands, by command. `ctx.adopted`: an earlier import's from V1, updated in place.
   */
  function workOut(
    { incoming, plan }: Session,
    params: SettingsImportApply,
    ctx: { undo: ImportUndo; animations: ReadonlyMap<string, string>; adopted: Adopted },
  ): Work {
    const sourceName = IMPORT_SOURCE_NAMES[incoming.source];
    const choices = chosen(plan, params.choices);
    const alertChoices = new Map(params.alerts.map((a) => [a.key, a.enabled] as const));
    const undo = ctx.undo;
    const fromV1 = incoming.source === "v1";
    const left: LeftLine[] = [];
    const lines: DoneLine[] = [];
    const summary: string[] = [];
    const leave = (name: string, why: string, mono = false): void => void left.push({ name: clip(name, 120), mono, why: clip(why, 600) });
    for (const row of plan.preview.rows) if (row.status === "cant") leave(row.name, row.why, row.kind === "command");
    const skipped = (key: string, name: string, mono: boolean): boolean => {
      const clash = plan.clashes.get(key);
      const c = choices.get(key);
      if (!clash || c?.choice !== "skip") return false;
      leave(name, clash.builtIn ? "Skipped: ShowSteward's own is kept." : "Skipped: yours is kept.", mono);
      return true;
    };
    const description = `Brought across from ${sourceName}`;
    /** What "Replace mine" did to things of the streamer's own, for the finished screen. */
    const changedHere: string[] = [];
    /** Two things of the same name can't both take one place. */
    const replaced = new Set<string>();
    const takePlace = (id: string, name: string): boolean => {
      if (replaced.has(id)) {
        leave(name, `Another one from ${sourceName} of the same name took the place of yours.`);
        return false;
      }
      replaced.add(id);
      return true;
    };

    // ---- The streamer's own viewer roles (decision record 63) ----
    // Before the commands, which pick them. One of the same name that is here already is used, not made again.
    const roleIds = new Map<string, string>();
    const rolesMade: OwnRole[] = [];
    const rolesHere = deps.settings.get(ownRolesArea).roles;
    for (const r of incoming.roles) {
      const all = [...rolesHere, ...rolesMade];
      const same = all.find((h) => sameRoleName(h.name, r.name));
      if (same) {
        roleIds.set(r.key, same.id);
        continue;
      }
      // Past the most there can be: a "can't come across" row, already left behind; its commands keep only their level.
      if (all.length >= REGULARS_LIMITS.roles) continue;
      const colours = new Set(all.map((h) => h.colour));
      const role: OwnRole = { id: newRoleId(new Set(all.map((h) => h.id))), name: r.name, colour: ROLE_COLOURS.find((c) => !colours.has(c)) ?? "grey" };
      rolesMade.push(role);
      roleIds.set(r.key, role.id);
    }
    undo.addedRoles = rolesMade.map((r) => r.id);
    // Who is in each in Firebot (VIEW5-1): given the role in the signed-in channel's Viewers.
    const gives: Work["gives"] = [];
    for (const r of incoming.roles) {
      const id = roleIds.get(r.key);
      if (!id || !r.members || r.members.length === 0) continue;
      if (!deps.channel?.()) {
        leave(`Who is in ${r.name}`, "People are kept for the Twitch channel signed in: sign in, then bring it across again.");
        continue;
      }
      gives.push({ role: id, name: r.name, people: r.members });
    }

    // ---- Commands ----
    const shared = deps.commands.settings();
    const existingCommands = deps.commands.listCommands();
    const taken = new Set<string>();
    for (const c of existingCommands) [c.name, ...c.aliases].forEach((n) => taken.add(n));
    const inUse = (word: string): boolean => taken.has(word) || words.owner(word) !== null;
    const switchOff: Work["switchOff"] = [];
    const ruleChanges: Work["ruleChanges"] = [];
    /** Two choices can land on one rule (a timed message that also answers to a command): they are one change to it. */
    const changeRule = (rule: Rule, change: Work["ruleChanges"][number]): void => {
      const sooner = ruleChanges.find((c) => c.id === rule.id);
      if (sooner) return void Object.assign(sooner, change);
      undo.changedRules.push(ruleSnapshot(rule));
      ruleChanges.push(change);
    };
    const ruleAdds: Work["ruleAdds"] = [];
    let commandCount = deps.rules.list().filter((r) => r.kind === "command").length;
    let commandsIn = 0;
    let commandsChanged = 0;
    const renames: string[] = [];
    const nameOf = (item: Incoming["commands"][number]): string => {
      const choice = choices.get(item.key);
      return plan.clashes.has(item.key) && choice?.choice === "keep-both" ? choice.newName : item.name;
    };
    /** The main names coming in: nothing else may keep one of them as another name. */
    const arriving = new Set(incoming.commands.filter((i) => i.outcome !== "cant" && choices.get(i.key)?.choice !== "skip").map(nameOf));
    const arrived = new Set<string>();
    /** Commands whose place is taken, with the other names they had. */
    const placesTaken: { change: Pick<Rule, "triggers">; had: readonly string[] }[] = [];
    /** Words taken off rules that stay, by the rule's id. */
    const takenOff = new Map<string, Set<string>>();
    for (const item of incoming.commands) {
      if (item.outcome === "cant" || skipped(item.key, `!${item.name}`, true)) continue;
      const clash = plan.clashes.get(item.key);
      const choice = choices.get(item.key);
      const takeTheirs = clash && choice?.choice === "theirs" ? clash : null;
      const name = nameOf(item);
      // Checked again as it comes in (lesson 24): the quote book, a wheel, points, a game or giveaways may have
      // taken the word since the preview, or "Keep both" chose one of theirs.
      const others = notCommandsOwner(name);
      if (others) {
        leave(`!${item.name}`, `${wordTakenMessage({ word: name, owner: others }).replace(/\.$/, "")}, so it is left out.`, true);
        continue;
      }
      if (clash && choice?.choice === "keep-both") renames.push(`!${item.name} kept as !${name}`);
      const theirRule = takeTheirs?.what === "rule" ? deps.rules.get(takeTheirs.existingId!) : null;
      const theirView = theirRule ? existingCommands.find((c) => c.id === theirRule.id) : undefined;
      // An earlier import's from V1: updated in place, with its video.
      const adoptedId = fromV1 && !clash ? ctx.adopted.commands.get(item.name) : undefined;
      const adoptedRule = adoptedId ? deps.rules.get(adoptedId) : null;
      // Looked at again: the rule may have been changed since the list was made.
      const whole = takeTheirs?.takesPlace === true && theirView?.editable === true && theirView.name === item.name;
      const mineRule = whole ? theirRule : null;
      const mineView = whole ? theirView : undefined;
      /** The word goes and the rule stays. A built-in's main name switches it off instead (below). */
      const loses = !whole && theirRule && !(takeTheirs?.builtIn && theirView?.name === item.name) ? theirRule : null;
      const mineAliases = (mineView?.aliases ?? []).filter((a) => !arriving.has(a));
      const wanted = [...mineAliases, ...item.aliases.filter((a) => a !== name && !arriving.has(a) && !mineAliases.includes(a) && !inUse(a))];
      const aliases = wanted.slice(0, MAX_ALIASES);
      for (const a of wanted.slice(MAX_ALIASES)) leave(`!${a}`, `A command can have at most ${MAX_ALIASES} other names.`, true);
      // S-13 "Or anyone with": the roles it had in Firebot, as made or matched above.
      const roles = [...new Set((item.roles ?? []).flatMap((key) => roleIds.get(key) ?? []))];
      const fromV1Now: ChatCommand = {
        id: mineRule?.id ?? adoptedRule?.id ?? newId(),
        name,
        aliases,
        reply: item.reply,
        permission: item.permission,
        ...(roles.length > 0 ? { roles } : {}),
        cooldownSeconds: item.cooldownSeconds,
        userCooldownSeconds: item.userCooldownSeconds,
        enabled: item.enabled && (!item.video || ctx.animations.has(item.video)),
        // Replace mine keeps what is attached to yours: its animation and sound. V1's plays its video.
        animation: mineView?.animation ?? (item.video ? (ctx.animations.get(item.video) ?? null) : null),
        sound: mineView?.sound ?? { source: "animation" },
        soundVolume: mineView?.soundVolume ?? 1,
        // Firebot's text to speech comes as a Read aloud step; otherwise Replace mine keeps yours.
        readAloud: item.readAloud ?? mineView?.readAloud ?? null,
        modsSkipCooldown: item.modsSkipCooldown,
        liveOnly: item.liveOnly,
        // Replace mine keeps your price (decision record 60).
        price: mineView?.price ?? null,
      };
      // One the streamer changed since the earlier import keeps what they changed (IMP5-4).
      const yours = adoptedRule ? ctx.adopted.yours.get(adoptedRule.id) : undefined;
      const kept = adoptedRule && yours ? keepYourCommand(fromV1Now, adoptedRule, yours.facts) : null;
      if (kept) changedHere.push(`your !${adoptedRule!.name} keeps the changes you made to it since it last came across`);
      if (kept === "all") {
        [adoptedRule!.name, ...readCommand(adoptedRule!, sharedCooldownsOf(adoptedRule!)).command.aliases].forEach((n) => taken.add(n));
        arrived.add(name);
        commandsIn++;
        continue;
      }
      const command = kept ?? fromV1Now;
      try {
        // The animation is the one on the streamer's own command, which may be of their own making.
        if (command.reply) parseCommand({ ...command, reply: command.reply.slice(0, 500) }, () => true);
      } catch (err) {
        leave(`!${item.name}`, err instanceof Error ? err.message : "It could not be added.", true);
        continue;
      }
      const parts = commandRuleParts({ ...command, reply: command.reply.slice(0, 500) }, shared);
      if (command.reply.length > 500 && parts.actions.type === "sequence") {
        parts.actions = {
          ...parts.actions,
          steps: parts.actions.steps.map((s) =>
            s.type === "action" && s.action === COMMAND_REPLY_ACTION ? { ...s, params: { ...s.params, text: command.reply } } : s,
          ),
        };
      }
      const meta = { tags: commandTags(mineRule?.meta.tags ?? [], command), description: mineRule?.meta.description || description };
      if (adoptedRule) {
        changeRule(adoptedRule, { id: adoptedRule.id, ...parts, meta });
      } else if (mineRule) {
        if (!takePlace(mineRule.id, `!${item.name}`)) continue;
        const change = { id: mineRule.id, ...parts, meta };
        changeRule(mineRule, change);
        placesTaken.push({ change, had: mineView?.aliases ?? [] });
        changedHere.push(`your !${name} has ${sourceName}'s reply and settings`);
      } else {
        if (commandCount >= MAX_COMMANDS) {
          leave(`!${item.name}`, `ShowSteward keeps at most ${MAX_COMMANDS} commands.`, true);
          continue;
        }
        if (loses) takenOff.set(loses.id, (takenOff.get(loses.id) ?? new Set()).add(item.name));
        const off = takeTheirs && !loses ? switchingOff(takeTheirs, item.name) : null;
        if (off) switchOff.push(off);
        ruleAdds.push({ id: command.id, ...parts, meta });
        commandCount++;
      }
      [name, ...command.aliases].forEach((n) => taken.add(n));
      arrived.add(name);
      commandsIn++;
      if (item.outcome === "changed") commandsChanged++;
    }
    // One that could not be added after all leaves the name where it was.
    for (const { change, had } of placesTaken) {
      const back = had.filter((a) => arriving.has(a) && !arrived.has(a));
      change.triggers = change.triggers.map((t) => (t.command ? { ...t, command: { ...t.command, aliases: [...t.command.aliases, ...back] } } : t));
    }
    for (const [id, lost] of takenOff) {
      const rule = deps.rules.get(id)!;
      const view = existingCommands.find((c) => c.id === id);
      // One whose place was taken has already let go of every name that arrived.
      if (replaced.has(id)) continue;
      const change = withoutWords(rule, lost);
      changeRule(rule, { id, ...change });
      const called = view?.builtIn ? `ShowSteward's !${view.name}` : view?.editable ? `your !${view.name}` : `your rule "${clip(rule.name, 60)}"`;
      const gone = andList([...lost].map((word) => `!${word}`));
      changedHere.push(change.triggers ? `${called} no longer answers to ${gone}` : `${called} is switched off`);
    }

    // ---- Counters ----
    const counterChanges: Work["counterChanges"] = [];
    const counterAdds: Work["counterAdds"] = [];
    const counterNames: string[] = [];
    const counterIds = new Set(deps.counters.list().map((c) => c.id));
    for (const item of incoming.counters) {
      if (item.outcome === "cant" || skipped(item.key, item.name, false)) continue;
      const clash = plan.clashes.get(item.key);
      const choice = choices.get(item.key);
      const name = clash && choice?.choice === "keep-both" ? choice.newName : item.name;
      const min = Math.min(item.min, item.value);
      const mine = clash && choice?.choice === "theirs" ? deps.counters.list().find((c) => c.id === clash.existingId) : undefined;
      if (mine) {
        if (!takePlace(mine.id, item.name)) continue;
        undo.changedCounters.push(JSON.parse(JSON.stringify(mine)) as unknown);
        counterChanges.push({ id: mine.id, min, value: item.value });
      } else {
        if (counterIds.size >= MAX_COUNTERS) {
          leave(item.name, `ShowSteward keeps up to ${MAX_COUNTERS} counters.`);
          continue;
        }
        const id = idFromName(name, counterIds);
        counterIds.add(id);
        // Its own command, made from its name, only while nothing else answers to it.
        const command = commandFromName(name);
        counterAdds.push({ id, name, value: item.value, min, command: command !== null && !inUse(command) });
        if (command) taken.add(command);
      }
      counterNames.push(name);
    }

    // ---- Timed messages ----
    let timedCount = deps.rules.list().filter((r) => r.kind === "timer").length;
    let timedIn = 0;
    let timedOff = 0;
    for (const item of incoming.timed) {
      if (item.outcome === "cant" || skipped(item.key, item.name, false)) continue;
      const clash = plan.clashes.get(item.key);
      const choice = choices.get(item.key);
      const theirRule = clash && choice?.choice === "theirs" && clash.existingId ? deps.rules.get(clash.existingId) : null;
      const plain = deps.commands.listTimedMessages().find((t) => t.id === theirRule?.id)?.editable === true;
      const mineRule = clash?.takesPlace && plain ? theirRule : null;
      const adoptedId = fromV1 && !clash ? ctx.adopted.timed.get(item.name) : undefined;
      const adoptedRule = adoptedId ? deps.rules.get(adoptedId) : null;
      const name = clash && choice?.choice === "keep-both" ? choice.newName : item.name;
      let timed: TimedMessage;
      try {
        timed = parseTimedMessage({
          id: mineRule?.id ?? adoptedRule?.id ?? newId(),
          name,
          enabled: item.enabled,
          messages: item.messages,
          intervalMinutes: item.intervalMinutes,
          minChatLines: item.minChatLines,
          onlyWhenLive: item.onlyWhenLive,
          atStreamStart: item.atStreamStart,
        });
      } catch (err) {
        leave(item.name, err instanceof Error ? err.message : "It could not be added.");
        continue;
      }
      const parts = { ...timedRuleParts(timed), meta: { tags: [...(mineRule?.meta.tags ?? [])], description: mineRule?.meta.description || description } };
      if (theirRule && !takePlace(theirRule.id, item.name)) continue;
      const yours = adoptedRule ? ctx.adopted.yours.get(adoptedRule.id) : undefined;
      const kept = adoptedRule && yours ? keepYourTimed(timed, adoptedRule, yours.facts) : null;
      if (kept) changedHere.push(`your "${clip(adoptedRule!.name, 60)}" keeps the changes you made to it since it last came across`);
      if (kept === "all") {
        timedIn++;
        if (!adoptedRule!.enabled) timedOff++;
        continue;
      }
      if (kept) {
        timed = kept;
        changeRule(adoptedRule!, { id: adoptedRule!.id, ...timedRuleParts(kept), meta: parts.meta });
      } else if (adoptedRule) {
        changeRule(adoptedRule, { id: adoptedRule.id, ...parts });
      } else if (mineRule) {
        changedHere.push(`your "${clip(item.name, 60)}" has ${sourceName}'s messages and times`);
        changeRule(mineRule, { id: mineRule.id, ...parts });
      } else {
        if (timedCount >= MAX_TIMED_MESSAGES) {
          leave(item.name, `ShowSteward keeps at most ${MAX_TIMED_MESSAGES} timed messages.`);
          continue;
        }
        if (theirRule) {
          changeRule(theirRule, { id: theirRule.id, enabled: false });
          changedHere.push(`your "${clip(item.name, 60)}" is switched off`);
        }
        ruleAdds.push({ id: timed.id, ...parts });
        timedCount++;
      }
      timedIn++;
      if (!timed.enabled) timedOff++;
    }

    // ---- Quotes ----
    let quotes: Quote[] | null = null;
    let quotesIn = 0;
    let quotesDetail = "With their numbers";
    if (incoming.quotes && incoming.quotes.quotes.length > 0 && !skipped(incoming.quotes.key, "Quotes", false)) {
      const before = quotesHere().quotes;
      const choice = choices.get(incoming.quotes.key)?.choice;
      let next: Quote[];
      if (before.length === 0 || choice === "theirs") next = incoming.quotes.quotes;
      else {
        let n = Math.max(0, ...before.map((q) => q.id));
        next = [...before, ...incoming.quotes.quotes.map((q) => ({ ...q, id: ++n }))];
        quotesDetail = "Numbered after yours";
      }
      undo.quotesBefore = before.map((q) => ({ ...q }));
      quotes = next.slice(0, 20_000);
      quotesIn = Math.min(incoming.quotes.quotes.length, quotes.length - (choice === "theirs" ? 0 : before.length));
    }

    // ---- Viewer points ----
    let currencies: Currency[] | null = null;
    let pointsIn: ImportRecord["points"] = null;
    let tookOver = false;
    const pointLines: DoneLine[] = [];
    const pointSummary: string[] = [];
    if (incoming.currencies.length > 0) {
      const before = pointsHere().currencies;
      let next: Currency[] = before.map((c) => ({ ...c, balances: [...c.balances] }));
      for (const item of incoming.currencies) {
        if (item.outcome === "cant" || skipped(item.key, item.name, false)) continue;
        const clash = plan.clashes.get(item.key);
        const choice = choices.get(item.key);
        const balances: KeptBalance[] = (item.balances ?? []).map((b) => ({
          userId: b.userId,
          login: b.login ?? "",
          name: b.name,
          points: b.points,
          lastHere: null,
          stream: null,
          change: 0,
          mod: false,
          sub: false,
        }));
        if (clash && choice?.choice === "theirs" && clash.existingId) {
          if (!takePlace(clash.existingId, item.name)) continue;
          next = next.map((c) => {
            if (c.id !== clash.existingId) return c;
            const theirs = new Map(balances.map((b) => [b.userId, b] as const));
            const merged = [...c.balances.filter((b) => !theirs.has(b.userId)), ...balances];
            return { ...c, earn: { ...c.earn, amount: item.earn.amount, everyMinutes: item.earn.everyMinutes }, balances: merged };
          });
        } else {
          if (next.length >= 10) {
            leave(item.name, "ShowSteward keeps up to 10 kinds of viewer points.");
            continue;
          }
          const name = clash && choice?.choice === "keep-both" ? choice.newName : item.name;
          const only = next.length === 1 ? next[0] : undefined;
          if (only && !clash && !tookOver && only.balances.every((b) => b.points === 0)) {
            tookOver = true;
            // A new copy's Coins, which nobody has any of yet, becomes Firebot's currency: it keeps !points.
            next = [{ ...only, name, earn: { ...only.earn, amount: item.earn.amount, everyMinutes: item.earn.everyMinutes }, balances }];
          } else next.push({ ...newCurrency(currencyIdFromName(name, new Set(next.map((c) => c.id))), name, false, item.earn), balances });
        }
        pointsIn ??= { currency: item.name.slice(0, 40), viewers: balances.length, watch: { ...item.earn } };
        const viewers = item.balances === null ? "" : ` for ${plural(item.balances.length, "viewer", "viewers")}`;
        pointLines.push({
          kind: "points",
          title: `${item.name}${viewers}`,
          detail: `${item.earn.amount} every ${plural(item.earn.everyMinutes, "minute", "minutes")} watched`,
        });
        pointSummary.push(`${item.name}${viewers}`);
      }
      if (pointLines.length > 0) {
        undo.currenciesBefore = before.map((c) => JSON.parse(JSON.stringify(c)) as unknown);
        currencies = next;
      }
    }

    // ---- Alerts ----
    const alerts: Work["alerts"] = [];
    let alertsIn = 0;
    let alertsOn = 0;
    let alertTypes = 0;
    let alertTypesOn = 0;
    const snapped = new Set<string>();
    // From V1: each alert plays the sound of the set it is copied from.
    const setFrom = fromV1 ? (params.v1?.setFrom ?? null) : null;
    for (const a of incoming.alerts) {
      if (a.targets.length === 0) {
        leave(`${a.theirs} alert`, "No matching alert.");
        continue;
      }
      const enabled = alertChoices.get(a.key) ?? a.enabled;
      for (const type of a.targets) {
        let rows = deps.alerts.list().alerts.filter((r) => r.type === type);
        if (rows.some((r) => r.builtIn)) rows = rows.filter((r) => r.builtIn);
        for (const row of rows) {
          const rule = deps.rules.get(row.id);
          if (rule && !snapped.has(row.id)) undo.changedRules.push(ruleSnapshot(rule));
          snapped.add(row.id);
        }
        const sound = setFrom ? (setAnimationFor(setFrom, type)?.sound ?? null) : null;
        alerts.push({ type, enabled, words: a.words, silent: a.silent === true, sound, ids: rows.map((r) => r.id) });
        alertTypes++;
        if (enabled) alertTypesOn++;
      }
      alertsIn++;
      if (enabled) alertsOn++;
    }

    // ---- What comes in ----
    if (commandsIn > 0) {
      const on = [...ruleAdds, ...ruleChanges].filter((r) => r.kind === "command" && r.enabled === true).length;
      const withVideo = incoming.commands.filter((c) => c.video && ctx.animations.has(c.video)).length;
      const detail = fromV1
        ? [
            withVideo > 0 ? `${on} on and ${commandsIn - on} off, as in V1` : "They come switched off, with no animation: V1's videos weren't found",
            ...(withVideo > 0 ? ["each plays its video"] : []),
            ...renames.slice(0, 3).map((r) => `V1's ${r.replace(" kept as ", " is now ")}`),
          ]
        : [commandsChanged > 0 ? `${commandsChanged} with a change` : "As they were", ...renames.slice(0, 3)];
      lines.push({ kind: "command", title: plural(commandsIn, "command", "commands"), detail: clip(detail.join(" · "), 600) });
      summary.push(fromV1 && withVideo > 0 ? `${plural(commandsIn, "command", "commands")} with their videos` : plural(commandsIn, "command", "commands"));
    }
    if (timedIn > 0) {
      const detail =
        timedOff === 0
          ? "Start switched on, as they were"
          : timedOff === timedIn
            ? "Start switched off, as they were"
            : `${timedIn - timedOff} on and ${timedOff} off, as they were`;
      const names = andList(incoming.timed.filter((t) => t.outcome !== "cant").map((t) => t.name));
      lines.push({ kind: "timed", title: plural(timedIn, "timed message", "timed messages"), detail: fromV1 ? names : detail });
      summary.push(plural(timedIn, "timed message", "timed messages"));
    }
    if (counterNames.length > 0) {
      lines.push({ kind: "counter", title: plural(counterNames.length, "counter", "counters"), detail: clip(andList(counterNames), 600) });
      summary.push(plural(counterNames.length, "counter", "counters"));
    }
    if (quotesIn > 0) {
      lines.push({ kind: "quotes", title: plural(quotesIn, "quote", "quotes"), detail: quotesDetail });
      summary.push(plural(quotesIn, "quote", "quotes"));
    }
    lines.push(...pointLines.slice(0, 3));
    summary.push(...pointSummary);
    if (rolesMade.length > 0) {
      const names = rolesMade.map((r) => r.name);
      const withPeople = gives.length > 0 ? ", with who is in them in Firebot" : "";
      lines.push({ kind: "roles", title: plural(names.length, "role", "roles"), detail: clip(`${andList(names)}, in Viewers${withPeople}`, 600) });
      summary.push(plural(names.length, "role", "roles"));
    }
    if (alertsIn > 0 && !fromV1)
      lines.push({ kind: "alert", title: plural(alertsIn, "alert", "alerts"), detail: `${alertsOn} on, ${alertsIn - alertsOn} off` });
    if (fromV1) {
      // V1's own things that never come (W-25 "Left behind").
      if (incoming.alerts.length > 0) leave("V1's whoosh", "Alerts use ShowSteward's own sounds.");
      leave("The CHAT sign and frame", "Chat has ShowSteward's own look, where V1's chat was.");
      leave("Music settings", "Set up in the Music step, or in Studio › Music.");
    }
    if (changedHere.length > 0) lines.push({ kind: "note", title: "What changed in yours", detail: clip(capital(changedHere.join(" · ")), 600) });

    undo.addedRules = ruleAdds.map((r) => r.id);
    undo.addedCounters = counterAdds.map((c) => c.id);
    undo.switchedOff = switchOff.map((o) => o.undoId);
    return {
      counterChanges,
      counterAdds,
      switchOff,
      ruleChanges,
      ruleAdds,
      quotes,
      currencies,
      pointsIn,
      roles: rolesMade,
      gives,
      alerts,
      undo,
      left,
      lines,
      summary,
      counts: { commands: commandsIn, timed: timedIn, counters: counterNames.length, quotes: quotesIn, alerts: alertsIn, roles: rolesMade.length },
      alertTypes: { all: alertTypes, on: alertTypesOn },
    };
  }

  /** A rule that has lost some of its words. One that nothing else starts is switched off, and keeps them for when it is wanted again. */
  function withoutWords(rule: Rule, lost: ReadonlySet<string>): Pick<Partial<Rule>, "name" | "kind" | "enabled" | "triggers"> {
    const triggers = rule.triggers.flatMap((t) => {
      if (!t.command) return [t];
      const [name, ...aliases] = [t.command.name, ...t.command.aliases].filter((word) => !lost.has(word));
      return name === undefined ? [] : [{ ...t, command: { ...t.command, name, aliases } }];
    });
    if (triggers.length === 0) return { enabled: false };
    const command = triggers.find((t) => t.command)?.command;
    return {
      triggers,
      kind: rule.kind === "command" && !command ? "custom" : rule.kind,
      name: command && lost.has(rule.name.replace(/^!/, "")) ? `!${command.name}` : rule.name,
    };
  }

  /** "Use Firebot's" over something that isn't a command of the streamer's own: what has the word lets go of it. */
  function switchingOff(clash: PlanClash, word: string): Work["switchOff"][number] | null {
    const id = clash.existingId;
    if (!id) return null;
    if (clash.what === "counter") return { undoId: `counter:${id}`, run: () => deps.counters.update(id, { chat: { enabled: false } }) };
    if (clash.what === "builtin") {
      const { builtins } = deps;
      const builtin = builtins?.list().commands.find((c) => c.id === id);
      if (!builtins || !builtin?.enabled) return null;
      if (word === id) return { undoId: `builtin:${id}`, run: () => builtins.save({ id: builtin.id, enabled: false }) };
      const without = (): string[] =>
        builtins
          .list()
          .commands.find((c) => c.id === id)!
          .aliases.filter((a) => a !== word);
      return { undoId: `builtin:${id}:${word}`, run: () => builtins.save({ id: builtin.id, aliases: without() }) };
    }
    return deps.rules.get(id)?.enabled ? { undoId: id, run: () => deps.rules.setEnabled(id, false) } : null;
  }

  /** Does the work. Each part is in `work.undo` before it is done; `record` saves what could not be known until now. */
  async function carryOut(work: Work, record: () => Promise<void>): Promise<void> {
    for (const off of work.switchOff) await off.run();
    // Counters before the commands, so the commands' {counter_...} have them.
    for (const c of work.counterChanges) {
      await deps.counters.update(c.id, { min: c.min });
      await deps.counters.set(c.id, c.value, { via: "window" });
    }
    for (const { command, ...counter } of work.counterAdds) await deps.counters.create({ ...counter, chat: { enabled: command } });
    // The roles before the commands that pick them.
    if (work.roles.length > 0) {
      const now = deps.settings.get(ownRolesArea).roles;
      const adding = work.roles.filter((r) => !now.some((n) => n.id === r.id));
      // Checked again as they are written (VIEW5-6): one made in Viewers meanwhile would otherwise be dropped unseen.
      const clash = adding.find((r) => now.some((n) => sameRoleName(n.name, r.name)));
      if (clash)
        throw new Error(`A role called ${clash.name} was made in Viewers while this was coming across. Read the settings again, then bring them across.`);
      if (now.length + adding.length > REGULARS_LIMITS.roles)
        throw new Error(
          `Roles were made in Viewers while this was coming across, and there is no room for ${andList(adding.map((r) => r.name))}. Read the settings again, then bring them across.`,
        );
      await deps.settings.set(ownRolesArea, { roles: [...now, ...adding] });
    }
    if (work.gives.length > 0) await giveRoles(work, record);
    if (work.ruleChanges.length > 0) await deps.rules.updateMany(work.ruleChanges);
    if (work.ruleAdds.length > 0) await deps.rules.addMany(work.ruleAdds);
    // Into the book every reader looks at (the signed-in channel's); the other channels' books stay as they are.
    if (work.quotes) {
      // A quote added in chat while this was coming across is kept, numbered after (QUOTE5-2): read as it is written.
      const seen = new Set((work.undo.quotesBefore ?? []).map(quoteKey));
      const quotes = work.quotes;
      // Read and written with nothing between (lesson 18).
      const here = quotesHere();
      const since = here.quotes.filter((q) => !seen.has(quoteKey(q)));
      let n = Math.max(0, ...quotes.map((q) => q.id));
      await deps.settings.set(quotesArea, { ...here, quotes: [...quotes, ...since.map((q) => ({ ...q, id: ++n }))].slice(0, 20_000) });
    }
    if (work.currencies) await deps.settings.set(viewerPointsArea, { ...pointsHere(), currencies: work.currencies });
    for (const a of work.alerts) {
      let ids = a.ids;
      if (ids.length === 0) {
        // A kind the streamer has deleted, unless the same kind has just been made.
        const made = deps.alerts.list().alerts.filter((r) => r.type === a.type && work.undo.addedRules.includes(r.id));
        ids = made.map((r) => r.id);
      }
      if (ids.length === 0) {
        const made = await deps.alerts.save({ type: a.type, enabled: a.enabled });
        work.undo.addedRules.push(made.id);
        await record();
        ids = [made.id];
      }
      for (const id of ids) {
        const change = {
          id,
          enabled: a.enabled,
          ...(a.silent ? { sound: { source: "none" as const } } : a.sound ? { sound: { source: "library" as const, id: a.sound } } : {}),
        };
        try {
          await deps.alerts.save(a.words ? { ...change, mainLine: a.words } : change);
        } catch (err) {
          if (isNotSaved(err)) throw err;
          // Words this alert can't show: ShowSteward's own words are kept.
          await deps.alerts.save(change).catch((again: unknown) => {
            if (isNotSaved(again)) throw again;
          });
        }
      }
    }
  }

  /**
   * Gives each role to who is in it in Firebot (VIEW5-1), in the signed-in channel's Viewers. Somebody not kept there yet
   * is added with nothing but the role. Who was given what is in the record first, so taking it out takes only those.
   */
  async function giveRoles(work: Work, record: () => Promise<void>): Promise<void> {
    const channel = deps.channel?.() ?? null;
    if (!channel) return;
    const giving = (records: ViewerRecords): { channels: ViewerRecords["channels"]; gave: GaveRole[]; full: number } => {
      const at = records.channels.findIndex((c) => c.channel === channel);
      const kept = records.channels[at];
      const people = new Map((kept?.people ?? []).map((p) => [p.id, p] as const));
      const gave: GaveRole[] = [];
      let full = 0;
      for (const g of work.gives) {
        const entry: GaveRole = gave.find((e) => e.role === g.role) ?? { channel, role: g.role, people: [], made: [] };
        for (const m of g.people) {
          const was = people.get(m.id);
          if (was && (was.roles.includes(g.role) || was.roles.length >= REGULARS_LIMITS.roles)) continue;
          if (!was && people.size >= REGULARS_LIMITS.people) {
            full++;
            continue;
          }
          const person = was ?? bareViewer(m);
          people.set(m.id, { ...person, roles: [...person.roles, g.role] });
          entry.people.push(m.id);
          if (!was) entry.made.push(m.id);
        }
        if (entry.people.length > 0 && !gave.includes(entry)) gave.push(entry);
      }
      const book = { channel, startedAt: kept?.startedAt ?? deps.clock.now().getTime(), ...kept, people: [...people.values()] };
      const channels = at >= 0 ? records.channels.map((c, i) => (i === at ? book : c)) : [...records.channels, book];
      return { channels, gave, full };
    };
    // In the record before anything changes (lesson 7).
    const planned = giving(deps.settings.get(viewerRecordsArea)).gave;
    if (planned.length === 0) return;
    work.undo.gaveRoles = planned;
    await record();
    // Read and written with nothing between (lesson 18), once Viewers has saved what it holds in memory.
    await deps.flushViewers?.();
    const records = deps.settings.get(viewerRecordsArea);
    const { channels, gave, full } = giving(records);
    work.undo.gaveRoles = gave;
    await deps.settings.set(viewerRecordsArea, { ...records, channels });
    if (full > 0)
      work.left.push({
        name: `${plural(full, "person", "people")} in your roles`,
        mono: false,
        why: `Viewers keeps at most ${thousands(REGULARS_LIMITS.people)} people for a channel, and it is full.`,
      });
  }

  const BUSY = "Something is still coming across. Wait for it to finish, then try again.";
  /** The import under way: one at a time, and the record of the one before it. */
  let applying: { session: string; before: ImportRecord | null; earlier: readonly ImportEarlier[]; result: Promise<ImportRecordView> } | null = null;
  /** Saves the last import's record; the earlier ones stay as they are unless given. */
  const saveLast = (last: ImportRecord | null, earlier: readonly ImportEarlier[] = deps.settings.get(settingsImportArea).earlier): Promise<void> =>
    deps.settings.set(settingsImportArea, { ...deps.settings.get(settingsImportArea), last, earlier: [...earlier] });
  let undoing: Promise<{ removed: number; message: string }> | null = null;
  /** "Place them" or "Hide V1's sources" under way: they change the record too, so nothing else may meanwhile (IMP5-9). */
  let finishing: Promise<unknown> | null = null;
  /** Putting OBS back after a take-out, when it connects: one at a time. */
  let obsRunning = false;
  const busy = (): boolean => applying !== null || undoing !== null || finishing !== null;
  async function finish<T>(run: () => Promise<T>): Promise<T> {
    if (busy()) return fail(BUSY);
    const result = run();
    finishing = result;
    try {
      return await result;
    } finally {
      finishing = null;
    }
  }

  /**
   * What a take-out left for OBS to do (closed then, or it refused some), kept apart from the last import's record so a
   * new import doesn't lose it (IMP5-6), and done when OBS next connects (IMP5-5).
   */
  const waitForObs = (obs: ObsWaiting | null): Promise<void> => {
    if (!obs) return Promise.resolve();
    const area = deps.settings.get(settingsImportArea);
    return deps.settings.set(settingsImportArea, { ...area, obsWaiting: [...(area.obsWaiting ?? []), obs].slice(-20) });
  };

  /**
   * Brings a read in, once: pressing again while it runs, or after it, gives the same answer. The
   * record "Take it all out again" needs is saved before the first change. When something can't be
   * saved, everything is put back and the record of the import before it stands.
   */
  async function apply(params: SettingsImportApply): Promise<ImportRecordView> {
    if (applying) return applying.session === params.session ? applying.result : fail(BUSY);
    if (undoing || finishing) return fail(BUSY);
    if (!session || session.id !== params.session) return fail("Read the settings again: ShowSteward no longer has what it read.");
    if (session.done) return session.done;
    const current = session;
    const { last: before, earlier: earlierBefore } = deps.settings.get(settingsImportArea);
    const result = bringIn(current, params, before, earlierBefore);
    applying = { session: current.id, before, earlier: earlierBefore, result };
    try {
      current.done = await result;
      return current.done;
    } finally {
      applying = null;
    }
  }

  async function bringIn(
    current: Session,
    params: SettingsImportApply,
    before: ImportRecord | null,
    earlierBefore: readonly ImportEarlier[],
  ): Promise<ImportRecordView> {
    const { incoming, plan } = current;
    const fromV1 = incoming.source === "v1" ? current.v1 : null;
    // An earlier import from V1 that can still be taken out: this one updates its commands in place, and its record joins this one's.
    // One in another profile stays as it is there, so this is a record of its own.
    const earlier = fromV1 && before?.source === "v1" && !before.undone && otherProfile(before) === null ? before : null;
    const adoptedNow = earlier ? adopted() : NO_ADOPTED;
    // The one before stays in when this one doesn't take its place: kept as words, so the summaries name it too.
    const earlierNow: ImportEarlier[] =
      before && !before.undone && !earlier
        ? [{ source: before.source, at: before.at, from: before.from, summary: before.summary }, ...earlierBefore].slice(0, IMPORT_EARLIER_KEPT)
        : [...earlierBefore];
    const undo: ImportUndo = {
      addedRules: [],
      changedRules: [],
      switchedOff: [],
      addedCounters: [],
      changedCounters: [],
      quotesBefore: null,
      currenciesBefore: null,
      addedRoles: [],
      ...(fromV1 && v1 ? { v1: emptyV1Undo(deps.v1!.overlayTheme.get().theme, deps.alerts.list().set) } : {}),
    };
    const animations = fromV1 && v1 && fromV1.parts.commands ? v1.animationIds(fromV1.videos) : new Map<string, string>();
    // The balances as they are now, not as last saved (PTS5-14).
    await deps.flushPoints?.();
    // Worked out before anything changes: a name chosen that can't be used stops it here.
    const work = workOut(current, params, { undo, animations, adopted: adoptedNow });
    const backup = params.from === "studio";
    if (backup) await deps.settings.backupNow("pre-import");
    const started: ImportRecord = {
      source: incoming.source,
      at: deps.clock.now().getTime(),
      channel: deps.channel?.() ?? null,
      profile: deps.profiles?.().current ?? null,
      from: params.from,
      lines: [{ kind: "note", title: "It stopped part-way", detail: "Take it all out again, then bring it across once more." }],
      leftBehind: [],
      summary: "it stopped part-way, so only some of it may be here",
      backup,
      undone: false,
      undo,
      listText: listText(plan.preview, current.readAt, { leftBehind: work.left }).slice(0, 1_000_000),
    };
    const record = (): Promise<void> => saveLast(started, earlierNow);
    let finished: ImportRecord;
    let placeProblem: string | null = null;
    try {
      await record();
      // The animations first: the commands play them.
      if (v1 && undo.v1 && fromV1 && animations.size > 0) await v1.makeAnimations(fromV1.videos, animations, undo.v1, record);
      await carryOut(work, record);
      if (v1 && undo.v1 && fromV1) placeProblem = await bringInV1(current, params, undo, record);
      const merged = earlier ? joined(undo, earlier.undo, adoptedNow.ids) : undo;
      const { lines, summary } = fromV1 ? v1Lines(work, merged, placeProblem !== null) : { lines: work.lines, summary: work.summary };
      // One the streamer had changed keeps the marks it had, so a take-out still sees it as theirs (IMP5-4).
      const yoursBefore: Record<string, string> = {};
      for (const [id, y] of adoptedNow.yours) {
        yoursBefore[`added:${id}`] = y.added;
        if (y.facts !== undefined) yoursBefore[`facts:${id}`] = y.facts;
      }
      finished = {
        ...started,
        lines: lines.slice(0, 10),
        leftBehind: work.left.slice(0, 2000),
        summary: clip(andList(summary), 400),
        undo: { ...merged, after: { ...marksOf(merged, deps), ...(v1 && merged.v1 ? v1.marks(merged.v1) : {}), ...yoursBefore } },
        points: work.pointsIn,
      };
      await saveLast(finished, earlierNow);
    } catch (err) {
      return putBack(err, undo, before, earlierBefore);
    }
    log.info("settings brought across", { source: incoming.source, from: params.from, ...work.counts, placeProblem: placeProblem !== null });
    const view = recordView(finished);
    return placeProblem
      ? { ...view, lines: [...view.lines.slice(0, 9), { kind: "note", title: "Not every scene was placed", detail: clip(placeProblem, 600) }] }
      : view;
  }

  /** V1's waits, set, theme and places, after its commands and alerts. Returns why the places could not all be made. */
  async function bringInV1(current: Session, params: SettingsImportApply, undo: ImportUndo, record: () => Promise<void>): Promise<string | null> {
    const { incoming } = current;
    const parts = current.v1!.parts;
    const own = undo.v1!;
    if (parts.commands && incoming.v1 && incoming.commands.length > 0) {
      const { sharedCooldownSeconds, sharedUserCooldownSeconds } = deps.commands.settings();
      own.sharedBefore = { sharedCooldownSeconds, sharedUserCooldownSeconds };
      await record();
      await deps.commands.saveSettings({ sharedCooldownSeconds: incoming.v1.waits.any, sharedUserCooldownSeconds: incoming.v1.waits.each });
    }
    if (parts.alerts && incoming.alerts.length > 0)
      await v1!.makeSetAndTheme(params.v1?.setName.trim() || "Intermission", params.v1?.setFrom ?? "marquee", own, record);
    if (!parts.places) return null;
    const places = params.v1?.places;
    if (!places) {
      own.places = "later";
      await record();
      return null;
    }
    try {
      return await v1!.place(places.read, places.scenes, own, record);
    } catch (err) {
      // The rest has come in: the places can be made later (S-25 "Place them").
      if (own.layouts.length === 0) own.places = "later";
      await record();
      return err instanceof Error ? err.message : String(err);
    }
  }

  /** This import's record joined with an earlier one from V1 that it built on: taking it out takes both out. */
  function joined(undo: ImportUndo, before: ImportUndo, adoptedIds: ReadonlySet<string>): ImportUndo {
    const changed = [...before.changedRules];
    const seen = new Set(changed.map((r) => (r as Rule).id));
    for (const r of undo.changedRules) {
      const id = (r as Rule).id;
      // The earlier import added these: taking it out removes them.
      if (adoptedIds.has(id) || seen.has(id)) continue;
      changed.push(r);
      seen.add(id);
    }
    const a = before.v1;
    const b = undo.v1;
    const v1Joined =
      a && b
        ? {
            ...b,
            assets: [...a.assets, ...b.assets],
            animations: [...a.animations, ...b.animations],
            videos: { count: a.videos.count + b.videos.count, bytes: a.videos.bytes + b.videos.bytes },
            set: b.set ?? a.set,
            theme: b.theme ?? a.theme,
            // A second set and theme don't take the first's place in the record: both come out (IMP5-2).
            earlier: [...(a.earlier ?? []), ...[{ set: b.set ? a.set : null, theme: b.theme ? a.theme : null }].filter((e) => e.set || e.theme)],
            themeBefore: a.themeBefore,
            alertSetBefore: a.alertSetBefore,
            sharedBefore: a.sharedBefore ?? b.sharedBefore,
            layouts: [...a.layouts, ...b.layouts],
            // The earliest "before" for each scene: the layout it had before V1 first came across (IMP5-3).
            scenesBefore: [...a.scenesBefore, ...b.scenesBefore.filter((s) => !a.scenesBefore.some((e) => e.uuid === s.uuid))],
            overlayAdded: [...a.overlayAdded, ...b.overlayAdded],
            hidden: [...a.hidden, ...b.hidden],
          }
        : (b ?? a);
    return {
      addedRules: [...new Set([...before.addedRules, ...undo.addedRules])],
      changedRules: changed,
      switchedOff: [...new Set([...before.switchedOff, ...undo.switchedOff])],
      addedCounters: [...new Set([...before.addedCounters, ...undo.addedCounters])],
      changedCounters: [...before.changedCounters, ...undo.changedCounters],
      quotesBefore: before.quotesBefore ?? undo.quotesBefore,
      currenciesBefore: before.currenciesBefore ?? undo.currenciesBefore,
      addedRoles: [...new Set([...before.addedRoles, ...undo.addedRoles])],
      ...(before.gaveRoles || undo.gaveRoles ? { gaveRoles: [...(before.gaveRoles ?? []), ...(undo.gaveRoles ?? [])] } : {}),
      ...(v1Joined ? { v1: v1Joined } : {}),
    };
  }

  /** W-25's lines for V1: the commands, the videos, the timed messages, the set and the layouts. */
  function v1Lines(work: Work, undo: ImportUndo, placeFailed = false): { lines: DoneLine[]; summary: string[] } {
    const own = undo.v1;
    const lines: DoneLine[] = [];
    const summary = [...work.summary];
    for (const line of work.lines) {
      lines.push(line);
      if (line.kind === "command" && own && own.videos.count > 0)
        lines.push({
          kind: "video",
          title: `${plural(own.videos.count, "video", "videos")} copied`,
          detail: `${megabytes(own.videos.bytes)}, in your media library · V1 keeps its own`,
        });
    }
    const at = lines.findIndex((l) => l.kind === "note");
    const more: DoneLine[] = [];
    if (own?.set) {
      more.push({
        kind: "set",
        title: clip(`Alert set: ${own.set.name}`, 120),
        detail: `${plural(work.alertTypes.on, "alert", "alerts")} on, with ShowSteward's own animations and sounds`,
      });
      summary.push(`the ${own.set.name} alert set and theme`);
    }
    const placed = own ? layoutsLine(own, placeFailed) : null;
    if (placed) more.push(placed);
    lines.splice(at < 0 ? lines.length : at, 0, ...more);
    return { lines, summary };
  }

  /** W-25's layouts line: "Layouts for 4 scenes", or "Not placed yet". `failed`: OBS refused some of it (the note below says why). */
  function layoutsLine(own: V1Undo, failed = false): DoneLine | null {
    if (own.places === "later") return { kind: "layouts", title: "Layouts for your scenes", detail: "Not placed yet" };
    if (own.places !== "placed") return null;
    const scenes = own.layouts.flatMap((l) => l.scenes);
    const added = [...new Set(own.overlayAdded.map((o) => o.sceneName))];
    const own61 = deps.v1?.overlay.saved().perLayout === true;
    const overlay =
      own61 && !failed
        ? "each layout's source is in its scenes"
        : added.length === scenes.length
          ? scenes.length === 1
            ? "the overlay is in it"
            : `the overlay is in all ${scenes.length}`
          : added.length > 0
            ? `the overlay was added to ${andList(added)}`
            : failed
              ? "the overlay isn't in them yet"
              : "the overlay was in them already";
    return {
      kind: "layouts",
      title: `Layouts for ${plural(scenes.length, "scene", "scenes")}`,
      detail: clip([...(own.moved ? [own.moved] : [andList(scenes)]), overlay].join(" · "), 600),
    };
  }

  /** Takes a record out: V1's look and alerts' set first, then the rules and the rest, then what V1 made. */
  async function takeOutRecord(undo: ImportUndo): Promise<TakenOut & { obs: ObsWaiting | null; obsProblem: string | null; obsLater: boolean }> {
    if (v1 && undo.v1) await v1.beforeTakeOut(undo.v1, undo.after);
    const out = await takeOut(undo, deps);
    if (!v1 || !undo.v1) return { ...out, obs: null, obsProblem: null, obsLater: false };
    const own = await v1.takeOut(undo.v1, undo.after, { kept: out.kept, going: new Set(out.gone), added: new Set(undo.addedRules) });
    return { ...out, removed: out.removed + own.removed, obs: own.obs, obsProblem: own.obsProblem, obsLater: own.obsLater };
  }

  /** Something couldn't be saved: everything goes back as it was, and this says why. */
  async function putBack(cause: unknown, undo: ImportUndo, before: ImportRecord | null, earlierBefore: readonly ImportEarlier[]): Promise<never> {
    log.error("settings could not be brought across; putting everything back", { error: cause instanceof Error ? cause.message : String(cause) });
    try {
      const out = await takeOutRecord(undo);
      await saveLast(before, earlierBefore).catch((err: unknown) => {
        if (!isNotSaved(err)) throw err;
      });
      await waitForObs(out.obs).catch((err: unknown) => {
        if (!isNotSaved(err)) throw err;
      });
    } catch (err) {
      // The record stays, so "Take it all out again" is there; this read can't be used again.
      log.error("not everything could be put back", { error: err instanceof Error ? err.message : String(err) });
      session = null;
      return fail('It stopped part-way, and not everything could be put back. Use "Take it all out again", then read the settings again.');
    }
    if (isNotSaved(cause)) return fail("It couldn't all be saved, so nothing was brought across. Check there is space on the disk, then try again.");
    const why = cause instanceof Error && cause.message ? clip(cause.message, 250).replace(/([^.!?…])$/, "$1.") : "Something went wrong.";
    return fail(`Nothing was brought across. ${why}`);
  }

  async function undoLast(): Promise<{ removed: number; message: string }> {
    if (applying || finishing) return fail(BUSY);
    undoing ??= undoOnce().finally(() => (undoing = null));
    return undoing;
  }

  async function undoOnce(): Promise<{ removed: number; message: string }> {
    const saved = deps.settings.get(settingsImportArea).last;
    if (!saved || saved.undone) return fail("There is nothing to take out: the last import has already gone.");
    onlyHere(saved);
    // A copy all the way down: the saved record is frozen, and taking V1's import out notes what waits for OBS.
    const record: ImportRecord = { ...saved, undo: structuredClone(saved.undo) };
    // S-30-v1-out: "A backup is taken first, as when it came in."
    if (record.backup) await deps.settings.backupNow("pre-import");
    const out = await takeOutRecord(record.undo);
    await saveLast({ ...record, undone: true }).catch((err: unknown) => {
      if (!isNotSaved(err)) throw err;
      out.notSaved = true;
    });
    await waitForObs(out.obs).catch((err: unknown) => {
      if (!isNotSaved(err)) throw err;
      out.notSaved = true;
    });
    // What was read can be brought across again now.
    if (session) session.done = null;
    const source = IMPORT_SOURCE_NAMES[record.source];
    log.info("an import was taken out again", { source: record.source, removed: out.removed, kept: out.kept.length });
    const message = undoneMessage(source, out);
    // The layouts' own sources wait for OBS in the scene layouts; the import's own OBS work in `obs`.
    if (!out.obs && !out.obsLater) return { removed: out.removed, message };
    // OBS isn't back as it was yet: the screen says so, and why (IMP5-5).
    const obs = out.obsProblem
      ? `OBS isn't all back as it was yet: ${clip(out.obsProblem, 200).replace(/([^.!?…])$/, "$1.")} ShowSteward tries again when OBS next connects.`
      : "OBS is put back as it was when it next connects.";
    return { removed: out.removed, message: `${message} ${obs}` };
  }

  function undoneMessage(source: string, { kept, notSaved }: TakenOut): string {
    const gone = `What came across from ${source} has been taken out`;
    const all = kept.map((k) => k.name);
    const names = all.length > 4 ? [...all.slice(0, 3), `${all.length - 3} more`] : all;
    const message =
      kept.length === 0
        ? `${gone}, and anything it changed is back as it was.`
        : `${gone}. What you have changed since is left as you have it: ${clip(andList(names), 160)}.`;
    return notSaved ? `${message} It isn't on the disk yet, and ShowSteward keeps trying.` : message;
  }

  // "Switch to Intermission" after the import: the take-out goes back to the look and alert set in use at the switch,
  // not those of the import's day (IMP5-8, lesson 98). The theme is saved before its set is used, so the alerts'
  // set here is still the one before the switch.
  function followTheme(): () => void {
    const theme = deps.v1?.overlayTheme;
    if (!theme?.subscribe) return () => undefined;
    let themeWas = theme.get().theme;
    return theme.subscribe((settings) => {
      const was = themeWas;
      themeWas = settings.theme;
      if (was !== settings.theme && !busy()) noteSwitch(was, settings.theme);
    });
  }

  function noteSwitch(was: string, to: string): void {
    if (!v1) return;
    const saved = deps.settings.get(settingsImportArea).last;
    const own = saved && saved.source === "v1" && !saved.undone ? saved.undo.v1 : undefined;
    if (!saved || !own || otherProfile(saved) !== null) return;
    const themes = v1.themesOf(own).map((t) => t.id);
    if (!themes.includes(to) || themes.includes(was)) return;
    const setNow = deps.alerts.list().set;
    const ours = v1.setsOf(own).some((s) => s.id === setNow);
    const record: ImportRecord = { ...saved, undo: { ...saved.undo, v1: { ...own, themeBefore: was, alertSetBefore: ours ? own.alertSetBefore : setNow } } };
    void saveLast(record).catch((err: unknown) => {
      log.warn("the look before the switch to the import's theme could not be noted", { error: err instanceof Error ? err.message : String(err) });
    });
  }

  return {
    async detect() {
      const v1 = deps.v1ConfigFile;
      let found = false;
      let changedAt: number | null = null;
      if (v1) {
        try {
          const info = await stat(v1);
          found = info.isFile();
          changedAt = found ? Math.round(info.mtimeMs) : null;
        } catch {
          found = false;
        }
      }
      const program = programOf(await findV1Videos(deps.v1ProgramDir ?? null));
      return { firebotOpen: await firebotOpen(), v1: { found, file: v1, changedAt, program } };
    },

    async read(params) {
      // The balances as they are now: a currency with points earned in the last few seconds isn't taken for empty (PTS5-14).
      await deps.flushPoints?.();
      const videos =
        params.source === "v1" && params.parts.commands ? await findV1Videos(params.folder ?? deps.v1ProgramDir ?? null) : await findV1Videos(null);
      const incoming = params.source === "firebot" ? await readFirebot(params) : await readV1(params, videos);
      const id =
        newId()
          .replace(/[^A-Za-z0-9_-]/g, "")
          .slice(0, 64) || "session";
      const earlier = incoming.source === "v1" ? adopted() : NO_ADOPTED;
      const skip = earlier.ids;
      // A command the earlier import kept as another name keeps that name: it is updated, not asked about again.
      if (earlier.renamed.size > 0)
        incoming.commands = incoming.commands.map((c) => {
          const now = earlier.renamed.get(c.name);
          return now ? { ...c, name: now } : c;
        });
      incoming.commands = leaveOutOthersWords(incoming.commands);
      const plan = buildPlan(incoming, existing(skip), { session: id });
      if (params.source === "v1") {
        const withAlerts = params.parts.alerts && incoming.alerts.length > 0 && v1 !== null;
        plan.preview.v1 = {
          program: programOf(v1 ? videos : { found: false, folder: videos.folder, archive: null, videos: [], bytes: 0 }),
          set: withAlerts ? { name: v1.freeSetName("Intermission"), from: "marquee" } : null,
          theme: withAlerts ? { name: v1.freeThemeName("Intermission") } : null,
          places: params.parts.places && v1 !== null,
          who: clip(incoming.v1?.who ?? "", 600),
          waits: incoming.v1?.waits ?? { any: 15, each: 60 },
        };
      }
      session = {
        id,
        incoming,
        plan,
        readAt: deps.clock.now(),
        done: null,
        v1: params.source === "v1" ? { videos, parts: params.parts } : null,
      };
      log.info("settings read", {
        source: incoming.source,
        rows: plan.preview.rows.length,
        clashes: plan.preview.clashes.length,
        problems: incoming.problems.map((p) => `${p.part}:${p.code}`),
      });
      return plan.preview;
    },

    apply,

    last() {
      // While one is coming in, the last one is still the one before it.
      const record = applying ? applying.before : deps.settings.get(settingsImportArea).last;
      return record ? recordView(record) : null;
    },

    earlier() {
      const list = applying ? applying.earlier : deps.settings.get(settingsImportArea).earlier;
      return list.map((e) => ({ ...e }));
    },

    undo: undoLast,

    listText(id) {
      if (id && session?.id === id) return { text: listText(session.plan.preview, session.readAt), source: session.incoming.source };
      const record = deps.settings.get(settingsImportArea).last;
      if (!record) return fail("There is no list to save yet.");
      return { text: record.listText, source: record.source };
    },

    async findV1(folder) {
      const found = await findV1Videos(folder);
      return { ...programOf(found), message: found.found ? null : "No V1 videos in that folder. Choose the one with start.bat in it." };
    },

    async places() {
      if (!v1) return fail("ShowSteward can't read OBS's scenes here.");
      return v1.readPlaces();
    },

    place: (params) =>
      finish(async () => {
        const record = v1Record();
        const own = record.undo.v1!;
        const save = (): Promise<void> => saveLast(record);
        let problem: string | null;
        try {
          problem = await v1!.place(params.read, params.scenes, own, save);
        } catch (err) {
          if (err instanceof Error && !isNotSaved(err)) return fail(err.message);
          throw err;
        }
        // What this added joins the record's marks, and its lines.
        record.undo.after = { ...(record.undo.after ?? {}), ...v1!.marks(own) };
        const lines = record.lines.filter((l) => l.kind !== "layouts");
        const placed = layoutsLine(own, problem !== null);
        const at = lines.findIndex((l) => l.kind === "note");
        if (placed) lines.splice(at < 0 ? lines.length : at, 0, placed);
        record.lines = lines.slice(0, 10);
        await save();
        return { problem, last: recordView(record) };
      }),

    hideV1: () =>
      finish(async () => {
        const record = v1Record();
        let result: { hidden: number; problem: string | null };
        try {
          result = await v1!.hide(record.undo.v1!);
        } catch (err) {
          return fail(err instanceof Error ? err.message : "V1's sources could not be hidden.");
        }
        await saveLast(record);
        return { ...result, last: recordView(record) };
      }),

    busy,

    async undoPreview() {
      const record = deps.settings.get(settingsImportArea).last;
      if (!record || record.undone) return fail("There is nothing to take out: the last import has already gone.");
      onlyHere(record);
      // The same take-out as the yes, changing nothing (lesson 115): what it keeps, each with its own reason.
      const ruleNow = switchedBack(record.undo);
      const dry = await takeOut(record.undo, deps, { dryRun: true, ruleNow });
      const own = record.undo.v1;
      const keptView = (kept: readonly KeptItem[]) => kept.map((k) => ({ name: clip(k.name, 120), why: clip(k.why, 300) })).slice(0, 200);
      if (!own || !v1)
        return {
          source: record.source,
          lines: record.lines.filter((l) => l.kind !== "note").map((l) => ({ title: l.title, detail: l.detail })),
          kept: keptView(dry.kept),
          obsLater: false,
        };
      const v1Dry = await v1.takeOut(own, record.undo.after, {
        kept: dry.kept,
        going: new Set(dry.gone),
        added: new Set(record.undo.addedRules),
        dryRun: true,
        ruleNow,
      });
      const views = deps.commands.listCommands();
      const timers = deps.commands.listTimedMessages();
      const gone = new Set(dry.gone);
      const commands = record.undo.addedRules.flatMap((id) => {
        const c = views.find((v) => v.id === id);
        return c && gone.has(id) ? [`!${c.name}`] : [];
      });
      const timed = record.undo.addedRules.flatMap((id) => {
        const t = timers.find((v) => v.id === id);
        return t && gone.has(id) ? [t.name] : [];
      });
      return {
        source: record.source,
        lines: v1.takeOutLines(own, commands, timed, v1Dry.goes).slice(0, 20),
        kept: keptView(dry.kept),
        obsLater: (!v1.connected() && (own.overlayAdded.length > 0 || own.hidden.length > 0)) || v1.layoutsWaitForObs(v1Dry.goes),
      };
    },

    async obsConnected() {
      if (!v1 || obsRunning) return;
      obsRunning = true;
      try {
        await putBackWaiting();
      } catch (err) {
        log.warn("OBS could not be put back after taking V1's import out", { error: err instanceof Error ? err.message : String(err) });
      } finally {
        obsRunning = false;
      }
    },

    start: followTheme,
  };

  /**
   * Each take-out's OBS work that waits for OBS, in turn; what OBS refuses again stays for next time (IMP5-5, IMP5-6).
   * A record from before the work was kept apart (`obsPending`) is done too.
   */
  async function putBackWaiting(): Promise<void> {
    const saved = deps.settings.get(settingsImportArea).last;
    const legacy = saved?.undone && saved.undo.v1?.obsPending ? saved.undo.v1 : null;
    if (legacy && saved) {
      const { left } = await v1!.putBackObs({ overlayAdded: legacy.overlayAdded, hidden: legacy.hidden });
      const now = deps.settings.get(settingsImportArea).last;
      if (now === saved) {
        const own = structuredClone(legacy);
        delete own.obsPending;
        await saveLast({ ...saved, undo: { ...saved.undo, v1: own } });
      }
      await waitForObs(left);
    }
    const waiting = deps.settings.get(settingsImportArea).obsWaiting ?? [];
    if (waiting.length === 0) return;
    const left: ObsWaiting[] = [];
    for (const work of waiting) {
      const result = await v1!.putBackObs(work);
      if (result.left) left.push(result.left);
      if (result.problem) log.warn("OBS refused part of putting it back; tried again when it next connects", { problem: result.problem });
    }
    // A take-out that waits for OBS may have come in meanwhile: it stays.
    const area = deps.settings.get(settingsImportArea);
    const done = waiting.map((w) => JSON.stringify(w));
    const since = (area.obsWaiting ?? []).filter((w) => {
      const at = done.indexOf(JSON.stringify(w));
      if (at < 0) return true;
      done.splice(at, 1);
      return false;
    });
    await deps.settings.set(settingsImportArea, { ...area, obsWaiting: [...left, ...since] });
  }

  /** The last import, from V1 and not taken out, for placing and hiding. */
  function v1Record(): ImportRecord {
    const record = deps.settings.get(settingsImportArea).last;
    if (!v1 || !record || record.source !== "v1" || record.undone || !record.undo.v1) return fail("There is no import from Intermission V1 to finish.");
    onlyHere(record);
    // A copy all the way down: the saved record is frozen, and hide and place add to its lists.
    return { ...record, undo: { ...record.undo, v1: structuredClone(record.undo.v1) } };
  }
}

/** The `settingsImport.*` handlers. Errors in plain words cross as bad_request. */
export function createSettingsImportHandlers(
  importer: SettingsImporter,
): Pick<
  AppMethodHandlers,
  | "settingsImport.detect"
  | "settingsImport.read"
  | "settingsImport.apply"
  | "settingsImport.last"
  | "settingsImport.undo"
  | "settingsImport.listText"
  | "settingsImport.findV1"
  | "settingsImport.places"
  | "settingsImport.place"
  | "settingsImport.hideV1"
  | "settingsImport.undoPreview"
> {
  const plain = async <T>(run: () => Promise<T> | T): Promise<T> => {
    try {
      return await run();
    } catch (err) {
      if (err instanceof IpcMethodError) throw err;
      throw new IpcMethodError(
        "internal",
        err instanceof Error && err.message ? clip(err.message, 300) : "The settings could not be brought across. Try again.",
      );
    }
  };
  return {
    "settingsImport.detect": () => plain(() => importer.detect()),
    "settingsImport.read": (params) => plain(() => importer.read(params)),
    "settingsImport.apply": (params) => plain(() => importer.apply(params)),
    "settingsImport.last": () => plain(() => ({ last: importer.last(), earlier: importer.earlier() })),
    "settingsImport.undo": () => plain(() => importer.undo()),
    "settingsImport.listText": ({ session: id }) => plain(() => importer.listText(id)),
    "settingsImport.findV1": ({ folder }) => plain(() => importer.findV1(folder)),
    "settingsImport.places": () => plain(() => importer.places()),
    "settingsImport.place": (params) => plain(() => importer.place(params)),
    "settingsImport.hideV1": () => plain(() => importer.hideV1()),
    "settingsImport.undoPreview": () => plain(() => importer.undoPreview()),
  };
}

/** Exported for tests: the built-in `!commands` id, so a test can tell it from imported ones. */
export { COMMANDS_LIST_ID };
