import os from "node:os";
import path from "node:path";
import { CONNECTION_DIR_ENV } from "@showsteward/protocol";

/** Overrides the data root, for development and tests: settings, logs and the IPC endpoint all follow it. */
export const DATA_DIR_ENV = "SHOWSTEWARD_DATA_DIR";

/**
 * Where ShowSteward keeps its data: the same folder Electron's `app.getPath("userData")` gives
 * for the product name "ShowSteward", so the Core and the window process agree.
 */
export function defaultDataRoot(env: NodeJS.ProcessEnv = process.env, platform: NodeJS.Platform = process.platform, home = os.homedir()): string {
  if (platform === "win32") return path.win32.join(env.APPDATA ?? path.win32.join(home, "AppData", "Roaming"), "ShowSteward");
  if (platform === "darwin") return path.posix.join(home, "Library", "Application Support", "ShowSteward");
  return path.posix.join(env.XDG_CONFIG_HOME || path.posix.join(home, ".config"), "ShowSteward");
}

/**
 * Where the connection file for the Stream Deck and Loupedeck plugins goes (decision 44;
 * ../remote-api/connection-file.ts): fixed for the user, whichever data folder this copy uses, so a
 * development copy is found too. %LOCALAPPDATA%\ShowSteward on Windows; elsewhere the default data folder.
 */
export function defaultConnectionDir(env: NodeJS.ProcessEnv = process.env, platform: NodeJS.Platform = process.platform, home = os.homedir()): string {
  if (platform === "win32") return path.win32.join(env.LOCALAPPDATA || path.win32.join(home, "AppData", "Local"), "ShowSteward");
  return defaultDataRoot(env, platform, home);
}

/**
 * CONNECTION_DIR_ENV overrides it. A copy told to pick any free ports (SHOWSTEWARD_OVERLAY_PORT=0: a
 * test or a throwaway) writes no file without that override, so it never takes over the streamer's decks.
 */
export function resolveConnectionDir(env: NodeJS.ProcessEnv = process.env): string | null {
  const override = env[CONNECTION_DIR_ENV];
  if (override) return path.resolve(override);
  return env.SHOWSTEWARD_OVERLAY_PORT === "0" ? null : defaultConnectionDir(env);
}

export function resolveDataRoot(env: NodeJS.ProcessEnv = process.env): string {
  const override = env[DATA_DIR_ENV];
  return override ? path.resolve(override) : defaultDataRoot(env);
}
