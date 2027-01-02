/**
 * Scheduled backups (decision 67; mock-ups S-02, S-60, S-61, X-14, X-21, X-22, W-01, W-19 and W-28).
 *
 * One whole file, made on a schedule the streamer chooses, written only to a folder the streamer picks
 * (a folder on this PC, another drive, a USB drive, a network share or a cloud service's own folder).
 * It holds everything a new PC needs except sign-ins, and goes only where the streamer puts it: we
 * have no access to it. A restore replaces everything in ShowSteward with the backup, after one plain
 * warning and a whole backup of what is there now (so it can be undone), and then walks the streamer
 * through getting live again (X-22): sign in again, Twitch first, and check OBS.
 *
 * The `backup-schedule` settings area holds a path and a switch that writes by itself, so it is never
 * in a set-up file (NEVER_EXPORTED), never written whole by a window (lessons 110 and 212), and never in
 * a backup (NEVER_IN_BACKUP). The password is in the system's secure store, never in a settings area.
 */
import { z } from "zod";

export const BACKUP_FORMAT = "showsteward-backup";
export const BACKUP_FORMAT_VERSION = 1;
export const BACKUP_EXTENSION = ".showsteward-backup";
/** A run writes this first, reads it back, then renames it. */
export const BACKUP_PARTIAL_EXTENSION = ".partial";
/** The plain header a locked backup starts with (decision 67, the password lock). */
export const BACKUP_LOCKED_MAGIC = "SHOWSTEWARD-BACKUP-LOCKED";

export const BACKUP_KEEP = { min: 1, max: 100, default: 10 } as const;
export const BACKUP_PASSWORD = { min: 8, max: 256 } as const;
/** "After each stream" runs this long after the stream has ended, so a quick restart of the stream doesn't make two. */
export const BACKUP_AFTER_STREAM_MS = 2 * 60_000;
/** A missed run is made this long after ShowSteward is ready. */
export const BACKUP_CATCH_UP_MS = 2 * 60_000;
/** Free room needed beyond the backup's estimated size. */
export const BACKUP_SPARE_ROOM = 0.1;
/** The files a run made that it remembers (more than the most it keeps, for files removed by hand). */
export const BACKUP_MADE_MAX = 200;

export const BACKUP_WHEN = ["after-stream", "daily", "weekly"] as const;
export const backupWhenSchema = z.enum(BACKUP_WHEN);
export type BackupWhen = z.output<typeof backupWhenSchema>;

export const BACKUP_DAYS = ["monday", "tuesday", "wednesday", "thursday", "friday", "saturday", "sunday"] as const;
export const backupDaySchema = z.enum(BACKUP_DAYS);
export type BackupDay = z.output<typeof backupDaySchema>;

/** "04:00": 24-hour, local time. */
export const backupTimeSchema = z.string().regex(/^(?:[01]\d|2[0-3]):[0-5]\d$/);

/**
 * The settings areas a backup never holds and a restore never touches: this PC and what is running
 * at the moment. Sign-ins and keys are not settings at all (they are in the secure store), so they are
 * never in a backup either. Every other area the Core keeps goes in (app/areas.unit.test.ts checks
 * that every area is either here or deliberately backed up).
 */
export const NEVER_IN_BACKUP: readonly string[] = [
  // This PC.
  "windows",
  "setup",
  "backup-schedule",
  // The Twitch account, which is a sign-in: the walk-through signs in again.
  "twitch",
  // The programs chosen on this PC and which secret header values its secure store keeps.
  "web-and-programs",
  // The OBS scenes last seen, a cache that is made again.
  "overlay-scenes",
  // The last stream, so a restart knows whether the one running now is new.
  "stream-status",
  // The mod view: who may help run this stream, and what they prepared (owner, 2026-12-22).
  "mod-view",
  "mod-view-held",
  // Looks AI assistants suggest, waiting for an answer on this PC (decision 72).
  "look-suggestions",
  // Decision 81: the mixer's port, and how its source was set in the OBS on this PC.
  "mixer-here",
  // What is running at the moment.
  "panic-now",
  "show-now",
  "preshow-ticked",
  "warnings-now",
  "raid-welcome-now",
  "lights-put-back",
  // Found out again by looking at the HTML.
  "looks-not-shown",
  "obs-put-back",
  "wheel-paid",
  "rehearsal-now",
  "points-bets",
  // A giveaway open now (decision 68): its entries, Coins taken and redemptions waiting, as a heist's bets.
  "giveaway-now",
  "recap-now",
  "music-session",
];

export const isNeverInBackup = (area: string): boolean => NEVER_IN_BACKUP.includes(area);

/** One backup file a run made, remembered so keep-N removes only its own files (decision 67). */
export const backupMadeSchema = z.object({
  name: z.string().min(1).max(260),
  /** The folder it was written to. */
  folder: z.string().min(1).max(1024),
  bytes: z.number().int().nonnegative(),
  /** The backup's own id, from its manifest (or its locked header). */
  id: z.string().min(1).max(64),
  sha256: z.string().regex(/^[0-9a-f]{64}$/),
  /** ISO 8601. */
  at: z.string().max(40),
  locked: z.boolean(),
});
export type BackupMade = z.output<typeof backupMadeSchema>;

export const backupRunOutcomeSchema = z.object({
  /** ISO 8601. */
  at: z.string().max(40),
  ok: z.boolean(),
  /** The file made, when it was. */
  name: z.string().max(260).nullable(),
  bytes: z.number().int().nonnegative().nullable(),
  locked: z.boolean(),
  /** Plain words, when it was not made. */
  reason: z.string().max(400).nullable(),
  /** For the log and Diagnostics: "folder-missing", "no-room", "write-failed", "check-failed", "stopped", … */
  code: z.string().max(40).nullable(),
});
export type BackupRunOutcome = z.output<typeof backupRunOutcomeSchema>;

/** The `backup-schedule` settings area. */
export const backupScheduleSchema = z.object({
  on: z.boolean().default(false),
  folder: z.string().min(1).max(1024).nullable().default(null),
  when: backupWhenSchema.default("after-stream"),
  time: backupTimeSchema.default("04:00"),
  day: backupDaySchema.default("monday"),
  keep: z.number().int().min(BACKUP_KEEP.min).max(BACKUP_KEEP.max).default(BACKUP_KEEP.default),
  locked: z.boolean().default(false),
  /** ISO 8601: when the password was last set, so S-02 can say which password a file needs by its date. */
  passwordSetAt: z.string().max(40).nullable().default(null),
  made: z.array(backupMadeSchema).max(BACKUP_MADE_MAX).default([]),
  last: backupRunOutcomeSchema.nullable().default(null),
  /** ISO 8601 of the last good backup. */
  lastGoodAt: z.string().max(40).nullable().default(null),
  failuresInRow: z.number().int().nonnegative().default(0),
  /** A random id for this copy of ShowSteward (never the PC's name), so a restore can say "made on another PC". Made once. */
  installId: z.string().max(64).nullable().default(null),
  /** ISO 8601: a run that is owed (a stream ended, or a time passed while closed or live). */
  owedSince: z.string().max(40).nullable().default(null),
  /** ISO 8601: when it was last switched on, so a schedule that has never run can still be owed or need attention. */
  switchedOnAt: z.string().max(40).nullable().default(null),
});
export type BackupSchedule = z.output<typeof backupScheduleSchema>;

/** "unknown": on another drive whose kind the system couldn't say (it is never taken for local). */
export const BACKUP_FOLDER_KINDS = ["local", "same-disk", "cloud", "removable", "network", "missing", "unknown"] as const;
export const backupFolderNoteSchema = z.object({
  kind: z.enum(BACKUP_FOLDER_KINDS),
  /** "OneDrive", "Dropbox", "Google Drive", when kind is "cloud". */
  service: z.string().max(40).nullable(),
  /** Free room on the drive, in bytes, when it could be read. */
  freeBytes: z.number().int().nonnegative().nullable(),
});
export type BackupFolderNote = z.output<typeof backupFolderNoteSchema>;

export const BACKUP_RUN_PHASES = ["preparing", "writing", "checking", "finishing"] as const;

/** The `backups.state` topic, and what `backups.get` returns (S-02, S-60, S-61). */
export const backupsStateSchema = z.object({
  schedule: z.object({
    on: z.boolean(),
    folder: z.string().max(1024).nullable(),
    folderNote: backupFolderNoteSchema.nullable(),
    when: backupWhenSchema,
    time: backupTimeSchema,
    day: backupDaySchema,
    keep: z.number().int().min(BACKUP_KEEP.min).max(BACKUP_KEEP.max),
    locked: z.boolean(),
    /** A password is in the secure store. */
    passwordStored: z.boolean(),
    passwordSetAt: z.string().max(40).nullable(),
  }),
  /** A run under way. */
  running: z
    .object({
      phase: z.enum(BACKUP_RUN_PHASES),
      doneBytes: z.number().int().nonnegative(),
      totalBytes: z.number().int().nonnegative(),
      /** Live or rehearsing: it runs at its slowest. */
      slow: z.boolean(),
      /** Live or rehearsing, and OBS is losing frames: it waits until OBS doesn't. */
      paused: z.boolean(),
      /** "now" (Back up now) or "scheduled". */
      by: z.enum(["now", "scheduled"]),
    })
    .nullable(),
  last: backupRunOutcomeSchema.nullable(),
  lastGoodAt: z.string().max(40).nullable(),
  /** When the next one is due, ISO 8601; null for "after each stream" or when off. */
  nextAt: z.string().max(40).nullable(),
  /** A run is owed and waits for the stream (or rehearsal) to end. */
  waiting: z.enum(["live", "rehearsal"]).nullable(),
  /** A run is owed and begins by itself in the next 2 minutes: Quit asks about it, as about one being made. */
  due: z.boolean(),
  /** Amber on S-02 (lesson 74): the last runs weren't made. */
  problem: z
    .object({
      reason: z.string().max(400),
      code: z.string().max(40),
      missed: z.number().int().nonnegative(),
      /** Two missed in a row, or no good backup for twice the schedule's gap: Home's Needs attention too. */
      attention: z.boolean(),
    })
    .nullable(),
  /** About how big a backup is now, in bytes, worked out from what it would hold. */
  estimateBytes: z.number().int().nonnegative().nullable(),
  /** Backups this copy made that are in the folder now. */
  madeCount: z.number().int().nonnegative(),
});
export type BackupsState = z.output<typeof backupsStateSchema>;

export const backupScheduleParamsSchema = z.object({
  on: z.boolean().optional(),
  when: backupWhenSchema.optional(),
  time: backupTimeSchema.optional(),
  day: backupDaySchema.optional(),
  keep: z.number().int().min(BACKUP_KEEP.min).max(BACKUP_KEEP.max).optional(),
});

/** S-61: typed twice in the window; sent once. */
export const backupPasswordParamsSchema = z.object({ password: z.string().min(BACKUP_PASSWORD.min).max(BACKUP_PASSWORD.max) });

export const backupRunNowResultSchema = z.object({
  started: z.boolean(),
  /** Plain words when it didn't start (one is already running, no folder chosen). */
  message: z.string().max(400).nullable(),
});

/** A backup file in the scheduled folder, from its name and size only (X-21, W-28 step 1). */
export const backupFileSchema = z.object({
  name: z.string().max(260),
  bytes: z.number().int().nonnegative(),
  /** ISO 8601 from the file's name, or its modified time. */
  at: z.string().max(40),
  /** The channel in its name, or "". */
  channel: z.string().max(60),
  /** This copy of ShowSteward made it (it is in the made-files list). */
  ours: z.boolean(),
});
export type BackupFile = z.output<typeof backupFileSchema>;

export const backupListSchema = z.object({
  folder: z.string().max(1024).nullable(),
  files: z.array(backupFileSchema).max(500),
  /** W-28: the newest backup found in the usual places on a new PC (Documents, OneDrive, Dropbox, Google Drive). */
  found: z.object({ path: z.string().max(1100), name: z.string().max(260), at: z.string().max(40), bytes: z.number().int().nonnegative() }).nullable(),
});
export type BackupList = z.output<typeof backupListSchema>;

/** By name, in the scheduled folder, for any window. */
export const backupInspectParamsSchema = z.object({ name: z.string().min(1).max(260) });
/** The methods that take a path from the window process's own dialogs: never offered to a page, an assistant, a deck or a mod. */
export const BACKUPS_WINDOW_ONLY = ["backups.setFolder", "backups.inspectPath"] as const;

/** By path: window process only, the path comes from its own file dialog. */
export const backupInspectPathParamsSchema = z.object({ path: z.string().min(1).max(1024) });

/** A backup chosen for a restore: what the Core will use until the restore or a new choice. */
export const backupChosenSchema = z.object({
  /** Names the chosen file in the Core; passed back to unlock, preview and restore. */
  token: z.string().min(1).max(64),
  name: z.string().max(260),
  bytes: z.number().int().nonnegative(),
  locked: z.boolean(),
  /** Locked and not unlocked yet. */
  needsPassword: z.boolean(),
  /** Plain words when the file can't be used: nothing changes. */
  problem: z.string().max(400).nullable(),
});
export type BackupChosen = z.output<typeof backupChosenSchema>;

export const backupUnlockParamsSchema = z.object({ token: z.string().min(1).max(64), password: z.string().min(1).max(BACKUP_PASSWORD.max) });
export const backupUnlockResultSchema = z.object({
  ok: z.boolean(),
  /** "That password doesn't open this backup", or why it can't be opened. */
  message: z.string().max(400).nullable(),
});

export const backupTokenParamsSchema = z.object({ token: z.string().min(1).max(64) });

/** A service a backup used, to sign in to again (X-22). */
export const BACKUP_SIGN_INS = [
  "twitch",
  "obs",
  "plex",
  "kofi",
  "streamelements",
  "streamlabs",
  "patreon",
  "fourthwall",
  "throne",
  "bmac",
  "tiltify",
  "discord",
  "hue",
  "home-assistant",
] as const;
export const backupSignInSchema = z.enum(BACKUP_SIGN_INS);
export type BackupSignIn = z.output<typeof backupSignInSchema>;

/** X-21 and W-28 after the full check: what comes back, and what doesn't. Nothing has changed yet. */
export const backupPreviewSchema = z.object({
  /** ISO 8601. */
  madeAt: z.string().max(40),
  channel: z.string().max(60),
  /** The ShowSteward version that made it. */
  version: z.string().max(40),
  /** The channel signed in here differs from the backup's. */
  otherChannel: z.string().max(60).nullable(),
  /** Made by another copy of ShowSteward (another PC). */
  otherPc: z.boolean(),
  /** This copy is set up (there is something to replace): the warning says it replaces everything. */
  replacesHere: z.boolean(),
  /** "Alerts, commands, timers and rules", "Viewers (412)", … counted, in words. */
  comesBack: z.array(z.object({ label: z.string().max(80), count: z.number().int().nonnegative().nullable() })).max(60),
  files: z.number().int().nonnegative(),
  filesBytes: z.number().int().nonnegative(),
  animations: z.number().int().nonnegative(),
  /** The services it used, to sign in to again, Twitch first. */
  signIns: z.array(backupSignInSchema).max(BACKUP_SIGN_INS.length),
  /** What doesn't come back, in plain words: AI assistants' keys, decks to pair again, steps held for a look, … */
  notBack: z.array(z.string().max(200)).max(20),
  /** Live: the restore waits until the stream ends; the preview can be read meanwhile. */
  waitsForStream: z.boolean(),
});
export type BackupPreview = z.output<typeof backupPreviewSchema>;

export const backupRestoreParamsSchema = z.object({
  token: z.string().min(1).max(64),
  /** From setup (W-28): setup is marked finished and the rest of the wizard is skipped. */
  fromSetup: z.boolean().default(false),
});

export const backupRestoreResultSchema = z.object({
  /** "restarting": the backup is in place and ShowSteward starts again; "waiting": live, it happens when the stream ends. */
  state: z.enum(["restarting", "waiting"]),
  /** The whole backup of what was here, taken first, for Undo; null on a new copy with nothing to keep. */
  before: z.string().max(260).nullable(),
});

export const backupAfterRestoreSchema = z.object({
  /** Null when there is no walk-through to show. */
  restore: z
    .object({
      /** ISO 8601: when the restore was done. */
      at: z.string().max(40),
      /** The backup's date and channel. */
      madeAt: z.string().max(40),
      channel: z.string().max(60),
      otherPc: z.boolean(),
      fromSetup: z.boolean(),
      /** The services the backup used, Twitch first. */
      signIns: z.array(backupSignInSchema).max(BACKUP_SIGN_INS.length),
      /** Sign-ins and steps the streamer ticked or left for later. */
      done: z.array(z.string().max(40)).max(40),
      later: z.array(z.string().max(40)).max(40),
      /** What else needs a look, in plain words (held steps, AI keys, decks, music folders not found). */
      look: z.array(z.string().max(200)).max(20),
      /** Undo is still possible: the whole backup taken before is there. */
      undoable: z.boolean(),
      /** An undo of a restore, not a restore. */
      undo: z.boolean(),
    })
    .nullable(),
  /**
   * The last restore can still be undone (the whole backup taken before it is there), after the walk-through was closed
   * too: X-21 offers Undo then. Null after an undo, or when there is nothing to put back.
   */
  canUndo: z.object({ at: z.string().max(40), madeAt: z.string().max(40), channel: z.string().max(60) }).nullable(),
});
export type BackupAfterRestore = z.output<typeof backupAfterRestoreSchema>;

export const backupWalkMarkParamsSchema = z.object({
  /** A sign-in ("twitch", "plex", …) or a step ("obs", "look"). */
  step: z.string().min(1).max(40),
  as: z.enum(["done", "later"]),
});

/** The window process restarts the Core to put a staged restore in place (as an update does). */
export const backupRestartSchema = z.object({ reason: z.enum(["restore", "undo"]) });
