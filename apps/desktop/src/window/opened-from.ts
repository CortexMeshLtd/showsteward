/**
 * The folder ShowSteward was opened from. The installed app leaves it at once for its own (main.ts), so every path that
 * was given relative to it (a shared animation named on a command line, a folder in an environment variable) is made
 * whole first. Pure, apart from the folder and environment passed in.
 */
import path from "node:path";
import { CONNECTION_DIR_ENV, PACKAGE_EXTENSION } from "@showsteward/protocol";

/** The environment variables that name a file or folder, for this process or the Core it starts. */
const PATH_VARIABLES = [
  "SHOWSTEWARD_DATA_DIR",
  CONNECTION_DIR_ENV,
  "SHOWSTEWARD_OVERLAY_PAGE_DIR",
  "SHOWSTEWARD_OVERLAY_PAGES_DIR",
  "SHOWSTEWARD_MUSIC_PAGE_DIR",
  "SHOWSTEWARD_DECK_PAGE_DIR",
  "SHOWSTEWARD_BUILT_IN_ASSETS_DIR",
  "SHOWSTEWARD_FFMPEG_DIR",
  "SHOWSTEWARD_TTS_MODELS",
  "SHOWSTEWARD_TTS_VOICES",
  "SHOWSTEWARD_TRAY_HELPER",
] as const;

/**
 * A command line with each shared animation on it as a whole path. Everything else is left as it is: the program itself,
 * switches, and anything with a colon that isn't a whole path (a web address, or "D:file", which has a folder of its own).
 */
export function wholeArgs(argv: readonly string[], folder: string): string[] {
  if (!path.isAbsolute(folder)) return [...argv];
  return argv.map((arg, i) => {
    if (i === 0 || arg.startsWith("-") || arg.includes("\0") || !arg.toLowerCase().endsWith(PACKAGE_EXTENSION)) return arg;
    return arg.includes(":") && !path.isAbsolute(arg) ? arg : path.resolve(folder, arg);
  });
}

/** The variables above that are set, each as a whole path. */
export function wholeVariables(env: NodeJS.ProcessEnv, folder: string): Record<string, string> {
  const whole: Record<string, string> = {};
  for (const name of PATH_VARIABLES) {
    const value = env[name];
    if (value) whole[name] = path.resolve(folder, value);
  }
  return whole;
}

/**
 * Where another copy was opened from, for 'second-instance': what that copy said (it had left the folder by then, so
 * Electron's own `workingDirectory` is the program's), else Electron's.
 */
export function openedFromOf(said: unknown, workingDirectory: string): string {
  const folder = typeof said === "object" && said !== null ? (said as { openedFrom?: unknown }).openedFrom : undefined;
  return typeof folder === "string" && path.isAbsolute(folder) ? folder : workingDirectory;
}
