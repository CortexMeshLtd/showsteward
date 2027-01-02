/**
 * The commands module as windows see it (the Commands and Automation screens): the `commands.*`
 * and `timedMessages.*` methods. The module (../commands) checks every rule and writes its errors
 * as sentences a streamer can read, so they cross IPC as they are:
 *
 * - invalid, not-editable, not-found and read-only: `bad_request` (the window shows the words by the form);
 * - write-failed: `internal`, with the module's words, not the generic "could not complete".
 *
 * Changes need no topic of their own: commands and timed messages are rules, so the Core publishes
 * `settings.changed` for the area "rules" after every save (and "commands" for the shared settings).
 */
import { COMMAND_STEPS_MAX, COMMANDS_LIMITS, type ActionNode, type AppMethodHandlers, type ChatCommandMessage } from "@showsteward/protocol";
import {
  COMMAND_PLACEHOLDERS,
  CommandsError,
  MAX_ALIASES,
  MAX_COMMANDS,
  MAX_INTERVAL_MINUTES,
  MAX_MIN_CHAT_LINES,
  MAX_REPLY_LENGTH,
  MAX_ROTATION,
  MAX_TIMED_MESSAGES,
  TIMED_MESSAGE_PLACEHOLDERS,
  type Commands,
} from "../commands/index.js";
import { IpcMethodError } from "../ipc/index.js";

export type CommandsMethod =
  | "commands.list"
  | "commands.save"
  | "commands.remove"
  | "commands.setEnabled"
  | "commands.duplicate"
  | "commands.saveSettings"
  | "commands.saveGroup"
  | "commands.setGroupEnabled"
  | "commands.removeGroup"
  | "commands.restoreGroup"
  | "timedMessages.save"
  | "timedMessages.remove"
  | "timedMessages.setEnabled"
  | "timedMessages.postNow";

export type CommandsHandlerDeps = Pick<
  Commands,
  | "listCommands"
  | "listTimedMessages"
  | "saveCommand"
  | "removeCommand"
  | "setCommandEnabled"
  | "duplicateCommand"
  | "saveTimedMessage"
  | "removeTimedMessage"
  | "setTimedMessageEnabled"
  | "postNow"
  | "settings"
  | "saveSettings"
  | "listGroups"
  | "saveGroup"
  | "setGroupEnabled"
  | "removeGroup"
  | "restoreGroup"
>;

/** CommandsError messages are plain words with no secrets in them, so they cross IPC as they are. */
export function commandsIpcError(err: unknown): unknown {
  if (!(err instanceof CommandsError)) return err;
  switch (err.code) {
    case "invalid":
    case "not-editable":
    case "not-found":
    case "read-only":
      return new IpcMethodError("bad_request", err.message);
    default:
      return new IpcMethodError("internal", err.message);
  }
}

async function call<T>(run: () => Promise<T>): Promise<T> {
  try {
    return await run();
  } catch (err) {
    throw commandsIpcError(err);
  }
}

/** Leaves out keys a window did not send, so the module keeps the saved value (or its default) for them. */
function defined<T extends object>(value: T): T {
  return Object.fromEntries(Object.entries(value).filter(([, v]) => v !== undefined)) as T;
}

const LIMITS = {
  maxCommands: MAX_COMMANDS,
  maxAliases: MAX_ALIASES,
  maxTimedMessages: MAX_TIMED_MESSAGES,
  maxRotation: MAX_ROTATION,
  maxReplyLength: MAX_REPLY_LENGTH,
  // Not exported by the commands module; its unit test checks this against parseCommand.
  maxCooldownSeconds: COMMANDS_LIMITS.maxCooldownSeconds,
  maxIntervalMinutes: MAX_INTERVAL_MINUTES,
  maxMinChatLines: MAX_MIN_CHAT_LINES,
};

/** What would stop each step of a tree working now (the action registry's check), with paths in that tree. */
export type StepProblems = (steps: ActionNode) => readonly { path: string; action: string; reason: string }[];

const clip = (text: string, max: number): string => (text.length > max ? text.slice(0, max) : text);

/**
 * `problems`: the action registry's check. A command then carries what would stop each of its own steps (S-13-lights),
 * judged on its steps alone, so the paths are in its own list, and its price, which has its own form, isn't among them.
 */
export function createCommandsHandlers(commands: CommandsHandlerDeps, problems?: StepProblems): Pick<AppMethodHandlers, CommandsMethod> {
  const withProblems = <C extends Pick<ChatCommandMessage, "steps">>(command: C): C => {
    if (!problems || !command.steps) return command;
    const found = problems({ type: "sequence", steps: command.steps, stopOnError: false })
      .slice(0, COMMAND_STEPS_MAX)
      .map((p) => ({ path: clip(p.path, 400), action: clip(p.action, 64), reason: clip(p.reason, 600) }));
    return found.length > 0 ? { ...command, problems: found } : command;
  };
  return {
    "commands.list": () => ({
      commands: commands.listCommands().map(withProblems),
      timedMessages: commands.listTimedMessages(),
      placeholders: { command: [...COMMAND_PLACEHOLDERS], timedMessage: [...TIMED_MESSAGE_PLACEHOLDERS] },
      limits: LIMITS,
      settings: commands.settings(),
      groups: commands.listGroups(),
    }),
    "commands.save": ({ command, readAt, asNew }) => call(() => commands.saveCommand(defined(command), readAt, asNew)).then(withProblems),
    "commands.duplicate": ({ id }) => call(() => commands.duplicateCommand(id)).then(withProblems),
    "commands.remove": ({ id }) => call(() => commands.removeCommand(id)).then(() => null),
    "commands.setEnabled": ({ id, enabled }) => call(() => commands.setCommandEnabled(id, enabled)).then(withProblems),
    "commands.saveSettings": ({ settings }) => call(() => commands.saveSettings(defined(settings))),
    "commands.saveGroup": ({ group, commands: members }) => call(() => commands.saveGroup(defined(group), members)),
    "commands.setGroupEnabled": ({ id, enabled }) => call(() => commands.setGroupEnabled(id, enabled)),
    "commands.removeGroup": ({ id }) => call(() => commands.removeGroup(id)).then(() => null),
    // An assistant's Undo only (S-26): not offered to pages.
    "commands.restoreGroup": ({ group }) => call(() => commands.restoreGroup(group)),
    "timedMessages.save": ({ timedMessage, asNew }) => call(() => commands.saveTimedMessage(defined(timedMessage), asNew)),
    "timedMessages.remove": ({ id }) => call(() => commands.removeTimedMessage(id)).then(() => null),
    "timedMessages.setEnabled": ({ id, enabled }) => call(() => commands.setTimedMessageEnabled(id, enabled)),
    "timedMessages.postNow": ({ id }) => call(() => commands.postNow(id)),
  };
}
