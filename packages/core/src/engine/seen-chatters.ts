/**
 * Who ShowSteward has seen in the streamer's chat, for the "First time in your chat" check (S-17,
 * the "Welcome a first-time chatter" template). Twitch's chat events (EventSub
 * channel.chat.message) do not say whether a viewer has chatted before, so ShowSteward keeps its
 * own list: the Twitch user ids of everyone it has seen chat, per channel, in the `seen-chatters`
 * settings area. Ids only: no names and no messages. It starts counting when the streamer first
 * connects, so everyone who chatted before then counts as new once.
 *
 * Never counted: the streamer, ShowSteward's own bot account and a short list of well-known chat
 * bots. The streamer can forget the whole list (the check's "Forget who has chatted").
 *
 * Bounded: at most MAX_CHATTERS_PER_CHANNEL ids per channel (the least recently seen go first)
 * and MAX_CHANNELS channels (the least recently used go first). Recording happens in memory at
 * once; saving waits a few seconds, as rule stats do, so a busy chat does not write on every line.
 *
 * It has one automatic backup (a corrupt file comes back from it, so regulars are not welcomed
 * again), which goes when the list is forgotten. It is left out of set-up exports and support bundles:
 * viewers' ids are not part of a set-up, and a set-up file may be shared.
 *
 * The same area holds the ids of everyone who has chatted in the stream going on now, saved with the
 * stream it belongs to, so that "First message this stream" is still right after a restart.
 */
import type { Logger } from "../ports/index.js";
import { defineArea, type Settings } from "../settings/index.js";
import type { EventPerson } from "./events.js";
import { KNOWN_CHAT_BOTS } from "@showsteward/protocol";

export const SEEN_CHATTERS_AREA = "seen-chatters";
/** About 12 bytes each on disk, so a full channel is about 600 KB. Also the most kept for one stream. */
export const MAX_CHATTERS_PER_CHANNEL = 50_000;
export const MAX_CHANNELS = 5;
/** How long recording waits before it saves. */
export const SEEN_SAVE_DELAY_MS = 15_000;

/** Well-known chat bots (shared with the chatters list): they never count as first-time chatters. */
export { KNOWN_CHAT_BOTS };

/** A Twitch user id as ShowSteward keeps it (Twitch's are digits; test and fake ones may not be). */
const USER_ID = /^[A-Za-z0-9_-]{1,64}$/;

export interface SeenChannel {
  /** The streamer's Twitch user id. */
  channel: string;
  /** Viewers' Twitch user ids, least recently seen first. */
  ids: string[];
}

/** Which stream: its channel, and when it first went live (stream-status's LastStream). */
export interface StreamKey {
  channel: string;
  since: number;
}

export interface SeenChattersSettings {
  /** Least recently used first. */
  channels: SeenChannel[];
  /** Who has chatted in the last stream; null before the first one. */
  stream: (StreamKey & { ids: string[] }) | null;
}

function parseIds(ids: readonly unknown[]): string[] {
  const kept = new Set<string>();
  for (const id of ids) {
    if (typeof id !== "string" || !USER_ID.test(id)) continue;
    kept.delete(id); // a repeat moves it to the newest place
    kept.add(id);
  }
  return [...kept].slice(-MAX_CHATTERS_PER_CHANNEL);
}

function parseStream(stream: unknown): SeenChattersSettings["stream"] {
  if (typeof stream !== "object" || stream === null) return null;
  const { channel, since, ids } = stream as { channel?: unknown; since?: unknown; ids?: unknown };
  if (typeof channel !== "string" || !USER_ID.test(channel) || !Number.isSafeInteger(since) || !Array.isArray(ids)) return null;
  return { channel, since: since as number, ids: parseIds(ids) };
}

export const seenChattersArea = defineArea<SeenChattersSettings>({
  name: SEEN_CHATTERS_AREA,
  version: 1,
  oneBackup: true,
  defaults: { channels: [], stream: null },
  parse(data) {
    if (typeof data !== "object" || data === null || Array.isArray(data)) throw new Error("seen chatters must be an object");
    const raw = (data as { channels?: unknown }).channels ?? [];
    if (!Array.isArray(raw)) throw new Error("channels must be a list");
    const channels = new Map<string, string[]>();
    for (const entry of raw) {
      if (typeof entry !== "object" || entry === null || Array.isArray(entry)) continue;
      const { channel, ids } = entry as { channel?: unknown; ids?: unknown };
      if (typeof channel !== "string" || !USER_ID.test(channel) || !Array.isArray(ids)) continue;
      channels.delete(channel);
      channels.set(channel, parseIds(ids));
    }
    return {
      channels: [...channels].slice(-MAX_CHANNELS).map(([channel, ids]) => ({ channel, ids })),
      stream: parseStream((data as { stream?: unknown }).stream),
    };
  },
});

/** Who has chatted this stream, for "First message this stream". A plain Set fits. */
export interface StreamChatters {
  readonly size: number;
  has(userId: string): boolean;
  add(userId: string): unknown;
  clear(): void;
}

/** What the engine needs for "First time in your chat". */
export interface ChatterRecord {
  /** Kept across a restart. It starts again by itself when the stream is another one. */
  readonly stream?: StreamChatters;
  /** Notes that the viewer chatted. True when ShowSteward had never seen them in the streamer's chat. */
  see(person: EventPerson): boolean;
  /** Has ShowSteward seen this viewer in the streamer's chat? Changes nothing. */
  seen(userId: string): boolean;
  /** Why this viewer never counts as a first-time chatter (the streamer, a chat bot), or null. */
  neverFirstTime(person: EventPerson): string | null;
}

export interface SeenChatters extends ChatterRecord {
  readonly stream: StreamChatters;
  /** How many viewers ShowSteward has seen in the signed-in channel's chat. */
  count(): number;
  /** Forgets everyone in every channel, and who has chatted this stream, in the backup too, and saves at once. Returns how many it forgot; rejects when the disk still holds them (it is tried again). */
  forget(): Promise<number>;
  /** Forgets one viewer in every channel and this stream (S-46 "Delete everything about them"): they are new again. Saved with the next save. */
  forgetOne(userId: string): void;
  /** Saves now what is recorded so far. */
  flush(): Promise<void>;
  stop(): Promise<void>;
}

export interface SeenChattersDeps {
  settings: Settings;
  logger: Logger;
  /** The streamer's Twitch user id, or null when not signed in (nothing is recorded then). */
  channel: () => string | null;
  /** The stream ShowSteward last knew of, going on or over; null before the first. Default: none, so who chatted this stream is not saved. */
  lastStream?: () => StreamKey | null;
  /** ShowSteward's own bot account's Twitch user id, or null. */
  botAccount?: () => string | null;
  /** Default: setTimeout. */
  setTimer?: (fn: () => void, ms: number) => () => void;
}

export function createSeenChatters(deps: SeenChattersDeps): SeenChatters {
  const log = deps.logger.child("seen-chatters");
  const setTimer =
    deps.setTimer ??
    ((fn: () => void, ms: number) => {
      const t = setTimeout(fn, ms);
      t.unref?.();
      return () => clearTimeout(t);
    });
  /** Channel -> its ids as a set (insertion order is least recently seen first). Loaded on first use. */
  let memory: Map<string, Set<string>> | null = null;
  /** Who has chatted in which stream. Loaded with it. */
  let streamMemory: { key: StreamKey; ids: Set<string> } | null = null;
  /** Who has chatted while there has been no stream to save them with. */
  const beforeAnyStream = new Set<string>();
  let cancelSave: (() => void) | null = null;
  let writing = false;
  let dirty = false;
  let stopped = false;
  let unsubscribe: (() => void) | null = null;

  /** Settings open after the Core is built, so the list is read (and watched) on first use. */
  function all(): Map<string, Set<string>> {
    // A restore or an import replaces the area: read it again.
    unsubscribe ??= deps.settings.subscribe(seenChattersArea, () => {
      if (writing) return;
      memory = null;
      dirty = false;
      cancelSave?.();
      cancelSave = null;
    });
    if (!memory) {
      const { channels, stream } = deps.settings.get(seenChattersArea);
      memory = new Map(channels.map((c) => [c.channel, new Set(c.ids)]));
      streamMemory = stream && { key: { channel: stream.channel, since: stream.since }, ids: new Set(stream.ids) };
    }
    return memory;
  }

  function streamIds(): Set<string> {
    const last = deps.lastStream?.() ?? null;
    all();
    if (!last || last.channel !== currentChannel()) return beforeAnyStream;
    if (streamMemory?.key.channel !== last.channel || streamMemory.key.since !== last.since)
      streamMemory = { key: { channel: last.channel, since: last.since }, ids: new Set() };
    return streamMemory.ids;
  }

  async function save(write: "set" | "setAndForget" = "set"): Promise<void> {
    cancelSave?.();
    cancelSave = null;
    if (!memory || !dirty) return;
    dirty = false;
    const channels = [...memory].map(([channel, ids]) => ({ channel, ids: [...ids] }));
    const stream = streamMemory && { ...streamMemory.key, ids: [...streamMemory.ids] };
    writing = true;
    const saving = deps.settings[write](seenChattersArea, { channels, stream });
    writing = false;
    await saving.catch((err: unknown) => {
      log.warn("could not save who has chatted; trying again", { error: err instanceof Error ? err.message : String(err) });
      if (!stopped) changed();
      if (write === "setAndForget") throw err;
    });
  }

  const changed = (): void => {
    dirty = true;
    cancelSave ??= setTimer(() => void save(), SEEN_SAVE_DELAY_MS);
  };

  function channelIds(channel: string): Set<string> {
    const channels = all();
    let ids = channels.get(channel);
    if (!ids) {
      ids = new Set();
      channels.set(channel, ids);
      while (channels.size > MAX_CHANNELS) channels.delete(channels.keys().next().value as string);
    }
    return ids;
  }

  const currentChannel = (): string | null => {
    const channel = deps.channel();
    return channel && USER_ID.test(channel) ? channel : null;
  };

  function neverFirstTime(person: EventPerson): string | null {
    if (person.roles?.includes("broadcaster") === true || person.id === deps.channel()) return "You are never a first-time chatter on your own channel.";
    if (deps.botAccount?.() === person.id) return "Your bot account never counts as a first-time chatter.";
    if (KNOWN_CHAT_BOTS.has(person.login.toLowerCase())) return "Chat bots never count as first-time chatters.";
    return null;
  }

  return {
    stream: {
      get size() {
        return streamIds().size;
      },
      has: (userId) => streamIds().has(userId),
      add(userId) {
        if (!USER_ID.test(userId)) return;
        streamIds().add(userId);
        changed();
      },
      clear() {
        if (streamIds().size === 0) return;
        streamIds().clear();
        changed();
      },
    },
    see(person) {
      const channel = currentChannel();
      if (!channel || !USER_ID.test(person.id) || neverFirstTime(person) !== null) return false;
      const ids = channelIds(channel);
      const known = ids.delete(person.id);
      ids.add(person.id); // the newest place: regulars are the last to be dropped
      if (!known && ids.size > MAX_CHATTERS_PER_CHANNEL) ids.delete(ids.values().next().value as string);
      changed();
      return !known;
    },
    seen(userId) {
      const channel = currentChannel();
      return channel !== null && all().get(channel)?.has(userId) === true;
    },
    neverFirstTime,
    count() {
      const channel = currentChannel();
      return channel ? (all().get(channel)?.size ?? 0) : 0;
    },
    async forget() {
      const forgotten = [...all().values()].reduce((n, ids) => n + ids.size, 0);
      memory = new Map();
      streamMemory = null;
      beforeAnyStream.clear();
      dirty = true;
      await save("setAndForget");
      log.info("forgot who has chatted", { forgotten });
      return forgotten;
    },
    forgetOne(userId) {
      let found = beforeAnyStream.delete(userId);
      for (const ids of all().values()) found = ids.delete(userId) || found;
      found = (streamMemory?.ids.delete(userId) ?? false) || found;
      if (found) changed();
    },
    flush: () => save(),
    async stop() {
      stopped = true;
      await save();
      unsubscribe?.();
      unsubscribe = null;
    },
  };
}
