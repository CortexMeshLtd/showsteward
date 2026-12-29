/** Decision 92: what each theme's alerts play, the animations in its folder, and the move from before a theme owned them. */
import path from "node:path";
import type { Alerts } from "../../alerts/index.js";
import type { AnimationLibrary } from "../../animations/index.js";
import type { AnimationPackages } from "../../animation-packages/index.js";
import type { RuleStore } from "../../engine/index.js";
import { overlayThemeArea, type AnimationLookups } from "../../overlay/index.js";
import { marksFollowing, marksOfConverted, settingsImportArea } from "../../settings-import/index.js";
import type { SettingsFileSystem } from "../../settings/index.js";
import { createThemeAlerts, createThemeFolders } from "../../theme-alerts/index.js";
import type { Shared } from "./shared.js";

export interface ThemeAlertsNeeds {
  rules: RuleStore;
  alerts: Alerts;
  library: AnimationLibrary;
  packages: AnimationPackages;
  lookups: AnimationLookups;
  backup: (before: string) => Promise<unknown>;
  fs: SettingsFileSystem;
}

export function assembleThemeAlerts({ deps, settings, logger, cleanups, publish }: Shared, needs: ThemeAlertsNeeds) {
  const { rules, alerts, library, packages, lookups, backup, fs } = needs;
  /** What the last import noted of what it made, where ShowSteward itself changes that. */
  async function noted(change: (marks: Record<string, string>) => Record<string, string>): Promise<void> {
    const { last, ...rest } = settings.get(settingsImportArea);
    const after = last?.undo.after;
    const marks = after && change(after);
    if (last && marks !== after) await settings.set(settingsImportArea, { ...rest, last: { ...last, undo: { ...last.undo, after: marks } } });
  }
  const themeAlerts = createThemeAlerts({
    settings,
    rules,
    alerts,
    library,
    lookups,
    backup,
    fs,
    // Before any of them is moved to a folder, which writes it as HTML.
    starting: () => noted((marks) => marksOfConverted(marks, library)),
    moving: (changed) => noted((marks) => marksFollowing(marks, changed)),
    setsFile: path.join(deps.dataRoot, "animation-sets.json"),
    logger,
  });
  const themeFolders = createThemeFolders({
    library,
    packages,
    picks: (theme) => settings.get(overlayThemeArea).picks[theme] ?? {},
    steps: () => alerts.steps(),
    remove: (id) => themeAlerts.removeAnimation(id),
    logger,
  });
  return {
    themeAlerts,
    themeFolders,
    start(): void {
      cleanups.push(themeAlerts.subscribe((theme) => publish("themeAlerts.changed", { theme })));
      themeAlerts.start();
    },
  };
}
