/**
 * X-06 "Your settings are safe: we kept a copy": the parts of the settings that could not be read
 * when ShowSteward started. The settings module has already put each back from its newest good
 * backup (or, with none, started it from its defaults) and kept the damaged file beside it; this
 * says so, once, and carries out the streamer's choice: keep what was put back, or start those
 * parts fresh (what they hold now is backed up first, so either way nothing is lost).
 */
import { settingsAreaLabel, type StartupReport } from "@showsteward/protocol";
import type { Logger } from "../ports/index.js";
import { parseBackupName, type Settings } from "../settings/index.js";

const REASON_WORDS: Readonly<Record<string, string>> = {
  "invalid-json": "the file was cut short or garbled",
  "bad-envelope": "the file was not a ShowSteward settings file",
  "migration-failed": "the file could not be brought up to this version",
  "invalid-data": "the file held values ShowSteward does not accept",
};

export interface StartupReporter {
  report(): StartupReport;
  choose(choice: "keep" | "fresh"): Promise<StartupReport>;
}

export function createStartupReport(deps: {
  settings: Settings;
  logger: Logger;
  /** Those parts began again from nothing: what ShowSteward itself puts in them goes back. */
  onFresh?: (areas: readonly string[]) => Promise<unknown>;
}): StartupReporter {
  const log = deps.logger.child("startup");
  let settled = false;
  let fresh: ReadonlySet<string> = new Set();

  const report = (): StartupReport => {
    const areas: StartupReport["areas"] = [];
    for (const area of deps.settings.areaNames()) {
      const status = deps.settings.status(area);
      if (status.state !== "restored" && status.state !== "reset") continue;
      if (fresh.has(area)) continue;
      areas.push({
        area,
        label: settingsAreaLabel(area).slice(0, 80),
        state: status.state,
        reason: REASON_WORDS[status.reason] ?? "the file was damaged",
        backupAt: status.state === "restored" ? (parseBackupName(status.backup)?.time ?? null) : null,
        keptAs: status.movedAsideAs,
      });
    }
    return { areas, settled: settled || areas.length === 0 };
  };

  return {
    report,
    async choose(choice) {
      const now = report();
      if (choice === "fresh") {
        const names = now.areas.filter((a) => a.state === "restored").map((a) => a.area);
        if (names.length > 0) {
          await deps.settings.resetToDefaults(names);
          await deps.onFresh?.(names);
        }
        fresh = new Set([...fresh, ...names]);
      }
      settled = true;
      log.info("start-up choice made", { choice, areas: now.areas.map((a) => a.area) });
      return { ...report(), areas: now.areas, settled: true };
    },
  };
}
