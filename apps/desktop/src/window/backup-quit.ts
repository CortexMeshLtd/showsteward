/**
 * Quitting from the tray while a scheduled backup is being made (decision 67, S-60 "Quitting while a backup is made"):
 * asked once, "Wait for it" or "Close now". Wait for it waits until the Core says no run is under way, then quitting
 * goes on by itself; Close now lets quitting go on at once, and the Core's own stop ends the run (it removes its own
 * .partial and leaves the earlier backups alone). Close now does not call backups.stop first: a run stopped by hand is not
 * owed any more, while one ended by quitting is the Core's to make the next time it starts; and if the windows' own
 * question about unsaved work is then cancelled, ShowSteward stays open with the backup still being made.
 *
 * Kept apart from main.ts so the order can be tested without Electron: the backup is asked about before the windows
 * settle their unsaved work, and a second Quit while one question is open does not ask again.
 */
import type { BackupsState } from "@showsteward/protocol";

export type BackupQuitAnswer = "wait" | "close";

export interface BackupQuitDeps {
  /** backups.get; null when it can't be read (the Core has gone: nothing to wait for). */
  state(): Promise<BackupsState | null>;
  /** The question. `percent`: how far the run is, when it says. */
  ask(percent: number | null): Promise<BackupQuitAnswer>;
  sleep(ms: number): Promise<void>;
}

/** How often "Wait for it" looks again. */
export const BACKUP_QUIT_POLL_MS = 1_000;

/** How far a run is, 0 to 99, or null when its size isn't known yet. */
export function backupPercent(running: NonNullable<BackupsState["running"]>): number | null {
  if (running.totalBytes <= 0) return null;
  return Math.min(99, Math.max(0, Math.floor((running.doneBytes / running.totalBytes) * 100)));
}

/** The question's words. */
export function backupQuitWords(percent: number | null): { message: string; detail: string; wait: string; close: string } {
  return {
    message: "A backup is being made",
    detail: `${percent === null ? "It has just started." : `It is ${percent}% done.`} Wait for it and ShowSteward closes by itself when the backup is saved. If you close now, it is made the next time ShowSteward starts.`,
    wait: "Wait for it",
    close: "Close now",
  };
}

/**
 * Resolves when quitting may go on: at once when no backup is being made; otherwise after the answer, and for
 * "Wait for it" once the run has ended (saved, failed or stopped elsewhere).
 */
export async function letBackupFinish(deps: BackupQuitDeps): Promise<BackupQuitAnswer | null> {
  const first = await deps.state().catch(() => null);
  if (!first?.running) return null;
  const answer = await deps.ask(backupPercent(first.running));
  if (answer === "close") return answer;
  for (;;) {
    await deps.sleep(BACKUP_QUIT_POLL_MS);
    const now = await deps.state().catch(() => null);
    if (!now?.running) return answer;
  }
}

/** One question at a time: a second Quit while the first is being answered or waited on joins it. */
export function createBackupQuitGate(deps: BackupQuitDeps): () => Promise<BackupQuitAnswer | null> {
  let open: Promise<BackupQuitAnswer | null> | null = null;
  return () => {
    if (open) return open;
    const run = letBackupFinish(deps);
    open = run;
    void run.finally(() => {
      if (open === run) open = null;
    });
    return run;
  };
}
