/**
 * Viewers, once Regulars (mock-ups D-09, D-48 and S-46; decision records 29, 58 and 63): one store of the people
 * in the streamer's chat, with the streamer's own note and roles on each. It keeps a name, the Twitch id, when they
 * were first and last here, how many streams they were in, the minutes watched (from Twitch's list of who is in
 * chat, every 5 minutes while live), how many messages they sent while live, the streamer's roles, and the note.
 * Never what anybody said. People who only watch (lurkers) have a record with 0 messages.
 *
 * - A quiet line in Activity when a regular comes back after a while away (`regularsSettingsSchema`).
 * - The note is in the person's card (D-09), and saves as it is typed.
 * - Only on this PC: never on the overlay, in a set-up file, a support bundle, or anything an AI assistant or
 *   a deck can read. Viewer records and the quote book (decision record 34) are to use the same store.
 */
import { z } from "zod";

export const REGULARS_LIMITS = {
  /** The longest note. */
  note: 500,
  /**
   * People kept for one channel. When it is full, somebody without a note goes: those who came in one stream or
   * none first, then the fewest streams, the one here longest ago among them.
   */
  people: 20_000,
  /** Rows one `regulars.list` answer holds; `found` says how many there are in all. */
  shown: 200,
  /** The longest search. */
  find: 100,
  /** Twitch's longest login and display name. */
  name: 25,
  /** The longest role name (S-46 "New role"). */
  roleName: 30,
  /** The most roles a streamer can make. */
  roles: 50,
} as const;

/** How often watch time is counted while live: each time Twitch's list of who is in chat has somebody, they get this many minutes. */
export const WATCH_EVERY_MINUTES = 5;

/** "Tell me when a regular comes back … after N weeks away" (S-46). */
export const REGULAR_AWAY_WEEKS = [2, 3, 4, 6, 8, 12] as const;
/** "Who is a regular: anyone who chatted in at least this many streams" (S-46). */
export const REGULAR_STREAMS = { min: 1, max: 100 } as const;
/** People who only came once, and have no note, are forgotten this long after they were here. */
export const REGULARS_FORGET_ONCE_MS = 365 * 24 * 60 * 60_000;

/** A Twitch user id as ShowSteward keeps it (Twitch's are digits; test ones may not be). */
export const regularIdSchema = z.string().regex(/^[A-Za-z0-9_-]{1,64}$/, "not a Twitch user id");

export const regularsSettingsSchema = z.strictObject({
  /** S-46 "Tell me when a regular comes back". */
  tellMe: z.boolean(),
  awayWeeks: z.number().refine((n) => (REGULAR_AWAY_WEEKS as readonly number[]).includes(n), "Choose how many weeks."),
  /** S-46 "Who is a regular". */
  regularAfter: z
    .number()
    .int("Write a whole number of streams.")
    .min(REGULAR_STREAMS.min, `Write a number from ${REGULAR_STREAMS.min} to ${REGULAR_STREAMS.max}.`)
    .max(REGULAR_STREAMS.max, `Write a number from ${REGULAR_STREAMS.min} to ${REGULAR_STREAMS.max}.`),
});
export type RegularsSettings = z.output<typeof regularsSettingsSchema>;

/** D-48's "How it behaves": a regular after 5 streams, the line after 4 weeks away. */
export const REGULARS_STARTING_SETTINGS: RegularsSettings = { tellMe: true, awayWeeks: 4, regularAfter: 5 };

// ---- Roles (decision record 63; S-46 "Your roles") ----

/** S-46's colours for roles, in the New role box's order. A new role takes the first one nobody uses. */
export const ROLE_COLOURS = ["teal", "blue", "purple", "green", "orange", "red", "cyan", "grey"] as const;
export type RoleColour = (typeof ROLE_COLOURS)[number];
export const ROLE_COLOUR_HEX: Readonly<Record<RoleColour, string>> = {
  teal: "#2aa7a1",
  blue: "#6b7bff",
  purple: "#a77bdb",
  green: "#6fbf73",
  orange: "#d98a3a",
  red: "#e05a6a",
  cyan: "#6fd8ee",
  grey: "#857e92",
};
export const ROLE_COLOUR_WORDS: Readonly<Record<RoleColour, string>> = {
  teal: "Teal",
  blue: "Blue",
  purple: "Purple",
  green: "Green",
  orange: "Orange",
  red: "Red",
  cyan: "Cyan",
  grey: "Grey",
};

/** A role's id: made by ShowSteward when the role is made, and kept through renames. */
export const ownRoleIdSchema = z.string().regex(/^[a-z0-9-]{1,40}$/, "not a role id");

/** One of the streamer's roles: a label of their own with a colour. Twitch never hears of it. */
export const ownRoleSchema = z.object({
  id: ownRoleIdSchema,
  name: z.string().min(1).max(REGULARS_LIMITS.roleName),
  colour: z.enum(ROLE_COLOURS),
});
export type OwnRole = z.output<typeof ownRoleSchema>;

/** The `viewer-roles` settings area: the roles themselves, for every channel. Who has each is kept with the people. */
export const ownRolesSettingsSchema = z.object({
  roles: z.array(ownRoleSchema).max(REGULARS_LIMITS.roles),
});
export type OwnRolesSettings = z.output<typeof ownRolesSettingsSchema>;

/** A role as S-46's Your roles shows it: with how many people in this channel have it. */
export const ownRoleShownSchema = ownRoleSchema.extend({ people: z.number().int().nonnegative() });
export type OwnRoleShown = z.output<typeof ownRoleShownSchema>;

/** Who a note is about: their Twitch id, and their name as chat shows it. */
export const regularWhoSchema = z.object({
  id: regularIdSchema,
  login: z.string().max(REGULARS_LIMITS.name),
  name: z.string().max(REGULARS_LIMITS.name * 4),
});
export type RegularWho = z.output<typeof regularWhoSchema>;

/** One person, as a window sees them. Times are milliseconds since the Unix epoch. */
const regularPersonObject = regularWhoSchema.extend({
  note: z.string().max(REGULARS_LIMITS.note),
  /**
   * When ShowSteward first saw them chat. When `before` is true they were here before ShowSteward kept dates,
   * and this is the day it started. Null for somebody with a note who hasn't chatted yet.
   */
  firstSeen: z.number().int().nonnegative().nullable(),
  before: z.boolean(),
  /** When they were last here (chatting, or on Twitch's list of who is in chat while live); null when ShowSteward hasn't seen them. */
  lastHere: z.number().int().nonnegative().nullable(),
  /** D-48 "Last time": the visit before this one while they are here in the stream now; null when there was none. */
  lastTime: z.number().int().nonnegative().nullable(),
  /** How many streams they were in, chatting or only watching. */
  streams: z.number().int().nonnegative(),
  /** At least S-46's number of streams. */
  regular: z.boolean(),
  /** Minutes watched while live, counted every WATCH_EVERY_MINUTES from Twitch's list of who is in chat. */
  watchMinutes: z.number().int().nonnegative(),
  /** Messages sent while live: a count, never the messages. */
  messages: z.number().int().nonnegative(),
  /** When ShowSteward first saw them chat; null for somebody who has only watched (S-46 "Never chatted"). */
  firstChat: z.number().int().nonnegative().nullable(),
  /** D-09 "this stream": minutes and messages in the stream live now; 0 when they are not in it, or it is not live. */
  streamMinutes: z.number().int().nonnegative(),
  streamMessages: z.number().int().nonnegative(),
  /** The streamer's roles they have, by id, in the order the roles were made. */
  roles: z.array(ownRoleIdSchema).max(REGULARS_LIMITS.roles),
  /**
   * D-09-mods, S-46-mods (decision record 64): each mod's own note on them, written from the mod view (MV-11), marked with the
   * mod's name, never as the streamer's. One per mod. Left out (or empty) when there are none.
   */
  modNotes: z
    .array(
      z.object({
        byUserId: z.string().regex(/^[0-9]{1,20}$/),
        byLogin: z.string().max(25),
        byName: z.string().max(64),
        text: z.string().max(500),
        at: z.number().int().nonnegative(),
      }),
    )
    .max(500)
    .optional(),
});
// An interface, so declarations name it rather than spell it out.
// eslint-disable-next-line @typescript-eslint/no-empty-object-type
export interface RegularPerson extends z.output<typeof regularPersonObject> {}
/** Typed by name, so the app contract's declaration stays small enough to write. */
export const regularPersonSchema: z.ZodType<RegularPerson, RegularPerson> = regularPersonObject;

/** The `regulars.state` topic, after every change; the current state arrives first on subscribe. */
const regularsStateObject = z.object({
  settings: regularsSettingsSchema,
  /** S-46's "All": everyone kept for this channel. "With a note", "Regulars only" and "Never chatted": those. */
  all: z.number().int().nonnegative(),
  withNote: z.number().int().nonnegative(),
  regulars: z.number().int().nonnegative(),
  never: z.number().int().nonnegative(),
  /**
   * S-46-mods' "From mods" (decision record 64): people with a note from a mod. Left out by a Core that doesn't count
   * them yet; the filter then shows no number.
   */
  fromMods: z.number().int().nonnegative().optional(),
  /** S-46's "Won a giveaway" (decision 68): people kept here whom giveaway History has as a winner. */
  won: z.number().int().nonnegative().optional(),
  /** S-46 "Your roles", in the order they were made, each with how many people in this channel have it. */
  roles: z.array(ownRoleShownSchema).max(REGULARS_LIMITS.roles),
  /** A Twitch channel is known (signed in now, or before): without one there is nobody to keep. */
  channel: z.boolean(),
  /** A rehearsal runs (D-47): chat is not counted and notes can't be changed. Deleting somebody and the settings still work. */
  rehearsal: z.boolean(),
  /** Goes up with every change to anybody, so a window knows to ask again. */
  version: z.number().int().nonnegative(),
});
// An interface, so declarations name it rather than spell it out.
// eslint-disable-next-line @typescript-eslint/no-empty-object-type
export interface RegularsState extends z.output<typeof regularsStateObject> {}
export const regularsStateSchema: z.ZodType<RegularsState, RegularsState> = regularsStateObject;

/** S-46's orders: Last here first, Most watch time, Most messages, Most streams, First seen first, A to Z. */
export const REGULARS_ORDERS = ["last", "watch", "messages", "streams", "first", "name"] as const;
export type RegularsOrder = (typeof REGULARS_ORDERS)[number];
/** S-46's filters: All, With a note, Regulars only, Never chatted. */
// "mods": S-46-mods' "From mods", people with a note from a mod (decision record 64).
// "won": S-46's "Won a giveaway" (decision 68), people who won one, from giveaway History.
export const REGULARS_SHOWS = ["all", "note", "regulars", "never", "mods", "won"] as const;
export type RegularsShow = (typeof REGULARS_SHOWS)[number];

export const regularsListParamsSchema = z.object({
  /** Part of a name or a note; "" for everyone. */
  find: z.string().max(REGULARS_LIMITS.find),
  show: z.enum(REGULARS_SHOWS),
  /** S-46's role filter: only people with this role; null for any. */
  role: ownRoleIdSchema.nullable().default(null),
  order: z.enum(REGULARS_ORDERS),
});
export type RegularsListParams = z.output<typeof regularsListParamsSchema>;

const regularsListObject = z.object({
  people: z.array(regularPersonSchema).max(REGULARS_LIMITS.shown),
  /** How many match, of which the first REGULARS_LIMITS.shown are in `people`. */
  found: z.number().int().nonnegative(),
});
// An interface, so declarations name it rather than spell it out.
// eslint-disable-next-line @typescript-eslint/no-empty-object-type
export interface RegularsList extends z.output<typeof regularsListObject> {}
export const regularsListSchema: z.ZodType<RegularsList, RegularsList> = regularsListObject;

/** D-10's "Find someone" for `regulars.talkedThisStream`: part of a name, "" for everyone. */
const regularsTalkedParamsObject = z.object({ find: z.string().max(REGULARS_LIMITS.find) });
// An interface, so declarations name it rather than spell it out.
// eslint-disable-next-line @typescript-eslint/no-empty-object-type
export interface RegularsTalkedParams extends z.output<typeof regularsTalkedParamsObject> {}
export const regularsTalkedParamsSchema: z.ZodType<RegularsTalkedParams, RegularsTalkedParams> = regularsTalkedParamsObject;

/**
 * D-10 "31 have talked this stream": everyone who sent a message in the stream live now, by their messages in it
 * (most first). Viewers count messages only while live, so `live` is false, with nobody, when the signed-in channel is
 * not live, no channel is signed in, or a rehearsal runs: the screens then count the chat panel's lines instead.
 * The streamer, their bot account and well-known chat bots are never in it.
 */
const regularsTalkedObject = z.object({
  live: z.boolean(),
  /** Everyone who has talked this stream, whatever `find` says. */
  total: z.number().int().nonnegative(),
  /** How many of them match `find`; the first REGULARS_LIMITS.shown are in `people`. */
  found: z.number().int().nonnegative(),
  people: z.array(regularWhoSchema.extend({ messages: z.number().int().nonnegative() })).max(REGULARS_LIMITS.shown),
});
// An interface, so declarations name it rather than spell it out.
// eslint-disable-next-line @typescript-eslint/no-empty-object-type
export interface RegularsTalked extends z.output<typeof regularsTalkedObject> {}
export const regularsTalkedSchema: z.ZodType<RegularsTalked, RegularsTalked> = regularsTalkedObject;

export const regularsGetParamsSchema = z.object({ id: regularIdSchema });
/** One person's card; null when ShowSteward has nothing on them. */
export const regularsGetResultSchema = z.object({ person: regularPersonSchema.nullable() });

export const regularsNoteParamsSchema = z.object({
  /** Who it is about: a note for somebody not kept yet starts their record. */
  who: regularWhoSchema,
  note: z.string().max(REGULARS_LIMITS.note, `A note can be ${REGULARS_LIMITS.note} letters at most.`),
});
export const regularsForgetParamsSchema = z.object({ id: regularIdSchema });

/** S-46 "New role", "Rename" and "Change the colour": no id makes a role. */
const regularsSaveRoleParamsObject = z.object({
  id: ownRoleIdSchema.optional(),
  name: z.string().max(REGULARS_LIMITS.roleName * 4),
  colour: z.enum(ROLE_COLOURS),
});
// An interface, so declarations name it rather than spell it out.
// eslint-disable-next-line @typescript-eslint/no-empty-object-type
export interface RegularsSaveRoleParams extends z.output<typeof regularsSaveRoleParamsObject> {}
/** Typed by name, as the results are, so the app contract's declaration stays small enough to write. */
export const regularsSaveRoleParamsSchema: z.ZodType<RegularsSaveRoleParams, RegularsSaveRoleParams> = regularsSaveRoleParamsObject;
export const regularsDeleteRoleParamsSchema: z.ZodType<{ id: string }, { id: string }> = z.object({ id: ownRoleIdSchema });
/** D-09 "Add a role" and S-46 "Change their roles": gives or takes one role, so two quick clicks never undo each other. */
const regularsGiveRoleParamsObject = z.object({ who: regularWhoSchema, role: ownRoleIdSchema, has: z.boolean() });
// An interface, so declarations name it rather than spell it out.
// eslint-disable-next-line @typescript-eslint/no-empty-object-type
export interface RegularsGiveRoleParams extends z.output<typeof regularsGiveRoleParamsObject> {}
export const regularsGiveRoleParamsSchema: z.ZodType<RegularsGiveRoleParams, RegularsGiveRoleParams> = regularsGiveRoleParamsObject;
/** S-46 "Delete the role Friend?": what deleting it changes. */
const regularsRoleUseObject = z.object({
  /** People in any channel who have it. */
  people: z.number().int().nonnegative(),
  /** Commands that pick it in Who can use it ("!hug"). */
  commands: z.array(z.string().max(60)).max(500),
  /** Other rules whose "viewer is a sub, VIP or mod" check picks it, by name. */
  rules: z.array(z.string().max(120)).max(500),
});
// An interface, so declarations name it rather than spell it out.
// eslint-disable-next-line @typescript-eslint/no-empty-object-type
export interface RegularsRoleUse extends z.output<typeof regularsRoleUseObject> {}
export const regularsRoleUseSchema: z.ZodType<RegularsRoleUse, RegularsRoleUse> = regularsRoleUseObject;
export const regularsSaveSettingsParamsSchema = z.object({ settings: regularsSettingsSchema });

const regularsResultObject = z.discriminatedUnion("ok", [
  /** `role`: the role made or changed by `regulars.saveRole`. */
  z.object({ ok: z.literal(true), state: regularsStateSchema, role: ownRoleSchema.optional() }),
  z.object({ ok: z.literal(false), state: regularsStateSchema, reason: z.string().max(300) }),
]);
export type RegularsResult = z.output<typeof regularsResultObject>;
export const regularsResultSchema: z.ZodType<RegularsResult, RegularsResult> = regularsResultObject;

// ---- Words for watch time and first-seen days, shared by chat lookups (S-29) and the screens ----

/** S-29 {watchtime}: "38 hours 20 minutes", "25 minutes", "1 hour", "0 minutes". */
export function watchTimeWords(minutes: number): string {
  const m = Math.max(0, Math.floor(minutes));
  const hours = Math.floor(m / 60);
  const rest = m % 60;
  const h = hours === 0 ? "" : `${hours.toLocaleString("en-GB")} ${hours === 1 ? "hour" : "hours"}`;
  const mins = rest === 1 ? "1 minute" : `${rest} minutes`;
  return hours === 0 ? mins : rest === 0 ? h : `${h} ${mins}`;
}

/** S-29 {firstseen} and S-46's First seen: "3 Mar 2026", or "before 11 Jan 2026" for somebody here before ShowSteward kept dates. */
export function firstSeenWords(at: number, before: boolean): string {
  const day = new Date(at).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" });
  return before ? `before ${day}` : day;
}
