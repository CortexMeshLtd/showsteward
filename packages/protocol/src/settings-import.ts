/**
 * Bringing a streamer's settings across from another app (decision record 39; W-19 to W-25, S-30,
 * X-17): the shapes behind the `settingsImport.*` methods. The Core's settings-import module reads
 * the other app's files and official routes, makes the check list, and brings it all in.
 *
 * - Firebot: a Firebot Setup file (.firebotsetup, JSON) the streamer picks, with commands, timers,
 *   counters, currencies and events; quotes from Firebot's local API while Firebot is open, or from
 *   the quotes CSV file Firebot saves; viewer points from the local API (Firebot open). Firebot's own
 *   folders are never read, and Firebot is never changed.
 * - Intermission V1 (decision records 39 and 59): its settings file, and only an allow-list of fields
 *   in it (commands, the reminder, the Ko-fi announcement, whether alerts played a sound). Tokens,
 *   keys and secrets are never read. Its 20 command videos are copied out of V1's program (inside its
 *   app.asar, or V1's own folder when it was run from there) into the media library, each as an
 *   animation of the streamer's own. Its alerts become an alert set and an overlay theme of the
 *   streamer's own called "Intermission", with ShowSteward's own animations and sounds. Where V1's
 *   pages sat in OBS (W-27, S-49) is read through the OBS connection: only browser sources showing
 *   V1's pages on this PC are looked at, and only those are hidden, when the streamer asks.
 *
 * A file is named by a path only from the window process: a page passes the path of a file the
 * streamer chose in the window process's own dialog or dropped on the window, and the window process
 * refuses any other (apps/desktop/src/bridge/file-grants.ts).
 */
import { z } from "zod";
import { alertTypeSchema } from "./alerts.js";
import { ALERT_SETS } from "./animation-catalogue.js";
import { ANIMATION_SET_LIMITS } from "./animation-sets.js";

export const IMPORT_SOURCES = ["firebot", "v1"] as const;
export const importSourceSchema = z.enum(IMPORT_SOURCES);
export type ImportSource = z.output<typeof importSourceSchema>;

/** What the window says the other app is called. */
export const IMPORT_SOURCE_NAMES: Readonly<Record<ImportSource, string>> = { firebot: "Firebot", v1: "Intermission V1" };

export const SETTINGS_IMPORT_LIMITS = {
  /** A setup, settings or quotes file the importer reads. */
  maxFileBytes: 20 * 1024 * 1024,
  maxPathLength: 4096,
  maxRows: 2000,
  maxQuotes: 20_000,
  maxViewers: 200_000,
  maxClashes: 500,
  maxText: 600,
} as const;

const L = SETTINGS_IMPORT_LIMITS;
const text = z.string().max(L.maxText);
const filePath = z.string().min(1).max(L.maxPathLength);
const epochMs = z.number().int().nonnegative();

/** V1's program and the command videos in it (W-21): where V1 installs itself, or the folder the streamer chose. */
export const v1ProgramSchema = z.object({
  /** Its command videos are there. */
  found: z.boolean(),
  /** The folder looked in; null on a system V1 never installed itself on. */
  folder: z.string().max(L.maxPathLength).nullable(),
  /** How many of V1's 20 command videos are there, and their size together. */
  videos: z.number().int().min(0).max(100),
  bytes: z.number().int().nonnegative(),
});
export type V1Program = z.output<typeof v1ProgramSchema>;

/** `settingsImport.detect`: whether Firebot is open (its local connection answers) and whether V1's settings file and program are on this PC. */
export const settingsImportDetectSchema = z.object({
  firebotOpen: z.boolean(),
  v1: z.object({
    found: z.boolean(),
    /** Where V1 keeps it, for W-21's banner; null on a system V1 never ran on. */
    file: z.string().max(L.maxPathLength).nullable(),
    /** When it last changed. */
    changedAt: epochMs.nullable(),
    /** V1's program, which holds the command videos (decision record 59). */
    program: v1ProgramSchema,
  }),
});
export type SettingsImportDetect = z.output<typeof settingsImportDetectSchema>;

/** W-20: where quotes come from. */
export const QUOTE_SOURCES = ["firebot", "csv", "none"] as const;
export type QuoteSource = (typeof QUOTE_SOURCES)[number];

/** `settingsImport.read`: reads everything chosen. Nothing changes in ShowSteward until `settingsImport.apply`. */
export const settingsImportReadSchema = z.discriminatedUnion("source", [
  z.object({
    source: z.literal("firebot"),
    /** The .firebotsetup file; null leaves commands, timed messages, counters, point settings and alerts out. */
    setupFile: filePath.nullable(),
    quotes: z.enum(QUOTE_SOURCES),
    /** The quotes CSV file, with quotes "csv". */
    quotesFile: filePath.nullable(),
    /** Viewer points, read from Firebot while it is open. */
    points: z.boolean(),
    /** W-20 "Your viewer roles" (decision record 63): the roles made in Firebot, from the Setup file. Missing: brought. */
    roles: z.boolean().optional(),
  }),
  z.object({
    source: z.literal("v1"),
    /** Null: the file V1 keeps in its own place. */
    file: filePath.nullable(),
    /** W-21 "Choose V1's folder": the folder with V1's videos in it; null or left out: where V1 installs itself. */
    folder: filePath.nullable().optional(),
    /**
     * W-21's parts: the commands (with their videos), the alerts (as the Intermission set and theme),
     * the reminder and Ko-fi message, and where V1's pages sat in OBS (read at W-27).
     */
    parts: z.object({ commands: z.boolean(), alerts: z.boolean(), messages: z.boolean(), places: z.boolean() }),
  }),
]);

/** `settingsImport.findV1` (W-21 "Choose V1's folder"): looks for V1's videos in a folder the streamer chose. */
export const settingsImportFindV1ParamsSchema = z.object({ folder: filePath });
export const settingsImportFindV1Schema = v1ProgramSchema.extend({
  /** Why nothing was found there: "No V1 videos in that folder. Choose the one with start.bat in it."; null when found. */
  message: z.string().max(300).nullable(),
});
export type SettingsImportRead = z.output<typeof settingsImportReadSchema>;

/** The parts of W-20 and W-21 a problem (X-17) belongs to. */
export const IMPORT_PARTS = ["setup", "quotes", "points", "v1"] as const;
export type ImportPart = (typeof IMPORT_PARTS)[number];

/**
 * X-17's problems: "firebot-closed" (quotes or viewer points need Firebot open), "not-setup" (a
 * Firebot backup or another file), "damaged", "newer" (a Firebot Setup file laid out in a way
 * ShowSteward doesn't know), "v1-missing", "nothing" (read, but nothing in it to bring across),
 * "unreadable" (the file couldn't be opened at all).
 */
export const IMPORT_PROBLEMS = ["firebot-closed", "not-setup", "damaged", "newer", "v1-missing", "nothing", "unreadable"] as const;
export type ImportProblemCode = (typeof IMPORT_PROBLEMS)[number];

export const importProblemSchema = z.object({
  part: z.enum(IMPORT_PARTS),
  code: z.enum(IMPORT_PROBLEMS),
  /** The file's own name, for "firebot-backup-2026-12-01.zip is a Firebot backup". */
  fileName: z.string().max(260).nullable(),
});
export type ImportProblem = z.output<typeof importProblemSchema>;

/** W-22's four outcomes: as it is, with a change, can't come across, a name to choose. */
export const IMPORT_STATUSES = ["same", "changed", "cant", "clash"] as const;
export const importStatusSchema = z.enum(IMPORT_STATUSES);
export type ImportStatus = z.output<typeof importStatusSchema>;

/** "roles": the streamer's own viewer roles made in Firebot (decision record 63, W-22 "Roles"). */
export const IMPORT_KINDS = ["command", "timed", "counter", "quotes", "points", "roles"] as const;
export const importKindSchema = z.enum(IMPORT_KINDS);
export type ImportKind = z.output<typeof importKindSchema>;

/** One line of W-22's list. */
export const importRowSchema = z.object({
  /** Stable within one read: the choices in apply name it. */
  key: z.string().max(80),
  kind: importKindSchema,
  /** "!lurk", "Discord invite", "Deaths", "212 quotes", "Coins". */
  name: z.string().max(120),
  /** "In Firebot": what it does there, in words. */
  theirs: text,
  status: importStatusSchema,
  /** Why it changes or can't come across; "" when it comes as it is. */
  why: text,
  /** Under the status, what it is here: "On, with its video" (V1's commands). */
  detail: z.string().max(120).optional(),
  /** It comes with a video (V1's commands): W-22 shows a film beside it. */
  video: z.boolean().optional(),
});
export type ImportRow = z.output<typeof importRowSchema>;

/** W-23 and S-30's choices. "theirs" is "Use Firebot's" for a built-in command and "Replace mine" for anything of the streamer's own. */
export const CLASH_CHOICES = ["keep-both", "theirs", "skip"] as const;
export const clashChoiceSchema = z.enum(CLASH_CHOICES);
export type ClashChoice = z.output<typeof clashChoiceSchema>;

/** One row of W-23 or S-30: something with the same name as something already in ShowSteward. */
export const importClashSchema = z.object({
  key: z.string().max(80),
  kind: importKindSchema,
  /** "!clip", "Deaths", "Coins". */
  name: z.string().max(120),
  /** ShowSteward's own is a built-in command (W-23's "ShowSteward's built-in"). */
  builtIn: z.boolean(),
  /** What the streamer's own does: "Plays "Hype burst" with its sound · used 1,204 times". */
  mine: text,
  /** What the other app's does. */
  theirs: text,
  /** Where it starts: Skip where a built-in command does the same job (a clip, a marker), Keep both otherwise. */
  start: clashChoiceSchema,
  /** The free new name Keep both starts with ("!title2", "Coins (Firebot)"). */
  newName: z.string().max(120),
  /** Whether "theirs" can be chosen. Quotes and the like always can. */
  canTakeTheirs: z.boolean(),
  /** Keep both can't work (a quote book: there is one). */
  canKeepBoth: z.boolean(),
  /** What "Replace mine" (or "Use Firebot's") keeps and changes: "Keeps your command, hotkey and place on stream; the count becomes 340." */
  replaceNote: text,
});
export type ImportClash = z.output<typeof importClashSchema>;

/** One row of W-24: an alert in the other app and the ShowSteward alert it becomes. */
export const importAlertSchema = z.object({
  key: z.string().max(80),
  /** "Community subs gifted". */
  theirs: z.string().max(120),
  /** ShowSteward's matching alert types, in order; empty for "No matching alert". */
  targets: z.array(alertTypeSchema).max(4),
  /** On in the other app (and so here, unless changed on W-24). */
  enabled: z.boolean(),
  /** The words that come across, translated; null keeps ShowSteward's own words. */
  words: z.string().max(300).nullable(),
  /** Why words stayed ShowSteward's own, or why there is no match; "" when nothing to say. */
  note: text,
});
export type ImportAlert = z.output<typeof importAlertSchema>;

const count = z.number().int().nonnegative();

/** The built-in alert sets the Intermission set can be copied from (W-24 "Copied from"). */
export const V1_SET_SOURCES = ALERT_SETS.map((s) => s.id) as [string, ...string[]];
export const v1SetSourceSchema = z.enum(V1_SET_SOURCES);

/** What V1 brings besides commands, timed messages and alerts (W-22's cards), before anything is made. */
export const v1PreviewSchema = z.object({
  /** V1's videos found, and where. Without them the commands come switched off, with no animation. */
  program: v1ProgramSchema,
  /** The alert set of the streamer's own to make: its name (free among their sets) and the built-in set it is copied from. */
  set: z.object({ name: z.string().max(ANIMATION_SET_LIMITS.maxNameLength), from: v1SetSourceSchema }).nullable(),
  /** The theme of the streamer's own to make, using that set. */
  theme: z.object({ name: z.string().max(60) }).nullable(),
  /** The places are read at W-27. */
  places: z.boolean(),
  /** W-22's line under the commands: who could use them, and V1's waits. */
  who: text,
  /** V1's waits, in seconds: between any two commands, and for each viewer. */
  waits: z.object({ any: z.number().int().min(0).max(3600), each: z.number().int().min(0).max(3600) }),
});
export type V1Preview = z.output<typeof v1PreviewSchema>;

// ---- Intermission V1's places in OBS (decision record 59; W-27, S-49) ----

export const V1_PAGES = ["events", "commands", "chat", "music"] as const;
export const v1PageSchema = z.enum(V1_PAGES);
export type V1Page = z.output<typeof v1PageSchema>;

const sceneName = z.string().max(300);

/** One of V1's pages in a scene, on the overlay's canvas, after OBS's scaling. */
export const v1PlaceBoxSchema = z.object({
  page: v1PageSchema,
  x: z.number(),
  y: z.number(),
  width: z.number().nonnegative(),
  height: z.number().nonnegative(),
  /** It covers the whole canvas: "Alerts, whole screen". */
  whole: z.boolean(),
});
export type V1PlaceBox = z.output<typeof v1PlaceBoxSchema>;

/** A set of scenes with V1's pages in the same places: one layout. */
export const v1PlaceGroupSchema = z.object({
  /** Stable within one read. */
  key: z.string().max(80),
  /** The layout it becomes: "Gameplay", or "Gameplay (V1)" when the streamer has one of that name. */
  name: z.string().max(80),
  scenes: z
    .array(
      z.object({
        name: sceneName,
        uuid: z.string().max(64),
        /** The streamer's own layout it shows now (S-49's "Both show your layout Main now"); null: the default one. */
        layout: z.string().max(80).nullable(),
        /** The overlay is in it already. */
        overlay: z.boolean(),
      }),
    )
    .max(200),
  boxes: z.array(v1PlaceBoxSchema).max(40),
  /** What the widgets can't copy, and what is left out: "V1's chat sat under "Webcam frame". ..." */
  notes: z.array(z.string().max(400)).max(10),
  /** S-49: where the scenes move from, in words; null when they show the default layout. */
  moves: z.string().max(400).nullable(),
});
export type V1PlaceGroup = z.output<typeof v1PlaceGroupSchema>;

/** `settingsImport.places`: where V1's pages sat in OBS, read now. Nothing changes. */
export const settingsImportPlacesSchema = z.object({
  /** Pass back to apply or `settingsImport.place`. */
  read: z.string().max(64),
  /** OBS was connected and read. */
  connected: z.boolean(),
  /** Why OBS could not be read, in plain words; null when it was, or when it isn't connected. */
  problem: z.string().max(600).nullable(),
  /** The overlay's canvas the boxes are on. */
  canvas: z.object({ width: z.number().int().positive(), height: z.number().int().positive() }),
  groups: z.array(v1PlaceGroupSchema).max(100),
  /** Scenes with none of V1's pages, by name ("Starting soon and Ending had none of V1's pages"). */
  without: z.array(sceneName).max(200),
  /** V1's sources found in OBS, all scenes together. */
  sources: z.number().int().nonnegative(),
});
export type SettingsImportPlaces = z.output<typeof settingsImportPlacesSchema>;

/** The places to make: a read of `settingsImport.places`, and the scenes ticked (by OBS UUID). */
export const settingsImportPlaceSchema = z.object({
  read: z.string().max(64),
  scenes: z.array(z.string().max(64)).max(200),
});
export type SettingsImportPlace = z.output<typeof settingsImportPlaceSchema>;

/** V1's sources in one scene, by the names the streamer gave them in OBS (W-25 "V1's sources in OBS"). */
export const v1SceneSourcesSchema = z.object({ scene: sceneName, names: z.array(z.string().max(300)).max(40) });

/** What came from V1 besides commands and timed messages: W-25, S-30, S-25. */
export const v1RecordSchema = z.object({
  /** The alert set made; null when alerts were left out (or it has gone since). */
  set: z.object({ id: z.string().max(40), name: z.string().max(80), from: z.string().max(40) }).nullable(),
  /** The theme made, and whether it is the one in use. */
  theme: z.object({ id: z.string().max(80), name: z.string().max(80), inUse: z.boolean() }).nullable(),
  /** The look before (S-30: "You use Marquee now"). */
  themeBefore: z.string().max(80),
  videos: z.object({ count: z.number().int().nonnegative(), bytes: z.number().int().nonnegative() }),
  /** placed: the layouts were made; later: "Do this later" (S-25's "Place them"); none: not asked, or OBS had none of V1's pages. */
  places: z.enum(["placed", "later", "none"]),
  layouts: z.array(z.object({ id: z.string().max(40), name: z.string().max(80), scenes: z.array(sceneName).max(200) })).max(100),
  /** Scenes the overlay was added to. */
  overlayAdded: z.array(sceneName).max(200),
  /** S-30: scenes that moved off the streamer's own layouts, in words. */
  moved: z.string().max(400).nullable(),
  /** V1's sources in OBS when they were last read, by scene. */
  sources: z.array(v1SceneSourcesSchema).max(200),
  /** How many: "Hide these 15 in OBS". */
  sourceCount: z.number().int().nonnegative(),
  /** They have been hidden in OBS. */
  hidden: z.boolean(),
});
export type V1Record = z.output<typeof v1RecordSchema>;

/** `settingsImport.read`'s answer: W-22 to W-24 before anything comes in. */
export const settingsImportPreviewSchema = z.object({
  /** The read, kept by the Core until it is brought in or another read replaces it. */
  session: z.string().max(64),
  source: importSourceSchema,
  /** Problems with the parts asked for (X-17). A part with a problem is left out; the rest still comes. */
  problems: z.array(importProblemSchema).max(8),
  rows: z.array(importRowSchema).max(L.maxRows),
  clashes: z.array(importClashSchema).max(L.maxClashes),
  alerts: z.array(importAlertSchema).max(60),
  counts: z.object({ same: count, changed: count, cant: count, clash: count }),
  /** Commands whose custom viewer role became Mods only (W-22), by name. One whose role came across as one of the streamer's own isn't. */
  widened: z.array(z.string().max(60)).max(L.maxRows),
  /**
   * Names already used, lower case, for checking a new name on W-23 and S-30 before anything comes
   * in ("That name is used by !title2"): commands (with their other names, without "!"), counters,
   * timed messages and currencies, here and coming across.
   */
  taken: z.object({
    command: z.array(z.string().max(60)).max(5000),
    counter: z.array(z.string().max(60)).max(5000),
    timed: z.array(z.string().max(120)).max(5000),
    points: z.array(z.string().max(60)).max(5000),
  }),
  /** Nothing at all can come across. */
  empty: z.boolean(),
  /** From V1 only (decision record 59); null or missing from Firebot. */
  v1: v1PreviewSchema.nullable().optional(),
});
export type SettingsImportPreview = z.output<typeof settingsImportPreviewSchema>;

/** `settingsImport.apply`: everything that can come across does, with the streamer's choices for each clash and alert. */
export const settingsImportApplySchema = z.object({
  session: z.string().max(64),
  /** One per clash; a clash left out keeps its start. */
  choices: z.array(z.object({ key: z.string().max(80), choice: clashChoiceSchema, newName: z.string().max(200).optional() })).max(L.maxClashes),
  /** W-24's switches; an alert left out keeps how it was in the other app. */
  alerts: z.array(z.object({ key: z.string().max(80), enabled: z.boolean() })).max(60),
  /** From the setup wizard or from the Studio (S-30: a backup is taken first). */
  from: z.enum(["wizard", "studio"]),
  /** From V1 (W-24, W-27): the set's name and the set it is copied from, and the places, or null for "Do this later". */
  v1: z
    .object({
      setName: z.string().trim().min(1, "Give the set a name.").max(ANIMATION_SET_LIMITS.maxNameLength),
      setFrom: v1SetSourceSchema,
      places: settingsImportPlaceSchema.nullable(),
    })
    .optional(),
});
export type SettingsImportApply = z.output<typeof settingsImportApplySchema>;

/** One line of W-25's "came in" list: "34 commands" with "7 with a change · !title kept as !title2". */
export const importDoneLineSchema = z.object({ kind: z.string().max(20), title: z.string().max(120), detail: text });
/** One line of W-25's "Left behind": "!backup", "ShowSteward doesn't run scripts from other apps." */
export const importLeftSchema = z.object({ name: z.string().max(120), mono: z.boolean(), why: text });

/** What came across: W-25, S-25's "Last time" and W-16's line. */
export const importRecordViewSchema = z.object({
  source: importSourceSchema,
  at: epochMs,
  from: z.enum(["wizard", "studio"]),
  lines: z.array(importDoneLineSchema).max(10),
  leftBehind: z.array(importLeftSchema).max(L.maxRows),
  /** S-25 "Last time": "34 commands, 6 timed messages, 3 counters, 212 quotes and Coins for 2,318 viewers". */
  summary: z.string().max(400),
  /** A backup was taken first (from the Studio). */
  backup: z.boolean(),
  /** "Take it all out again" can still run: it has not been undone. */
  canUndo: z.boolean(),
  /** From V1 (decision record 59): what was made besides commands and timed messages. Missing from Firebot. */
  v1: v1RecordSchema.nullable().optional(),
});
export type ImportRecordView = z.output<typeof importRecordViewSchema>;

/** `settingsImport.hideV1`: V1's sources hidden in OBS (not deleted). */
export const settingsImportHideV1Schema = z.object({
  hidden: z.number().int().nonnegative(),
  /** Why some or all could not be hidden; null when all were. */
  problem: z.string().max(600).nullable(),
  last: importRecordViewSchema,
});
export type SettingsImportHideV1 = z.output<typeof settingsImportHideV1Schema>;

/** `settingsImport.place`'s answer: the record with the places made, and why some could not be. */
export const settingsImportPlacedSchema = z.object({
  problem: z.string().max(2000).nullable(),
  last: importRecordViewSchema,
});

/** `settingsImport.undoPreview` (S-30 "Take it all out again"): what the yes takes out or puts back, before anything changes. */
export const settingsImportUndoPreviewSchema = z.object({
  source: importSourceSchema,
  lines: z.array(z.object({ title: z.string().max(120), detail: z.string().max(800) })).max(20),
  /** "Changed since, so kept": each with why. */
  kept: z.array(z.object({ name: z.string().max(120), why: z.string().max(300) })).max(200),
  /** OBS isn't connected: the OBS line is done when it next connects. */
  obsLater: z.boolean(),
});
export type SettingsImportUndoPreview = z.output<typeof settingsImportUndoPreviewSchema>;

/**
 * An import before the last one that is still in (W-16, W-18 and S-25 name each app brought across: decision 62,
 * UX-116). Only the last can be taken out again, so these are kept as words only.
 */
export const importEarlierSchema = z.object({
  source: importSourceSchema,
  at: epochMs,
  from: z.enum(["wizard", "studio"]),
  summary: z.string().max(400),
});
export type ImportEarlier = z.output<typeof importEarlierSchema>;
/** Most kept. */
export const IMPORT_EARLIER_KEPT = 10;

export const settingsImportLastSchema = z.object({
  last: importRecordViewSchema.nullable(),
  /** Newest first. Missing from a Core older than this. */
  earlier: z.array(importEarlierSchema).max(IMPORT_EARLIER_KEPT).optional(),
});

export const settingsImportUndoSchema = z.object({
  /** How many things went. */
  removed: count,
  /** "Took out 34 commands, 6 timed messages and 3 counters. Your alerts are as they were before." */
  message: z.string().max(400),
});
export type SettingsImportUndo = z.output<typeof settingsImportUndoSchema>;

/** "Save the list": every item with what happens to it and why, as plain text, from a read (session) or the last import. */
export const settingsImportListParamsSchema = z.object({ session: z.string().max(64).optional() });
export const settingsImportListSchema = z.object({ text: z.string().max(2_000_000), source: importSourceSchema });
