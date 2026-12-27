/**
 * Chat commands and timed messages (roadmap tasks 6.1 to 6.5; S-12, S-13, S-16).
 *
 * A command is a rule of kind "command" and a timed message a rule of kind "timer", kept in the
 * rule store like every other rule (decision record 4; S-13 "A command is a rule too ... Open in
 * the rule editor"). This module is their simple form: it builds the rule from the Commands
 * screen's form and reads the form back (compile.ts), and only saves through the form a rule the
 * form can still describe. Matching, who-may-use-it, cooldowns, chat activity, test runs, the
 * activity view and the scheduler's lanes all come from the engine and scheduler.
 *
 * It also:
 * - keeps the settings every command shares (V1's cooldowns between any two commands);
 * - adds the built-in `!commands` list once (V1's list reply);
 * - moves the commands and timed messages an earlier ShowSteward kept in the `commands` area into
 *   the rule store, the first time it starts;
 * - registers the two chat actions (actions.ts) and runs the timers that publish `timer.fired`
 *   (timers.ts), looking at a skipped timed message again after a minute (V1);
 * - posts a timed message now (V1 "Post it now").
 */
import { randomUUID } from "node:crypto";
import { builtInAnimation, type StreamEvent } from "@showsteward/protocol";
import type { ChatSendActionOptions } from "../chat/index.js";
import type { HealthStatus } from "../diagnostics/index.js";
import {
  RuleStoreError,
  rulesArea,
  sameRuleData,
  type ActionRegistry,
  type Engine,
  type EventBus,
  type Rule,
  type RuleStatsStore,
  type RuleStore,
} from "../engine/index.js";
import type { Clock, Logger, Schedule } from "../ports/index.js";
import { SettingsError, type Settings } from "../settings/index.js";
import { createCommandActions, type CommandsChat } from "./actions.js";
import {
  commandRuleParts,
  COMMANDS_LIST_ID,
  commandTags,
  formOfSteps,
  formSteps,
  patchSteps,
  groupOfTags,
  readCommand,
  readTimed,
  sharedCooldownsOf,
  timedRuleParts,
  type CommandView,
  type FormChange,
  type SharedCooldowns,
} from "./compile.js";
import {
  COMMAND_PLACEHOLDERS,
  commandLabel,
  commandSound,
  commandsArea,
  CommandsValidationError,
  MAX_COMMAND_GROUPS,
  MAX_COMMANDS,
  MAX_TIMED_MESSAGES,
  parseCommand,
  parseCommandGroup,
  parseSharedSettings,
  parseTimedMessage,
  readAloudStep,
  within,
  type ChatCommand,
  type ChatCommandInput,
  type CommandGroup,
  type TimedMessage,
  type TimedMessageInput,
} from "./definitions.js";
import { createTimerRunner } from "./timers.js";
import { createCommandWords, ruleWords, wordTakenMessage, type CommandWords } from "./words.js";

export type CommandsErrorCode = "not-found" | "invalid" | "not-editable" | "read-only" | "write-failed";

/** Every message is plain words a streamer can read. */
export class CommandsError extends Error {
  readonly code: CommandsErrorCode;
  constructor(code: CommandsErrorCode, message: string) {
    super(message);
    this.name = "CommandsError";
    this.code = code;
  }
}

/** A command as the Commands screen lists it (S-12). */
export interface CommandItem extends ChatCommand {
  /** S-12 "Uses": real uses, test runs not counted. */
  uses: number;
  /** S-13 "Last used by tin_can_tom at 20:43". */
  lastUsed: { by: string | null; at: number } | null;
  editable: boolean;
  builtIn: boolean;
  /** When it last changed: what `saveCommand` takes as `readAt`. */
  updated: number;
}

/** What a window sends to make a group (no id) or change one: missing fields keep what the group has. */
export type CommandGroupInput = Partial<CommandGroup>;

/** A timed message as the Automation screen lists it (S-16). */
export interface TimedItem extends TimedMessage {
  /** S-16 "next in 8:12". */
  nextAt: number | null;
  lastPostedAt: number | null;
  editable: boolean;
}

export interface CommandsDeps {
  /** Opened before start(), with `commandsArea` registered. */
  settings: Settings;
  rules: Pick<RuleStore, "list" | "get" | "add" | "addMany" | "update" | "updateMany" | "remove" | "setEnabled" | "subscribe">;
  /** Every command word in use (words.ts). Default: the rules' only. */
  words?: CommandWords;
  /** Runs a timed message now, and tells of skipped timer runs. */
  engine: Pick<Engine, "runRule" | "whenDone" | "subscribe">;
  /** Uses and last use. */
  stats?: Pick<RuleStatsStore, "get">;
  bus: Pick<EventBus, "publish" | "subscribe">;
  chat: CommandsChat;
  clock: Clock;
  logger: Logger;
  schedule?: Schedule;
  newId?: () => string;
  /** Told what a test run would have sent, as the chat.send action is. */
  onTestMessage?: ChatSendActionOptions["onTestMessage"];
  /** Whether an animation id exists, for "Play an animation" (default: the built-ins only). The Core adds the streamer's own. */
  animationExists?: (id: string) => boolean;
  /** Whether one of the streamer's sound files is in the media library, for S-13 "Sound". Without it, sound files cannot be used. */
  soundFileExists?: (asset: string) => boolean;
  /** The chat messages lane, as the chat.send action has it. */
  requestPlay?: ChatSendActionOptions["requestPlay"];
  /** S-13 "Costs points": whether a currency is one of the streamer's (decision record 60). Without it, any can be named. */
  priceCurrency?: (id: string) => boolean;
}

export interface Commands {
  /** Adds "chat.command-reply" and "chat.next-message" to the action registry. Returns a function that removes them. */
  registerActions(registry: Pick<ActionRegistry, "register">): () => void;

  listCommands(): CommandItem[];
  getCommand(id: string): CommandItem | null;
  /**
   * Adds a command (no id) or replaces the one with this id. Resolves once it is saved. `readAt` is
   * the `updated` of the version the change was made from: a newer one is not written over.
   */
  saveCommand(input: ChatCommandInput, readAt?: number): Promise<CommandItem>;
  removeCommand(id: string): Promise<void>;
  setCommandEnabled(id: string, enabled: boolean): Promise<CommandItem>;
  /**
   * S-13 Duplicate (AUD5-3): a copy named "!name2" (or the next free number), with no other names, made from the saved
   * rule, so it runs as the first does: its steps, checks, other triggers and Running settings.
   */
  duplicateCommand(id: string): Promise<CommandItem>;

  listTimedMessages(): TimedItem[];
  getTimedMessage(id: string): TimedItem | null;
  saveTimedMessage(input: TimedMessageInput): Promise<TimedItem>;
  removeTimedMessage(id: string): Promise<void>;
  setTimedMessageEnabled(id: string, enabled: boolean): Promise<TimedItem>;
  /** V1 "Post it now": the next message at once, whatever the live and chat-lines checks say. */
  postNow(id: string): Promise<{ posted: boolean; message: string }>;

  /** Command groups (S-12 "Commands in groups"), in the order they were made. */
  listGroups(): CommandGroup[];
  /**
   * Makes a group (no id) or changes one. `members`, when given, is every command in it: one ticked joins
   * it (leaving any other group) and uses its who and cooldowns, one unticked leaves it keeping what it
   * used as its own. The commands that use the group's who or cooldowns are rebuilt with the new ones.
   */
  saveGroup(input: CommandGroupInput, members?: readonly string[]): Promise<CommandGroup>;
  /** Off: none of its commands run, and their own switches are left as they are. */
  setGroupEnabled(id: string, enabled: boolean): Promise<CommandGroup>;
  /** Its commands leave it, keeping who can use them and their cooldowns as they are now. */
  removeGroup(id: string): Promise<void>;
  /**
   * A deleted group back with its own id (an assistant's Undo, S-26): its commands' records name it again once they are
   * put back. Refused, as saveGroup refuses, when there are 20 groups or the name is taken, and when the id is.
   */
  restoreGroup(group: CommandGroup): Promise<CommandGroup>;
  /** For the engine's `heldOff`: why a command rule can't run because its group is off, or null. */
  groupOff(rule: Pick<Rule, "kind" | "meta">): string | null;

  /** The settings every command shares. */
  settings(): SharedCooldowns;
  /** Saves them and rebuilds every command the form can describe with them. */
  saveSettings(input: Partial<SharedCooldowns>): Promise<SharedCooldowns>;

  /** Called after any command, timed message or shared setting changes. */
  subscribe(listener: () => void): () => void;
  /** Moves an earlier version's commands into the rule store, adds the built-ins once, and starts the timers. Call after settings are open. */
  start(): Promise<void>;
  /** Posts no timed message until it is off again (the panic button). "Post it now" still works. */
  setTimersPaused(paused: boolean): void;
  /** Cancels every timer. */
  stop(): void;
  health(): HealthStatus;
}

const COMMANDS_LIST_REPLY = "Commands: {commands}";
/** V1: the list may be asked for once every 30 seconds. */
const COMMANDS_LIST_COOLDOWN_SECONDS = 30;

export function createCommands(deps: CommandsDeps): Commands {
  const { settings } = deps;
  const log = deps.logger.child("commands");
  const newId = deps.newId ?? (() => randomUUID());
  const now = (): number => deps.clock.now().getTime();
  const animationExists = deps.animationExists ?? ((id: string) => builtInAnimation(id) !== undefined);
  const actions = createCommandActions(deps.chat, {
    ...(deps.onTestMessage ? { onTestMessage: deps.onTestMessage } : {}),
    ...(deps.requestPlay ? { requestPlay: deps.requestPlay } : {}),
  });
  const timers = createTimerRunner({ rules: deps.rules, bus: deps.bus, logger: deps.logger, clock: deps.clock, schedule: deps.schedule });
  const words = deps.words ?? createCommandWords({ rules: () => deps.rules.list() });
  let unsubscribers: (() => void)[] = [];

  const shared = (): SharedCooldowns => {
    const s = settings.get(commandsArea);
    return { sharedCooldownSeconds: s.sharedCooldownSeconds, sharedUserCooldownSeconds: s.sharedUserCooldownSeconds };
  };

  const groupsNow = (): CommandGroup[] => settings.get(commandsArea).groups;

  /**
   * A command with its group's who and cooldowns put in where it uses them. A group that no longer exists
   * is left (the command keeps what it has), unless the settings could not be read, when it is kept.
   */
  function withGroupValues(command: ChatCommand, groups: readonly CommandGroup[]): ChatCommand {
    if (!command.group) return command;
    const group = groups.find((g) => g.id === command.group);
    if (!group) {
      if (!filesRead()) return command;
      const { groupWho: _who, groupWait: _wait, ...rest } = command;
      return { ...rest, group: null };
    }
    const next: ChatCommand = { ...command, groupWho: command.groupWho !== false, groupWait: command.groupWait !== false };
    if (next.groupWho) {
      next.permission = group.permission;
      if (group.roles) next.roles = [...group.roles];
      else delete next.roles;
    }
    if (next.groupWait) {
      next.cooldownSeconds = group.cooldownSeconds;
      next.userCooldownSeconds = group.userCooldownSeconds;
    }
    return next;
  }

  const sameRoles = (a: readonly string[] = [], b: readonly string[] = []): boolean => sameRuleData([...a].sort(), [...b].sort());

  /**
   * A command as its rule says, with "Use the group's" on only where the rule really holds the group's values
   * (one changed in the rule editor since uses its own), and no group when its group is gone.
   */
  function followed(command: ChatCommand, groups: readonly CommandGroup[] = groupsNow()): ChatCommand {
    if (!command.group) return command;
    const group = groups.find((g) => g.id === command.group);
    if (!group) return withGroupValues(command, groups);
    const sameWho = command.permission === group.permission && sameRoles(command.roles, group.roles);
    const sameWait = command.cooldownSeconds === group.cooldownSeconds && command.userCooldownSeconds === group.userCooldownSeconds;
    return { ...command, groupWho: command.groupWho !== false && sameWho, groupWait: command.groupWait !== false && sameWait };
  }

  /** readCommand, with the group as the screens show it (followed). */
  function viewOf(rule: Rule): CommandView {
    const view = readCommand(rule, shared());
    return { ...view, command: followed(view.command) };
  }

  const commandRules = (): Rule[] => deps.rules.list().filter((r) => r.kind === "command");
  const timedRules = (): Rule[] => deps.rules.list().filter((r) => r.kind === "timer");

  function statsOf(id: string): { runs: number; lastRunAt: number | null; lastBy: string | null } {
    return deps.stats?.get(id) ?? { runs: 0, lastRunAt: null, lastBy: null };
  }

  function commandItem(rule: Rule): CommandItem {
    const { command: read, editable } = viewOf(rule);
    // What the rule keeps for itself stays in the Core: a window never sends it back.
    const { kept: _kept, ...command } = read;
    const stats = statsOf(rule.id);
    return {
      ...command,
      uses: stats.runs,
      lastUsed: stats.lastRunAt === null ? null : { by: stats.lastBy, at: stats.lastRunAt },
      editable,
      builtIn: rule.id === COMMANDS_LIST_ID,
      updated: rule.meta.updatedAt,
    };
  }

  function timedItem(rule: Rule): TimedItem {
    const { timed, editable } = readTimed(rule);
    return { ...timed, nextAt: rule.enabled ? timers.nextAt(rule.id) : null, lastPostedAt: statsOf(rule.id).lastRunAt, editable };
  }

  /** Rule store and settings errors in plain words. */
  async function saving<T>(run: () => Promise<T>): Promise<T> {
    try {
      return await run();
    } catch (err) {
      if (err instanceof CommandsValidationError) throw new CommandsError("invalid", err.message);
      if (err instanceof RuleStoreError) {
        if (err.code === "not-found") throw new CommandsError("not-found", err.message);
        if (err.code === "read-only")
          throw new CommandsError(
            "read-only",
            "Your commands were saved by a newer ShowSteward, so they cannot be changed here. Update ShowSteward to edit them.",
          );
        if (err.code === "unreadable")
          throw new CommandsError("read-only", "ShowSteward couldn't read your commands yet, so nothing was changed. It keeps trying: try again in a moment.");
        if (err.code === "write-failed")
          throw new CommandsError("write-failed", "ShowSteward could not save your commands. Your change is in use, and it keeps trying to save it.");
        throw new CommandsError("invalid", err.message);
      }
      if (err instanceof SettingsError) {
        if (err.code === "read-only")
          throw new CommandsError("read-only", "Your command settings were saved by a newer ShowSteward, so they cannot be changed here.");
        if (err.code === "unreadable") throw new CommandsError("read-only", err.message);
        if (err.code === "write-failed")
          throw new CommandsError("write-failed", "ShowSteward could not save your command settings. Your change is in use, and it keeps trying to save it.");
        throw new CommandsError("invalid", "These command settings are not valid.");
      }
      throw err;
    }
  }

  /**
   * What a save does to the command's steps (UX-001). Its whole list, when given, is what it does, and
   * the old form's fields are read from it. Without one, the old form's fields change a command whose
   * steps are the form's (built again as the form builds them, as before), and change the first step of
   * each kind in a longer list, adding one at the end when there is none.
   */
  function stepsFor(sent: ChatCommandInput, before: CommandView | null): Partial<ChatCommand> {
    const formKeys = ["animation", "sound", "soundVolume", "reply", "readAloud"] as const;
    // Steps sent as they already are (a caller that read the command and changed its reply) are not a change:
    // its form fields that differ are, as before steps were sent.
    const had = before ? (before.command.steps ?? formSteps(before.command)) : null;
    const unchanged = sent.steps !== undefined && had !== null && JSON.stringify(sent.steps) === JSON.stringify(had);
    if (sent.steps !== undefined && !unchanged) return { steps: sent.steps, ...formOfSteps(sent.steps) };
    const input: ChatCommandInput = unchanged
      ? (Object.fromEntries(
          Object.entries(sent).filter(
            ([k, v]) =>
              k !== "steps" && (!(formKeys as readonly string[]).includes(k) || JSON.stringify(v) !== JSON.stringify(before?.command[k as keyof ChatCommand])),
          ),
        ) as ChatCommandInput)
      : sent;
    if (!before || before.simple || !formKeys.some((k) => input[k] !== undefined)) return before?.simple ? { steps: undefined } : {};
    const change: FormChange = {
      ...(input.animation !== undefined ? { animation: input.animation } : {}),
      ...(input.sound !== undefined ? { sound: commandSound(input.sound, deps.soundFileExists) } : {}),
      ...(input.soundVolume !== undefined ? { soundVolume: input.soundVolume } : {}),
      ...(input.reply !== undefined ? { reply: input.reply } : {}),
      ...(input.readAloud !== undefined ? { readAloud: readAloudStep(input.readAloud, COMMAND_PLACEHOLDERS) } : {}),
    };
    const steps = patchSteps(before.command.steps ?? [], change, before.command);
    return { steps, ...formOfSteps(steps) };
  }

  /** The command's rule parts, with its tags kept and its group's who and cooldowns where it uses them. */
  function partsOf(command: ChatCommand, cooldowns: SharedCooldowns, tags: readonly string[] = [], groups: readonly CommandGroup[] = groupsNow()) {
    const resolved = withGroupValues(command, groups);
    return { ...commandRuleParts(resolved, cooldowns), meta: { tags: commandTags(tags, resolved) } };
  }

  /** Rule parts that would change nothing are left out of a rebuild. */
  const changes = (rule: Rule, parts: ReturnType<typeof partsOf>): boolean =>
    !sameRuleData(parts.conditions, rule.conditions) || !sameRuleData(parts.meta.tags, rule.meta.tags);

  /**
   * After the command settings or rules were put back from elsewhere, or a group change was cut short: the
   * commands that use a group's who or cooldowns are given them, and a group that is gone is left.
   */
  async function syncGroups(): Promise<void> {
    const updates = commandRules().flatMap((rule) => {
      const own = sharedCooldownsOf(rule);
      const view = readCommand(rule, own);
      if (!view.editable || !view.command.group) return [];
      const parts = partsOf(view.command, own, rule.meta.tags);
      return changes(rule, parts) ? [{ id: rule.id, ...parts }] : [];
    });
    if (updates.length === 0) return;
    await deps.rules.updateMany(updates);
    log.info("the commands were brought to their groups", { commands: updates.length });
  }

  /** A new group's id: "g-" and eight letters or digits from a new id. */
  function newGroupId(taken: readonly CommandGroup[]): string {
    const base = `g-${newId()
      .replace(/[^A-Za-z0-9]/g, "")
      .slice(0, 8)}`;
    let id = base;
    for (let n = 2; taken.some((g) => g.id === id); n++) id = `${base}-${n}`;
    return id;
  }

  /**
   * Saves the groups and the commands' rules that change with them. Two files change, one after the
   * other; `changing` says so until both have, as the shared cooldowns' change does.
   */
  async function writeGroups(groups: CommandGroup[], updates: Parameters<typeof deps.rules.updateMany>[0]): Promise<void> {
    const stored = settings.get(commandsArea);
    if (updates.length === 0) {
      await settings.set(commandsArea, { ...stored, groups });
      return;
    }
    const notSaved: (RuleStoreError | SettingsError)[] = [];
    const carryOn = (err: unknown): void => {
      if (!((err instanceof RuleStoreError || err instanceof SettingsError) && err.code === "write-failed")) throw err;
      notSaved.push(err);
    };
    await settings.set(commandsArea, { ...stored, groups, changing: true }).catch(carryOn);
    try {
      await deps.rules.updateMany(updates).catch(carryOn);
    } catch (err) {
      await settings.set(commandsArea, stored).catch(() => undefined);
      throw err;
    }
    changed();
    if (notSaved[0]) throw notSaved[0];
    const { changing: _changing, ...done } = settings.get(commandsArea);
    await settings.set(commandsArea, done);
  }

  function groupOff(rule: Pick<Rule, "kind" | "meta">): string | null {
    if (rule.kind !== "command") return null;
    const { group } = groupOfTags(rule.meta.tags);
    if (!group) return null;
    const found = groupsNow().find((g) => g.id === group);
    return found && !found.enabled ? `Its group ${found.name} is off.` : null;
  }

  function findGroup(id: string): CommandGroup {
    const group = groupsNow().find((g) => g.id === id);
    if (!group) throw new CommandsError("not-found", "That group no longer exists.");
    return group;
  }

  function groupsReadable(): void {
    if (!filesRead())
      throw new CommandsError("read-only", "ShowSteward couldn't read your commands yet, so nothing was changed. It keeps trying: try again in a moment.");
  }

  function findRule(id: string, kind: "command" | "timer"): Rule {
    const rule = deps.rules.get(id);
    if (!rule || rule.kind !== kind)
      throw new CommandsError("not-found", kind === "command" ? "That command no longer exists." : "That timed message no longer exists.");
    return rule;
  }

  /**
   * No two commands that are switched on answer to the same word. Rules from the rule editor with a
   * command trigger and counters with a command count too. A switched-off one may share a word (a
   * built-in switched off for one brought across from another app, decision record 39); switching it
   * back on is then refused. The built-in !title and the rest stand aside, and S-12 asks (words.ts). `!join`, `!giveaway`,
   * `!raffle` and each saved giveaway's word are refused too (decision 68).
   */
  function checkNames(id: string, names: readonly string[]): void {
    const taken = words.taken(names, { except: { kind: "command", id }, kinds: ["command", "rule", "counter", "wheel", "giveaway"] });
    if (taken) throw new CommandsError("invalid", wordTakenMessage(taken));
  }

  /**
   * The shared cooldowns are written in every command's rule, in a file of their own. After either
   * file was put back from elsewhere (an import, a restore), or a change that was cut short, the
   * rules are brought to what the settings say. A rule made another way in the rule editor is left.
   */
  async function syncSharedCooldowns(): Promise<void> {
    const want = shared();
    const key = (s: SharedCooldowns): string => `${s.sharedCooldownSeconds}/${s.sharedUserCooldownSeconds}`;
    const made = commandRules().flatMap((rule) => {
      const own = sharedCooldownsOf(rule);
      const view = readCommand(rule, own);
      return view.editable ? [{ rule, own: key(own), command: view.command }] : [];
    });
    const counts = new Map<string, number>();
    for (const m of made) counts.set(m.own, (counts.get(m.own) ?? 0) + 1);
    // What most of them were made with; one that differs was changed by hand.
    const usual = [...counts].sort((a, b) => b[1] - a[1])[0]?.[0];
    if (usual === undefined || usual === key(want)) return;
    await deps.rules.updateMany(made.filter((m) => m.own === usual).map(({ rule, command }) => ({ id: rule.id, ...partsOf(command, want, rule.meta.tags) })));
    log.info("the commands were brought to the shared cooldowns", { commands: counts.get(usual) ?? 0 });
  }

  /** Both files were read, so what is missing from them is really missing. */
  const filesRead = (): boolean => [commandsArea, rulesArea].every((area) => !["unreadable", "too-new"].includes(settings.status(area).state));

  const attempt = async (what: string, run: () => Promise<void>): Promise<void> => {
    try {
      await run();
    } catch (err) {
      log.warn(what, { error: err instanceof Error ? err.message : String(err) });
    }
  };

  /** Once at start, and again after the rules or the command settings were put back from elsewhere. */
  async function settle(replaced: boolean): Promise<void> {
    if (!filesRead()) return;
    await attempt("the earlier commands could not be moved into the rule store", moveLegacy);
    await attempt("the built-in !commands could not be added", offerBuiltIns);
    const { changing, ...rest } = settings.get(commandsArea);
    if (replaced || changing) await attempt("the shared cooldowns could not be put in every command", syncSharedCooldowns);
    if (replaced || changing) await attempt("the commands could not be brought to their groups", syncGroups);
    if (changing) await attempt("the command settings could not be saved", () => settings.set(commandsArea, rest));
  }

  // ---- Start-up: an earlier version's commands, and the built-ins ----

  async function moveLegacy(): Promise<void> {
    const value = settings.get(commandsArea);
    if (!value.legacy) return;
    const taken = new Set(deps.rules.list().map((r) => r.id));
    const inputs: Parameters<typeof deps.rules.addMany>[0][number][] = [];
    const skipped: string[] = [];
    for (const raw of value.legacy.commands) {
      try {
        const command = within(commandLabel(raw), () => parseCommand(raw, animationExists, deps.soundFileExists));
        if (!taken.has(command.id)) inputs.push({ id: command.id, ...partsOf(command, shared()) });
      } catch (err) {
        skipped.push(err instanceof Error ? err.message : String(err));
      }
    }
    for (const raw of value.legacy.timedMessages) {
      try {
        // Timed messages from before this version did not post at stream start.
        const timed = parseTimedMessage({ atStreamStart: false, ...(raw as object) });
        if (!taken.has(timed.id)) inputs.push({ id: timed.id, ...timedRuleParts(timed) });
      } catch (err) {
        skipped.push(err instanceof Error ? err.message : String(err));
      }
    }
    await deps.rules.addMany(inputs);
    await settings.set(commandsArea, { ...settings.get(commandsArea), legacy: null });
    log.info("commands moved to the rule store", { moved: inputs.length, skipped: skipped.length });
    for (const reason of skipped) log.warn("an earlier command could not be moved", { reason });
  }

  async function offerBuiltIns(): Promise<void> {
    const value = settings.get(commandsArea);
    if (value.builtInsOffered.includes(COMMANDS_LIST_ID)) return;
    const nameTaken = deps.rules.list().some((r) => r.triggers.some((t) => t.command?.name === "commands" || t.command?.aliases.includes("commands")));
    if (!nameTaken && !deps.rules.get(COMMANDS_LIST_ID)) {
      const list = parseCommand({
        id: COMMANDS_LIST_ID,
        name: "commands",
        reply: COMMANDS_LIST_REPLY,
        cooldownSeconds: COMMANDS_LIST_COOLDOWN_SECONDS,
        userCooldownSeconds: 0,
      });
      await deps.rules.addMany([{ id: COMMANDS_LIST_ID, ...partsOf(list, shared()) }]);
    }
    await settings.set(commandsArea, { ...settings.get(commandsArea), builtInsOffered: [...value.builtInsOffered, COMMANDS_LIST_ID] });
  }

  const listeners = new Set<() => void>();
  const changed = (): void => {
    for (const listener of [...listeners]) {
      try {
        listener();
      } catch (err) {
        log.warn("a commands subscriber failed", { error: err instanceof Error ? err.message : String(err) });
      }
    }
  };

  return {
    registerActions(registry) {
      const removers = [registry.register(actions.reply), registry.register(actions.next)];
      return () => removers.forEach((remove) => remove());
    },

    listCommands: () => commandRules().map(commandItem),
    getCommand(id) {
      const rule = deps.rules.get(id);
      return rule && rule.kind === "command" ? commandItem(rule) : null;
    },

    async saveCommand(input, readAt) {
      return saving(async () => {
        const existing = input.id === undefined ? null : findRule(input.id, "command");
        const before = existing ? viewOf(existing) : null;
        if (before && !before.editable) {
          throw new CommandsError("not-editable", "This command has no chat command any more, so it is changed in the rule editor.");
        }
        const command = parseCommand(
          { ...before?.command, ...input, ...stepsFor(input, before), id: existing?.id ?? newId() },
          animationExists,
          deps.soundFileExists,
        );
        checkNames(command.id, [command.name, ...command.aliases]);
        if (command.group && filesRead() && !groupsNow().some((g) => g.id === command.group))
          throw new CommandsError("invalid", "That group no longer exists. Choose another.");
        if (command.price?.on && deps.priceCurrency && !deps.priceCurrency(command.price.currency))
          throw new CommandsError("invalid", "Costs points: that currency has been deleted. Choose another.");
        const parts = partsOf(command, shared(), existing?.meta.tags);
        let rule: Rule;
        if (existing) rule = await deps.rules.update(existing.id, parts, readAt);
        else {
          if (commandRules().length >= MAX_COMMANDS) throw new CommandsError("invalid", `ShowSteward keeps at most ${MAX_COMMANDS} commands.`);
          [rule] = (await deps.rules.addMany([{ id: command.id, ...parts }])) as [Rule];
          log.info("command added", { id: rule.id });
        }
        return commandItem(rule);
      });
    },

    async duplicateCommand(id) {
      return saving(async () => {
        const rule = findRule(id, "command");
        const { command: read, editable } = readCommand(rule, shared());
        if (!editable) throw new CommandsError("not-editable", "This command has no chat command any more, so it is copied in the rule editor.");
        if (commandRules().length >= MAX_COMMANDS) throw new CommandsError("invalid", `ShowSteward keeps at most ${MAX_COMMANDS} commands.`);
        const stem = read.name.replace(/\d+$/, "") || read.name;
        let name = read.name;
        for (let n = 2; n < 10_000; n++) {
          name = `${stem}${n}`.slice(-50);
          if (!words.taken([name])) break;
        }
        // The copy's rule is named after its own command; how the first runs (one at a time, stop on error) stays.
        const kept = read.kept ? { ...read.kept, ruleName: null } : undefined;
        const command = parseCommand({ ...read, id: newId(), name, aliases: [], ...(kept ? { kept } : {}) }, animationExists, deps.soundFileExists);
        const [made] = (await deps.rules.addMany([{ id: command.id, ...partsOf(command, shared(), rule.meta.tags) }])) as [Rule];
        log.info("command copied", { from: id, id: made.id });
        return commandItem(made);
      });
    },

    async removeCommand(id) {
      findRule(id, "command");
      await saving(() => deps.rules.remove(id));
      log.info("command removed", { id });
    },

    async setCommandEnabled(id, enabled) {
      const rule = findRule(id, "command");
      if (enabled && !rule.enabled) checkNames(id, ruleWords(rule));
      return commandItem(await saving(() => deps.rules.setEnabled(id, enabled)));
    },

    listTimedMessages: () => timedRules().map(timedItem),
    getTimedMessage(id) {
      const rule = deps.rules.get(id);
      return rule && rule.kind === "timer" ? timedItem(rule) : null;
    },

    async saveTimedMessage(input) {
      return saving(async () => {
        const existing = input.id === undefined ? null : findRule(input.id, "timer");
        const before = existing ? readTimed(existing) : null;
        if (before && !before.editable) {
          throw new CommandsError("not-editable", "This timed message was changed in the rule editor in a way this form cannot show. Change it there.");
        }
        const timed = parseTimedMessage({ ...before?.timed, ...input, id: existing?.id ?? newId() });
        const parts = timedRuleParts(timed);
        let rule: Rule;
        if (existing) rule = await deps.rules.update(existing.id, parts);
        else {
          if (timedRules().length >= MAX_TIMED_MESSAGES) throw new CommandsError("invalid", `ShowSteward keeps at most ${MAX_TIMED_MESSAGES} timed messages.`);
          [rule] = (await deps.rules.addMany([{ id: timed.id, ...parts }])) as [Rule];
          log.info("timed message added", { id: rule.id });
        }
        return timedItem(rule);
      });
    },

    async removeTimedMessage(id) {
      findRule(id, "timer");
      await saving(() => deps.rules.remove(id));
      log.info("timed message removed", { id });
    },

    async setTimedMessageEnabled(id, enabled) {
      findRule(id, "timer");
      return timedItem(await saving(() => deps.rules.setEnabled(id, enabled)));
    },

    async postNow(id) {
      const rule = findRule(id, "timer");
      if (!rule.enabled) return { posted: false, message: "It is turned off, so nothing was posted." };
      const event: StreamEvent = { id: newId(), type: "timer.fired", timestamp: now(), source: "timer", payload: { timerId: id, atStreamStart: false } };
      const outcome = deps.engine.runRule(id, event, { checkConditions: false, now: true });
      if (!outcome.fired) return { posted: false, message: outcome.reason };
      timers.restart(id);
      const report = await deps.engine.whenDone(outcome.runId);
      if (!report) return { posted: false, message: "It was stopped before it could post." };
      const failure = report.failures[0];
      if (failure) return { posted: false, message: failure.reason };
      if (report.status === "cancelled") return { posted: false, message: "It was stopped before it could post." };
      return { posted: true, message: "Posted." };
    },

    listGroups: () => groupsNow().map((g) => ({ ...g, ...(g.roles ? { roles: [...g.roles] } : {}) })),

    async saveGroup(input, members) {
      return saving(async () => {
        groupsReadable();
        const all = groupsNow();
        const before = input.id === undefined ? null : findGroup(input.id);
        if (!before && all.length >= MAX_COMMAND_GROUPS) throw new CommandsError("invalid", `ShowSteward keeps at most ${MAX_COMMAND_GROUPS} groups.`);
        const id = before?.id ?? newGroupId(all);
        const group = parseCommandGroup({ ...before, ...input, id });
        const same = all.find((g) => g.id !== id && g.name.toLowerCase() === group.name.toLowerCase());
        if (same) throw new CommandsError("invalid", `There is already a group called ${same.name}.`);
        const next = before ? all.map((g) => (g.id === id ? group : g)) : [...all, group];
        const ticked = members === undefined ? null : new Set(members);
        const updates = commandRules().flatMap((rule) => {
          const view = readCommand(rule, shared());
          if (!view.editable) return [];
          // Read with the groups as they were: a command that used the group's values is given the new ones.
          const command = followed(view.command, all);
          const inGroup = command.group === id;
          const wanted = ticked === null ? inGroup : ticked.has(rule.id);
          let moved: ChatCommand | null = null;
          if (wanted && !inGroup) moved = { ...command, group: id, groupWho: true, groupWait: true };
          else if (!wanted && inGroup) moved = { ...command, group: null };
          else if (inGroup) moved = command;
          if (!moved) return [];
          const parts = partsOf(moved, shared(), rule.meta.tags, next);
          return changes(rule, parts) ? [{ id: rule.id, ...parts }] : [];
        });
        await writeGroups(next, updates);
        log.info(before ? "command group changed" : "command group added", { id, commands: updates.length });
        return group;
      });
    },

    async setGroupEnabled(id, enabled) {
      return saving(async () => {
        groupsReadable();
        const group = { ...findGroup(id), enabled };
        await settings.set(commandsArea, { ...settings.get(commandsArea), groups: groupsNow().map((g) => (g.id === id ? group : g)) });
        return group;
      });
    },

    async removeGroup(id) {
      await saving(async () => {
        groupsReadable();
        findGroup(id);
        const updates = commandRules().flatMap((rule) => {
          const view = readCommand(rule, shared());
          if (!view.editable || view.command.group !== id) return [];
          // What it uses now becomes its own.
          return [{ id: rule.id, ...partsOf({ ...view.command, group: null }, shared(), rule.meta.tags) }];
        });
        await writeGroups(
          groupsNow().filter((g) => g.id !== id),
          updates,
        );
        log.info("command group removed", { id, commands: updates.length });
      });
    },

    async restoreGroup(input) {
      return saving(async () => {
        groupsReadable();
        const all = groupsNow();
        if (all.some((g) => g.id === input.id)) throw new CommandsError("invalid", "That group is there already.");
        if (all.length >= MAX_COMMAND_GROUPS) throw new CommandsError("invalid", `ShowSteward keeps at most ${MAX_COMMAND_GROUPS} groups.`);
        const group = parseCommandGroup(input);
        const same = all.find((g) => g.name.toLowerCase() === group.name.toLowerCase());
        if (same) throw new CommandsError("invalid", `There is already a group called ${same.name}.`);
        await settings.set(commandsArea, { ...settings.get(commandsArea), groups: [...all, group] });
        log.info("command group put back", { id: group.id });
        return group;
      });
    },

    groupOff,

    settings: shared,

    async saveSettings(input) {
      return saving(async () => {
        const before = shared();
        const next = parseSharedSettings(input, before);
        // Read every form with the old settings first: those that still match are rebuilt with the new.
        const rebuild = commandRules()
          .map((rule) => ({ rule, view: readCommand(rule, before) }))
          .filter((x) => x.view.editable);
        const stored = settings.get(commandsArea);
        // A save that failed is in use and tried again by itself, so the other file still follows it.
        const notSaved: (RuleStoreError | SettingsError)[] = [];
        const carryOn = (err: unknown): void => {
          if (!((err instanceof RuleStoreError || err instanceof SettingsError) && err.code === "write-failed")) throw err;
          notSaved.push(err);
        };
        // Two files change, one after the other; `changing` says so until both have.
        await settings.set(commandsArea, { ...stored, ...next, changing: true }).catch(carryOn);
        try {
          await deps.rules.updateMany(rebuild.map(({ rule, view }) => ({ id: rule.id, ...partsOf(view.command, next, rule.meta.tags) }))).catch(carryOn);
        } catch (err) {
          await settings.set(commandsArea, stored).catch(() => undefined);
          throw err;
        }
        changed();
        if (notSaved[0]) throw notSaved[0];
        const { changing: _changing, ...done } = settings.get(commandsArea);
        await settings.set(commandsArea, done);
        return next;
      });
    },

    subscribe(listener) {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },

    async start() {
      if (timers.running()) return;
      await settle(false);
      unsubscribers = [
        settings.onReplaced((areas) => {
          if (areas.includes(commandsArea.name) || areas.includes(rulesArea.name)) void settle(true);
        }),
        deps.rules.subscribe(() => {
          timers.refresh();
          changed();
        }),
        settings.subscribe(commandsArea, changed),
        // V1: a timed message that was skipped (offline, chat too quiet) is looked at again in a minute.
        deps.engine.subscribe((activity) => {
          if (activity.type === "skipped" && !activity.test && activity.eventType === "timer.fired" && activity.rule.kind === "timer")
            timers.recheck(activity.rule.id);
        }),
      ];
      timers.start();
    },

    setTimersPaused: (paused) => timers.setPaused(paused),

    stop() {
      for (const unsubscribe of unsubscribers.splice(0)) unsubscribe();
      timers.stop();
    },

    health() {
      if (!timers.running()) return { state: "degraded", reason: "Timed messages are not running, so none will be posted." };
      const commands = commandRules().filter((r) => r.enabled && groupOff(r) === null).length;
      const timed = timedRules().filter((r) => r.enabled).length;
      const counted = (n: number, one: string, many: string): string => `${n} ${n === 1 ? one : many}`;
      return {
        state: "ok",
        reason: `${counted(commands, "command is", "commands are")} on, and ${counted(timed, "timed message is", "timed messages are")} on.`,
      };
    },
  };
}
