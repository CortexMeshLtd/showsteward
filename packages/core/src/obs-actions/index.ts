/**
 * OBS joined to the rest of the Core (task 3.6): rule actions for the engine's registry, OBS
 * happenings as events on the engine's bus, and the state feed behind the `obs.state` topic.
 * The OBS module itself (../obs) knows nothing of rules, events or windows.
 */
export {
  obsActionDefinitions,
  registerObsActions,
  registerObsSourceActions,
  type ObsActionDefinitions,
  type SetMutedParams,
  type SetSourceVisibleParams,
  type SwitchSceneParams,
} from "./actions.js";
export { startObsEvents, type ObsEventsDeps } from "./events.js";
export { createPretendObs, type PretendObs } from "./pretend.js";
export { OBS_OFF_REASON, OBS_TOPIC_MIN_GAP_MS, obsWindowState, shownKey, startObsStateFeed, type ObsStateFeedDeps } from "./state-feed.js";
// Decision record 38: filters, text, files, media and volume; recording (D-31) and instant replay (O-14).
export {
  fileName,
  MAX_OBS_TEXT,
  MAX_VOLUME_FADE_MS,
  obsSourceActionDefinitions,
  type MediaParams,
  type ObsSourceActionDefinitions,
  type SetFileParams,
  type SetFilterParams,
  type SetTextParams,
  type SetVolumeParams,
} from "./source-actions.js";
export {
  CHAPTER_NOT_HYBRID,
  CHAPTER_NOT_RECORDING,
  CHAPTER_TOO_OLD,
  createRecordingControl,
  hasChapters,
  ruleWhen,
  type ChapterParams,
  type RecordingControl,
  type RecordingControlDeps,
  type RecordingParams,
} from "./recording.js";
export {
  createReplays,
  REPLAY_ACTION_NAME,
  REPLAY_BUFFER_OFF,
  REPLAY_DEFAULT_MS,
  type ReplayDeps,
  type ReplayParams,
  type ReplayProbe,
  type Replays,
} from "./replay.js";
export { createObsRestores, type ObsRestores } from "./restores.js";
export { obsPutBackArea } from "./put-back-area.js";
export { isFarAway } from "./network-files.js";
export { needObs, obsReason, obsRequest, sourceFilters } from "./requests.js";
export { setStreaming, STREAM_CHANGE_MS } from "./stream.js";
