/**
 * "Start with Windows" (S-02) as Windows has it. Electron writes the entry under the name it is given, and `openAtLogin` looks for
 * one named after the app's id (setAppUserModelId), which is never there: the switch wrote it and said it was off (lesson 305).
 * So it is looked for among the entries there are, by our name and our program.
 */
import type { LoginItemSettings } from "electron";

export const STARTUP_NAME = "ShowSteward";

/** `offInSystem`: it is there, and switched off in Windows' own list of startup apps. */
export function windowsStartup(settings: Pick<LoginItemSettings, "launchItems">, program: string): { on: boolean; offInSystem: boolean } {
  const entry = settings.launchItems.find((item) => item.name === STARTUP_NAME && item.path.toLowerCase() === program.toLowerCase());
  return { on: entry !== undefined, offInSystem: entry?.enabled === false };
}
