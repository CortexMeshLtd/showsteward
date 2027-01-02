/**
 * OBS (tasks 3.1, 3.5, 3.6): connection and discovery, health, and control, over a hand-written
 * obs-websocket v5 client. Reads OBS's own settings files; the one change ever made to them, switching
 * the WebSocket server on when the streamer asks (3.2, decision record 53), is in ../obs-setup.
 * Later OBS tasks (3.3 managed sources, 3.4 registry, 3.7 building) use `call` and `onEvent`.
 */
export {
  createObs,
  DEFAULT_OBS_PORT,
  OBS_BUSY_REASON,
  ObsError,
  POLL_MS as OBS_POLL_MS,
  RETRY_DELAYS_MS as OBS_RETRY_DELAYS_MS,
  type InputTarget,
  type Obs,
  type ObsConnectionInfo,
  type ObsDeps,
  type ObsErrorCode,
  type ObsInput,
  type ObsSceneItem,
  type ObsState,
  type ObsStatus,
  type ObsVersionInfo,
  type SceneItemTarget,
  type SceneTarget,
} from "./obs.js";
export { MONITORING, readMonitoring } from "./monitoring.js";
export { OBS_PASSWORD_SECRET, obsArea, type ObsSettings } from "./area.js";
export { OBS_32_WARNING, TOO_OLD_MESSAGE, type ObsProblem, type ObsProblemCode, type PasswordSource } from "./diagnosis.js";
export {
  discoverObsServer,
  obsConfigCandidates,
  obsFolderOf,
  obsLocationsFromEnv,
  type ObsConfigFiles,
  type ObsInstallKind,
  type ObsLocations,
  type ObsServerSettings,
} from "./discovery.js";
export { losingFrames, THRESHOLDS as OBS_HEALTH_THRESHOLDS, type ObsMic, type ObsReadings, type ObsWarning, type ObsWarningCode } from "./health-rules.js";
export { createObsLauncher, windowsObsCandidates, type ObsLauncher, type ObsLauncherDeps } from "./launcher.js";
export type { ObsProcessInfo, ObsProcessProbe, ObsProgramFile, RunText } from "./process-probe.js";
export type { ObsScene } from "./scenes.js";
export { settableTransform } from "./transform.js";
export { createWsSocketFactory, type ObsSocket, type ObsSocketFactory, type SocketClose, type SocketHandlers } from "./socket.js";
export type { ObsData } from "./client.js";
