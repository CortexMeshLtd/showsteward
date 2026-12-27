/**
 * Decision record 38's Twitch stream tools: stream info (D-23), the rule actions that set the
 * title and category, make a clip and add a stream marker (S-17), the built-in chat commands
 * !title, !game, !clip and !marker (S-12, S-29), and Twitch's creator goals for the goal bar (S-O16).
 */
export {
  CLIP_POLL_MS,
  CLIP_WAIT_MS,
  cleanTag,
  createStreamInfo,
  formatPosition,
  ONLY_WHILE_LIVE_CLIP,
  ONLY_WHILE_LIVE_MARKER,
  StreamInfoError,
  streamInfoProblem,
  TITLE_ONLY,
  type AddedMarker,
  type ChangedBy,
  type ClipBy,
  type MadeClip,
  type StreamInfoDeps,
  type StreamInfoService,
} from "./stream-info.js";
export {
  CLIP_ACTION,
  clipByOf,
  MARKER_ACTION,
  registerStreamInfoActions,
  SET_CATEGORY_ACTION,
  SET_TITLE_ACTION,
  streamInfoActionDefinitions,
} from "./actions.js";
export {
  ANSWER_WAIT_MS,
  BUILTIN_DEFAULTS,
  BUILTIN_VARIABLES,
  BuiltinCommandsError,
  builtinCommandsArea,
  commandWord,
  createBuiltinCommands,
  parseBuiltinCommandsSettings,
  type BuiltinCommands,
  type BuiltinCommandsDeps,
  type BuiltinCommandsSettings,
} from "./builtin-commands.js";
export {
  createTwitchGoals,
  parseEndedTwitchGoals,
  twitchGoalProps,
  twitchGoalsArea,
  withTwitchGoals,
  type EndedTwitchGoals,
  type TwitchGoals,
  type TwitchGoalsDeps,
} from "./goals.js";
export { createStreamInfoHandlers, type StreamInfoMethod } from "./ipc.js";
