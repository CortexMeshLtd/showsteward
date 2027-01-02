/** What can be wrong with ShowSteward before my stream, as Home's "Needs attention" has it. */
import type { BackupSchedule } from "../../../../packages/protocol/src/index.js";
import { Given } from "../../run/steps.js";
import { isAtRoute, placeOpens } from "../shared/studio-page.js";
import type { World } from "../../run/world.js";

const HOUR = 3_600_000;
Given("my folder has missed the last {int} backup(s)", (world: World, times: number) => {
  const ago = (hours: number): string => new Date(world.time.now() - hours * HOUR).toISOString();
  return world.keepInstead("backup-schedule", (kept) => ({
    ...kept,
    ...({
      on: true,
      folder: "D:\\Backups",
      when: "daily",
      failuresInRow: times,
      switchedOnAt: ago(24 * 7),
      lastGoodAt: ago(24),
      last: { at: ago(1), ok: false, name: null, bytes: null, locked: false, reason: "The folder isn't there", code: "folder-missing" },
    } satisfies Partial<BackupSchedule>),
  }));
});
Given("I was signed out of Plex", async (world: World) => {
  await world.plex.connect();
  await world.plex.endsSignIn();
});

placeOpens("Plex, among my music's settings", isAtRoute("#music/plex"));
placeOpens("my backups by the clock", isAtRoute("#import-export/scheduled-backups"));
