/**
 * Tray (task 1.8): runs the tray helper (apps/tray-helper) as a child of the Core and speaks its
 * line protocol (protocol.ts) over the helper's stdin and stdout.
 */
export { createTray, spawnHelperProcess, type HelperCommand, type HelperProcess, type SpawnHelper, type Tray, type TrayDeps } from "./tray.js";
export {
  formatAlertsLine,
  formatLiveLine,
  formatMediaDoLine,
  formatMediaLine,
  formatMusicLine,
  formatNotifyLine,
  formatPanicLine,
  formatStatusLine,
  liveHeading,
  MAX_STATUS_TEXT,
  parseMediaLine,
  parseTrayCommand,
  trayStatusFrom,
  type TrayCommand,
  type TrayLive,
  type TrayMediaAction,
  type TrayMediaRequest,
  type TrayMediaSession,
  type TrayMusic,
  type TrayStatus,
} from "./protocol.js";
