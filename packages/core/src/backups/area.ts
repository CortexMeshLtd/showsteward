/**
 * The `backup-schedule` settings area (decision 67): the folder, when, how many to keep, whether new
 * backups are locked, and the list of files this copy made (so keep-N removes only its own, lesson 209).
 *
 * It holds a path and a switch that writes by itself, so it is never in a set-up file (NEVER_EXPORTED),
 * never written whole by a window (it is not in WINDOW_WRITABLE_AREAS: only the backups service writes it,
 * through the `backups.*` methods), and never in a backup (NEVER_IN_BACKUP). The password is not here: it
 * is in the system's secure store under BACKUP_PASSWORD_SECRET.
 */
import { backupScheduleSchema, type BackupSchedule } from "@showsteward/protocol";
import { defineArea } from "../settings/index.js";

/** The secure store's name for the backup password. Never logged, never in a backup or a bundle. */
export const BACKUP_PASSWORD_SECRET = "backup.password";

/** What a support bundle shows in place of a folder: whether one is set, and nothing of the path (decision 67). */
export const FOLDER_IN_BUNDLE = "(a folder)";

export const backupScheduleArea = defineArea<BackupSchedule>({
  name: "backup-schedule",
  version: 1,
  defaults: backupScheduleSchema.parse({}),
  parse: (data) => backupScheduleSchema.parse(data),
  // A support bundle carries the schedule without the path (decision 67). Set-up files never carry it at all.
  forExport: (value) => ({
    ...value,
    folder: value.folder === null ? null : FOLDER_IN_BUNDLE,
    made: value.made.map((made) => ({ ...made, folder: FOLDER_IN_BUNDLE })),
  }),
});
