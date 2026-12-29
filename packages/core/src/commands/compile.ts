/**
 * Commands and timed messages as rules (decision record 4; S-13 "A command is a rule too"), and
 * back. Like the alert editor's form (../alerts/compile.ts), the simple form is a projection of the
 * rule: `readCommand` reads the form from any command rule, and the form is editable only when
 * building the rule again from it gives the stored rule exactly. A rule changed in the rule editor
 * in a way the form cannot show is listed with `editable: false`.
 *
 * A command rule, in order:
 * - trigger: chat.command with its name and other names;
 * - checks: "Only while I'm live", who can use it, its own cooldowns, then the cooldowns every
 *   command shares (key "commands"), each skipped by mods when "Mods skip the cooldown" is on;
 * - actions: the animation in Full-screen effects, carrying on without waiting, then the reply,
 *   which goes straight to the Chat messages lane, then Read aloud (decision record 40), which
 *   takes its turn with the alerts. With Read aloud the animation is waited for, so it plays first;
 *   a command that reads what the viewer typed does nothing (and starts no cooldown) when they
 *   typed nothing after it;
 * - running: alongside (two viewers' uses never wait for each other).
 * - "Costs points" (decision record 60): the price check comes last, so a command something else stopped
 *   takes nothing and one the price stopped starts no cooldown; the first action takes the price, and the
 *   rest runs only if it could. A price switched off keeps its action, which then takes nothing.
 *
 * Since UX-001 a command is edited as its whole list of steps (the rule editor's own), so no change
 * makes it read-only: the form's settings make the checks they always made, every other check and
 * trigger is kept as it is ("extraChecks", "extraTriggers", before the price's check), and its steps
 * are kept whole inside the price's group. A command that only has the old form's three steps is built
 * exactly as before, so an older ShowSteward still reads it as its form; one with more steps reads, in
 * an older copy, as "changed in the rule editor", which it can still switch on and off and run.
 *
 * A timed message: a timer trigger, "only while live" and "at least N chat lines since it last
 * posted" (a post at stream start skips the chat lines, V1), and the rotating chat action.
 */
import { READ_ALOUD_ACTION, commandStepsOf, pricedActions, readAloudStepSchema, unsetSound, type ReadAloudStep } from "@showsteward/protocol";
import { ANIMATION_ACTION_NAME, SOUND_ACTION_NAME } from "../overlay/index.js";
import {
  commandTrigger,
  sameRuleData,
  timerTrigger,
  type ActionNode,
  type Condition,
  type Rule,
  type RuleInput,
  type Trigger,
  type ViewerRoleName,
} from "../engine/index.js";
import { COMMAND_REPLY_ACTION, NEXT_MESSAGE_ACTION } from "./actions.js";
import {
  COMMAND_PERMISSIONS,
  MAX_ALIASES,
  MAX_INTERVAL_MINUTES,
  MAX_MIN_CHAT_LINES,
  MAX_REPLY_LENGTH,
  MAX_ROTATION,
  type ChatCommand,
  type CommandKept,
  type CommandPermission,
  type CommandSound,
  type CommandsSettings,
  type TimedMessage,
} from "./definitions.js";

/** The cooldown key every command shares (V1's cooldowns between any two commands). */
export const SHARED_COOLDOWN_KEY = "commands";

/**
 * Kept on a command rule whose form says "Mods skip the cooldown": off. With cooldowns the rule's
 * own checks say so; with none, only this tag remembers it for when a shared cooldown is added.
 */
export const MODS_WAIT_TAG = "mods-wait-cooldown";

/**
 * A command's group (S-12 "Commands in groups") is kept on its rule as tags: "group:<id>", and "group-own-who"
 * or "group-own-wait" when it sets who can use it or its cooldowns itself. The values the rule's checks hold
 * are always what it uses, so the engine and an older ShowSteward need nothing else.
 */
const GROUP_TAG = "group:";
const GROUP_OWN_WHO_TAG = "group-own-who";
const GROUP_OWN_WAIT_TAG = "group-own-wait";
const isGroupTag = (t: string): boolean => t.startsWith(GROUP_TAG) || t === GROUP_OWN_WHO_TAG || t === GROUP_OWN_WAIT_TAG;

/** The group a rule's tags put it in, and whether it uses the group's who and cooldowns. */
export function groupOfTags(tags: readonly string[]): Required<Pick<ChatCommand, "group" | "groupWho" | "groupWait">> {
  const tag = tags.find((t) => t.startsWith(GROUP_TAG));
  return {
    group: tag ? tag.slice(GROUP_TAG.length) : null,
    groupWho: !tags.includes(GROUP_OWN_WHO_TAG),
    groupWait: !tags.includes(GROUP_OWN_WAIT_TAG),
  };
}

/**
 * The rule's tags with the form's "Mods skip the cooldown" and its group kept. A command that does not say
 * which group it is in (one read from elsewhere) keeps the group its tags have.
 */
export function commandTags(tags: readonly string[], command: Pick<ChatCommand, "modsSkipCooldown" | "group" | "groupWho" | "groupWait">): string[] {
  const keepGroup = command.group === undefined;
  const rest = tags.filter((t) => t !== MODS_WAIT_TAG && (keepGroup || !isGroupTag(t)));
  const group =
    keepGroup || command.group === null
      ? []
      : [
          `${GROUP_TAG}${command.group}`,
          ...(command.groupWho === false ? [GROUP_OWN_WHO_TAG] : []),
          ...(command.groupWait === false ? [GROUP_OWN_WAIT_TAG] : []),
        ];
  return [...rest, ...group, ...(command.modsSkipCooldown ? [] : [MODS_WAIT_TAG])];
}

/** The built-in `!commands` list (V1's list reply). */
export const COMMANDS_LIST_ID = "builtin-commands-list";

const ROLES: Record<CommandPermission, (ViewerRoleName | "everyone")[]> = {
  everyone: ["everyone"],
  followers: ["follower", "subscriber", "vip", "moderator", "broadcaster"],
  subscribers: ["subscriber", "vip", "moderator", "broadcaster"],
  vips: ["vip", "moderator", "broadcaster"],
  moderators: ["moderator", "broadcaster"],
  broadcaster: ["broadcaster"],
};

/** V1: moderators (and the broadcaster) skip cooldowns but still start them. */
const MODS: ViewerRoleName[] = ["broadcaster", "moderator"];
/** A cooldown's bypass that "Mods skip the cooldown" can say: nobody, or exactly the streamer and mods. */
const sayableBypass = (bypass: readonly string[]): boolean => bypass.length === 0 || (bypass.length === MODS.length && MODS.every((r) => bypass.includes(r)));

export type SharedCooldowns = Pick<CommandsSettings, "sharedCooldownSeconds" | "sharedUserCooldownSeconds">;

/** The shared cooldowns a command's rule was made with. */
export function sharedCooldownsOf(rule: Pick<Rule, "conditions">): SharedCooldowns {
  const seconds = (per: "rule" | "user"): number => {
    for (const c of rule.conditions) if (c.kind === "cooldown" && c.per === per && c.key === SHARED_COOLDOWN_KEY) return c.seconds;
    return 0;
  };
  return { sharedCooldownSeconds: seconds("rule"), sharedUserCooldownSeconds: seconds("user") };
}

/** The command's rule, but for its id and timestamps. */
export function commandRuleParts(
  command: ChatCommand,
  shared: SharedCooldowns,
): Omit<RuleInput, "meta"> & Pick<Rule, "triggers" | "conditions" | "actions" | "whileRunning" | "alsoPlayAlert"> {
  const bypass = command.modsSkipCooldown ? MODS : [];
  const conditions: Condition[] = [];
  if (command.liveOnly) conditions.push({ kind: "live", when: "live" });
  // S-13 "Or anyone with": roles widen the level. With Everyone they add nothing, but are kept for when another level is chosen.
  const roles = command.roles ?? [];
  if (command.permission !== "everyone" || roles.length > 0)
    conditions.push({
      kind: "role",
      anyOf: ROLES[command.permission],
      minTier: null,
      ifFollowerUnknown: "deny",
      ...(roles.length > 0 ? { ownRoles: [...roles] } : {}),
    });
  if (command.cooldownSeconds > 0) conditions.push({ kind: "cooldown", per: "rule", seconds: command.cooldownSeconds, key: null, bypass });
  if (command.userCooldownSeconds > 0) conditions.push({ kind: "cooldown", per: "user", seconds: command.userCooldownSeconds, key: null, bypass });
  if (shared.sharedCooldownSeconds > 0)
    conditions.push({ kind: "cooldown", per: "rule", seconds: shared.sharedCooldownSeconds, key: SHARED_COOLDOWN_KEY, bypass });
  if (shared.sharedUserCooldownSeconds > 0)
    conditions.push({ kind: "cooldown", per: "user", seconds: shared.sharedUserCooldownSeconds, key: SHARED_COOLDOWN_KEY, bypass });
  const steps = command.steps ?? formSteps(command);
  // S-13: "!tts" on its own reads nothing and doesn't use up the cooldown.
  if (readsWhatTheyTyped(steps)) conditions.splice(command.liveOnly ? 1 : 0, 0, SOMETHING_TYPED);
  conditions.push(...(command.extraChecks ?? []));
  const price = command.price;
  if (price?.on) conditions.push({ kind: "points", currency: price.currency, amount: price.amount, short: price.short });
  const kept = command.kept;
  return {
    name: kept?.ruleName ?? `!${command.name}`,
    kind: "command",
    enabled: command.enabled,
    triggers: [{ event: "chat.command", command: { name: command.name, aliases: [...command.aliases] } }, ...(command.extraTriggers ?? [])],
    conditions,
    actions: pricedActions(price, steps, kept?.stopOnError ?? false),
    whileRunning: kept?.whileRunning ?? "parallel",
    alsoPlayAlert: kept?.alsoPlayAlert ?? true,
  };
}

/** The old form's steps: the animation, the reply, then Read aloud (which waits for the animation). */
export function formSteps(command: Pick<ChatCommand, "animation" | "sound" | "soundVolume" | "reply" | "readAloud">): ActionNode[] {
  const steps: ActionNode[] = [];
  if (command.animation) {
    const sound = soundParam(command.sound, command.soundVolume);
    steps.push({
      type: "action",
      action: ANIMATION_ACTION_NAME,
      params: { animation: command.animation, lane: "effects", sound, wait: command.readAloud !== null },
    });
  }
  if (command.reply) steps.push({ type: "action", action: COMMAND_REPLY_ACTION, params: { text: command.reply } });
  if (command.readAloud) steps.push({ type: "action", action: READ_ALOUD_ACTION, params: { ...command.readAloud, minAmount: null } });
  return steps;
}

/** A Read aloud step anywhere in them reads what the viewer typed after the command. */
const readsWhatTheyTyped = (steps: readonly ActionNode[]): boolean =>
  steps.flatMap(actionsIn).some((a) => a.action === READ_ALOUD_ACTION && a.params.read === "message");

/** The old form's fields, in normal form, as a save from it changes a longer list of steps. */
export interface FormChange {
  animation?: string | null;
  sound?: CommandSound;
  soundVolume?: number;
  reply?: string;
  readAloud?: ReadAloudStep | null;
}

type Act = Extract<ActionNode, { type: "action" }>;

/**
 * A save from the old form's fields (an import, a pack, "Use one set") applied to a longer list of
 * steps: each changes the first step of its kind, anywhere in the list; a reply of "" or a null
 * animation or Read aloud takes that step away; one with no step of its kind yet is added at the end.
 */
export function patchSteps(steps: readonly ActionNode[], change: FormChange, current: Pick<ChatCommand, "sound" | "soundVolume">): ActionNode[] {
  let list = [...steps];
  const sound = change.sound ?? current.sound;
  const volume = change.soundVolume ?? current.soundVolume;
  const isAnimation = (a: Act): boolean => a.action === ANIMATION_ACTION_NAME;
  const isReply = (a: Act): boolean => a.action === COMMAND_REPLY_ACTION || a.action === "chat.send";
  const isRead = (a: Act): boolean => a.action === READ_ALOUD_ACTION;
  const has = (is: (a: Act) => boolean): boolean => list.flatMap(actionsIn).some(is);
  const put = (is: (a: Act) => boolean, next: (a: Act) => ActionNode | null): void => {
    list = replaceFirst(list, is, next).steps;
  };
  if (change.animation !== undefined) {
    const id = change.animation;
    if (id === null) put(isAnimation, () => null);
    else if (has(isAnimation)) put(isAnimation, (a) => ({ ...a, params: { ...a.params, animation: id } }));
    else
      list.push({ type: "action", action: ANIMATION_ACTION_NAME, params: { animation: id, lane: "effects", sound: soundParam(sound, volume), wait: false } });
  }
  if (change.sound !== undefined || change.soundVolume !== undefined)
    put(isAnimation, (a) => ({ ...a, params: { ...a.params, sound: soundParam(sound, volume) } }));
  if (change.reply !== undefined) {
    const text = change.reply;
    if (text === "") put(isReply, () => null);
    else if (has(isReply)) put(isReply, (a) => ({ ...a, params: { ...a.params, text } }));
    else list.push({ type: "action", action: COMMAND_REPLY_ACTION, params: { text } });
  }
  if (change.readAloud !== undefined) {
    const read = change.readAloud;
    if (read === null) put(isRead, () => null);
    else if (has(isRead)) put(isRead, (a) => ({ ...a, params: { ...read, minAmount: null } }));
    else list.push({ type: "action", action: READ_ALOUD_ACTION, params: { ...read, minAmount: null } });
  }
  return list;
}

/** The list with the first action that `is` changed (or taken away, for null), looking inside sequences and same-time groups. */
function replaceFirst(steps: readonly ActionNode[], is: (a: Act) => boolean, next: (a: Act) => ActionNode | null): { steps: ActionNode[]; done: boolean } {
  const out: ActionNode[] = [];
  let done = false;
  for (const step of steps) {
    if (done) out.push(step);
    else if (step.type === "action" && is(step)) {
      const made = next(step);
      if (made) out.push(made);
      done = true;
    } else if (step.type === "sequence") {
      const inner = replaceFirst(step.steps, is, next);
      out.push({ ...step, steps: inner.steps });
      done = inner.done;
    } else if (step.type === "parallel") {
      const branches: ActionNode[] = [];
      for (const branch of step.branches) {
        if (done) branches.push(branch);
        else {
          const inner = replaceFirst([branch], is, next);
          branches.push(...inner.steps);
          done = inner.done;
        }
      }
      out.push({ ...step, branches });
    } else out.push(step);
  }
  return { steps: out, done };
}

/** A command that reads what the viewer typed runs only when they typed something after it. */
const SOMETHING_TYPED: Condition = { kind: "text", field: "args", mode: "pattern", value: "?*", caseSensitive: false };

/** The form's Read aloud step from the action's params; null when they can't be read. */
export function readAloudOfParams(params: Record<string, unknown>): ReadAloudStep | null {
  const parsed = readAloudStepSchema.safeParse({ voice: null, speed: 1, volume: 1, read: "message", text: "", ...params });
  return parsed.success ? parsed.data : null;
}

/** The animation action's sound, as an alert's (../alerts/compile.ts playNode). */
function soundParam(sound: CommandSound, volume: number): Record<string, unknown> {
  if (sound.source === "library") return { source: "library", id: sound.id, volume };
  if (sound.source === "file") return { source: "file", asset: sound.asset, volume };
  return { source: sound.source, volume };
}

/** The form's sound from the action's. One that isn't set (or isn't understood) is what is heard of `animation` then. */
function soundOfParam(param: unknown, animation: string | null): { sound: CommandSound; volume: number } {
  const unset: CommandSound = animation === null ? { source: "none" } : unsetSound(animation);
  if (typeof param !== "object" || param === null) return { sound: unset, volume: 1 };
  const p = param as { source?: unknown; id?: unknown; asset?: unknown; volume?: unknown };
  const volume = typeof p.volume === "number" && p.volume >= 0 && p.volume <= 1 ? p.volume : 1;
  if (p.source === "library" && typeof p.id === "string") return { sound: { source: "library", id: p.id }, volume };
  if (p.source === "file" && typeof p.asset === "string") return { sound: { source: "file", asset: p.asset }, volume };
  if (p.source === "animation" || p.source === "none") return { sound: { source: p.source }, volume };
  return { sound: unset, volume };
}

const actionsIn = (node: ActionNode): Extract<ActionNode, { type: "action" }>[] => {
  if (node.type === "action") return [node];
  if (node.type === "sequence") return node.steps.flatMap(actionsIn);
  if (node.type === "parallel") return node.branches.flatMap(actionsIn);
  if (node.type === "random") return node.choices.flatMap((c) => actionsIn(c.action));
  if (node.type === "first") return [...node.cases.flatMap((c) => actionsIn(c.action)), ...(node.otherwise ? actionsIn(node.otherwise) : [])];
  return [];
};

const str = (v: unknown): string | null => (typeof v === "string" ? v : null);

/** Same parts as the rule has, for the "can the form show it" check. */
function sameParts(rule: Rule, parts: Pick<Rule, "triggers" | "conditions" | "actions" | "whileRunning" | "alsoPlayAlert">): boolean {
  return (
    sameRuleData(rule.triggers, parts.triggers) &&
    sameRuleData(rule.conditions, parts.conditions) &&
    sameRuleData(rule.actions, parts.actions) &&
    rule.whileRunning === parts.whileRunning &&
    rule.alsoPlayAlert === parts.alsoPlayAlert
  );
}

export interface CommandView {
  command: ChatCommand;
  /**
   * Its own editor can change it: it has a chat command to be a command by. Since UX-001 that is every
   * command; one whose chat command was taken away in the rule editor is changed there.
   */
  editable: boolean;
  /** Its steps are only what the old form made (an animation, a reply, Read aloud), built as the form built them. */
  simple: boolean;
}

/** The old form's animation, sound, reply and Read aloud, read from a command's steps (the first of each). */
export function formOfSteps(steps: readonly ActionNode[]): Pick<ChatCommand, "animation" | "sound" | "soundVolume" | "reply" | "readAloud"> {
  const actions = steps.flatMap(actionsIn);
  const animationAction = actions.find((a) => a.action === ANIMATION_ACTION_NAME);
  const replyAction = actions.find((a) => a.action === COMMAND_REPLY_ACTION || a.action === "chat.send");
  const readAction = actions.find((a) => a.action === READ_ALOUD_ACTION);
  // A command that plays a sound on its own (made in the rule editor): the form shows that sound.
  const soundAction = animationAction ? undefined : actions.find((a) => a.action === SOUND_ACTION_NAME);
  const soundParams = soundAction?.params.sound;
  // Without an animation the form's sound is the animation's own, as a new command's.
  const { sound, volume } = animationAction
    ? soundOfParam(animationAction.params.sound, str(animationAction.params.animation))
    : soundAction && typeof soundParams === "object" && soundParams !== null
      ? soundOfParam({ ...soundParams, volume: soundAction.params.volume ?? 1 }, null)
      : { sound: { source: "animation" } as const, volume: 1 };
  return {
    animation: str(animationAction?.params.animation),
    sound,
    soundVolume: volume,
    reply: (str(replyAction?.params.text) ?? "").slice(0, MAX_REPLY_LENGTH),
    readAloud: readAction ? readAloudOfParams(readAction.params) : null,
  };
}

/** Reads a command rule: its settings, its steps, and what else it has, kept as it is. */
export function readCommand(rule: Rule, shared: SharedCooldowns): CommandView {
  const trigger = commandTrigger(rule);
  const name =
    trigger?.name ??
    (rule.name
      .replace(/^!/, "")
      .toLowerCase()
      .replace(/[^a-z0-9_]/g, "")
      .slice(0, 50) ||
      "command");
  const { price, steps, stopOnError } = commandStepsOf(rule.actions);
  const commandAt = rule.triggers.findIndex((t) => t.event === "chat.command");
  const extraTriggers: Trigger[] = rule.triggers.filter((_, i) => i !== commandAt);

  // The checks its settings make are read into them; every other check is kept as it is, in order.
  const extraChecks: Condition[] = [];
  let live = false;
  let role: Extract<Condition, { kind: "role" }> | undefined;
  let permission: CommandPermission = "everyone";
  let roles: string[] = [];
  let own: Partial<Record<"rule" | "user", Extract<Condition, { kind: "cooldown" }>>> = {};
  const cooldowns: Extract<Condition, { kind: "cooldown" }>[] = [];
  /** Whether the cooldowns read into the settings let mods skip them; null until one is read. */
  let ownSkip: boolean | null = null;
  const typed = readsWhatTheyTyped(steps);
  let typedSeen = false;
  let priceSeen = false;
  for (const c of rule.conditions) {
    if (c.kind === "live" && c.when === "live" && !live) live = true;
    else if (typed && !typedSeen && sameRuleData(c, SOMETHING_TYPED)) typedSeen = true;
    else if (c.kind === "role" && !role && c.minTier === null && c.ifFollowerUnknown === "deny" && levelOf(c) !== null) {
      role = c;
      permission = levelOf(c) ?? "everyone";
      roles = c.ownRoles ?? [];
    } else if (c.kind === "cooldown" && c.key === null && !own[c.per] && sayableBypass(c.bypass) && (ownSkip === null || ownSkip === c.bypass.length > 0)) {
      // AUD5-1: only a cooldown whose bypass "Mods skip the cooldown" can say, the same as the other's; any other is kept as it is.
      ownSkip ??= c.bypass.length > 0;
      own = { ...own, [c.per]: c };
      cooldowns.push(c);
    } else if (c.kind === "cooldown" && c.key === SHARED_COOLDOWN_KEY) cooldowns.push(c);
    else if (c.kind === "points" && !priceSeen && price?.on && c.currency === price.currency && c.amount === price.amount && c.short === price.short)
      priceSeen = true;
    else extraChecks.push(c);
  }
  const form = formOfSteps(steps);
  const ruleName = rule.name === `!${name}` ? null : rule.name;
  const kept: CommandKept | undefined =
    ruleName === null && rule.whileRunning === "parallel" && rule.alsoPlayAlert && !stopOnError
      ? undefined
      : { whileRunning: rule.whileRunning, alsoPlayAlert: rule.alsoPlayAlert, ruleName, stopOnError };
  const command: ChatCommand = {
    id: rule.id,
    name,
    aliases: (trigger?.aliases ?? []).slice(0, MAX_ALIASES),
    reply: form.reply,
    permission,
    ...(roles.length > 0 ? { roles: [...roles] } : {}),
    cooldownSeconds: own.rule?.seconds ?? 0,
    userCooldownSeconds: own.user?.seconds ?? 0,
    enabled: rule.enabled,
    animation: form.animation,
    sound: form.sound,
    soundVolume: form.soundVolume,
    modsSkipCooldown: ownSkip ?? (cooldowns.length === 0 ? !rule.meta.tags.includes(MODS_WAIT_TAG) : cooldowns.some((c) => c.bypass.includes("moderator"))),
    liveOnly: live,
    readAloud: form.readAloud,
    price,
    steps,
    extraTriggers,
    extraChecks,
    ...(kept ? { kept } : {}),
    ...groupFields(rule.meta.tags),
  };
  const simple =
    extraTriggers.length === 0 &&
    extraChecks.length === 0 &&
    kept === undefined &&
    sameParts(rule, commandRuleParts({ ...command, steps: undefined, extraTriggers: [], extraChecks: [] }, shared));
  return { command, editable: trigger !== undefined, simple };
}

/** A command in no group says nothing of groups, as before there were any. */
function groupFields(tags: readonly string[]): Pick<ChatCommand, "group" | "groupWho" | "groupWait"> {
  const g = groupOfTags(tags);
  return g.group === null ? {} : g;
}

/** The level a "who can use it" check stands for, or null when it is one the settings can't make. */
function levelOf(role: Extract<Condition, { kind: "role" }>): CommandPermission | null {
  // Everyone with roles kept for later (S-13): only the form makes that check.
  if (role.anyOf.length === 1 && role.anyOf[0] === "everyone") return (role.ownRoles?.length ?? 0) > 0 ? "everyone" : null;
  const have = [...role.anyOf].sort();
  return COMMAND_PERMISSIONS.find((p) => p !== "everyone" && sameRuleData([...ROLES[p]].sort(), have)) ?? null;
}

/** The timed message's rule, but for its id and timestamps. */
export function timedRuleParts(
  timed: TimedMessage,
): Omit<RuleInput, "meta"> & Pick<Rule, "triggers" | "conditions" | "actions" | "whileRunning" | "alsoPlayAlert"> {
  const conditions: Condition[] = [];
  if (timed.onlyWhenLive) conditions.push({ kind: "live", when: "live" });
  // withinMinutes null: counted since this rule last posted (or since ShowSteward started).
  const activity: Condition = { kind: "chatActivity", minMessages: timed.minChatLines, withinMinutes: null };
  if (timed.minChatLines > 0) {
    conditions.push(timed.atStreamStart ? { kind: "any", conditions: [{ kind: "field", field: "atStreamStart", equals: true }, activity] } : activity);
  }
  return {
    name: timed.name,
    kind: "timer",
    enabled: timed.enabled,
    triggers: [{ event: "timer.fired", timer: { intervalSeconds: timed.intervalMinutes * 60, atStreamStart: timed.atStreamStart, startDelaySeconds: 0 } }],
    conditions,
    actions: { type: "action", action: NEXT_MESSAGE_ACTION, params: { messages: [...timed.messages] } },
    // A post that comes round while the last is still going is not wanted twice.
    whileRunning: "ignore",
    alsoPlayAlert: true,
  };
}

export interface TimedView {
  timed: TimedMessage;
  editable: boolean;
}

/** Reads a timer rule's simple form, as far as it goes. */
export function readTimed(rule: Rule): TimedView {
  const timer = timerTrigger(rule);
  const flat = rule.conditions.flatMap((c) => (c.kind === "any" || c.kind === "all" ? c.conditions : [c]));
  const activity = flat.find((c): c is Extract<Condition, { kind: "chatActivity" }> => c.kind === "chatActivity");
  const action = actionsIn(rule.actions).find((a) => a.action === NEXT_MESSAGE_ACTION || a.action === "chat.send");
  const raw = action?.action === NEXT_MESSAGE_ACTION ? action.params.messages : [action?.params.text];
  const messages = (Array.isArray(raw) ? raw : [])
    .filter((m): m is string => typeof m === "string" && m.length > 0)
    .map((m) => m.slice(0, MAX_REPLY_LENGTH))
    .slice(0, MAX_ROTATION);
  const minutes = Math.round((timer?.intervalSeconds ?? 900) / 60);
  const timed: TimedMessage = {
    id: rule.id,
    name: rule.name,
    enabled: rule.enabled,
    messages: messages.length > 0 ? messages : ["(no message)"],
    intervalMinutes: Math.min(MAX_INTERVAL_MINUTES, Math.max(1, minutes)),
    minChatLines: Math.min(MAX_MIN_CHAT_LINES, activity?.minMessages ?? 0),
    onlyWhenLive: rule.conditions.some((c) => c.kind === "live" && c.when === "live"),
    atStreamStart: timer?.atStreamStart ?? false,
  };
  const editable = timer !== undefined && rule.triggers.length === 1 && messages.length > 0 && sameParts(rule, timedRuleParts(timed));
  return { timed, editable };
}
