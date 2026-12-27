/**
 * App (task 1.5): the composition root. createCore wires diagnostics, settings, secrets and the
 * IPC server and implements the app contract. The process entry is main.ts (not exported).
 */
export { createCore, READY_FILE, type Core, type CoreDeps, type CoreReadyFile, type CoreStartResult } from "./core.js";
export {
  appArea,
  coreAreas,
  overlayArea,
  UPDATE_CHANNELS,
  updatesArea,
  windowsArea,
  type AppSettings,
  type OverlaySettings,
  type PlaceMonitor,
  type UpdateChannel,
  type UpdatesSettings,
  type WindowPlace,
  type WindowsSettings,
} from "./areas.js";
export { DATA_DIR_ENV, defaultConnectionDir, defaultDataRoot, resolveConnectionDir, resolveDataRoot } from "./data-root.js";
export type { WindowsOpen } from "./handlers.js";
export type { WindowCommand } from "./shell.js";
