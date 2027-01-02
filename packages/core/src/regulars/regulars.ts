/**
 * Viewers, once Regulars (D-09, D-48, S-46; decision records 29, 58 and 63): one store of the people in the
 * streamer's channel, for the streamer's eyes only.
 *
 * - Each chat message notes who sent it: their name (a new name on Twitch keeps the note, as people are kept
 *   by their Twitch id), when they were last here, and each stream they were in, once. Never what they said.
 *   While live it also counts the message (the count only).
 * - Every WATCH_EVERY_MINUTES while live, Twitch's list of who is in chat (the one viewer points use) gives each
 *   person on it that many minutes of watch time, and is a visit as a message is: someone who only watches (a
 *   lurker) gets a record with 0 messages. When Twitch can't say who is in chat, those who chatted since the last
 *   count are there for certain.
 * - Roles (decision record 63) are the streamer's labels, kept in `viewer-roles`; who has each is kept with the
 *   people. Deleting a role takes it off everyone and out of every command and rule check (`dropRole`).
 * - When a regular (S-46's number of streams) chats after S-46's time away, Activity gets a quiet line with
 *   the streamer's note: no sound, nothing on stream. Somebody banned since they were last here is never
 *   announced.
 * - The note is the streamer's, and saves as it is typed (`setNote`); it answers once it is on disk.
 * - People who only came once, and have no note or role, are forgotten a year after they were here, lurkers too.
 *   When a channel's book is full, people with no note or role go first: those who came in one stream or none,
 *   then the fewest streams.
 * - A note or a role on somebody who has not been seen keeps no dates until they are.
 * - A test, or a rehearsal's pretend audience (events marked `rehearsal`), changes nothing. A real viewer
 *   chatting while a rehearsal runs is noted as ever, and a real ban counts (D-47). Notes and roles can't be
 *   given while a rehearsal runs, as a card may be a pretend person's; the streamer's own deletions and settings
 *   still happen.
 * - The MAX_CHANNELS channels used last keep their whole books. An older one keeps only the people with a note or a
 *   role, and goes when it has none.
 * - Well-known viewer-list bots (KNOWN_VIEWER_LIST_BOTS) are not people: no record, no watch time (VIEW5-5).
 * - Somebody deleted isn't counted as watching again until they chat, as the question says (VIEW5-4): a lurker
 *   still in chat would otherwise be back within 5 minutes.
 *
 * Kept in the `viewer-records` area, per channel. Chat moves it often, so it is saved a while after a
 * change, as the list of who has chatted is; a note, a deletion and the settings are saved at once.
 */
import {
  REGULARS_FORGET_ONCE_MS,
  REGULARS_LIMITS,
  ROLE_COLOURS,
  WATCH_EVERY_MINUTES,
  type OwnRole,
  type RegularPerson,
  type RegularsList,
  type RegularsListParams,
  type RegularsResult,
  type RegularsRoleUse,
  type RegularsSettings,
  type RegularsState,
  type RegularsTalked,
  type RegularWho,
  type RoleColour,
  type StreamEvent,
  KNOWN_VIEWER_LIST_BOTS,
} from "@showsteward/protocol";
import type { RegularNote } from "../activity/index.js";
import { personOf, type DeliveryMeta, type EventPerson } from "../engine/index.js";
import { steadyNow, type Clock, type Logger } from "../ports/index.js";
import type { Rehearsal } from "../rehearsal/index.js";
import { unsavedWords, type Settings } from "../settings/index.js";
import {
  isBare,
  MAX_LEFT_OUT,
  MOD_NOTE_MAX,
  olderChannels,
  ownRolesArea,
  regularsArea,
  sameRoleName,
  viewerRecordsArea,
  type KeptModNote,
  type KeptPerson,
  type ViewerRecords,
} from "./area.js";

const DAY_MS = 24 * 60 * 60_000;
const WEEK_MS = 7 * DAY_MS;
/** Chat moves the store often: it is saved this long after a change. */
export const REGULARS_SAVE_DELAY_MS = 30_000;

/** A mod's note the streamer deleted, and the channel whose records it was in. */
export interface RemovedModNote {
  note: KeptModNote;
  channel: string;
}
/** Windows are told of a change from chat at most this often. */
export const REGULARS_TELL_EVERY_MS = 1_000;
/** Off stream, chatting again after this long is another visit. */
export const VISIT_GAP_MS = 6 * 60 * 60_000;
/** How often the watch-time count is looked at; it is made every WATCH_EVERY_MINUTES. */
export const WATCH_TICK_MS = 15_000;
const WATCH_EVERY_MS = WATCH_EVERY_MINUTES * 60_000;

const ID = /^[A-Za-z0-9_-]{1,64}$/;

/** "5 weeks", "3 months", "a year": how long somebody was away, for Activity's line. */
export function awayWords(ms: number): string {
  const days = Math.floor(ms / DAY_MS);
  const weeks = Math.floor(days / 7);
  if (weeks < 9) return weeks === 1 ? "a week" : `${weeks} weeks`;
  const years = Math.floor(days / 365);
  if (years >= 1) return years === 1 ? "a year" : `${years} years`;
  return `${Math.floor(days / 30.44)} months`;
}

export interface RegularsDeps {
  settings: Settings;
  logger: Logger;
  clock: Clock;
  /** The signed-in channel's Twitch user id, or null. */
  channel: () => string | null;
  /** The live stream on that channel (its `since`, which names it), or null when it is not live. */
  stream: () => number | null;
  /** The streamer, their bot account and well-known chat bots are nobody's regulars. */
  neverCounted: (person: EventPerson) => boolean;
  /** Whether the list of who has chatted already had them: they were here before ShowSteward kept dates. Asked before the rule engine notes the message. */
  knownBefore: (userId: string) => boolean;
  /** Calls the listener whenever the signed-in channel may have changed (Twitch's sign-in state). Returns an unsubscribe function. */
  watchChannel: (listener: () => void) => () => void;
  /** "Delete everything about them" takes them out of the list of who has chatted too. */
  forgetChatter: (userId: string) => void;
  rehearsal: Pick<Rehearsal, "active" | "subscribe">;
  activity: { noteRegular(line: RegularNote): void; forgetPerson(id: string): void; renotePerson(id: string, note: string): void };
  /** Everyone Twitch lists as in chat (Get Chatters, the list viewer points use), the streamer left out. */
  chatters?(): Promise<{ ok: true; chatters: { id: string; login: string; displayName: string }[] } | { ok: false; reason: string }>;
  /** The commands ("!hug") and other rules (by name) whose Who can use it or check picks this role. */
  roleUsedBy?(roleId: string): { commands: string[]; rules: string[] };
  /** Takes the role out of every command's Who can use it and every rule's check (decision record 63). */
  dropRole?(roleId: string): Promise<void>;
  /** S-46 "Won a giveaway" (decision 68): the Twitch ids of everyone giveaway History has as a winner. */
  giveawayWinners?(): ReadonlySet<string>;
  /** Default: setTimeout, unref'd. */
  setTimer?: (fn: () => void, ms: number) => () => void;
}

/** What a chat lookup (S-29 !watchtime, !firstseen, !messages) may say about the person who asked: never a note or a role. */
export interface ViewerFacts {
  firstSeen: number | null;
  before: boolean;
  streams: number;
  watchMinutes: number;
  messages: number;
}

export interface Regulars {
  state(): RegularsState;
  /** Told after every change; a change from chat at most once a second. Returns an unsubscribe function. */
  subscribe(listener: (state: RegularsState) => void): () => void;
  /** Every event from the bus. */
  heard(event: StreamEvent, meta: DeliveryMeta): void;
  list(params: RegularsListParams): RegularsList;
  person(id: string): { person: RegularPerson | null };
  /** D-10 "31 have talked this stream": who sent a message in the stream live now, most messages first; `find` is part of a name. */
  talkedThisStream(find: string): RegularsTalked;
  setNote(who: RegularWho, note: string): Promise<RegularsResult>;
  forget(id: string): Promise<RegularsResult>;
  saveSettings(settings: RegularsSettings): Promise<RegularsResult>;
  /** S-46 "New role", "Rename", "Change the colour". */
  saveRole(role: { id?: string; name: string; colour: RoleColour }): Promise<RegularsResult>;
  deleteRole(id: string): Promise<RegularsResult>;
  roleUse(id: string): RegularsRoleUse;
  /** D-09 "Add a role", a role's ×, S-46 "Change their roles". */
  giveRole(who: RegularWho, role: string, has: boolean): Promise<RegularsResult>;
  /** The roles somebody in the signed-in channel has, by id, for "Or anyone with" (S-13, S-17). */
  rolesOf(userId: string): readonly string[];
  /** A role's name, for the rule engine's words; null when it has gone. */
  roleName(id: string): string | null;
  /** What a chat lookup may say about this person in the signed-in channel; null when there is no record. */
  facts(userId: string): ViewerFacts | null;
  /**
   * MV-11 (decision record 64): a mod's own note on somebody in the signed-in channel, one per mod, marked with who wrote it;
   * null or "" takes theirs away. Never the streamer's note. Answers once it is on disk.
   */
  setModNote(who: RegularWho, mod: { userId: string; login: string; name: string }, note: string | null): Promise<RegularsResult>;
  /** D-09-mods "Delete": one mod's note on somebody, by the streamer. `removed` is the note that went and the channel it was kept for, for its Undo. */
  removeModNote(viewerId: string, byUserId: string): Promise<RegularsResult & { removed?: RemovedModNote }>;
  /** Puts a deleted mod's note back as it was (its Undo), only in its own channel's records, unless that mod has written another since. */
  restoreModNote(who: RegularWho, removed: RemovedModNote): Promise<RegularsResult>;
  /** Giveaway History's winners changed (decision 68): windows are told S-46's "Won a giveaway" count again. */
  winnersChanged(): void;
  /** Starts counting watch time. Returns a function that stops. */
  start(): () => void;
  /** Saves now what chat has changed. */
  flush(): Promise<void>;
  stop(): Promise<void>;
}

interface Book {
  startedAt: number;
  people: Map<string, KeptPerson>;
  /** Deleted and not chatted since (VIEW5-4): their watching isn't counted. In the order deleted. */
  leftOut: Set<string>;
}

/** Not a person: a well-known bot that only sits in viewer lists (VIEW5-5), by login. */
const viewerListBot = (login: string): boolean => KNOWN_VIEWER_LIST_BOTS.has(login.toLowerCase());

const NOT_SAVED = "ShowSteward could not save it on this computer. Try again.";

export function createRegulars(deps: RegularsDeps): Regulars {
  const log = deps.logger.child("regulars");
  const setTimer =
    deps.setTimer ??
    ((fn: () => void, ms: number) => {
      const t = setTimeout(fn, ms);
      t.unref?.();
      return () => clearTimeout(t);
    });
  const now = (): number => deps.clock.now().getTime();
  const listeners = new Set<(state: RegularsState) => void>();
  /** Channel -> its people, least recently used channel first. Read on first use: settings open after the Core is built. */
  let memory: Map<string, Book> | null = null;
  let unwatch: (() => void) | null = null;
  let writing = false;
  let dirty = false;
  let cancelSave: (() => void) | null = null;
  let cancelTell: (() => void) | null = null;
  let version = 0;
  let stopped = false;
  let started = false;
  const steady = steadyNow(deps.clock);
  /** The stream watch time is counted for, and when it was last counted in it (steady ms). */
  let watchStream: number | null = null;
  let lastWatch: number | null = null;
  let counting = false;
  let cancelTick: (() => void) | null = null;
  /** Who chatted since the last count, for when Twitch can't say who is in chat. */
  const chattedSince = new Map<string, { id: string; login: string; displayName: string }>();
  let roleSeq = 0;

  /** Settings open after the Core is built, so what is kept is watched from first use. */
  function watch(): void {
    if (unwatch || stopped) return;
    const off = [
      deps.settings.subscribe(viewerRecordsArea, () => {
        // "Start fresh" or a file that could be read at last replaced the area: read it again.
        if (writing) return;
        memory = null;
        dirty = false;
        cancelSave?.();
        cancelSave = null;
        tellNow();
      }),
      deps.settings.subscribe(regularsArea, () => tellNow()),
      deps.settings.subscribe(ownRolesArea, () => tellNow()),
      deps.rehearsal.subscribe(() => tellNow()),
      // Another account signed in: every window shows that channel's people now, not when somebody chats.
      (() => {
        let told = deps.channel();
        return deps.watchChannel(() => {
          const channel = deps.channel();
          if (channel === told) return;
          told = channel;
          tellNow();
        });
      })(),
    ];
    unwatch = () => off.forEach((f) => f());
  }

  function books(): Map<string, Book> {
    watch();
    if (!memory) {
      memory = new Map(
        deps.settings
          .get(viewerRecordsArea)
          .channels.map((c) => [
            c.channel,
            { startedAt: c.startedAt, people: new Map(c.people.map((p) => [p.id, { ...p }])), leftOut: new Set(c.leftOut ?? []) },
          ]),
      );
      const onceComers = forgetOnceComers();
      if (forgetViewerListBots() || onceComers) changed();
    }
    return memory;
  }

  /** The signed-in channel's; with nobody signed in, the one used last. Null when there is none. */
  function current(): { channel: string; book: Book | null } | null {
    const all = books();
    const signedIn = deps.channel();
    if (signedIn && ID.test(signedIn)) return { channel: signedIn, book: all.get(signedIn) ?? null };
    const last = [...all.keys()].at(-1);
    return last === undefined ? null : { channel: last, book: all.get(last)! };
  }

  /**
   * The channel's book, made if it is new, and now the most recently used. Books past the MAX_CHANNELS used last keep
   * only the people with a note or a role, and one with none goes.
   */
  function bookFor(channel: string): Book {
    const all = books();
    let book = all.get(channel);
    if (book) all.delete(channel);
    else book = { startedAt: now(), people: new Map(), leftOut: new Set() };
    all.set(channel, book);
    for (const older of olderChannels([...all.keys()])) {
      const { people } = all.get(older)!;
      for (const [id, p] of people) if (isBare(p)) people.delete(id);
      if (people.size === 0) all.delete(older);
    }
    return book;
  }

  /** Drops people who only came once, have no note or role and were here over a year ago, or never. True when anybody went. */
  function forgetOnceComers(): boolean {
    const t = now();
    let gone = false;
    for (const book of memory?.values() ?? [])
      for (const [id, p] of book.people)
        if (isBare(p) && p.streams <= 1 && (p.lastHere === null || t - p.lastHere > REGULARS_FORGET_ONCE_MS)) {
          book.people.delete(id);
          gone = true;
        }
    return gone;
  }

  /**
   * Drops records of well-known viewer-list bots (VIEW5-5) made before they were left out: seen every stream, they
   * were never forgotten and topped "Most watch time". One with a note or a role is the streamer's to delete.
   */
  function forgetViewerListBots(): boolean {
    let gone = false;
    for (const book of memory?.values() ?? [])
      for (const [id, p] of book.people)
        if (isBare(p) && viewerListBot(p.login)) {
          book.people.delete(id);
          gone = true;
        }
    return gone;
  }

  function snapshot(): ViewerRecords {
    return {
      channels: [...books()].map(([channel, book]) => ({
        channel,
        startedAt: book.startedAt,
        people: [...book.people.values()].map((p) => ({ ...p })),
        ...(book.leftOut.size > 0 ? { leftOut: [...book.leftOut] } : {}),
      })),
    };
  }

  /** With tens of thousands of people it goes a slice at a time, so nothing else waits for it (PERF-04). */
  async function save(write: "setLarge" | "setAndForget" = "setLarge"): Promise<void> {
    cancelSave?.();
    cancelSave = null;
    if (!memory || !dirty) return;
    dirty = false;
    forgetOnceComers();
    writing = true;
    const saving = deps.settings[write](viewerRecordsArea, snapshot());
    writing = false;
    try {
      await saving;
    } catch (err) {
      log.warn("could not save the regulars; trying again", { error: err instanceof Error ? err.message : String(err) });
      if (!stopped) changed();
      throw err;
    }
  }

  /** Something changed: saved in a while, and windows told in a moment. */
  function changed(): void {
    dirty = true;
    version++;
    cancelSave ??= setTimer(() => void save().catch(() => undefined), REGULARS_SAVE_DELAY_MS);
    cancelTell ??= setTimer(() => {
      cancelTell = null;
      tell();
    }, REGULARS_TELL_EVERY_MS);
  }

  function tell(): void {
    if (listeners.size === 0) return;
    const s = state();
    for (const listener of [...listeners]) {
      try {
        listener(s);
      } catch (err) {
        log.warn("a regulars listener failed", { error: err instanceof Error ? err.message : String(err) });
      }
    }
  }

  function tellNow(): void {
    version++;
    cancelTell?.();
    cancelTell = null;
    tell();
  }

  const settingsNow = (): RegularsSettings => deps.settings.get(regularsArea);
  const rolesNow = (): OwnRole[] => deps.settings.get(ownRolesArea).roles;

  function state(): RegularsState {
    const here = current();
    const settings = settingsNow();
    const roles = rolesNow();
    const counts = new Map(roles.map((r) => [r.id, 0]));
    let all = 0;
    let withNote = 0;
    let regulars = 0;
    let never = 0;
    let fromMods = 0;
    const winners = deps.giveawayWinners?.() ?? null;
    let won = 0;
    for (const p of here?.book?.people.values() ?? []) {
      all++;
      if (winners?.has(p.id)) won++;
      if (p.note !== "") withNote++;
      if ((p.modNotes?.length ?? 0) > 0) fromMods++;
      if (p.chatStreams >= settings.regularAfter) regulars++;
      if (p.firstChat === null) never++;
      for (const r of p.roles) if (counts.has(r)) counts.set(r, counts.get(r)! + 1);
    }
    return {
      settings,
      all,
      withNote,
      regulars,
      never,
      fromMods,
      ...(winners ? { won } : {}),
      roles: roles.map((r) => ({ ...r, people: counts.get(r.id) ?? 0 })),
      channel: here !== null,
      rehearsal: deps.rehearsal.active(),
      version,
    };
  }

  /**
   * Whether this message is part of the visit the person is on now: in the same stream, or within VISIT_GAP_MS of
   * their last message, live or not. One rule, so hello in the offline chat and the stream that starts after it
   * are one visit, as is chat before and after ShowSteward learns again that the stream is live.
   */
  function inVisit(p: KeptPerson, stream: number | null, t: number): boolean {
    if (p.lastHere === null) return false;
    return (stream !== null && p.lastStream === stream) || t - p.lastHere <= VISIT_GAP_MS;
  }

  function view(p: KeptPerson): RegularPerson {
    const t = now();
    const stream = deps.stream();
    const inStream = stream !== null && p.lastStream === stream;
    const order = rolesNow().map((r) => r.id);
    return {
      id: p.id,
      login: p.login,
      name: p.name,
      note: p.note,
      firstSeen: p.firstSeen,
      before: p.before,
      lastHere: p.lastHere,
      lastTime: inVisit(p, deps.stream(), t) ? p.previous : p.lastHere,
      streams: p.streams,
      regular: p.chatStreams >= settingsNow().regularAfter,
      watchMinutes: p.watchMinutes,
      messages: p.messages,
      firstChat: p.firstChat,
      streamMinutes: inStream ? p.streamMinutes : 0,
      streamMessages: inStream ? p.streamMessages : 0,
      // Roles that still exist, in the order they were made.
      roles: order.filter((id) => p.roles.includes(id)),
      // D-09-mods: mods' own notes, oldest first, each with whose it is.
      ...(p.modNotes && p.modNotes.length > 0 ? { modNotes: [...p.modNotes].sort((a, b) => a.at - b.at).map((n) => ({ ...n })) } : {}),
    };
  }

  /**
   * Makes room in a full book. Somebody without a note goes: first those who came in one stream or none, then
   * the fewest streams, so a regular goes only when no one who comes less is left; among those, the one here
   * longest ago. False when everybody has a note.
   */
  const dropTier = (p: KeptPerson): number => Math.max(p.streams, 1);
  const dropLast = (p: KeptPerson): number => p.lastHere ?? -1;

  function makeRoom(book: Book): boolean {
    let drop: KeptPerson | null = null;
    for (const p of book.people.values())
      if (isBare(p) && (!drop || dropTier(p) < dropTier(drop) || (dropTier(p) === dropTier(drop) && dropLast(p) < dropLast(drop)))) drop = p;
    if (!drop) return false;
    book.people.delete(drop.id);
    return true;
  }

  /**
   * makeRoom for a whole watch count (VIEW5-3): the order to drop in is worked out once, on the first need, not by
   * a scan of the whole book for each new lurker (20,000 people times thousands of lurkers stalled the Core). Who
   * goes is as makeRoom chooses; somebody seen in this count (`at`) or given a note or role since is passed over.
   */
  function roomMaker(book: Book, at: number): () => boolean {
    let order: KeptPerson[] | null = null;
    let next = 0;
    return () => {
      order ??= [...book.people.values()].filter(isBare).sort((a, b) => dropTier(a) - dropTier(b) || dropLast(a) - dropLast(b));
      while (next < order.length) {
        const p = order[next++]!;
        if (book.people.get(p.id) !== p || !isBare(p) || p.lastHere === at) continue;
        book.people.delete(p.id);
        return true;
      }
      return false;
    };
  }

  /** Somebody not kept yet, with no dates until they are seen (a note or a role may be given first). */
  function newPerson(book: Book, who: { id: string; login: string; name: string }, room: () => boolean = () => makeRoom(book)): KeptPerson | null {
    if (book.people.size >= REGULARS_LIMITS.people && !room()) return null;
    const person: KeptPerson = {
      id: who.id,
      login: who.login.slice(0, REGULARS_LIMITS.name),
      name: who.name.slice(0, REGULARS_LIMITS.name * 4),
      note: "",
      firstSeen: null,
      before: false,
      lastHere: null,
      previous: null,
      streams: 0,
      chatStreams: 0,
      lastStream: null,
      banned: false,
      watchMinutes: 0,
      messages: 0,
      firstChat: null,
      streamMinutes: 0,
      streamMessages: 0,
      roles: [],
    };
    book.people.set(person.id, person);
    return person;
  }

  /**
   * Somebody is here: they chatted, or Twitch's list of who is in chat has them while live (`how` "watch", worth
   * WATCH_EVERY_MINUTES). One rule for both decides a visit, a stream and a return (lesson 156). False when the
   * book is full of people with notes and roles, so there is no room for them.
   */
  function arrived(
    book: Book,
    who: { id: string; login: string; name: string },
    stream: number | null,
    t: number,
    how: "chat" | "watch",
    room?: () => boolean,
  ): boolean {
    const p = book.people.get(who.id) ?? newPerson(book, who, room);
    if (!p) return false;
    // Kept by id: a new name on Twitch keeps everything else.
    if (who.login) p.login = who.login.slice(0, REGULARS_LIMITS.name);
    if (who.name) p.name = who.name.slice(0, REGULARS_LIMITS.name * 4);
    // The first time they are seen; a note or a role may have been given already.
    if (p.firstSeen === null) {
      p.before = deps.knownBefore(p.id);
      p.firstSeen = p.before ? book.startedAt : t;
    }
    if (!inVisit(p, stream, t)) {
      const settings = settingsNow();
      const away = p.lastHere === null ? null : t - p.lastHere;
      if (away !== null && settings.tellMe && !p.banned && p.chatStreams >= settings.regularAfter && away >= settings.awayWeeks * WEEK_MS)
        deps.activity.noteRegular({ who: { id: p.id, login: p.login, name: p.name }, away: awayWords(away), note: p.note });
      p.previous = p.lastHere;
    }
    if (stream !== null && p.lastStream !== stream) {
      p.streams++;
      p.lastStream = stream;
      p.streamMinutes = 0;
      p.streamMessages = 0;
    }
    p.lastHere = t;
    if (how === "chat") {
      // They are chatting, so they are not banned now.
      p.banned = false;
      p.firstChat ??= t;
      // Messages are counted while live, as watch time is: the count only. A stream's first counts the stream.
      if (stream !== null) {
        if (p.streamMessages === 0) p.chatStreams++;
        p.messages++;
        p.streamMessages++;
      }
    } else {
      p.watchMinutes += WATCH_EVERY_MINUTES;
      p.streamMinutes += WATCH_EVERY_MINUTES;
    }
    return true;
  }

  function chatted(person: EventPerson): void {
    const channel = deps.channel();
    if (!channel || !ID.test(channel) || !ID.test(person.id) || deps.neverCounted(person) || viewerListBot(person.login)) return;
    const stream = streamNow();
    if (stream !== null) chattedSince.set(person.id, { id: person.id, login: person.login, displayName: person.displayName || person.login });
    const book = bookFor(channel);
    // Deleted earlier: chatting starts them again, as the question said (VIEW5-4).
    book.leftOut.delete(person.id);
    if (arrived(book, { id: person.id, login: person.login, name: person.displayName || person.login }, stream, now(), "chat")) changed();
  }

  /** A new stream: watch time is counted from its start. */
  function streamNow(): number | null {
    const stream = deps.stream();
    if (stream !== watchStream) {
      watchStream = stream;
      lastWatch = null;
      chattedSince.clear();
    }
    return stream;
  }

  /** Every WATCH_EVERY_MINUTES of a live stream, everyone on Twitch's list of who is in chat watched it. */
  async function tick(): Promise<void> {
    cancelTick = null;
    try {
      if (stopped || counting || !deps.chatters) return;
      const stream = streamNow();
      const channel = deps.channel();
      if (stream === null || !channel || !ID.test(channel)) return;
      const t = steady();
      if (lastWatch === null) {
        // Minutes before the first look at this stream are not known to be watched (lesson 149).
        lastWatch = t;
        return;
      }
      if (t - lastWatch < WATCH_EVERY_MS) return;
      counting = true;
      const answer = await deps.chatters();
      // Still the same stream on the same channel (lesson 18).
      if (stopped || deps.stream() !== stream || deps.channel() !== channel) return;
      let people: { id: string; login: string; displayName: string }[];
      if (answer.ok) people = answer.chatters;
      else {
        log.info("Twitch couldn't say who is in chat; counting those who chatted", { reason: answer.reason });
        people = [...chattedSince.values()];
      }
      chattedSince.clear();
      lastWatch = steady();
      const book = bookFor(channel);
      const at = now();
      let any = false;
      const room = roomMaker(book, at);
      for (const c of people) {
        if (
          !ID.test(c.id) ||
          book.leftOut.has(c.id) ||
          viewerListBot(c.login) ||
          deps.neverCounted({ id: c.id, login: c.login, displayName: c.displayName, roles: undefined, subTier: undefined, isFollower: undefined })
        )
          continue;
        if (arrived(book, { id: c.id, login: c.login, name: c.displayName || c.login }, stream, at, "watch", room)) any = true;
      }
      if (any) changed();
    } catch (err) {
      log.warn("could not count watch time", { error: err instanceof Error ? err.message : String(err) });
    } finally {
      counting = false;
      if (!stopped && started && cancelTick === null) cancelTick = setTimer(() => void tick(), WATCH_TICK_MS);
    }
  }

  /** A role id nobody has used: "r-" and a count from the clock. */
  function newRoleId(taken: ReadonlySet<string>): string {
    for (;;) {
      const id = `r-${now().toString(36)}-${(roleSeq++).toString(36)}`;
      if (!taken.has(id)) return id;
    }
  }

  function banned(event: StreamEvent): void {
    const payload = event.payload as { permanent?: unknown };
    const person = personOf(event);
    const channel = deps.channel();
    if (payload.permanent !== true || !person || !channel) return;
    const p = books().get(channel)?.people.get(person.id);
    if (!p || p.banned) return;
    p.banned = true;
    changed();
  }

  const refused = (reason: string): RegularsResult => ({ ok: false, state: state(), reason });

  /** Saves the people now, answering with the outcome (lesson 1). */
  async function saveNow(): Promise<RegularsResult> {
    try {
      await save();
    } catch (err) {
      return refused(unsavedWords(err) ?? NOT_SAVED);
    }
    return { ok: true, state: state() };
  }

  return {
    state,

    winnersChanged() {
      tellNow();
    },

    subscribe(listener) {
      watch();
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },

    heard(event, meta) {
      // A test and the pretend audience are seen and heard, and kept by nobody. Real people during a rehearsal are real.
      if (stopped || meta.test || meta.rehearsal === true) return;
      try {
        // A real ban is real during a rehearsal too: it only ever makes things quieter.
        if (event.type === "twitch.ban") banned(event);
        else if (event.type === "chat.message") {
          if ((event.payload as { fromShowSteward?: unknown }).fromShowSteward === true) return;
          const person = personOf(event);
          if (person) chatted(person);
        }
      } catch (err) {
        log.warn("could not note a regular", { error: err instanceof Error ? err.message : String(err) });
      }
    },

    list({ find, show, role, order }) {
      const here = current();
      const won = show === "won" ? (deps.giveawayWinners?.() ?? new Set<string>()) : new Set<string>();
      const regularAfter = settingsNow().regularAfter;
      const needle = find.trim().toLowerCase();
      const shown = (p: KeptPerson): boolean =>
        show === "note"
          ? p.note !== ""
          : show === "regulars"
            ? p.chatStreams >= regularAfter
            : show === "never"
              ? p.firstChat === null
              : show === "mods"
                ? (p.modNotes?.length ?? 0) > 0
                : show === "won"
                  ? won.has(p.id)
                  : true;
      const found = [...(here?.book?.people.values() ?? [])].filter(
        (p) =>
          shown(p) &&
          (role === null || p.roles.includes(role)) &&
          (needle === "" ||
            p.name.toLowerCase().includes(needle) ||
            p.login.toLowerCase().includes(needle) ||
            p.note.toLowerCase().includes(needle) ||
            (p.modNotes?.some((n) => n.text.toLowerCase().includes(needle)) ?? false)),
      );
      const byName = (a: KeptPerson, b: KeptPerson): number => a.name.localeCompare(b.name, undefined, { sensitivity: "base" });
      // Somebody who has not chatted yet comes last for dates.
      const lastHere = (p: KeptPerson): number => p.lastHere ?? -1;
      const firstSeen = (p: KeptPerson): number => p.firstSeen ?? Number.MAX_SAFE_INTEGER;
      found.sort(
        order === "streams"
          ? (a, b) => b.streams - a.streams || lastHere(b) - lastHere(a)
          : order === "watch"
            ? (a, b) => b.watchMinutes - a.watchMinutes || lastHere(b) - lastHere(a)
            : order === "messages"
              ? (a, b) => b.messages - a.messages || lastHere(b) - lastHere(a)
              : order === "first"
                ? (a, b) => firstSeen(a) - firstSeen(b) || byName(a, b)
                : order === "name"
                  ? byName
                  : (a, b) => lastHere(b) - lastHere(a),
      );
      return { people: found.slice(0, REGULARS_LIMITS.shown).map(view), found: found.length };
    },

    person(id) {
      const p = current()?.book?.people.get(id);
      return { person: p ? view(p) : null };
    },

    talkedThisStream(find) {
      const stream = deps.stream();
      const channel = deps.channel();
      // Messages are counted only while live, and never from a rehearsal's pretend audience: then the screens count the
      // chat panel's lines instead. Only the signed-in channel's stream, never the book used last.
      if (stream === null || !channel || !ID.test(channel) || deps.rehearsal.active()) return { live: false, total: 0, found: 0, people: [] };
      // In the stream live now: the same rule as the card's "this stream" (view), so the two always agree (lesson 156).
      const talked = [...(books().get(channel)?.people.values() ?? [])].filter((p) => p.lastStream === stream && p.streamMessages > 0);
      const needle = find.trim().toLowerCase().replace(/^@/, "");
      const found = needle === "" ? talked : talked.filter((p) => p.name.toLowerCase().includes(needle) || p.login.toLowerCase().includes(needle));
      found.sort(
        (a, b) =>
          b.streamMessages - a.streamMessages || (b.lastHere ?? 0) - (a.lastHere ?? 0) || a.name.localeCompare(b.name, undefined, { sensitivity: "base" }),
      );
      return {
        live: true,
        total: talked.length,
        found: found.length,
        people: found.slice(0, REGULARS_LIMITS.shown).map((p) => ({ id: p.id, login: p.login, name: p.name, messages: p.streamMessages })),
      };
    },

    async setNote(who, note) {
      if (deps.rehearsal.active()) return refused("Nothing is kept during a rehearsal, notes included. Your note can be written when it ends.");
      const here = current();
      if (!here) return refused("Sign in to Twitch first: your notes go with your channel.");
      const text = note.trim() === "" ? "" : note.slice(0, REGULARS_LIMITS.note);
      let p = here.book?.people.get(who.id) ?? null;
      if (!p) {
        if (text === "") return { ok: true, state: state() };
        p = newPerson(here.book ?? bookFor(here.channel), who);
        if (!p)
          return refused(`You have notes or roles on ${REGULARS_LIMITS.people.toLocaleString("en-GB")} people already. Delete some on the Viewers page first.`);
      }
      if (who.login) p.login = who.login.slice(0, REGULARS_LIMITS.name);
      if (who.name) p.name = who.name.slice(0, REGULARS_LIMITS.name * 4);
      p.note = text;
      // Activity's lines show the note as it is now, not as it was (REG4-7).
      deps.activity.renotePerson(p.id, text);
      // A note was all there was on somebody never seen: nothing is left to keep.
      if (isBare(p) && p.lastHere === null) here.book?.people.delete(p.id);
      changed();
      tellNow();
      return saveNow();
    },

    async setModNote(who, mod, note) {
      if (deps.rehearsal.active()) return refused("Nothing is kept during a rehearsal, notes included.");
      const here = current();
      if (!here) return refused("The streamer isn't signed in to Twitch, so notes can't be kept just now.");
      const text = note === null || note.trim() === "" ? "" : note.trim().slice(0, MOD_NOTE_MAX);
      let p = here.book?.people.get(who.id) ?? null;
      if (!p) {
        if (text === "") return { ok: true, state: state() };
        p = newPerson(here.book ?? bookFor(here.channel), who);
        if (!p) return refused("The streamer's viewer list is full, so the note can't be kept.");
      }
      const others = (p.modNotes ?? []).filter((n) => n.byUserId !== mod.userId);
      const mine: KeptModNote[] =
        text === "" ? [] : [{ byUserId: mod.userId, byLogin: mod.login.slice(0, 25), byName: mod.name.slice(0, 64), text, at: now() }];
      const next = [...others, ...mine];
      if (next.length > 0) p.modNotes = next;
      else delete p.modNotes;
      // A note was all there was on somebody never seen: nothing is left to keep.
      if (isBare(p) && p.lastHere === null) here.book?.people.delete(p.id);
      changed();
      tellNow();
      return saveNow();
    },

    async removeModNote(viewerId, byUserId) {
      let removed: RemovedModNote | undefined;
      const here = current()?.channel;
      // In every channel's book: the streamer deletes it wherever it is. The one on screen, this channel's, is the one Undo puts back.
      for (const [channel, book] of books()) {
        const p = book.people.get(viewerId);
        const gone = p?.modNotes?.find((n) => n.byUserId === byUserId);
        if (!p || !gone) continue;
        if (!removed || channel === here) removed = { note: gone, channel };
        const left = p.modNotes!.filter((n) => n !== gone);
        if (left.length > 0) p.modNotes = left;
        else delete p.modNotes;
        if (isBare(p) && p.lastHere === null) book.people.delete(p.id);
      }
      if (!removed) return { ...refused("That note has already been deleted.") };
      changed();
      tellNow();
      const saved = await saveNow();
      return saved.ok ? { ...saved, removed } : saved;
    },

    async restoreModNote(who, { note, channel }) {
      const here = current();
      if (!here) return refused("Sign in to Twitch first: notes go with your channel.");
      // Each channel has its own records: a note never moves from one to another.
      if (here.channel !== channel) return refused("That note is from another channel's records. Sign in to that channel on Twitch to put it back.");
      const p = here.book?.people.get(who.id) ?? newPerson(here.book ?? bookFor(here.channel), who);
      if (!p)
        return refused(`You have notes or roles on ${REGULARS_LIMITS.people.toLocaleString("en-GB")} people already. Delete some on the Viewers page first.`);
      if (p.modNotes?.some((n) => n.byUserId === note.byUserId))
        return refused(`${note.byName} has written another note on them since, so this one can't be put back.`);
      p.modNotes = [...(p.modNotes ?? []), { ...note }];
      changed();
      tellNow();
      return saveNow();
    },

    async forget(id) {
      // From every channel's book, as the list of who has chatted does: "everything" is about the person.
      let gone = false;
      for (const book of books().values()) if (book.people.delete(id)) gone = true;
      // Still on Twitch's list of who is in chat, a lurker would be back at the next count; the question says they
      // start again if they chat again, so their watching isn't counted until they do (VIEW5-4). In every channel's
      // book, as the deleting is.
      for (const book of books().values()) {
        if (!gone) break;
        book.leftOut.delete(id);
        book.leftOut.add(id);
        // Past the limit the earliest deleted go first.
        for (const old of book.leftOut) {
          if (book.leftOut.size <= MAX_LEFT_OUT) break;
          book.leftOut.delete(old);
        }
      }
      if (gone) {
        changed();
        tellNow();
      }
      // Whatever ShowSteward has on them, wherever it is.
      deps.forgetChatter(id);
      deps.activity.forgetPerson(id);
      try {
        // The backup goes too.
        dirty = true;
        await save("setAndForget");
      } catch {
        return refused(NOT_SAVED);
      }
      log.info("deleted a regular's record");
      return { ok: true, state: state() };
    },

    async saveSettings(settings) {
      try {
        await deps.settings.set(regularsArea, settings);
      } catch (err) {
        return refused(unsavedWords(err) ?? NOT_SAVED);
      }
      tellNow();
      return { ok: true, state: state() };
    },

    async saveRole({ id, name, colour }) {
      const named = name.trim().replace(/\s+/g, " ");
      if (named === "") return refused("Give the role a name.");
      if (named.length > REGULARS_LIMITS.roleName) return refused(`A role's name can be ${REGULARS_LIMITS.roleName} letters at most.`);
      if (!(ROLE_COLOURS as readonly string[]).includes(colour)) return refused("Choose one of the colours.");
      const roles = rolesNow();
      const was = id === undefined ? undefined : roles.find((r) => r.id === id);
      if (id !== undefined && !was) return refused("That role has gone. It may have been deleted in another window.");
      const clash = roles.find((r) => r.id !== id && sameRoleName(r.name, named));
      if (clash) return refused(`You already have a role called ${clash.name}. Two roles can't share a name.`);
      if (!was && roles.length >= REGULARS_LIMITS.roles) return refused(`You can have up to ${REGULARS_LIMITS.roles} roles.`);
      const role: OwnRole = { id: was?.id ?? newRoleId(new Set(roles.map((r) => r.id))), name: named, colour };
      try {
        await deps.settings.update(ownRolesArea, (kept) => ({
          roles: was ? kept.roles.map((r) => (r.id === role.id ? role : r)) : [...kept.roles, role],
        }));
      } catch (err) {
        return refused(unsavedWords(err) ?? NOT_SAVED);
      }
      log.info(was ? "a role was changed" : "a role was made");
      tellNow();
      return { ok: true, state: state(), role };
    },

    async deleteRole(id) {
      if (!rolesNow().some((r) => r.id === id)) return { ok: true, state: state() };
      // Out of the commands and checks first: a role that is still listed can be deleted again if this fails.
      try {
        await deps.dropRole?.(id);
      } catch (err) {
        log.warn("could not take a role out of the commands and rules", { error: err instanceof Error ? err.message : String(err) });
        return refused("ShowSteward could not take the role out of your commands. Try again.");
      }
      let gone = false;
      for (const book of books().values())
        for (const [pid, p] of book.people) {
          if (!p.roles.includes(id)) continue;
          p.roles = p.roles.filter((r) => r !== id);
          gone = true;
          // A role was all there was on somebody never seen.
          if (isBare(p) && p.lastHere === null) book.people.delete(pid);
        }
      if (gone) changed();
      try {
        await deps.settings.update(ownRolesArea, (kept) => ({ roles: kept.roles.filter((r) => r.id !== id) }));
        if (gone) await save();
      } catch (err) {
        return refused(unsavedWords(err) ?? NOT_SAVED);
      }
      log.info("a role was deleted");
      tellNow();
      return { ok: true, state: state() };
    },

    roleUse(id) {
      let people = 0;
      for (const book of books().values()) for (const p of book.people.values()) if (p.roles.includes(id)) people++;
      const used = deps.roleUsedBy?.(id) ?? { commands: [], rules: [] };
      return { people, commands: used.commands.slice(0, 500), rules: used.rules.slice(0, 500) };
    },

    async giveRole(who, role, has) {
      if (deps.rehearsal.active()) return refused("Nothing is kept during a rehearsal, roles included. You can give roles when it ends.");
      const here = current();
      if (!here) return refused("Sign in to Twitch first: roles go with your channel's people.");
      if (!rolesNow().some((r) => r.id === role)) return refused("That role has gone. It may have been deleted in another window.");
      let p = here.book?.people.get(who.id) ?? null;
      if (!p) {
        if (!has) return { ok: true, state: state() };
        p = newPerson(here.book ?? bookFor(here.channel), who);
        if (!p)
          return refused(`You have notes or roles on ${REGULARS_LIMITS.people.toLocaleString("en-GB")} people already. Delete some on the Viewers page first.`);
      }
      if (who.login) p.login = who.login.slice(0, REGULARS_LIMITS.name);
      if (who.name) p.name = who.name.slice(0, REGULARS_LIMITS.name * 4);
      if (p.roles.includes(role) === has) return { ok: true, state: state() };
      p.roles = has ? [...p.roles, role] : p.roles.filter((r) => r !== role);
      // A role was all there was on somebody never seen: nothing is left to keep.
      if (isBare(p) && p.lastHere === null) here.book?.people.delete(p.id);
      changed();
      tellNow();
      return saveNow();
    },

    rolesOf(userId) {
      return current()?.book?.people.get(userId)?.roles ?? [];
    },

    roleName(id) {
      return rolesNow().find((r) => r.id === id)?.name ?? null;
    },

    facts(userId) {
      const p = current()?.book?.people.get(userId);
      if (!p) return null;
      return { firstSeen: p.firstSeen, before: p.before, streams: p.streams, watchMinutes: p.watchMinutes, messages: p.messages };
    },

    start() {
      watch();
      started = true;
      cancelTick?.();
      cancelTick = setTimer(() => void tick(), WATCH_TICK_MS);
      return () => {
        started = false;
        cancelTick?.();
        cancelTick = null;
      };
    },

    flush: () => save().catch(() => undefined),

    async stop() {
      stopped = true;
      started = false;
      cancelTick?.();
      cancelTick = null;
      cancelTell?.();
      cancelTell = null;
      await save().catch(() => undefined);
      unwatch?.();
      unwatch = null;
    },
  };
}
