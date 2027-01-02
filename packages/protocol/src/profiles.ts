/**
 * Profiles (S-25 Backups and moving): "A profile is a complete set-up: alerts, commands,
 * overlays, layouts and hotkeys. Handy if you run two kinds of stream. Your Twitch sign-in and music library are
 * shared between them."
 *
 * This file is the written agreement the Core module (packages/core/src/profiles), the Studio's General and Import
 * and export pages and the window process build on (lesson 239).
 *
 * - Every settings area the Core keeps is either part of a profile (PROFILE_AREAS: the set-up) or shared by all of
 *   them (SHARED_AREAS: this PC, sign-ins and connections, the music library, what is about viewers, and what is
 *   running now). app/areas.unit.test.ts fails until a new area is put in one of the two.
 * - The profile in use is what the settings hold. The others are kept, area by area as each area's own version wrote
 *   it, in the settings area "profiles", on this PC only: never in a set-up file (NEVER_EXPORTED) or a support bundle,
 *   and in a whole backup (decision 67), so a restore brings them back.
 * - A profile holds media and settings only, never a sign-in: sign-ins are not settings at all. Media (your animations,
 *   pictures, sounds, videos and fonts) stay in the one media library every profile uses.
 */
import { z } from "zod";

// ---------------------------------------------------------------- what a profile holds

/**
 * The settings areas that make up a profile: what changes when another profile is used. The set-up file's parts
 * are the natural edge (what a set-up file holds), less what is shared below.
 */
export const PROFILE_AREAS: readonly string[] = [
  // Alerts, commands, rewards' "what happens", timed messages and rules, and what they count.
  "rules",
  "rule-stats",
  "starter-rules",
  // Decision 109: your own order of the channel rewards.
  "reward-order",
  "commands",
  "builtin-commands",
  "counters",
  "scheduler",
  "sounds",
  "wheels",
  "games",
  "giveaways",
  // Overlays: the layouts, the theme and your own themes.
  "overlay-layout",
  "overlay-theme",
  "overlay-views",
  "overlay-own-themes",
  "widget-looks",
  // Layouts and hotkeys: the dashboard's panels, the web deck's buttons and the keyboard shortcuts.
  "dashboard-layout",
  "deck",
  "hotkeys",
  // The show: running orders, the pre-show check, warnings, the raid welcome and Read aloud.
  "shows",
  "preshow",
  "warnings",
  "raid-welcome",
  "read-aloud",
  // Decision 81: the mixer's sounds and how each is set. Whether it is on, and this PC's microphone, stay as they are.
  "mixer",
];

/** Every other settings area: the same whichever profile is in use. */
export const SHARED_AREAS: readonly string[] = [
  // ShowSteward itself and this PC: how it looks, starts, updates and tells you things, its windows, setup, backups,
  // the list of your files (the media library every profile uses), and the profiles themselves.
  "app",
  "appearance",
  "features",
  "overlay",
  "updates",
  "windows",
  // D-62: the icons in the main window's bar.
  "main-icons",
  "setup",
  "notifications",
  "guidance",
  "media-import",
  "assets",
  "backup-schedule",
  "profiles",
  // Sign-ins and connections: Twitch, OBS and what ShowSteward made in it, decks and remote controls, assistants,
  // Discord, lights, programs, Plex, music sites, donation services, supporters, charities and the mod view.
  "twitch",
  "obs",
  "obs-sources",
  "obs-built",
  "mixer-here",
  "overlay-scenes",
  "remote",
  "assistants",
  // What they suggest: one for a theme of another profile waits out of sight until that profile is used.
  "look-suggestions",
  "discord",
  "hue",
  "home-assistant",
  "lights-put-back",
  // By what is in the HTML, whichever profile has it.
  "looks-not-shown",
  "obs-put-back",
  "web-and-programs",
  "plex",
  "web-player",
  "donations",
  "supporters",
  "charities",
  "mod-view",
  "mod-view-held",
  // D-35: "Show other channels" on the chat panel's shared chat bar.
  "shared-chat",
  // The music library and the player.
  "music",
  "music-session",
  "music-history",
  "other-apps",
  "music-library",
  // About your viewers: quotes, points, regulars, roles, notes, who won, recaps and the latest and top lists.
  "seen-chatters",
  "quotes",
  "quote-settings",
  "viewer-points",
  "viewer-points-reset",
  "points-bets",
  "wheel-paid",
  "settings-import",
  "regulars",
  "viewer-roles",
  "viewer-records",
  "giveaway-history",
  "giveaway-now",
  "sound-plays",
  "sounds-page",
  "recaps",
  "recap-now",
  "recap-settings",
  "donation-log",
  "overlay-latest",
  "overlay-events",
  "stream-tops",
  "raids",
  "raid-welcome-now",
  // The channel, what protects it, and what is running now: the stream, Twitch's goals and schedule, polls, the chat
  // filters and family friendly, the panic button, and the show, reminders, quiet and rehearsal under way.
  "stream-status",
  "twitch-goals",
  "schedule",
  "polls",
  "chat-filters",
  "family-friendly",
  "panic",
  "panic-now",
  "show-now",
  "preshow-ticked",
  "warnings-now",
  "rehearsal-now",
];

export const isProfileArea = (area: string): boolean => PROFILE_AREAS.includes(area);

// ---------------------------------------------------------------- limits

export const PROFILE_LIMITS = {
  /** Profiles kept on this PC. */
  profiles: 20,
  /** A profile's name. */
  name: 40,
} as const;

/** The profile a copy of ShowSteward starts with, holding the set-up it had before profiles. */
export const FIRST_PROFILE = { id: "main", name: "Main" } as const;

export const profileIdSchema = z.string().regex(/^[a-z0-9][a-z0-9-]{0,39}$/, "not a profile id");

/** A name as the streamer types it: trimmed, 1 to 40 characters, no control characters. */
export const profileNameSchema = z
  .string()
  .trim()
  .min(1, "Give the profile a name.")
  .max(PROFILE_LIMITS.name, `A profile's name can be at most ${PROFILE_LIMITS.name} characters.`)
  // eslint-disable-next-line no-control-regex -- the point is to refuse them
  .regex(/^[^\u0000-\u001f\u007f]*$/, "A profile's name can't hold control characters.");

/** "Friday night" from "Friday-night.showsteward-profile": the name an imported file's profile is given. */
export function profileNameFromFile(fileName: string): string {
  const base = fileName.replace(/^.*[\\/]/, "").replace(/\.showsteward-profile$/i, "");
  const words = base
    .replace(/[-_.]+/g, " ")
    // eslint-disable-next-line no-control-regex -- the point is to take them out
    .replace(/[\u0000-\u001f\u007f]/g, "")
    .replace(/\s+/g, " ")
    .trim();
  return (words || "Imported").slice(0, PROFILE_LIMITS.name).trim();
}

// ---------------------------------------------------------------- what the settings area "profiles" holds

const AREA_NAME = /^[a-z][a-z0-9-]{0,31}$/;

/** One settings area of a profile not in use, as its own version wrote it. */
export const storedAreaSchema = z.object({ schemaVersion: z.number().int().min(1), data: z.unknown() });

export const profileRecordSchema = z.object({
  id: profileIdSchema,
  name: profileNameSchema,
  /** Milliseconds since the Unix epoch; 0 for the first profile. */
  createdAt: z.number().int().nonnegative(),
});
export type ProfileRecord = z.output<typeof profileRecordSchema>;

/**
 * The settings area "profiles". `stored` holds each profile not in use, by id, area by area. `switching` is the undo
 * record a switch writes before the first change (lesson 7): when ShowSteward starts and finds one, the switch did
 * not finish, and the profile it came from (its set-up is in `stored`) is put back.
 */
export const profilesSettingsSchema = z
  .object({
    profiles: z.array(profileRecordSchema).min(1).max(PROFILE_LIMITS.profiles),
    inUse: profileIdSchema,
    stored: z.record(profileIdSchema, z.record(z.string().regex(AREA_NAME), storedAreaSchema)).default(() => ({})),
    switching: z.object({ from: profileIdSchema, to: profileIdSchema, at: z.number().int().nonnegative() }).nullable().default(null),
  })
  .superRefine((value, ctx) => {
    const ids = value.profiles.map((p) => p.id);
    if (new Set(ids).size !== ids.length) ctx.addIssue({ code: "custom", message: "two profiles have the same id" });
    const names = value.profiles.map((p) => p.name.toLowerCase());
    if (new Set(names).size !== names.length) ctx.addIssue({ code: "custom", message: "two profiles have the same name" });
    if (!ids.includes(value.inUse)) ctx.addIssue({ code: "custom", message: "the profile in use is not in the list" });
  });
export type ProfilesSettings = z.output<typeof profilesSettingsSchema>;

export const PROFILES_DEFAULTS: ProfilesSettings = {
  profiles: [{ id: FIRST_PROFILE.id, name: FIRST_PROFILE.name, createdAt: 0 }],
  inUse: FIRST_PROFILE.id,
  stored: {},
  switching: null,
};

// ---------------------------------------------------------------- what the windows are told

export const profileEntryShape = z.object({
  id: profileIdSchema,
  name: z.string().max(PROFILE_LIMITS.name),
  inUse: z.boolean(),
  /** S-02's line: "14 commands", "9 alerts", "Marquee overlay"; empty when there is nothing to count. */
  summary: z.array(z.string().max(60)).max(6),
  /** False when its set-up can't be read (damaged, or saved by a newer ShowSteward): it can't be used or exported. */
  readable: z.boolean(),
});
// eslint-disable-next-line @typescript-eslint/no-empty-object-type -- an interface keeps the app contract short enough to write out (TS7056)
export interface ProfileEntry extends z.output<typeof profileEntryShape> {}

export const profilesStateShape = z.object({
  /** In the order they were made, the first profile first. */
  profiles: z.array(profileEntryShape).max(PROFILE_LIMITS.profiles),
  inUse: profileIdSchema,
  /** A switch is under way: the buttons wait. */
  switching: z.boolean(),
  /** "ShowSteward closed while switching to …": a switch that did not finish, said until ShowSteward next starts. */
  notice: z.string().max(300).nullable(),
});
// eslint-disable-next-line @typescript-eslint/no-empty-object-type -- an interface keeps the app contract short enough to write out (TS7056)
export interface ProfilesState extends z.output<typeof profilesStateShape> {}
export const profilesStateSchema: z.ZodType<ProfilesState, ProfilesState> = profilesStateShape;

/**
 * What a switch would stop, so the question before it can name each (lesson 99): going on while live, the running
 * order running, the giveaway open, a heist gathering, a scheduled backup being made.
 */
export const PROFILE_STOPS = ["live", "show", "giveaway", "heist", "backup"] as const;
export const profileStopSchema = z.enum(PROFILE_STOPS);
export type ProfileStop = z.output<typeof profileStopSchema>;

/**
 * What every profiles.* method answers. "ask": nothing changed; the window asks the question with the shared question
 * dialog and, on yes, calls profiles.use again with `allow` set to these `stops`. Something that starts in between is
 * asked about again.
 */
export const profilesResultShape = z.discriminatedUnion("outcome", [
  z.object({ outcome: z.literal("done"), state: profilesStateShape, message: z.string().max(300) }),
  z.object({ outcome: z.literal("refused"), state: profilesStateShape, reason: z.string().max(500) }),
  z.object({
    outcome: z.literal("ask"),
    state: profilesStateShape,
    title: z.string().max(120),
    body: z.string().max(2000),
    confirmLabel: z.string().max(40),
    stops: z.array(profileStopSchema).max(PROFILE_STOPS.length),
  }),
]);
export type ProfilesResult =
  | { outcome: "done"; state: ProfilesState; message: string }
  | { outcome: "refused"; state: ProfilesState; reason: string }
  | { outcome: "ask"; state: ProfilesState; title: string; body: string; confirmLabel: string; stops: ProfileStop[] };
export const profilesResultSchema: z.ZodType<ProfilesResult, ProfilesResult> = profilesResultShape;

// ---------------------------------------------------------------- method params

export const profileCreateParamsShape = z.object({ name: profileNameSchema });
// eslint-disable-next-line @typescript-eslint/no-empty-object-type -- an interface keeps the app contract short enough to write out (TS7056)
export interface ProfileCreateParams extends z.output<typeof profileCreateParamsShape> {}
export const profileCreateParamsSchema: z.ZodType<ProfileCreateParams, ProfileCreateParams> = profileCreateParamsShape;

export const profileRenameParamsShape = z.object({ id: profileIdSchema, name: profileNameSchema });
// eslint-disable-next-line @typescript-eslint/no-empty-object-type -- an interface keeps the app contract short enough to write out (TS7056)
export interface ProfileRenameParams extends z.output<typeof profileRenameParamsShape> {}
export const profileRenameParamsSchema: z.ZodType<ProfileRenameParams, ProfileRenameParams> = profileRenameParamsShape;

export const profileIdParamsShape = z.object({ id: profileIdSchema });
// eslint-disable-next-line @typescript-eslint/no-empty-object-type -- an interface keeps the app contract short enough to write out (TS7056)
export interface ProfileIdParams extends z.output<typeof profileIdParamsShape> {}
export const profileIdParamsSchema: z.ZodType<ProfileIdParams, ProfileIdParams> = profileIdParamsShape;

/** `allow`: what the yes of the question allowed to stop; empty the first time. */
export const profileUseParamsShape = z.object({ id: profileIdSchema, allow: z.array(profileStopSchema).max(PROFILE_STOPS.length) });
// eslint-disable-next-line @typescript-eslint/no-empty-object-type -- an interface keeps the app contract short enough to write out (TS7056)
export interface ProfileUseParams extends z.output<typeof profileUseParamsShape> {}
export const profileUseParamsSchema: z.ZodType<ProfileUseParams, ProfileUseParams> = profileUseParamsShape;
