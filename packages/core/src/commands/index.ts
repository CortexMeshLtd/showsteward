/**
 * Chat commands and timed messages (roadmap tasks 6.1 to 6.5): rules of kind "command" and
 * "timer" in the rule store, with the simple form the Commands and Automation screens edit, the
 * settings every command shares, the two chat actions, the timer runner and {game} / {uptime}.
 */
export {
  CommandsError,
  createCommands,
  type CommandGroupInput,
  type CommandItem,
  type Commands,
  type CommandsDeps,
  type CommandsErrorCode,
  type TimedItem,
} from "./commands.js";
export {
  CHAT_COMMAND_REFUSAL,
  COMMAND_PERMISSIONS,
  COMMAND_PLACEHOLDERS,
  commandsArea,
  CommandsValidationError,
  DEFAULT_COOLDOWN_SECONDS,
  DEFAULT_INTERVAL_MINUTES,
  DEFAULT_MIN_CHAT_LINES,
  DEFAULT_USER_COOLDOWN_SECONDS,
  keepLegacyDefinitions,
  MAX_COMMAND_GROUPS,
  MAX_GROUP_NAME_LENGTH,
  parseCommandGroup,
  looksLikeChatCommand,
  MAX_ALIASES,
  MAX_COMMANDS,
  MAX_INTERVAL_MINUTES,
  MAX_MIN_CHAT_LINES,
  MAX_REPLY_LENGTH,
  MAX_ROTATION,
  MAX_TIMED_MESSAGES,
  parseCommand,
  parseCommandsSettings,
  parseTimedMessage,
  TIMED_MESSAGE_PLACEHOLDERS,
  type ChatCommand,
  type ChatCommandInput,
  type CommandGroup,
  type CommandPermission,
  type CommandsSettings,
  type TimedMessage,
  type TimedMessageInput,
} from "./definitions.js";
export { COMMAND_REPLY_ACTION, NEXT_MESSAGE_ACTION, type CommandReplyParams, type NextMessageParams } from "./actions.js";
export {
  commandRuleParts,
  commandTags,
  formSteps,
  COMMANDS_LIST_ID,
  groupOfTags,
  readCommand,
  readTimed,
  SHARED_COOLDOWN_KEY,
  sharedCooldownsOf,
  timedRuleParts,
  type SharedCooldowns,
} from "./compile.js";
export {
  createCommandWords,
  ruleWords,
  wordTakenMessage,
  type CommandWordKind,
  type CommandWordOwner,
  type CommandWords,
  type CommandWordsDeps,
} from "./words.js";
export { createTimerRunner, nextClockTime, RECHECK_MS, type TimerRunner, type TimerRunnerDeps } from "./timers.js";
export { channelVariables, formatUptime, type ChannelVariablesDeps } from "./channel-info.js";
