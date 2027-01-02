/**
 * The dashboard's Activity list (D-19; decision record 9 "event history", feature inventory "kept on
 * disk"). One list, newest first, of what happened: events from the bus, rule runs from the engine
 * (commands, timers, presses by hand, steps that could not run), readings Read aloud skipped
 * (X-18), recording lines (D-31), changes made with the built-in chat commands (S-12, S-29) and test
 * chat replies (S-12 "Reply shown in Activity"). describe.ts words each one.
 *
 * - Bounded: the newest ACTIVITY_LIMITS.maxEntries are kept, and of what a flood of spam brings no
 *   more than a share of them.
 * - Kept between runs in `<dataRoot>/activity.json`, written a moment after a change (atomic
 *   write) and at stop. Tests are shown but never written: after a restart only real activity is
 *   there. A damaged file is moved aside and the list starts empty; one that could not be read is
 *   tried again and never written over (settings/kept-file.ts); an entry that no longer fits the
 *   schema is dropped on its own.
 * - Each added entry goes to the subscribers (the `activity.log` topic).
 */
import { randomUUID } from "node:crypto";
import path from "node:path";
import {
  ACTIVITY_CAUGHT,
  ACTIVITY_LIMITS,
  activityEntrySchema,
  keepActivity,
  WHEEL_LANDED_EVENT,
  type ActivityEntry,
  type ActivityIcon,
  type ActivityMod,
  type ActivityModOpen,
  type ActivityTone,
  type ChatCaught,
  type ObsRecordingActivity,
  type ReadAloudActivity,
  type StreamEvent,
} from "@showsteward/protocol";
import type { DeliveryMeta, EngineActivity } from "../engine/index.js";
import type { Clock, Logger } from "../ports/index.js";
import { createKeptFile } from "../settings/index.js";
import {
  describeCaught,
  describeFlood,
  describeEvent,
  describeMusicSource,
  describeReading,
  describeRecording,
  describeRun,
  entryOf,
  listedOnly,
  words,
} from "./describe.js";

/** A wheel landing's `mod` (a spin from the mod view), read with care: it came through the bus. */
function modOf(raw: unknown): { login: string; name: string } | null {
  if (typeof raw !== "object" || raw === null) return null;
  const { login, name } = raw as { login?: unknown; name?: unknown };
  return typeof login === "string" && typeof name === "string" && login && name ? { login: login.slice(0, 25), name: name.slice(0, 64) } : null;
}

/**
 * Undo is kept in memory (decision record 64): after a restart a mod's line can no longer offer it, so it is read back
 * without one, and the window shows no button that would only answer that it can't.
 */
function withoutUndo(entry: ActivityEntry): ActivityEntry {
  if (!entry.mod) return entry;
  const { items, ...mod } = entry.mod;
  return { ...entry, mod: { ...mod, undoId: null, ...(items ? { items: items.map((item) => ({ ...item, undoId: null })) } : {}) } };
}

export const ACTIVITY_FILE = "activity.json";
/** How long after a change the list is written. */
export const ACTIVITY_SAVE_MS = 2_000;
/** A title or category change from a chat command, and Twitch's own word of it, are one change within this time. */
const SAME_CHANGE_MS = 60_000;
/** Twitch's own word of what a mod did from the mod view (a ban, a deleted message) comes within this time of it (lesson 85). */
export const MOD_ECHO_MS = 60_000;
/** A mod's line with a `merge` key replaces their newest line with the same key while it is younger than this (a slider). */
export const MOD_MERGE_MS = 60_000;

/** The file operations it needs: the settings file system fits. */
export interface ActivityFiles {
  readText(file: string): Promise<string | null>;
  writeAtomic(file: string, text: string): Promise<void>;
  rename(from: string, to: string): Promise<void>;
}

/** A change made with a built-in chat command (S-12, S-29), and who made it. */
export interface BuiltinNote {
  command: "title" | "game" | "clip" | "marker" | "permit";
  /** Who typed it, as shown. */
  by: string;
  /** The new title, the new category's name, or the marker's note; "" for a clip. */
  value: string;
}

/** An action from a deck, a hotkey or a plugin that finished after its press was answered (remote-actions LateOutcome). */
export interface RemoteNote {
  ok: boolean;
  /** The action's words: "Make a clip". */
  label: string;
  /** What was done, or why it didn't work. */
  text: string;
  /** "from the Loupedeck", "by a hotkey". */
  how: string;
}

/**
 * D-01: a music source went away, came back, or stopped being used. Written by music-sources.ts, once per
 * change: a second "away" while the newest line about it already says so is not written again, so retries
 * and restarts add nothing.
 */
export interface MusicSourceNote {
  /** "plex/<server>" for the Plex server; a folder's source id ("local/…"). */
  key: string;
  kind: "plex" | "folder";
  /** The server's name, or the folder's path. */
  name: string;
  /** "gone": signed out, another server, or the folder removed. Its line's Fix goes, and nothing is written. */
  change: "away" | "back" | "gone";
  /** Why a folder can't be reached, in plain words: "The drive isn't plugged in." */
  why?: string;
}

/** D-48: a regular who is back. */
export interface RegularNote {
  who: { id: string; login: string; name: string };
  /** How long they were away, in words: "5 weeks". */
  away: string;
  /** The streamer's note on them; "" for none. */
  note: string;
}

/**
 * Twitch's own word of something a mod did from the mod view, which must not make a second line (lesson 85): EventSub's
 * ban or time-out (and the "messages removed" that comes with it) for that viewer, a deleted message by its id, or a
 * title or category change.
 */
export type ModEcho = { kind: "ban"; userId: string; login: string } | { kind: "delete"; messageId: string } | { kind: "title" } | { kind: "category" };

/** One change in D-51's gathered line: the changes a mod prepared while ShowSteward was closed, made at the start. */
export interface ModLineItem {
  words: (string | [string])[];
  heldAt: number;
  undoId: string | null;
}

/**
 * D-49 to D-52 (decision record 64): a line for something a mod did from the mod view. The words are the whole sentence,
 * the mod's name first and in bold ([PixelWarden], " banned ", [buy_f0llowers]), so every reader of Activity can show it
 * as it is; `mod.by` and `mod.how` let the dashboard draw the name in the mod colour and add " · mod view".
 */
export interface ModLine {
  by: { login: string; name: string };
  /** "mod view", or "mod view, on Twitch as PixelWarden"; "" for D-49's quiet presence lines. */
  how: string;
  words: (string | [string])[];
  icon: ActivityIcon;
  tone?: ActivityTone | null;
  /** Undo's id (modView.undo); null when the change can't be put back. */
  undoId?: string | null;
  open?: ActivityModOpen | null;
  target?: string | null;
  /** Who the line is about, so "Delete everything about them" (S-46) takes it too. */
  person?: { id: string; login: string; name: string };
  echo?: ModEcho;
  /** Replaces the newest line with the same key while it is younger than MOD_MERGE_MS (music volume, a counter). */
  merge?: string;
  items?: ModLineItem[];
  /** Its own id, so a later line can settle it (a clash left for later). Default: a new one. */
  id?: string;
}

export interface ActivityDeps {
  dataRoot: string;
  fs: ActivityFiles;
  clock: Clock;
  logger: Logger;
  /** A rule's name by id (a title changed by a rule). */
  ruleName?: (id: string) => string | null;
  /** "!hype" for a command rule; null for others. */
  commandName?: (ruleId: string) => string | null;
  /** An action's label ("Send a chat message"), for a step that could not run. */
  actionLabel?: (name: string) => string | null;
  newId?: () => string;
  /** Default: setTimeout, unref'd. */
  setTimer?: (fn: () => void, ms: number) => () => void;
  /**
   * Rehearsal (D-47): what it makes is shown as a test, and not kept after a restart. An event, and a rule
   * run, go by their own mark (`rehearsal`), so a real one during a rehearsal is kept; any other line by
   * whether this is true as it is noted.
   */
  rehearsing?: () => boolean;
}

export interface Activity {
  /** Every entry kept, newest first. */
  list(): ActivityEntry[];
  /**
   * Called with the entries added, newest first. `replace` is true when the kept list could only be
   * read late: the entries are then the whole list. Returns an unsubscribe function.
   */
  subscribe(listener: (added: ActivityEntry[], replace: boolean) => void): () => void;
  /** An event from the bus (subscribe the bus to it). */
  noteEvent(event: StreamEvent, meta?: DeliveryMeta): void;
  /** A rule run from the engine (subscribe the engine to it). */
  noteRun(activity: EngineActivity): void;
  /** Read aloud's skipped readings (its whole list; the ones not seen yet are added). */
  noteReadings(lines: readonly ReadAloudActivity[]): void;
  /** The recording module's lines (its whole list; the ones not seen yet are added). */
  noteRecording(lines: readonly ObsRecordingActivity[]): void;
  /** A change made with a built-in chat command. */
  noteBuiltin(note: BuiltinNote): void;
  /** How a deck's, a hotkey's or a plugin's slow action went. */
  noteRemote(note: RemoteNote): void;
  /** The panic button: pressed, with how its steps went, and undone. */
  notePanic(note: { text: string; ok: boolean }): void;
  /** The running order: a show started, moved on or ended. */
  noteShow(text: string): void;
  /** D-48: a regular is back after `away` ("5 weeks"), with the streamer's note ("" for none). */
  noteRegular(line: RegularNote): void;
  /** D-01: a Plex server or a music folder went away or came back. Real even during a rehearsal. */
  noteMusicSource(note: MusicSourceNote): void;
  /** S-46 "Delete everything about them": their lines go too. */
  forgetPerson(id: string): void;
  /** D-48: the streamer changed or emptied their note on somebody; that person's lines show it as it is now. */
  renotePerson(id: string, note: string): void;
  /** The mixer (decision 81): switched on or off, and stopped, with a button that opens it. */
  noteMixer(line: { text: string; stopped: boolean }): void;
  /** Decision 111: a payment that was given back, in the words of its service's recent events, which start with `who`. Real even during a rehearsal. */
  noteRefund(line: { id: string; at: number; who: string; text: string }): void;
  /** A post to Discord that didn't go (S-47). */
  noteDiscord(text: string): void;
  /** An AI assistant suggested something that waits for the streamer (S-O37). Never what it wrote. */
  noteAssistant(text: string): void;
  /** Decision 67: a scheduled backup saved, not made or removed, and a restore. Never a password or what a backup holds. */
  noteBackup(line: { text: string; tone: "warn" | "err" | null }): void;
  /** Raid welcome (D-46): what went wrong after the panel had gone, such as chat modes that couldn't be put back. */
  noteRaid(note: { text: string; ok: boolean }): void;
  /** Wheels (S-44): a viewer's redemption that didn't spin the wheel, why, and whether the points went back. `who` is shown in bold. */
  noteWheel(note: { who: string; text: string; ok: boolean; test: boolean; person?: { id: string; login: string; name: string } }): void;
  /**
   * Viewer points (S-50, D-09; decision record 60): a balance changed by hand, by the streamer or a mod, with who
   * did it ("You gave mossy_owl 500 Coins") and what they have now.
   */
  notePoints(note: { words: (string | [string])[]; detail: string; person: { id: string; login: string; name: string } }): void;
  /** S-52 (decision record 63): a quote added, in chat or on the page, or deleted, with who did it. `person`: who added it in chat. */
  noteQuote(note: { words: (string | [string])[]; person?: { id: string; login: string; name: string } }): void;
  /**
   * Sounds (D-54, decision record 66): a sound played, in All and Alerts with Replay (`eventId`, its play in the
   * queue), held sounds dropped by "Catch up in one", #sounds answered, and the commands moved to Sounds (System).
   */
  noteSound(note: {
    words: (string | [string])[];
    eventId?: string | null;
    group?: "alerts" | "system";
    test?: boolean;
    warn?: boolean;
    person?: { id: string; login: string; name: string };
  }): void;
  /**
   * Giveaways and the Coins raffle (decision 68): run, close, draw (how many in it and who won), accept, draw again,
   * cancel (what was given back), a raffle's result, each with who did it. A mod's goes in the Mod tab with their name.
   * `person`: who it is about, so "Delete everything about them" (S-46) takes it too.
   */
  noteGiveaway(note: {
    words: (string | [string])[];
    mod?: { login: string; name: string; how: string };
    test: boolean;
    warn?: boolean;
    person?: { id: string; login: string; name: string };
  }): void;
  /** A message a chat filter deleted, or that Twitch would not delete (D-40). Never what it said. */
  noteCaught(caught: ChatCaught): void;
  /**
   * D-49 to D-52 (decision record 64): a line for something a mod did from the mod view, in the Mod tab. Twitch's own word
   * of the same change (`echo`) makes no second line, whichever comes first (lesson 85). Returns the line's id.
   */
  noteMod(line: ModLine): string;
  /** D-50: the change with this Undo was put back ("· undone"), or can no longer be: its Undo goes. */
  settleModUndo(undoId: string, undone: boolean): void;
  /** D-51: a line's button is no longer wanted (a clash answered): its Open or Choose goes. */
  settleModOpen(id: string): void;
  /**
   * D-50: the streamer's own change about a mod's (Undo pressed, a mod's note deleted): in the Mod tab, as the streamer's,
   * so it is not drawn as a mod's.
   */
  noteModByYou(line: { words: (string | [string])[]; icon: ActivityIcon; person?: { id: string; login: string; name: string } }): void;
  /** More messages were caught at once than can be deleted one by one. */
  noteFlood(): void;
  /** A test run's chat line, shown here and in the chat log only. */
  noteTestReply(text: string): void;
  /** Reads the kept list. Call once, before the first note. */
  load(): Promise<void>;
  /** Writes now what is waiting to be written. */
  flush(): Promise<void>;
  /** Writes what is waiting and stops the timer. */
  stop(): Promise<void>;
  /** What Diagnostics says while the kept list can't be read or saved. */
  problems(): string[];
}

export function createActivity(deps: ActivityDeps): Activity {
  const log = deps.logger.child("activity");
  const file = path.join(deps.dataRoot, ACTIVITY_FILE);
  const newId = deps.newId ?? randomUUID;
  const now = (): number => deps.clock.now().getTime();

  /** Newest first. */
  let entries: ActivityEntry[] = [];
  const ids = new Set<string>();
  const listeners = new Set<(added: ActivityEntry[], replace: boolean) => void>();
  const kept = createKeptFile({
    file,
    fs: deps.fs,
    logger: log,
    what: "the Activity list",
    saveAfterMs: ACTIVITY_SAVE_MS,
    read: readBack,
    text: () => `${JSON.stringify({ version: 1, entries: entries.filter((e) => !e.test) })}\n`,
    ...(deps.setTimer ? { setTimer: deps.setTimer } : {}),
  });
  /** The last title and category changes made from chat, so Twitch's own word of them is not listed twice. */
  const fromChat: { title: number | null; game: number | null } = { title: null, game: null };
  /** What mods did from the mod view that Twitch will tell again, until MOD_ECHO_MS after (lesson 85). */
  let echoes: { echo: ModEcho; at: number }[] = [];
  /** Lines from Twitch's events that a mod's line may yet stand for, when Twitch's word came first. */
  let heardLately: { entryId: string; echo: ModEcho; moderator: string | null; at: number }[] = [];

  function tell(added: ActivityEntry[], replace: boolean): void {
    for (const listener of [...listeners]) {
      try {
        listener(added, replace);
      } catch (err) {
        log.warn("an Activity listener failed", { error: err instanceof Error ? err.message : String(err) });
      }
    }
  }

  function setEntries(next: ActivityEntry[]): void {
    entries = next;
    ids.clear();
    for (const entry of entries) ids.add(entry.id);
  }

  /** `marked`: whether it is a rehearsal's was settled by its own mark, so the switch is not asked. */
  function add(given: ActivityEntry, marked = false): void {
    if (ids.has(given.id)) return;
    const entry = !marked && !given.test && deps.rehearsing?.() === true ? { ...given, test: true } : given;
    // Newest first; an entry from the past (a reading noted late) goes in its place.
    const at = entries.findIndex((e) => e.at <= entry.at);
    const list = keepActivity(at === -1 ? [...entries, entry] : [...entries.slice(0, at), entry, ...entries.slice(at)]);
    // Older than everything in a full list: it would be the one dropped, again each time it is noted.
    if (!list.includes(entry)) return;
    setEntries(list);
    if (!entry.test) kept.changed();
    tell([entry], false);
  }

  /** Takes in the kept list. Throws when the file is damaged. */
  function readBack(text: string, late: boolean): void {
    const list = (JSON.parse(text) as { entries?: unknown } | null)?.entries;
    if (!Array.isArray(list)) throw new Error("no list of entries in it");
    const back: ActivityEntry[] = [];
    for (const item of list.slice(0, ACTIVITY_LIMITS.maxEntries)) {
      const parsed = activityEntrySchema.safeParse(item);
      if (parsed.success && !parsed.data.test && !ids.has(parsed.data.id)) {
        ids.add(parsed.data.id);
        back.push(withoutUndo(parsed.data));
      }
    }
    // Anything noted before loading stays on top.
    setEntries(keepActivity([...entries, ...back].sort((a, b) => b.at - a.at)));
    if (back.length < list.length) log.info("Activity entries that could not be read were left out", { left: list.length - back.length });
    if (late) tell(entries.slice(), true);
  }

  /** The mod-view change this event is Twitch's word of: a ban, a time-out or its "messages removed", a deleted message. */
  function echoOf(event: StreamEvent): { echo: ModEcho; moderator: string | null } | null {
    const p = (event.payload ?? {}) as { user?: { id?: unknown; login?: unknown }; moderator?: { login?: unknown } | null; messageId?: unknown };
    const moderator = typeof p.moderator?.login === "string" ? p.moderator.login.toLowerCase() : null;
    if ((event.type === "twitch.ban" || event.type === "chat.user.cleared") && typeof p.user?.id === "string")
      return { echo: { kind: "ban", userId: p.user.id, login: typeof p.user.login === "string" ? p.user.login.toLowerCase() : "" }, moderator };
    if (event.type === "chat.message.deleted" && typeof p.messageId === "string") return { echo: { kind: "delete", messageId: p.messageId }, moderator };
    return null;
  }

  const sameEcho = (a: ModEcho, b: ModEcho): boolean =>
    a.kind === "ban"
      ? b.kind === "ban" && (a.userId === b.userId || (a.login !== "" && a.login === b.login))
      : a.kind === "delete"
        ? b.kind === "delete" && a.messageId === b.messageId
        : a.kind === b.kind;

  /** Whether a mod's line already says what this event says. */
  function isModEcho(event: StreamEvent): boolean {
    const heard = echoOf(event);
    if (!heard) return false;
    const t = now();
    echoes = echoes.filter((e) => t - e.at <= MOD_ECHO_MS);
    return echoes.some((e) => sameEcho(e.echo, heard.echo));
  }

  /** Changes the first line `change` answers for, and tells the windows. */
  function changeLine(change: (entry: ActivityEntry) => ActivityEntry | null): void {
    for (let i = 0; i < entries.length; i++) {
      const changed = change(entries[i]!);
      if (!changed) continue;
      entries[i] = changed;
      if (!changed.test) kept.changed();
      tell([changed], false);
      return;
    }
  }

  function noteEvent(event: StreamEvent, meta?: DeliveryMeta): void {
    const test = meta?.test === true || meta?.rehearsal === true;
    // What a mod did from the mod view is listed with their name already (lesson 85).
    if (!test && isModEcho(event)) return;
    if (event.type === "twitch.channel.updated") {
      // Changed from chat a moment ago: that line, with who did it, is already here.
      const p = event.payload as { titleChanged?: unknown; categoryChanged?: unknown };
      const recent = (at: number | null): boolean => at !== null && event.timestamp - at <= SAME_CHANGE_MS && event.timestamp >= at - 5_000;
      const title = p.titleChanged === true && !recent(fromChat.title);
      const game = p.categoryChanged === true && !recent(fromChat.game);
      if (!title && !game) return;
      const look = describeEvent({ ...event, payload: { ...(event.payload as object), titleChanged: title, categoryChanged: game } }, deps);
      if (look) add(entryOf(event.id, event.timestamp, test, event.id, look), true);
      return;
    }
    const look = describeEvent(event, deps);
    if (!look) return;
    const entry = entryOf(event.id, event.timestamp, test, event.id, meta?.quiet && meta.quiet !== "later" ? listedOnly(look) : look);
    // A wheel a mod spun from the mod view (D-50 "Rookwood spun Punishments"): their line, which can't be undone.
    const spunBy = event.type === WHEEL_LANDED_EVENT ? modOf((event.payload as { mod?: unknown } | null)?.mod) : null;
    add(spunBy ? { ...entry, group: "mod", mod: { by: spunBy, how: "mod view", undoId: null, undone: false, open: null, target: null } } : entry, true);
    const heard = test ? null : echoOf(event);
    if (heard) {
      const t = now();
      heardLately = [...heardLately.filter((h) => t - h.at <= MOD_ECHO_MS), { entryId: entry.id, ...heard, at: t }].slice(-200);
    }
  }

  return {
    list: () => entries.slice(),

    subscribe(listener) {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },

    noteEvent,

    noteRun(activity) {
      // A replay (D-19) shows again what is listed already, so only a step of it that failed is news.
      if (activity.replay && activity.type === "fired") return;
      // A test (D-21 "Send a test", Studio's Test) runs a sample event that never reaches the bus: list the event, marked Test.
      if (activity.type === "fired" && activity.test && !ids.has(activity.event.id)) noteEvent(activity.event, { test: true });
      const look = describeRun(activity, deps);
      if (!look) return;
      const runId = "runId" in activity ? activity.runId : newId();
      const at = activity.type === "finished" ? activity.report.endedAt : activity.at;
      const test = (activity.test && !activity.replay) || activity.rehearsal === true;
      // Its id says which the streamer, a deck or an assistant set off, as those are never for mods (modview/desk-activity.ts).
      const how = activity.type === "fired" && activity.eventType === "manual.fired" ? "hand" : activity.type;
      add(entryOf(`run:${how}:${runId}`, at, test, activity.type === "fired" ? activity.eventId : null, look), true);
    },

    noteReadings(lines) {
      for (const line of [...lines].reverse()) add(entryOf(`ra:${line.id}`, line.at, false, null, describeReading(line)));
    },

    noteRecording(lines) {
      for (const line of [...lines].reverse()) add(entryOf(`rec:${line.id}`, line.at, false, null, describeRecording(line)));
    },

    noteBuiltin(note) {
      const at = now();
      const by = ` · by ${note.by} in chat`;
      const look =
        note.command === "title"
          ? { group: "system" as const, icon: "edit" as const, tone: null, words: words("Title changed to ", [note.value], by) }
          : note.command === "game"
            ? { group: "system" as const, icon: "edit" as const, tone: null, words: words("Category changed to ", [note.value], by) }
            : note.command === "clip"
              ? { group: "other" as const, icon: "video" as const, tone: null, words: words("Clip made", ` · asked for by ${note.by} in chat`) }
              : note.command === "permit"
                ? { group: "mod" as const, icon: "shield" as const, tone: null, words: words([note.value], " may post a link", by) }
                : {
                    group: "other" as const,
                    icon: "flag" as const,
                    tone: null,
                    words: words("Stream marker added", note.value ? ` · "${note.value}"` : "", by),
                  };
      if (note.command === "title") fromChat.title = at;
      if (note.command === "game") fromChat.game = at;
      add(entryOf(`chat:${newId()}`, at, false, null, look));
    },

    noteRemote(note) {
      const look = note.ok
        ? { group: "other" as const, icon: "play" as const, tone: null, words: words(note.text.replace(/\.$/, ""), ` · ${note.how}`) }
        : { group: "system" as const, icon: "alert" as const, tone: "err" as const, words: words([note.label], ` didn't work: ${note.text}`) };
      add(entryOf(`remote:${newId()}`, now(), false, null, look));
    },

    notePanic(note) {
      add(entryOf(`panic:${newId()}`, now(), false, null, { group: "other", icon: "siren", tone: note.ok ? null : "err", words: words(note.text) }));
    },

    noteRegular({ who, away, note }) {
      add({
        ...entryOf(`regular:${who.id}:${now()}`, now(), false, null, {
          group: "other",
          icon: "user",
          tone: null,
          words: words([who.name || who.login], ` is back after ${away}`),
          offer: "open-card",
        }),
        ...(note ? { detail: `"${note}"` } : {}),
        person: { id: who.id, login: who.login, name: who.name },
      });
    },

    noteMusicSource(note) {
      const about = `music:${note.key}:`;
      // Newest first: what the list says about this source now. An "away" line whose Fix has gone is over.
      const last = entries.find((e) => e.id.startsWith(about));
      const away = last?.id.startsWith(`${about}away:`) === true && last.offer !== null ? last : null;
      if ((note.change === "away") === (away !== null)) return;
      // It is right again, or no longer used: the line that said it was wrong loses its Fix (lesson 80).
      if (away) {
        const at = entries.indexOf(away);
        const settled = { ...away, offer: null };
        entries[at] = settled;
        kept.changed();
        tell([settled], false);
      }
      if (note.change === "gone") return;
      const look = describeMusicSource(note);
      const entry = entryOf(`${about}${note.change}:${newId()}`, now(), false, null, look);
      // A source going away during a rehearsal is real (lesson 140), so it is marked as such and kept.
      add(
        {
          ...entry,
          ...(note.change === "away" && note.why ? { detail: note.why } : {}),
          ...(note.kind === "folder" && note.change === "away" ? { source: note.key } : {}),
        },
        true,
      );
    },

    forgetPerson(id) {
      const left = entries.filter((e) => e.person?.id !== id);
      if (left.length === entries.length) return;
      setEntries(left);
      kept.changed();
      tell(entries.slice(), true);
    },

    renotePerson(id, note) {
      let changedAny = false;
      const next = entries.map((e) => {
        if (e.person?.id !== id || !e.id.startsWith("regular:")) return e;
        const { detail, ...rest } = e;
        if ((detail ?? "") === (note ? `"${note}"` : "")) return e;
        changedAny = true;
        return note ? { ...rest, detail: `"${note}"` } : rest;
      });
      if (!changedAny) return;
      setEntries(next);
      kept.changed();
      tell(entries.slice(), true);
    },

    noteShow(text) {
      add(entryOf(`show:${newId()}`, now(), false, null, { group: "other", icon: "flag", tone: null, words: words(text) }));
    },

    noteMixer({ text, stopped }) {
      add(
        entryOf(`mixer:${newId()}`, now(), false, null, {
          group: "system",
          icon: stopped ? "alert" : "volume",
          tone: stopped ? "warn" : null,
          words: words(text),
          ...(stopped ? { offer: "mixer" as const } : {}),
        }),
      );
    },

    noteRefund({ id, at, who, text }) {
      add(entryOf(`refund:${id}`, at, false, null, { group: "other", icon: "dollar", tone: null, words: words([who], text.slice(who.length)) }), true);
    },

    noteDiscord(text) {
      add(entryOf(`discord:${newId()}`, now(), false, null, { group: "system", icon: "send", tone: "warn", words: words(text) }));
    },

    noteAssistant(text) {
      add(entryOf(`assistant:${newId()}`, now(), false, null, { group: "system", icon: "sparkle", tone: null, words: words(text) }));
    },

    noteBackup({ text, tone }) {
      add(entryOf(`backup:${newId()}`, now(), false, null, { group: "system", icon: tone ? "alert" : "history", tone, words: words(text) }));
    },

    noteRaid(note) {
      const look = note.ok
        ? { group: "other" as const, icon: "send" as const, tone: null, words: words(note.text) }
        : { group: "system" as const, icon: "alert" as const, tone: "err" as const, words: words(note.text) };
      add(entryOf(`raid-welcome:${newId()}`, now(), false, null, look));
    },

    noteWheel({ who, text, ok, test, person }) {
      // With who it is about, so "Delete everything about them" (S-46) takes it too.
      const entry = entryOf(`wheel:${newId()}`, now(), test, null, { group: "other", icon: "repeat", tone: ok ? null : "warn", words: words([who], text) });
      add(person ? { ...entry, person } : entry);
    },

    notePoints({ words: parts, detail, person }) {
      // With who it is about, so "Delete everything about them" (S-46) takes it too.
      const entry = entryOf(`points:${newId()}`, now(), false, null, { group: "other", icon: "coin", tone: null, words: words(...parts), offer: "open-card" });
      add({ ...entry, detail, person });
    },

    noteQuote({ words: parts, person }) {
      // With who it is about, so "Delete everything about them" (S-46) takes it too.
      const entry = entryOf(`quote:${newId()}`, now(), false, null, { group: "other", icon: "quote", tone: null, words: words(...parts) });
      add(person ? { ...entry, person } : entry);
    },

    noteSound({ words: parts, eventId = null, group = "alerts", test = false, warn = false, person }) {
      const tone = warn ? "warn" : group === "alerts" ? "alert" : null;
      const entry = entryOf(`sound:${eventId ?? newId()}`, now(), test, eventId, { group, icon: "volume", tone, words: words(...parts) });
      // With who it is about, so "Delete everything about them" (S-46) takes it too.
      add(person ? { ...entry, person } : entry);
    },

    noteGiveaway({ words: parts, mod, test, warn = false, person }) {
      const entry = entryOf(`giveaway:${newId()}`, now(), test, null, {
        group: mod ? "mod" : "other",
        icon: "gift",
        tone: warn ? "warn" : null,
        words: words(...parts),
        // "Their card" (D-56) from Activity, for a real viewer: a Try it's pretend people have none.
        ...(person && !test ? { offer: "open-card" as const } : {}),
      });
      const withMod = mod
        ? {
            ...entry,
            mod: {
              by: { login: mod.login.slice(0, 25), name: mod.name.slice(0, 64) },
              how: mod.how.slice(0, 80),
              undoId: null,
              undone: false,
              open: null,
              target: null,
            },
          }
        : entry;
      add(person ? { ...withMod, person } : withMod);
    },

    noteCaught(caught) {
      const entry = entryOf(`${ACTIVITY_CAUGHT}${caught.messageId}`, caught.at, false, null, describeCaught(caught));
      const at = entries.findIndex((e) => e.id === entry.id);
      if (at === -1) return add(entry);
      // "Try again" worked, or somebody deleted it by hand.
      entries[at] = entry;
      kept.changed();
      tell([entry], false);
    },

    noteMod(line) {
      const t = now();
      const by = { login: line.by.login.slice(0, 25), name: line.by.name.slice(0, 64) };
      if (line.echo?.kind === "title") fromChat.title = t;
      else if (line.echo?.kind === "category") fromChat.game = t;
      else if (line.echo) {
        const echo = line.echo;
        echoes = [...echoes.filter((e) => t - e.at <= MOD_ECHO_MS), { echo, at: t }].slice(-200);
        // Twitch's word came first: its line goes, as this one says the same with the mod's name.
        const said = new Set(
          heardLately
            .filter((h) => t - h.at <= MOD_ECHO_MS && sameEcho(h.echo, echo) && (h.moderator === null || h.moderator === by.login.toLowerCase()))
            .map((h) => h.entryId),
        );
        if (said.size > 0) {
          heardLately = heardLately.filter((h) => !said.has(h.entryId));
          const left = entries.filter((e) => !said.has(e.id));
          if (left.length !== entries.length) {
            setEntries(left);
            kept.changed();
            tell(entries.slice(), true);
          }
        }
      }
      const mod: ActivityMod = {
        by,
        how: line.how.slice(0, 80),
        undoId: line.undoId ?? null,
        undone: false,
        open: line.open ?? null,
        target: line.target?.slice(0, 80) ?? null,
        ...(line.items
          ? { items: line.items.slice(0, 50).map((item) => ({ words: words(...item.words), heldAt: item.heldAt, undoId: item.undoId, undone: false })) }
          : {}),
      };
      const look = { group: "mod" as const, icon: line.icon, tone: line.tone ?? null, words: words(...line.words) };
      if (line.merge) {
        // A slider sends many: the newest line of the same kind from the same mod, while recent, says the latest.
        const key = `mod:${line.merge}:`;
        const last = entries.find((e) => e.id.startsWith(key));
        if (last && t - last.at <= MOD_MERGE_MS && last.mod?.by.login === by.login) {
          const merged: ActivityEntry = { ...entryOf(last.id, last.at, last.test, null, look), mod, ...(line.person ? { person: line.person } : {}) };
          changeLine((e) => (e === last ? merged : null));
          return merged.id;
        }
      }
      const id = line.id ?? (line.merge ? `mod:${line.merge}:${newId()}` : `mod:${newId()}`);
      add({ ...entryOf(id, t, false, null, look), mod, ...(line.person ? { person: line.person } : {}) });
      return id;
    },

    settleModUndo(undoId, undone) {
      changeLine((entry) => {
        const mod = entry.mod;
        if (!mod) return null;
        if (mod.undoId === undoId) return { ...entry, mod: { ...mod, undoId: null, undone: undone || mod.undone } };
        if (!mod.items?.some((item) => item.undoId === undoId)) return null;
        return {
          ...entry,
          mod: { ...mod, items: mod.items.map((item) => (item.undoId === undoId ? { ...item, undoId: null, undone: undone || item.undone } : item)) },
        };
      });
    },

    settleModOpen(id) {
      changeLine((entry) => (entry.id === id && entry.mod && entry.mod.open !== null ? { ...entry, mod: { ...entry.mod, open: null, target: null } } : null));
    },

    noteModByYou(line) {
      add({
        ...entryOf(`mod:${newId()}`, now(), false, null, { group: "mod", icon: line.icon, tone: null, words: words(...line.words) }),
        ...(line.person ? { person: line.person } : {}),
      });
    },

    noteFlood() {
      add(entryOf(`flood:${newId()}`, now(), false, null, describeFlood()));
    },

    noteTestReply(text) {
      add(entryOf(`test:${newId()}`, now(), true, null, { group: "other", icon: "chat", tone: null, words: words("Test reply: ", text) }));
    },

    load: () => kept.load(),
    flush: () => kept.save(),
    stop: () => kept.stop(),
    problems: () => [kept.problem()].filter((p) => p !== null),
  };
}
