/**
 * What Viewers keeps (decision records 58 and 63): S-46's settings and the streamer's roles, which travel in a set-up
 * file (roles with the commands that use them), and the people, which never leave this PC (NEVER_EXPORTED, BUNDLE_LEFT_OUT).
 */
import {
  REGULARS_LIMITS,
  REGULARS_STARTING_SETTINGS,
  ROLE_COLOURS,
  ownRoleIdSchema,
  regularIdSchema,
  regularsSettingsSchema,
  type OwnRole,
  type OwnRolesSettings,
  type RegularsSettings,
  type RoleColour,
} from "@showsteward/protocol";
import { defineArea } from "../settings/index.js";

/** S-46: when a regular's return is told, and who counts as one. */
export const regularsArea = defineArea<RegularsSettings>({
  name: "regulars",
  version: 1,
  defaults: REGULARS_STARTING_SETTINGS,
  parse: (data) => regularsSettingsSchema.parse(data),
});

/** S-46 "Your roles": the roles themselves. Who has each is kept with the people. A role that can't be read is left out on its own. */
export const ownRolesArea = defineArea<OwnRolesSettings>({
  name: "viewer-roles",
  version: 1,
  defaults: { roles: [] },
  parse(data) {
    if (typeof data !== "object" || data === null || Array.isArray(data)) throw new Error("roles must be an object");
    const raw = (data as { roles?: unknown }).roles ?? [];
    if (!Array.isArray(raw)) throw new Error("roles must be a list");
    const roles: OwnRole[] = [];
    for (const r of raw) {
      if (typeof r !== "object" || r === null || Array.isArray(r)) continue;
      const { id, name, colour } = r as Record<string, unknown>;
      if (!ownRoleIdSchema.safeParse(id).success || typeof name !== "string") continue;
      const named = name.trim().slice(0, REGULARS_LIMITS.roleName);
      if (named === "" || roles.some((o) => o.id === id || sameRoleName(o.name, named))) continue;
      roles.push({ id: id as string, name: named, colour: (ROLE_COLOURS as readonly string[]).includes(colour as string) ? (colour as RoleColour) : "grey" });
      if (roles.length >= REGULARS_LIMITS.roles) break;
    }
    return { roles };
  },
});

/** Two roles can't share a name: compared without caring for case or spaces at the ends. */
export function sameRoleName(a: string, b: string): boolean {
  return a.trim().localeCompare(b.trim(), "en-GB", { sensitivity: "accent" }) === 0;
}

/** One person, as kept. Times are milliseconds since the Unix epoch. */
export interface KeptPerson {
  id: string;
  login: string;
  name: string;
  /** The streamer's note; "" for none. */
  note: string;
  /** Null for somebody with a note who has not chatted yet (and was not here before ShowSteward kept dates). */
  firstSeen: number | null;
  /** Here before ShowSteward kept dates: `firstSeen` is then the day it started. */
  before: boolean;
  /**
   * When they were last here: chatting, or on Twitch's list of who is in chat while live. Null for somebody with a
   * note or a role who has not been seen since ShowSteward kept dates.
   */
  lastHere: number | null;
  /** When they were last here before this visit; null when this is their first. */
  previous: number | null;
  /** How many streams they were in, chatting or watching. */
  streams: number;
  /** How many of those they chatted in while live: who is a regular (S-46, "chatted in at least this many streams"). */
  chatStreams: number;
  /** The last stream counted (its `since`), so a stream counts once. */
  lastStream: number | null;
  /** Banned since they were last here: their return is never announced. */
  banned: boolean;
  /** Minutes watched while live (decision record 63). */
  watchMinutes: number;
  /** Messages sent while live: the count only. */
  messages: number;
  /** When they first chatted; null for somebody who has only watched. */
  firstChat: number | null;
  /** Minutes and messages in `lastStream`, for D-09's "this stream". */
  streamMinutes: number;
  streamMessages: number;
  /** The streamer's roles, by id. */
  roles: string[];
  /**
   * D-09-mods (decision record 64): each mod's own note on them, written from the mod view (MV-11), one per mod, kept with
   * the mod's id and name after their access ends, until the streamer deletes it. Absent: none.
   */
  modNotes?: KeptModNote[];
}

/** A mod's note on somebody (D-09-mods). */
export interface KeptModNote {
  byUserId: string;
  byLogin: string;
  byName: string;
  text: string;
  at: number;
}

/** The longest mod's note, as MODVIEW_LIMITS.note. */
export const MOD_NOTE_MAX = 500;
/** Mods' notes on one person: one per mod, as many as there can be chosen mods (MODVIEW_LIMITS.mods). */
export const MOD_NOTES_MAX = 500;

function parseModNotes(raw: unknown): KeptModNote[] {
  if (!Array.isArray(raw)) return [];
  const byMod = new Map<string, KeptModNote>();
  for (const n of raw) {
    if (typeof n !== "object" || n === null || Array.isArray(n)) continue;
    const { byUserId, byLogin, byName, text: said, at } = n as Record<string, unknown>;
    if (typeof byUserId !== "string" || !/^[0-9]{1,20}$/.test(byUserId) || typeof said !== "string" || said.trim() === "" || !time(at)) continue;
    byMod.set(byUserId, { byUserId, byLogin: text(byLogin, 25), byName: text(byName, 64), text: said.slice(0, MOD_NOTE_MAX), at });
  }
  return [...byMod.values()].slice(0, MOD_NOTES_MAX);
}

/** Most people a channel's left-out list keeps (VIEW5-4): past it, the earliest deleted can come back by watching. */
export const MAX_LEFT_OUT = 1000;

/** One channel's people. */
export interface KeptChannel {
  /** The streamer's Twitch user id. */
  channel: string;
  /** When ShowSteward started keeping dates for this channel. */
  startedAt: number;
  people: KeptPerson[];
  /**
   * The ids of people deleted from Viewers who haven't chatted since (VIEW5-4), earliest first. Their watching isn't
   * counted, so a lurker still in chat doesn't come straight back: the question says "They start again if they chat
   * again". Only ids, never a name. Absent: nobody.
   */
  leftOut?: string[];
}

export interface ViewerRecords {
  /** Least recently used first: with nobody signed in, the last one is shown. */
  channels: KeptChannel[];
}

/**
 * The books of this many channels are kept whole, the most recently used. An older one keeps only the people with a
 * note or a role, and goes when it has none (decision 63).
 */
export const MAX_CHANNELS = 5;

/** Has nothing of the streamer's own: no note (theirs or a mod's) and no role. */
export const isBare = (p: { note: string; roles: readonly string[]; modNotes?: readonly unknown[] | undefined }): boolean =>
  p.note === "" && p.roles.length === 0 && (p.modNotes?.length ?? 0) === 0;

/** The channels whose books are no longer kept whole. `order` is least recently used first. */
export const olderChannels = <T>(order: readonly T[]): T[] => order.slice(0, Math.max(0, order.length - MAX_CHANNELS));

const time = (v: unknown): v is number => typeof v === "number" && Number.isSafeInteger(v) && v >= 0;
const timeOrNull = (v: unknown): v is number | null => v === null || time(v);
const text = (v: unknown, max: number): string => (typeof v === "string" ? v.slice(0, max) : "");
const isId = (v: unknown): v is string => regularIdSchema.safeParse(v).success;
const count = (v: unknown): number => (typeof v === "number" && Number.isSafeInteger(v) && v >= 0 ? v : 0);

function parsePerson(raw: unknown): KeptPerson | null {
  if (typeof raw !== "object" || raw === null || Array.isArray(raw)) return null;
  const p = raw as Record<string, unknown>;
  if (!isId(p.id) || !timeOrNull(p.firstSeen) || !timeOrNull(p.lastHere)) return null;
  const streams = count(p.streams);
  const roles = Array.isArray(p.roles)
    ? [...new Set(p.roles.filter((r): r is string => ownRoleIdSchema.safeParse(r).success))].slice(0, REGULARS_LIMITS.roles)
    : [];
  return {
    id: p.id,
    login: text(p.login, REGULARS_LIMITS.name),
    name: text(p.name, REGULARS_LIMITS.name * 4),
    note: text(p.note, REGULARS_LIMITS.note),
    firstSeen: p.firstSeen,
    before: p.before === true,
    lastHere: p.lastHere,
    previous: time(p.previous) ? p.previous : null,
    streams,
    chatStreams: Math.min(count(p.chatStreams), streams),
    lastStream: time(p.lastStream) ? p.lastStream : null,
    banned: p.banned === true,
    watchMinutes: count(p.watchMinutes),
    messages: count(p.messages),
    firstChat: time(p.firstChat) ? p.firstChat : null,
    streamMinutes: count(p.streamMinutes),
    streamMessages: count(p.streamMessages),
    roles,
    ...(Array.isArray(p.modNotes) && p.modNotes.length > 0 ? { modNotes: parseModNotes(p.modNotes) } : {}),
  };
}

/**
 * Version 1 kept only people who had chatted (or had a note): anyone with a `lastHere` chatted, so their first
 * message is their first-seen day, and every stream they were in they chatted in. Watch time and messages start
 * from nothing (S-46: "their watch time and messages start from the day this arrives").
 */
function upgradePersonV1(raw: unknown): unknown {
  if (typeof raw !== "object" || raw === null || Array.isArray(raw)) return raw;
  const p = raw as Record<string, unknown>;
  const chatted = time(p.lastHere);
  return {
    ...p,
    firstChat: chatted ? (time(p.firstSeen) ? p.firstSeen : p.lastHere) : null,
    chatStreams: p.streams,
    watchMinutes: 0,
    messages: 0,
    streamMinutes: 0,
    streamMessages: 0,
    roles: [],
  };
}

/** A channel's left-out list, the ids that can be read, the latest MAX_LEFT_OUT. */
function parseLeftOut(raw: unknown): string[] {
  return Array.isArray(raw) ? [...new Set(raw.filter(isId))].slice(-MAX_LEFT_OUT) : [];
}

/** The people, per channel. A person that can't be read is left out on their own. */
export const viewerRecordsArea = defineArea<ViewerRecords>({
  name: "viewer-records",
  version: 2,
  oneBackup: true,
  defaults: { channels: [] },
  migrations: [
    {
      from: 1,
      migrate(data) {
        if (typeof data !== "object" || data === null || Array.isArray(data)) return data;
        const channels = (data as { channels?: unknown }).channels;
        if (!Array.isArray(channels)) return data;
        return {
          ...data,
          channels: channels.map((c: unknown) => {
            if (typeof c !== "object" || c === null || Array.isArray(c)) return c;
            const people = (c as { people?: unknown }).people;
            return Array.isArray(people) ? { ...c, people: people.map(upgradePersonV1) } : c;
          }),
        };
      },
    },
  ],
  parse(data) {
    if (typeof data !== "object" || data === null || Array.isArray(data)) throw new Error("viewer records must be an object");
    const raw = (data as { channels?: unknown }).channels ?? [];
    if (!Array.isArray(raw)) throw new Error("channels must be a list");
    const channels = new Map<string, KeptChannel>();
    for (const entry of raw) {
      if (typeof entry !== "object" || entry === null || Array.isArray(entry)) continue;
      const { channel, startedAt, people, leftOut } = entry as Record<string, unknown>;
      if (!isId(channel) || !time(startedAt) || !Array.isArray(people)) continue;
      const byId = new Map<string, KeptPerson>();
      for (const one of people) {
        const person = parsePerson(one);
        if (person) byId.set(person.id, person);
      }
      channels.delete(channel);
      channels.set(channel, { channel, startedAt, people: [...byId.values()].slice(-REGULARS_LIMITS.people), leftOut: parseLeftOut(leftOut) });
    }
    const all = [...channels.values()];
    const older = new Set(olderChannels(all));
    return {
      channels: all.map((c) => (older.has(c) ? { ...c, people: c.people.filter((p) => !isBare(p)) } : c)).filter((c) => !older.has(c) || c.people.length > 0),
    };
  },
});
