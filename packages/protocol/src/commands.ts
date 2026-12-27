/**
 * Chat commands and timed messages as windows see them (roadmap tasks 6.1 and 6.4): the shapes
 * behind the `commands.*` and `timedMessages.*` methods. Both are rules in the rule store (decision
 * record 4; S-13 "A command is a rule too"), of kind "command" and "timer"; these are their simple
 * forms. The Core's commands module (packages/core/src/commands) reads and writes them; these
 * schemas only describe them. A command can also be opened in the rule editor with `rules.get`
 * (its id is the rule's id), and tested with `rules.test`.
 *
 * - Results are what the Core saved, already in normal form, so they are checked against the
 *   module's real limits.
 * - Params are checked for shape and size only. The module checks the rules (lengths, ranges,
 *   names, placeholders) and answers with a sentence a streamer can read, which windows show as
 *   it is. Checking those here too would answer with a technical message instead.
 * - A change made here, in another window, in the rule editor or by an import is announced on the
 *   `settings.changed` topic for the area "rules" (the shared settings: area "commands").
 *
 * The limits repeat the module's (protocol cannot import the Core); a Core test checks they match.
 */
import { z } from "zod";
import { alertSoundSchema } from "./alerts.js";
import { commandPriceSchema, POINTS_TAKE_ACTION, type CommandPrice } from "./points.js";
import { readAloudStepSchema } from "./read-aloud.js";
import { actionNodeSchema, conditionSchema, triggerSchema, type ActionNode } from "./rules.js";

export const COMMANDS_LIMITS = {
  maxCommands: 200,
  maxAliases: 10,
  maxTimedMessages: 50,
  /** Most messages one timed message rotates through. */
  maxRotation: 20,
  /** One chat message. */
  maxReplyLength: 500,
  maxCooldownSeconds: 24 * 60 * 60,
  maxIntervalMinutes: 24 * 60,
  maxMinChatLines: 1000,
  /** A command name or other name, without the "!". */
  maxNameLength: 50,
  /** A timed message's label. */
  maxLabelLength: 100,
  /** Command groups (S-12 "Commands in groups"). */
  maxGroups: 20,
  maxGroupNameLength: 40,
} as const;

/**
 * Who may use a command (S-13 "Who can use it": Everyone, Followers, Subs, VIPs, Mods). Each level
 * includes the ones after it; the broadcaster and moderators can always use every command.
 * "followers" is checked with Twitch's Get Channel Followers, which needs the
 * moderator:read:followers permission ShowSteward already asks for at sign-in.
 */
export const COMMAND_PERMISSION_LEVELS = ["everyone", "followers", "subscribers", "vips", "moderators", "broadcaster"] as const;
export const commandPermissionSchema = z.enum(COMMAND_PERMISSION_LEVELS);
export type CommandPermissionLevel = z.output<typeof commandPermissionSchema>;

/** A command's or timed message's id: its rule's id, 1 to 64 letters, digits, - or _. */
export const commandsItemIdSchema = z.string().regex(/^[A-Za-z0-9_-]{1,64}$/, "not a valid id");

/** A command group's id: "g-" and up to 22 letters, digits, - or _. */
export const commandGroupIdSchema = z.string().regex(/^g-[A-Za-z0-9_-]{1,22}$/, "not a valid group id");

const L = COMMANDS_LIMITS;
/** Most steps at the top of a command's list (the rule store checks the whole tree's size). */
export const COMMAND_STEPS_MAX = 100;
const count = (max: number) => z.number().int().min(0).max(max);

/**
 * A command's actions from its price and its own steps (decision record 60): with a price, take it
 * first and run the steps only if it could; a price switched off keeps its action, which takes nothing.
 * The Core builds every command's rule with this, and the rule editor wraps a command's steps again.
 * `stopOnError` is the steps' own "if a step fails, stop" (the rule editor's Running).
 */
export function pricedActions(price: CommandPrice | null, steps: readonly ActionNode[], stopOnError = false): ActionNode {
  const inner: ActionNode = { type: "sequence", steps: [...steps], stopOnError };
  if (!price) return inner;
  return { type: "sequence", steps: [{ type: "action", action: POINTS_TAKE_ACTION, params: { ...price } }, inner], stopOnError: true };
}

/** Where a priced command's price is: the top sequence that stops on a failure and takes it once, at its top. */
function priceAt(actions: ActionNode): { at: number; price: CommandPrice } | null {
  if (actions.type !== "sequence" || !actions.stopOnError) return null;
  const takes = actions.steps.flatMap((s, i) => (s.type === "action" && s.action === POINTS_TAKE_ACTION ? [i] : []));
  const at = takes.length === 1 ? (takes[0] ?? -1) : -1;
  const step = actions.steps[at];
  const parsed = step?.type === "action" ? commandPriceSchema.safeParse(step.params) : null;
  return parsed?.success ? { at, price: parsed.data } : null;
}

/**
 * The price and the command's own steps from its rule's actions (pricedActions, undone). The price may
 * have been moved among the steps by an older rule editor: wherever it is at the top, it is the price,
 * and the steps beside it are the command's, with the group it used to run (and any other in-order group
 * that does not stop) opened out, so a priced command never shows its steps inside a "These, in order" group.
 */
export function commandStepsOf(actions: ActionNode): { price: CommandPrice | null; steps: ActionNode[]; stopOnError: boolean } {
  const found = priceAt(actions);
  if (!found || actions.type !== "sequence") {
    if (actions.type === "sequence") return { price: null, steps: [...actions.steps], stopOnError: actions.stopOnError };
    return { price: null, steps: [actions], stopOnError: false };
  }
  const rest = actions.steps.filter((_, i) => i !== found.at);
  const only = rest[0];
  if (rest.length === 1 && only?.type === "sequence") return { price: found.price, steps: [...only.steps], stopOnError: only.stopOnError };
  return { price: found.price, steps: rest.flatMap((s) => (s.type === "sequence" && !s.stopOnError ? s.steps : [s])), stopOnError: false };
}

/**
 * A path in a command rule's saved actions (as the Core reports a step: "steps", 2, ...) as a path in
 * its own list of steps (commandStepsOf), or null for the price's own step. Unpriced: the same path.
 */
export function commandStepPath(actions: ActionNode, path: readonly (string | number)[]): (string | number)[] | null {
  const found = priceAt(actions);
  if (!found || actions.type !== "sequence") return [...path];
  const [first, at, ...rest] = path;
  if (path.length === 0) return [];
  if (first !== "steps" || typeof at !== "number" || at === found.at) return null;
  const others = actions.steps.map((s, i) => ({ s, i })).filter(({ i }) => i !== found.at);
  const only = others[0];
  if (others.length === 1 && only?.s.type === "sequence") return [...rest];
  // Count the steps before this one, a group that was opened out counting as its steps.
  let place = 0;
  for (const { s, i } of others) {
    const opened = s.type === "sequence" && !s.stopOnError;
    if (i === at) {
      if (!opened) return ["steps", place, ...rest];
      const [inner, index, ...deeper] = rest;
      return inner === "steps" && typeof index === "number" ? ["steps", place + index, ...deeper] : null;
    }
    place += opened && s.type === "sequence" ? s.steps.length : 1;
  }
  return null;
}

/**
 * A command as the Commands screen shows it (S-12, S-13). A command is a rule of kind "command"
 * (decision record 4); this is its simple form. When the rule was changed in the rule editor in a
 * way this form cannot show, `editable` is false and the form holds what could be read.
 */
export const chatCommandSchema = z.object({
  /** The rule's id. */
  id: commandsItemIdSchema,
  /** Lower case, without the "!": "discord". */
  name: z.string().min(1).max(L.maxNameLength),
  /** Other names that run it, lower case, without "!" (S-13 "Also works as"). */
  aliases: z.array(z.string().min(1).max(L.maxNameLength)).max(L.maxAliases),
  /** What ShowSteward says; "" for none (a command with an animation or a sound needs no reply). */
  reply: z.string().max(L.maxReplyLength),
  permission: commandPermissionSchema,
  /**
   * S-13 "Or anyone with" (decision record 63): the streamer's own roles, by id, that may also use it. They widen
   * `permission`, never narrow it; kept while `permission` is "everyone", where they add nothing.
   */
  roles: z.array(z.string().max(40)).max(50).optional(),
  /** Seconds between any two uses (S-13 "For everyone"). */
  cooldownSeconds: count(L.maxCooldownSeconds),
  /** Seconds before the same viewer can use it again (S-13 "For each person"). */
  userCooldownSeconds: count(L.maxCooldownSeconds),
  enabled: z.boolean(),
  /** S-13 "Play an animation": a library animation id, played in the Full-screen effects lane; null for none. */
  animation: z.string().max(64).nullable().optional(),
  /**
   * S-13 "Sound", with "Play an animation": the sound that comes with the animation (the default),
   * one of ShowSteward's own, one of the streamer's sound files, or none. The same choices as an
   * alert's (S-10); the chosen one plays instead of the animation's own.
   */
  sound: alertSoundSchema.optional(),
  /** The sound's volume, 0 to 1. */
  soundVolume: z.number().min(0).max(1).optional(),
  /** S-13 "Mods skip the cooldown". */
  modsSkipCooldown: z.boolean().optional(),
  /** S-13 "Only while I'm live": off stream, the command is ignored. */
  liveOnly: z.boolean().optional(),
  /** S-13 "Read aloud" (decision record 40): read after the animation; null or missing for none. */
  readAloud: readAloudStepSchema.nullable().optional(),
  /**
   * S-13 "Costs points" (decision record 60): taken only once everything else has let it run; null or missing
   * for none. Hotkeys, deck buttons and the dashboard run it free.
   */
  price: commandPriceSchema.nullable().optional(),
  /** S-12 "Uses", counted since ShowSteward was installed (test runs not counted). */
  uses: z.number().int().nonnegative().optional(),
  /** S-13 "Last used by tin_can_tom at 20:43". */
  lastUsed: z
    .object({ by: z.string().max(64).nullable(), at: z.number().int().nonnegative() })
    .nullable()
    .optional(),
  /**
   * The command's own steps, in order (UX-001): its rule's actions with the price taken away, so a
   * priced command's steps read as an unpriced one's. The command editor shows and changes these.
   */
  steps: z.array(actionNodeSchema).max(COMMAND_STEPS_MAX).optional(),
  /** What else starts it besides its chat command (a hotkey, a deck button, another event). */
  extraTriggers: z.array(triggerSchema).max(8).optional(),
  /** Checks of its own beyond what its settings make (who, cooldowns, live, price), kept as they are. */
  extraChecks: z.array(conditionSchema).max(20).optional(),
  /** False only when the rule has no chat command to be a command by (the editor then shows it as it is). */
  editable: z.boolean().optional(),
  /** The built-in `!commands` list. */
  builtIn: z.boolean().optional(),
  /** When it last changed: what a save made from this version sends as `readAt`. */
  updated: z.number().int().nonnegative().optional(),
  /**
   * What would stop one of its steps working now (S-13-lights: "Needs a look: Home Assistant isn't connected"), as
   * the rule editor's problems are, with the path in its own `steps` ("actions.steps[2]"). Missing or empty: none.
   */
  problems: z
    .array(z.object({ path: z.string().max(400), action: z.string().max(64), reason: z.string().max(600) }))
    .max(COMMAND_STEPS_MAX)
    .optional(),
  /** S-13 "Group": the group it is in (S-12 "Commands in groups"); null or missing for none. */
  group: commandGroupIdSchema.nullable().optional(),
  /**
   * In a group: who can use it is the group's (S-13 "Use the group's"). `permission` and `roles` are always
   * what it uses, the group's when this is on.
   */
  groupWho: z.boolean().optional(),
  /** In a group: its cooldowns are the group's; the two cooldowns above are always what it uses. */
  groupWait: z.boolean().optional(),
});
export type ChatCommandMessage = z.output<typeof chatCommandSchema>;

/**
 * A group of commands (S-12 "Commands in groups"): a name, a switch, and what its commands use unless they set
 * their own (who can use them, the two cooldowns). Switched off, none of its commands run, whatever their own
 * switches say, so switching it on again brings back what was on.
 */
const commandGroupShape = z.object({
  id: commandGroupIdSchema,
  name: z.string().min(1).max(L.maxGroupNameLength),
  enabled: z.boolean(),
  permission: commandPermissionSchema,
  roles: z.array(z.string().max(40)).max(50).optional(),
  cooldownSeconds: count(L.maxCooldownSeconds),
  userCooldownSeconds: count(L.maxCooldownSeconds),
});
// eslint-disable-next-line @typescript-eslint/no-empty-object-type -- an interface keeps the app contract short enough to write out (TS7056)
export interface CommandGroupMessage extends z.output<typeof commandGroupShape> {}
export const commandGroupSchema: z.ZodType<CommandGroupMessage, CommandGroupMessage> = commandGroupShape;

/** A timed message (S-16 "Timers"): a rule of kind "timer". */
export const timedMessageSchema = z.object({
  id: commandsItemIdSchema,
  /** A label for the screen: "Socials reminder". */
  name: z.string().min(1).max(L.maxLabelLength),
  enabled: z.boolean(),
  /** Posted in turn, one each time the interval comes round. */
  messages: z.array(z.string().min(1).max(L.maxReplyLength)).min(1).max(L.maxRotation),
  intervalMinutes: z.number().int().min(1).max(L.maxIntervalMinutes),
  /** Viewers' chat lines needed since the last post. 0 posts regardless. */
  minChatLines: count(L.maxMinChatLines),
  /** Post only while the stream is live (S-16: "Timers only run while you are live"). */
  onlyWhenLive: z.boolean(),
  /** Also post when the stream starts, whatever the chat lines (V1). */
  atStreamStart: z.boolean().optional(),
  /** When it is next due (S-16 "next in 8:12"); null when it is off or not running. Milliseconds since the Unix epoch. */
  nextAt: z.number().int().nonnegative().nullable().optional(),
  /** When it last posted; null if never. */
  lastPostedAt: z.number().int().nonnegative().nullable().optional(),
  /** False when the rule was changed in the rule editor in a way this form cannot show. */
  editable: z.boolean().optional(),
});
export type TimedMessageMessage = z.output<typeof timedMessageSchema>;

/** Settings shared by every command (V1's): a cooldown between any two commands and one per viewer across all commands. 0 is off. */
export const commandsSettingsSchema = z.object({
  sharedCooldownSeconds: count(L.maxCooldownSeconds),
  sharedUserCooldownSeconds: count(L.maxCooldownSeconds),
});
export type CommandsSettingsMessage = z.output<typeof commandsSettingsSchema>;

const limit = z.number().int().nonnegative();

/**
 * `commands.list`: both lists, the placeholders each kind of message may use (names without
 * braces: "user", "1"), and the Core's limits, so a window can count characters and items
 * without keeping its own copy of them.
 */
export const commandsListSchema = z.object({
  commands: z.array(chatCommandSchema).max(L.maxCommands),
  timedMessages: z.array(timedMessageSchema).max(L.maxTimedMessages),
  placeholders: z.object({
    command: z.array(z.string().max(32)).max(50),
    timedMessage: z.array(z.string().max(32)).max(50),
  }),
  limits: z.object({
    maxCommands: limit,
    maxAliases: limit,
    maxTimedMessages: limit,
    maxRotation: limit,
    maxReplyLength: limit,
    maxCooldownSeconds: limit,
    maxIntervalMinutes: limit,
    maxMinChatLines: limit,
  }),
  /** The settings shared by every command. */
  settings: commandsSettingsSchema.optional(),
  /** Command groups, in the order they were made (S-12 "Commands in groups"). */
  groups: z.array(commandGroupSchema).max(L.maxGroups).optional(),
});
export type CommandsList = z.output<typeof commandsListSchema>;

// ---- Params: shape and size only (see the note at the top). ----

/** Room for spaces and a "!" the Core tidies away, and for a value that is too long to reach the Core's own message. */
const ROOM = 4;
const loose = (max: number) => z.string().max(max * ROOM);
const looseNumber = z.number();

/** `commands.save`: no id adds a command; an id replaces that command. */
export const chatCommandInputSchema = z.object({
  id: commandsItemIdSchema.optional(),
  name: loose(L.maxNameLength),
  aliases: z
    .array(loose(L.maxNameLength))
    .max(L.maxAliases * ROOM)
    .optional(),
  /** Needed unless the command plays an animation or a sound. */
  reply: loose(L.maxReplyLength).optional(),
  permission: commandPermissionSchema.optional(),
  /** S-13 "Or anyone with": missing keeps what the command has. */
  roles: z.array(z.string().max(40)).max(50).optional(),
  cooldownSeconds: looseNumber.optional(),
  userCooldownSeconds: looseNumber.optional(),
  enabled: z.boolean().optional(),
  animation: z.string().max(64).nullable().optional(),
  /** A plain id is one of ShowSteward's own sounds; null is the animation's own. */
  sound: z
    .union([z.string().max(64), alertSoundSchema])
    .nullable()
    .optional(),
  soundVolume: looseNumber.optional(),
  modsSkipCooldown: z.boolean().optional(),
  liveOnly: z.boolean().optional(),
  /** S-13 "Read aloud"; null takes it away, missing keeps what the command has. */
  readAloud: readAloudStepSchema.nullable().optional(),
  /** S-13 "Costs points"; null takes it away, missing keeps what the command has. */
  price: commandPriceSchema.nullable().optional(),
  /**
   * The command's whole list of steps (UX-001); missing keeps what the command has. Given, it is what
   * the command does, and animation, sound, reply and readAloud are read from it, not sent.
   */
  steps: z.array(actionNodeSchema).max(COMMAND_STEPS_MAX).optional(),
  /** Its other triggers; missing keeps them. */
  extraTriggers: z.array(triggerSchema).max(8).optional(),
  /** Its own extra checks; missing keeps them. */
  extraChecks: z.array(conditionSchema).max(20).optional(),
  /** S-13 "Group": a group's id, or null for none; missing keeps the group it is in. */
  group: commandGroupIdSchema.nullable().optional(),
  /** In a group, "Use the group's" for who can use it; missing keeps it (on for a command joining a group). */
  groupWho: z.boolean().optional(),
  /** In a group, "Use the group's" for the cooldowns; missing keeps it (on for a command joining a group). */
  groupWait: z.boolean().optional(),
});
export type ChatCommandInputMessage = z.output<typeof chatCommandInputSchema>;

/**
 * `commands.saveGroup`: no id makes a group, an id changes that one; fields left out keep what it has.
 * `commands`, when given, is every command in it (S-12 Group settings "Commands in it").
 */
const commandGroupInputShape = z.object({
  group: z.object({
    id: commandGroupIdSchema.optional(),
    name: loose(L.maxGroupNameLength).optional(),
    enabled: z.boolean().optional(),
    permission: commandPermissionSchema.optional(),
    roles: z.array(z.string().max(40)).max(50).optional(),
    cooldownSeconds: looseNumber.optional(),
    userCooldownSeconds: looseNumber.optional(),
  }),
  commands: z.array(commandsItemIdSchema).max(L.maxCommands).optional(),
});
// eslint-disable-next-line @typescript-eslint/no-empty-object-type -- an interface keeps the app contract short enough to write out (TS7056)
export interface CommandGroupInputMessage extends z.output<typeof commandGroupInputShape> {}
export const commandGroupInputSchema: z.ZodType<CommandGroupInputMessage, CommandGroupInputMessage> = commandGroupInputShape;
const commandGroupTargetShape = z.object({ id: commandGroupIdSchema });
// eslint-disable-next-line @typescript-eslint/no-empty-object-type -- an interface keeps the app contract short enough to write out (TS7056)
export interface CommandGroupTarget extends z.output<typeof commandGroupTargetShape> {}
export const commandGroupTargetSchema: z.ZodType<CommandGroupTarget, CommandGroupTarget> = commandGroupTargetShape;
const commandGroupSetEnabledShape = z.object({ id: commandGroupIdSchema, enabled: z.boolean() });
// eslint-disable-next-line @typescript-eslint/no-empty-object-type -- an interface keeps the app contract short enough to write out (TS7056)
export interface CommandGroupSetEnabled extends z.output<typeof commandGroupSetEnabledShape> {}
export const commandGroupSetEnabledSchema: z.ZodType<CommandGroupSetEnabled, CommandGroupSetEnabled> = commandGroupSetEnabledShape;
/** `commands.restoreGroup` (an assistant's Undo of deleting one): the group as it was, with its own id. */
const commandGroupRestoreShape = z.object({ group: commandGroupShape });
// eslint-disable-next-line @typescript-eslint/no-empty-object-type -- an interface keeps the app contract short enough to write out (TS7056)
export interface CommandGroupRestore extends z.output<typeof commandGroupRestoreShape> {}
export const commandGroupRestoreSchema: z.ZodType<CommandGroupRestore, CommandGroupRestore> = commandGroupRestoreShape;

/** `timedMessages.save`: no id adds a timed message; an id replaces that one. */
export const timedMessageInputSchema = z.object({
  id: commandsItemIdSchema.optional(),
  name: loose(L.maxLabelLength),
  messages: z.array(loose(L.maxReplyLength)).max(L.maxRotation * ROOM),
  intervalMinutes: looseNumber.optional(),
  minChatLines: looseNumber.optional(),
  onlyWhenLive: z.boolean().optional(),
  enabled: z.boolean().optional(),
  atStreamStart: z.boolean().optional(),
});
export type TimedMessageInputMessage = z.output<typeof timedMessageInputSchema>;

export const commandsItemTargetSchema = z.object({ id: commandsItemIdSchema });
export const commandsSetEnabledSchema = z.object({ id: commandsItemIdSchema, enabled: z.boolean() });

/** `commands.saveSettings`: fields left out keep their saved value. */
export const commandsSettingsInputSchema = z.object({ sharedCooldownSeconds: looseNumber.optional(), sharedUserCooldownSeconds: looseNumber.optional() });

/** `timedMessages.postNow` (V1 "Post it now"): posts the next message at once, skipping the live and chat-lines checks. */
export const timedMessagePostResultSchema = z.object({ posted: z.boolean(), message: z.string().max(600) });
