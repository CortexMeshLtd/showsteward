/**
 * The Studio's App pages (mock-ups S-02 General, S-23 Diagnostics, S-25 Backups and moving and X-14
 * Restore from backup): settings backups, profile files, the recent log and the support bundle.
 *
 * Backups are per settings area (packages/core/src/settings/backups.ts): before a part of the
 * settings changes (at most once an hour), before an import or a restore, and by hand. Only the
 * areas in RESTORABLE_AREAS can be put back: every one a set-up file can replace, and the music
 * folders. Sign-ins, AI assistant keys, window positions and the list of the streamer's files never are.
 */
import { z } from "zod";

export interface RestorableArea {
  /** What the streamer calls it. */
  label: string;
  /** Read when ShowSteward starts (or connects), so a restore needs a restart to take effect. */
  restart: boolean;
}

/** The settings areas X-14 can put back. Every area a set-up file can hold is here (app/areas.unit.test.ts). */
export const RESTORABLE_AREAS: Readonly<Record<string, RestorableArea>> = {
  rules: { label: "Alerts, commands, timers and rules", restart: false },
  commands: { label: "Settings every command shares", restart: false },
  "builtin-commands": { label: "ShowSteward's own chat commands", restart: false },
  "rule-stats": { label: "How often each command and rule ran", restart: false },
  "starter-rules": { label: "Starter rules already added", restart: false },
  "reward-order": { label: "Your order of the channel rewards", restart: false },
  scheduler: { label: "Taking turns", restart: false },
  counters: { label: "Counters", restart: false },
  quotes: { label: "Quotes", restart: false },
  "quote-settings": { label: "The quote commands and what they say", restart: false },
  // [66 sounds] S-56 to S-58 (decision record 66).
  sounds: { label: "Sounds and their settings", restart: false },
  "viewer-points": { label: "Viewer points", restart: false },
  "overlay-layout": { label: "Overlay layouts and alert sounds", restart: false },
  "overlay-theme": { label: "Overlay theme", restart: false },
  "overlay-own-themes": { label: "Your own overlay themes", restart: false },
  "widget-looks": { label: "Your own HTML for widgets and alerts", restart: false },
  "overlay-views": { label: "What you called each overlay view, before layouts", restart: false },
  "twitch-goals": { label: "The last Twitch goal of each kind to end", restart: false },
  "chat-filters": { label: "Chat filters", restart: false },
  "read-aloud": { label: "Read aloud", restart: false },
  donations: { label: "Donation services' alert choices (never the sign-ins)", restart: false },
  polls: { label: "The poll and prediction questions you asked last", restart: false },
  shows: { label: "Running orders", restart: false },
  preshow: { label: "The pre-show check and your reminders", restart: false },
  warnings: { label: "Warnings, and the scene for ad breaks", restart: false },
  "raid-welcome": { label: "Raid welcome", restart: false },
  games: { label: "Games", restart: false },
  // Decision 68: the saved giveaways and the Giveaways settings (no viewers' names).
  giveaways: { label: "Your saved giveaways", restart: false },
  wheels: { label: "Wheels", restart: false },
  regulars: { label: "When to tell you a regular is back", restart: false },
  // [63 viewers] S-46 "Your roles" (decision record 63).
  "viewer-roles": { label: "Your viewer roles", restart: false },
  panic: { label: "The panic button", restart: false },
  hotkeys: { label: "Hotkeys", restart: false },
  deck: { label: "The web deck's buttons", restart: false },
  "dashboard-layout": { label: "Dashboard layouts", restart: false },
  "main-icons": { label: "The icons in the main window's bar", restart: false },
  notifications: { label: "Notification preferences", restart: false },
  guidance: { label: "Tips and what's new already seen", restart: false },
  music: { label: "Music settings", restart: false },
  mixer: { label: "The mixer's sounds and how each is set", restart: false },
  "music-library": { label: "Your music folders and their labels", restart: false },
  "web-player": { label: "Music sites in the web player (never the sign-ins)", restart: false },
  "other-apps": { label: "Which other apps' music is shown", restart: false },
  "media-import": { label: "Adding files", restart: false },
  updates: { label: "Updates", restart: false },
  app: { label: "Language, clock, logging and going live", restart: false },
  appearance: { label: "How ShowSteward looks on your screen", restart: false },
  features: { label: "Which pages are in the Studio's menu", restart: false },
  obs: { label: "OBS connection", restart: true },
  overlay: { label: "Overlay address", restart: true },
};

export const isRestorableArea = (area: string): boolean => Object.hasOwn(RESTORABLE_AREAS, area);

/** The other settings areas in words (a profile holds them too). */
const OTHER_AREA_LABELS: Readonly<Record<string, string>> = {
  setup: "How far setup has got",
  twitch: "Which Twitch accounts you use (never the sign-ins)",
  windows: "Window positions",
  assistants: "AI assistants",
  "look-suggestions": "The HTML your AI assistants suggest",
  assets: "The list of your files",
  "seen-chatters": "Who has chatted in your channel (Twitch IDs only)",
  "stream-status": "When your last stream was, and its title",
  "music-session": "Where the music was",
  "music-history": "What music has played this stream",
  plex: "Which Plex server and libraries you use (never the sign-in)",
  charities: "The charity campaigns you follow (never the sign-in)",
  "overlay-events": "The newest follows, subs and gifts on the overlay",
  "overlay-latest": "Your latest follower, sub and so on",
  "stream-tops": "This stream's top chatters and givers",
  "donation-log": "The last 30 days' donations",
  supporters: "Your patrons and members, and the viewers you linked to them",
  "obs-sources": "ShowSteward's own sources in OBS",
  "obs-built": "The scenes and sources ShowSteward built in OBS",
  "mixer-here": "The mixer on this PC: its port, and how its source is set in OBS",
  "overlay-scenes": "The scenes last seen in OBS",
  "settings-import": "What was last brought across from another app",
  "preshow-ticked": "The reminders you ticked for this stream",
  schedule: "Which running order goes with each stream on your schedule",
  "warnings-now": "Whether you said you're being quiet",
  "raid-welcome-now": "Raids to welcome, and the chat modes a welcome will put back",
  raids: "Your raid favourites and the raids you sent",
  recaps: "Your recaps of past streams, with the names of people to thank",
  "recap-now": "This stream so far, for its recap and the end credits",
  "recap-settings": "Recap settings: markers when chat goes wild, and how long recaps are kept",
  "viewer-records": "Your viewers: your notes and roles on them, their watch time and message counts",
  "viewer-points-reset": "Everyone's viewer points from before the last Reset everyone",
  "points-bets": "The bets of a heist that hasn't ended",
  // Decision 68: who entered and won, stored locally on your computer.
  "giveaway-history": "Your past giveaways: who entered and who won",
  "giveaway-now": "The giveaway open now: who has entered, and what they paid to enter",
  discord: "Discord posts and their words (never the address)",
  hue: "Your Philips Hue Bridge (never its key)",
  "home-assistant": "Your Home Assistant's address, and a certificate of its own you trusted (never the token)",
  "looks-not-shown": "Which alerts your own HTML doesn't show",
  "lights-put-back": "Lights a rule will put back as they were",
  "obs-put-back": "OBS sources and filters a rule will put back as they were",
  "wheel-paid": "Wheel spins viewers paid for that are still waiting",
  "rehearsal-now": "The rehearsal running now, and the counts it will put back",
  "web-and-programs": "The programs chosen on this PC, and which header secrets it keeps (never their values)",
  "panic-now": "What the panic button will put back",
  "show-now": "The show that is running",
  "family-friendly": "Family friendly, and how things were before it",
  remote: "Decks and remote controls (never their keys)",
  // [66 sounds] decision record 66.
  "sound-plays": "How often each sound was played, and by whom last",
  "sounds-page": "Whether the page listing your sounds is on",
  // Decision record 64: the mod view.
  "mod-view": "The mod view: your mods, what each may do, and their devices",
  "mod-view-held": "Changes your mods prepared that wait for an answer",
  // Decision 67.
  "backup-schedule": "Whole copies to a folder: the folder, when, and how many to keep",
  // S-02 Profiles.
  profiles: "Your profiles: their names, and the set-up of each one not in use",
  // D-35.
  "shared-chat": "Whether other channels' messages show in shared chat",
};

/** A settings area in words; the area's own name for one that is not listed. */
export const settingsAreaLabel = (area: string): string =>
  isRestorableArea(area) ? RESTORABLE_AREAS[area]!.label : Object.hasOwn(OTHER_AREA_LABELS, area) ? OTHER_AREA_LABELS[area]! : area;

/** Why a backup was taken. */
/** "pre-switch": taken before another profile was used (S-02 Profiles). */
export const BACKUP_REASONS = ["rolling", "pre-import", "pre-restore", "pre-migration", "pre-switch", "manual", "other"] as const;
export const backupReasonSchema = z.enum(BACKUP_REASONS);
export type BackupReason = z.output<typeof backupReasonSchema>;

const backupNameSchema = z
  .string()
  .max(120)
  .regex(/^[a-z][a-z0-9-]*\.\d{8}T\d{9}Z(?:-\d+)?\.[a-z0-9-]+\.json$/, "not a backup name");

export const settingsBackupSchema = z.object({
  name: backupNameSchema,
  area: z.string().max(32),
  label: z.string().max(80),
  /** Milliseconds since the Unix epoch. */
  time: z.number().int().nonnegative(),
  reason: backupReasonSchema,
  restart: z.boolean(),
  /** X-14's line: what it holds, counted ("15 alerts", "23 commands"); empty when there is nothing to count. */
  summary: z.array(z.string().max(60)).max(10),
  /** It holds exactly what that part of the settings holds now. */
  current: z.boolean(),
});
export type SettingsBackup = z.output<typeof settingsBackupSchema>;

export const settingsBackupsSchema = z.object({
  /** Newest first, restorable areas only. */
  backups: z.array(settingsBackupSchema).max(1000),
  /** How many are kept: the newest of each part, and one a day for this many days. */
  keepRecent: z.number().int().nonnegative(),
  keepDays: z.number().int().nonnegative(),
});
export type SettingsBackups = z.output<typeof settingsBackupsSchema>;

export const settingsRestoreParamsSchema = z.object({ names: z.array(backupNameSchema).min(1).max(100) });

/** One line of X-14's "What changes if you restore …". */
export const restoreChangeSchema = z.object({
  /** removed: made since, goes away. back: changed since, goes back. returns: deleted since, comes back. kept: not touched. */
  kind: z.enum(["removed", "back", "returns", "kept", "same"]),
  title: z.string().max(200),
  detail: z.string().max(300),
});
export type RestoreChange = z.output<typeof restoreChangeSchema>;

export const restorePreviewSchema = z.object({
  changes: z.array(restoreChangeSchema).max(500),
  /** Some of it takes effect only once ShowSteward starts again. */
  restart: z.boolean(),
});
export type RestorePreview = z.output<typeof restorePreviewSchema>;

export const restoreResultSchema = z.object({
  /** The parts put back, in words. */
  restored: z.array(z.string().max(80)).max(100),
  restart: z.boolean(),
  /** The backups of what was there before, so the restore can be undone (restore these). */
  undo: z.array(backupNameSchema).max(100),
});

/** A file the window process chose in its own dialog; pages are never offered the methods that take one. */
export const filePathParamsSchema = z.object({ path: z.string().min(1).max(1024) });

/**
 * S-25's ticks: what an export holds. Each part is a set of settings areas; "app" holds every area
 * not named by another part (so an area added later travels too), except NEVER_EXPORTED. A set-up
 * file with your own animations or your files in it is a zip (see packages/core/src/app-pages).
 */
export const EXPORT_PARTS = ["rules", "overlays", "viewers", "app"] as const;
export const exportPartSchema = z.enum(EXPORT_PARTS);
export type ExportPart = z.output<typeof exportPartSchema>;

export const EXPORT_PART_LABELS: Readonly<Record<ExportPart, string>> = {
  rules: "Alerts, commands, rewards and rules",
  overlays: "Overlays and your own animations",
  viewers: "Quotes and viewer points, with your viewers' names",
  app: "OBS, the mixer, music, updates and ShowSteward's other settings",
};

/** The areas of the "rules" and "overlays" parts; "overlays" also carries the streamer's own animations. */
export const EXPORT_PART_AREAS: Readonly<Record<Exclude<ExportPart, "app">, readonly string[]>> = {
  // "viewer-roles": your roles, with the commands that pick them (who has each stays with "viewer-records"). The
  // built-in commands pick roles too (S-29), so "builtin-commands" travels with them, never without.
  rules: [
    "rules",
    "rule-stats",
    "commands",
    "builtin-commands",
    "counters",
    "wheels",
    "games",
    "giveaways",
    "scheduler",
    "starter-rules",
    "reward-order",
    "viewer-roles",
    "sounds",
  ],
  overlays: ["overlay-layout", "overlay-theme", "overlay-views", "overlay-own-themes", "widget-looks"],
  viewers: ["quotes", "viewer-points"],
};

/**
 * Never exported, and left out when a set-up file that has them is imported. "assets": the list of
 * your files is made again from the files themselves when
 * they travel. "seen-chatters": the Twitch ids of viewers who have chatted are about your viewers,
 * not your set-up, and a set-up file may be shared; it stays on this computer (support bundles
 * leave it out too). "stream-status": when the last stream seen on this PC was, and its title. "overlay-scenes" and "obs-sources": the
 * scenes and sources of the OBS on this PC. "windows": where the windows are on this PC's screens. "twitch": the accounts this PC is
 * signed in to; the sign-ins never travel, so the names alone would show somebody else's channel. "remote": the apps and
 * devices paired with this PC (decks, the Remote API);
 * their keys are in this PC's secret store, so on another PC they would be names without keys.
 * "assistants": the same for AI assistants, and a file from somebody else must not switch them on
 * here or change what they may do. "panic-now": what the panic button changed and will put back, on this PC now.
 * "show-now": the show that is running here, the part it is in, and which of its messages have been sent.
 * "preshow-ticked": the reminders ticked for the stream this PC is making.
 * "family-friendly": the same for the family friendly switch, with words it put on one channel's list on Twitch.
 * "music-library": the music folders of this PC, which ShowSteward opens by itself, so a file from somebody else
 * could have it open any folder, or another computer. "plex": the account and the server this PC is signed in to.
 * "setup": how far the setup wizard got on this PC; another PC has its own connections to make.
 * "music-session" and "music-history" (the queue, what has played, and who asked for it), "overlay-events", "overlay-latest" and
 * "stream-tops" and "donation-log" hold your viewers' names: somebody else's set-up must not put their viewers on your overlay.
 * "schedule" goes with one channel's streams on Twitch: another channel has others. "warnings-now": "I'm being quiet", for this stream on this PC.
 * "settings-import" (the quotes and points from before an import) holds them too.
 * "viewer-records": your regulars and your notes on them, which stay on this PC (decision record 29).
 * "recaps" and "recap-now" (decision record 58) hold them as well. "recap-settings" deletes old recaps by itself
 * ("Keep recaps for"), so a file from somebody else must not change it.
 */
export const NEVER_EXPORTED: readonly string[] = [
  "assets",
  "seen-chatters",
  "stream-status",
  "overlay-scenes",
  "obs-sources",
  // What ShowSteward built in the OBS on this PC (decision record 20): another PC's OBS has other scenes.
  "obs-built",
  // Decision 81: the same for the mixer's source, and the port its engine has here.
  "mixer-here",
  "windows",
  "twitch",
  "remote",
  "assistants",
  // Decision 72: what the AI assistants on this PC suggest, for the streamer here to answer.
  "look-suggestions",
  "panic-now",
  "show-now",
  "preshow-ticked",
  "family-friendly",
  "music-session",
  "music-history",
  "overlay-events",
  "overlay-latest",
  "stream-tops",
  "donation-log",
  // Decision record 65: patrons' and members' names, and the viewers linked to them.
  "supporters",
  "charities",
  "schedule",
  "warnings-now",
  // Raiders' names, one channel's chat modes to put back, and the OBS source on this PC.
  "raid-welcome-now",
  // D-11 to D-13: other streamers' names, and one channel's raids and favourites.
  "raids",
  // Reset everyone's copy of every balance, and the bets of a heist under way: viewers' names, kept on this PC only.
  "viewer-points-reset",
  "points-bets",
  // Decision 68: who entered and who won each giveaway, and the giveaway open now with what was paid to enter: viewers'
  // names, stored locally on this computer only.
  "giveaway-history",
  "giveaway-now",
  "recaps",
  "recap-now",
  "recap-settings",
  "viewer-records",
  // Discord (S-47): a file from somebody else must not switch posts on, change their words or ping your server.
  "discord",
  // S-53, S-54: a bridge, its certificate and an address on this PC's home network, which steps use by themselves.
  "hue",
  "home-assistant",
  // LIGHT5-3: what this PC's lights will be put back to, and when.
  "lights-put-back",
  // Found out again on the other PC, by looking at the HTML there.
  "looks-not-shown",
  // What will be put back in the OBS on this PC.
  "obs-put-back",
  // One channel's channel point redemptions still waiting for their spin, to be given back after a crash.
  "wheel-paid",
  // "rehearsal-now": the rehearsal running on this PC, with the latest follower and top lists it will put back.
  "rehearsal-now",
  // The programs chosen on this PC, which rules may run, and the secret header values kept in its password store:
  // a file from somebody else must not name a program ShowSteward runs by itself.
  "web-and-programs",
  // Decision record 66: how often each sound was played and who played it last (viewers' names), and the list page switch,
  // which sends the list to the relay by itself: a file from somebody else must not switch it on.
  "sound-plays",
  "sounds-page",
  // Decision record 64: who may use the mod view and what each may touch, the devices they used, and what their held
  // changes left behind. It grants access to people: a file from somebody else must never give anyone the mod view.
  "mod-view",
  "mod-view-held",
  // Decision 67: the backup folder (a path) and a schedule that writes by itself.
  "backup-schedule",
  // S-02 Profiles: the profiles of this PC. A set-up file holds one set-up, and comes in as a profile of its own.
  "profiles",
  // D-35: one switch on the chat panel's shared chat bar, about this PC's chat; nothing another streamer's set-up needs.
  "shared-chat",
  "music-library",
  "plex",
  "setup",
  "settings-import",
];

/**
 * The settings areas a window may write whole with `settings.set` (the fifth review, IPC5-1). Every
 * other area is changed only through its own methods, which check what they are given: the rules
 * (rules.save), the programs chosen on this PC (programs.allow, behind the file dialog), Hue's bridge and
 * pinned certificate, Home Assistant's address, sign-ins and the rest. A window that could write those
 * whole could run any program, or send a key to another computer. Add an area here only when a window
 * writes it with settings.set and nothing in it acts by itself (lesson 110). "windows" is written by
 * the window program itself, for the windows' places on screen.
 */
export const WINDOW_WRITABLE_AREAS: readonly string[] = [
  "app",
  "appearance",
  "dashboard-layout",
  "guidance",
  "main-icons",
  "media-import",
  "notifications",
  "updates",
  "windows",
];

/** True when a window may write this area whole with settings.set. */
export const isWindowWritableArea = (area: string): boolean => WINDOW_WRITABLE_AREAS.includes(area);

/** What settings.set says to any other area. */
export const NOT_WINDOW_WRITABLE = "ShowSteward's windows can't change these settings directly. Change them on their own page.";

/** The settings areas a part holds, from the areas this version knows. */
export function exportPartAreas(part: ExportPart, known: readonly string[]): string[] {
  if (part !== "app") return EXPORT_PART_AREAS[part].filter((a) => known.includes(a));
  const named = new Set([...Object.values(EXPORT_PART_AREAS).flat(), ...NEVER_EXPORTED]);
  return known.filter((a) => !named.has(a));
}

export const exportChoiceSchema = z.object({
  parts: z.array(exportPartSchema).max(EXPORT_PARTS.length),
  /** Also the sound, picture, video and font files of your own that the chosen parts use. */
  files: z.boolean(),
  /** S-25's Profile: whose set-up goes in the file (the shared settings are the same for every profile). Absent: the one in use. */
  profile: z
    .string()
    .regex(/^[a-z0-9][a-z0-9-]{0,39}$/)
    .optional(),
});
export type ExportChoice = z.output<typeof exportChoiceSchema>;

/** S-25 before an export: what the chosen parts hold. */
export const exportPlanSchema = z.object({
  parts: z.array(
    z.object({
      part: exportPartSchema,
      label: z.string().max(80),
      /** "15 alerts · 23 commands"; empty when there is nothing to count. */
      summary: z.array(z.string().max(60)).max(10),
    }),
  ),
  /** Your own animations the chosen parts carry. */
  animations: z.number().int().nonnegative(),
  /** Files of your own the chosen parts use, and their size in bytes. */
  files: z.number().int().nonnegative(),
  filesBytes: z.number().int().nonnegative(),
});
export type ExportPlan = z.output<typeof exportPlanSchema>;

/** Window process only: the path comes from its own save dialog. */
export const profileExportParamsSchema = z.object({
  path: z.string().min(1).max(1024),
  /** Default: every part, no files (as before S-25's ticks). */
  parts: z.array(exportPartSchema).max(EXPORT_PARTS.length).optional(),
  files: z.boolean().optional(),
  /** Whose set-up (exportChoiceSchema's `profile`). Absent: the profile in use. */
  profile: z
    .string()
    .regex(/^[a-z0-9][a-z0-9-]{0,39}$/)
    .optional(),
});

export const profileInspectionSchema = z.object({
  /** ISO 8601, or "" when the file does not say. */
  exportedAt: z.string().max(64),
  /** The parts of a profile's set-up in it, in words: they make the new profile. */
  areas: z.array(z.string().max(80)).max(100),
  /** The ones with viewers' names (the "viewers" part), which have a tick of their own and are not in `areas`. */
  viewers: z.array(z.string().max(80)).max(10).default([]),
  /** Parts this version of ShowSteward does not know; they are skipped. */
  unknown: z.number().int().nonnegative(),
  /** Your own animations in it, and files (sounds, pictures, videos, fonts) with their size in bytes. */
  animations: z.number().int().nonnegative().default(0),
  files: z.number().int().nonnegative().default(0),
  filesBytes: z.number().int().nonnegative().default(0),
  /** S-25's import question: the name the new profile will have ("Friday night"), unlike any profile's here. */
  profileName: z.string().max(40).default(""),
  /** The parts in it every profile shares (OBS, music, how ShowSteward looks), in words: they come in only when ticked, and replace yours. */
  shared: z.array(z.string().max(80)).max(100).default([]),
  /** The roles of your own the set-up's commands and rules pick that aren't here, by the name each will have: added with nobody in them, unless `shared` is ticked. */
  roles: z.array(z.string().max(30)).max(50).default([]),
  /**
   * What the steps in its commands, rules and running orders do beyond the overlay, sounds, chat and counters, in words,
   * each once: the ones that wait for you first, then the riskiest. `doesMore`: how many more there are than fit.
   */
  does: z.array(z.string().max(200)).max(20).default([]),
  doesMore: z.number().int().nonnegative().default(0),
  /** Of all its steps, how many do nothing until you have looked at them (needs-look.ts), or chosen their program here. */
  waiting: z.number().int().nonnegative().default(0),
});
export type ProfileInspection = z.output<typeof profileInspectionSchema>;

export const profileImportParamsSchema = filePathParamsSchema.extend({
  /** False leaves the quotes and viewer points here as they are. */
  viewers: z.boolean(),
  /** True also brings in the settings every profile shares (profileInspectionSchema's `shared`), replacing yours. */
  shared: z.boolean().optional(),
});

export const profileImportResultSchema = z.object({
  /** The parts of your settings it replaced (with profiles, only the shared ones: the set-up goes into the new profile). */
  imported: z.array(z.string().max(80)).max(100),
  skipped: z.number().int().nonnegative(),
  restart: z.boolean(),
  /** Animations added; ones you already had (by id) are kept as they are. */
  animations: z.number().int().nonnegative().default(0),
  /** Files added, and files ShowSteward refused, with why. */
  files: z.number().int().nonnegative().default(0),
  filesRefused: z.array(z.string().max(300)).max(20).default([]),
  /** The new profile the set-up came in as; null when the file held no part of a profile's set-up. */
  profile: z
    .object({ id: z.string().max(40), name: z.string().max(40) })
    .nullable()
    .default(null),
});
export type ProfileImportResult = z.output<typeof profileImportResultSchema>;

export const profileExportResultSchema = z.object({ path: z.string().max(1100) });

export const LOG_VIEWS = ["warnings", "everything"] as const;
export const logViewSchema = z.enum(LOG_VIEWS);
export type LogView = z.output<typeof logViewSchema>;

export const logLineSchema = z.object({
  /** ISO 8601. */
  time: z.string().max(40),
  level: z.enum(["debug", "info", "warn", "error"]),
  scope: z.string().max(80),
  /** Already redacted by diagnostics. */
  message: z.string().max(2000),
});
export type LogLine = z.output<typeof logLineSchema>;

export const recentLogParamsSchema = z.object({ view: logViewSchema, limit: z.number().int().min(1).max(500).optional() });
export const recentLogSchema = z.object({ lines: z.array(logLineSchema).max(500) });
export type RecentLog = z.output<typeof recentLogSchema>;

export const supportBundleResultSchema = z.object({
  saved: z.boolean(),
  path: z.string().max(1100).nullable(),
  /** Plain words when it could not be saved. */
  error: z.string().max(1000).nullable(),
  logEntries: z.number().int().nonnegative(),
});
export type SupportBundleResult = z.output<typeof supportBundleResultSchema>;

/** The updates a copy looks for until its streamer says otherwise: a beta looks for betas. */
export const firstUpdateChannel = (version: string): "stable" | "beta" => (/-beta\b/.test(version) ? "beta" : "stable");
