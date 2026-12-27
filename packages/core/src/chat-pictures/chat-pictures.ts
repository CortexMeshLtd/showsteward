/**
 * Twitch's pictures for the chat panel (D-05, D-35; gap fixes 2026-12-22): emotes, chat badges and
 * cheermotes, fetched here and handed to a window as data: URLs (`chat.getPicture`), because a window
 * loads nothing from the internet (its CSP is `img-src 'self' data:`).
 *
 * Twitch's side (checked 2026-12-22):
 * - An emote's picture is at https://static-cdn.jtvnw.net/emoticons/v2/{id}/{static|animated}/{dark|light}/{scale},
 *   scale 1.0 (28 px), 2.0 (56 px) or 3.0 (112 px). The chat fragment gives the id and whether it moves.
 * - Get Global Chat Badges (GET helix/chat/badges/global) and Get Channel Chat Badges (GET
 *   helix/chat/badges?broadcaster_id=) list each badge set's versions with image_url_1x (18 px), _2x (36 px)
 *   and _4x (72 px) and a title. An app or user token, no permission. A channel's own version of a set
 *   (its sub badges, its bits badges) is drawn in place of the global one.
 * - Get Cheermotes (GET helix/bits/cheermotes?broadcaster_id=) lists each prefix's tiers, with min_bits, id,
 *   colour and pictures by theme (dark, light), animated or static, and scale ("1" to "4").
 *
 * Only Twitch's two picture servers are fetched (CHAT_PICTURE_URL), over https, by the fetcher core.ts
 * gives (shared-chat/picture.ts: no redirects, only pictures, size-capped and time-limited). Anything
 * else is refused, and the window draws the words instead. Nothing is written to disk.
 *
 * The badge and cheermote lists are read once per channel, again after an hour, again a minute after a
 * read failed (lesson 15), and again for every channel after the streamer signs in to another (lesson 41).
 * Pictures are kept by address, at most MAX_PICTURES and MAX_PICTURE_CHARS of them; one that could not be
 * fetched is asked for again only after PICTURE_RETRY_MS, so a broken picture is not fetched for every line.
 */
import { CHAT_PICTURE_TOKEN, type ChatPictureRequest, type ChatPictureResult, type ChatPictureTheme } from "@showsteward/protocol";
import type { HelixClient } from "../helix/index.js";
import type { Clock, Logger } from "../ports/index.js";

/** Twitch's picture server and the server its cheermotes are on. Nothing else is fetched. */
export const CHAT_PICTURE_URL = /^https:\/\/(static-cdn\.jtvnw\.net|d3aqoihi2n8ty8\.cloudfront\.net)\/[A-Za-z0-9\-._~/%]+$/;
/** A badge or cheermote list is read again after this long, so a new sub badge shows the same evening. */
export const TABLE_KEPT_MS = 60 * 60_000;
/** After a list could not be read, it is read again on the next ask after this long. */
export const TABLE_RETRY_MS = 60_000;
/** After a picture could not be fetched, it is fetched again on the next ask after this long. */
export const PICTURE_RETRY_MS = 60_000;
/** Pictures kept, newest used last. */
export const MAX_PICTURES = 500;
/** The most data: URL characters kept in all (about 24 MB of pictures). */
export const MAX_PICTURE_CHARS = 32_000_000;
/** Channels whose badge and cheermote lists are kept (yours and those in a shared chat). */
export const MAX_CHANNELS = 12;
/** Pictures fetched at once; the rest wait their turn. */
export const MAX_FETCHING = 6;
/** Pictures waiting their turn; past this an ask gets no picture now and the window asks again later. */
export const MAX_WAITING = 300;
/** Most badge versions or cheermote prefixes kept from one list. */
const MAX_LIST_ROWS = 5_000;
const MAX_TITLE = 100;
const HEX_COLOUR = /^#[0-9A-Fa-f]{6}$/;

export interface ChatPicturesDeps {
  helix: Pick<HelixClient, "request">;
  /** The signed-in channel's Twitch id; null when signed out. */
  channel: () => string | null;
  /** Calls `listener` whenever the sign-in changes; gives back a function that stops it. */
  watchChannel: (listener: () => void) => () => void;
  /** Fetches a picture as a data: URL; null when it could not. Without it there are no pictures (a Core with a fake Twitch). */
  fetchPicture?: (url: string) => Promise<string | null>;
  clock: Clock;
  logger: Logger;
}

export interface ChatPictures {
  /** `chat.getPicture`. Never throws: `picture` is null when it can't be had. */
  get(request: ChatPictureRequest): Promise<ChatPictureResult>;
  /** An emote for the overlay page's chat looks. Never throws: null when it can't be had. */
  emote(id: string): Promise<string | null>;
  stop(): void;
}

interface BadgeRow {
  url: string | null;
  title: string;
}
/** By "set/version". */
type BadgeTable = Map<string, BadgeRow>;

type CheerImages = Partial<Record<ChatPictureTheme, { animated: Partial<Record<string, string>>; static: Partial<Record<string, string>> }>>;
interface CheerTier {
  minBits: number;
  id: string;
  colour: string | null;
  images: CheerImages;
}
/** By prefix, in lower case. */
type CheerTable = Map<string, CheerTier[]>;

/** A list being read or read: `done` is undefined while reading, null when it failed. */
interface Kept<T> {
  at: number;
  value: Promise<T | null>;
  done: T | null | undefined;
}

interface Shot {
  at: number;
  picture: Promise<string | null>;
  done: string | null | undefined;
}

type Raw = Record<string, unknown>;
const obj = (value: unknown): Raw | null => (value !== null && typeof value === "object" && !Array.isArray(value) ? (value as Raw) : null);
const str = (value: unknown): string => (typeof value === "string" ? value : "");
const address = (value: unknown): string | null => {
  const url = str(value);
  return CHAT_PICTURE_URL.test(url) ? url : null;
};

/** Get Global / Channel Chat Badges' `data`, kept to what is drawn. Rows that do not read are left out. */
export function badgeTableOf(body: unknown): BadgeTable {
  const table: BadgeTable = new Map();
  const data = obj(body)?.data;
  if (!Array.isArray(data)) throw new Error("Twitch's badge list had no data");
  for (const item of data) {
    const set = obj(item);
    const setId = str(set?.set_id);
    if (!set || !CHAT_PICTURE_TOKEN.test(setId) || !Array.isArray(set.versions)) continue;
    for (const v of set.versions) {
      const version = obj(v);
      const id = str(version?.id);
      if (!version || !CHAT_PICTURE_TOKEN.test(id) || table.size >= MAX_LIST_ROWS) continue;
      // 36 px for an 18 px badge, so it is sharp on a high-density screen.
      table.set(`${setId}/${id}`, {
        url: address(version.image_url_2x) ?? address(version.image_url_1x),
        title: str(version.title).trim().slice(0, MAX_TITLE),
      });
    }
  }
  return table;
}

function imagesOf(raw: unknown): CheerImages {
  const out: CheerImages = {};
  const all = obj(raw);
  for (const theme of ["dark", "light"] as const) {
    const byTheme = obj(all?.[theme]);
    if (!byTheme) continue;
    const pick = (value: unknown): Partial<Record<string, string>> => {
      const byScale = obj(value);
      const scales: Partial<Record<string, string>> = {};
      for (const scale of ["1", "1.5", "2", "3", "4"]) {
        const url = address(byScale?.[scale]);
        if (url) scales[scale] = url;
      }
      return scales;
    };
    out[theme] = { animated: pick(byTheme.animated), static: pick(byTheme.static) };
  }
  return out;
}

/** Get Cheermotes' `data`, kept to what is drawn. */
export function cheerTableOf(body: unknown): CheerTable {
  const table: CheerTable = new Map();
  const data = obj(body)?.data;
  if (!Array.isArray(data)) throw new Error("Twitch's cheermote list had no data");
  for (const item of data) {
    const row = obj(item);
    const prefix = str(row?.prefix).toLowerCase();
    if (!row || !CHAT_PICTURE_TOKEN.test(prefix) || !Array.isArray(row.tiers) || table.size >= MAX_LIST_ROWS) continue;
    const tiers: CheerTier[] = [];
    for (const t of row.tiers.slice(0, 20)) {
      const tier = obj(t);
      const minBits = tier?.min_bits;
      if (!tier || typeof minBits !== "number" || !Number.isInteger(minBits) || minBits < 0) continue;
      const colour = str(tier.color);
      tiers.push({ minBits, id: str(tier.id).slice(0, 32), colour: HEX_COLOUR.test(colour) ? colour : null, images: imagesOf(tier.images) });
    }
    // A channel's own cheermote and a global one never share a prefix; the first listed is kept.
    if (!table.has(prefix)) table.set(prefix, tiers);
  }
  return table;
}

/** Where an emote's picture is: 56 px, and the 28 px one as a second try for a moving one, so a big GIF still fits the size cap. */
export function emoteUrls(id: string, animated: boolean, theme: ChatPictureTheme): string[] {
  if (!CHAT_PICTURE_TOKEN.test(id)) return [];
  const at = (scale: string): string => `https://static-cdn.jtvnw.net/emoticons/v2/${id}/${animated ? "animated" : "static"}/${theme}/${scale}`;
  return animated ? [at("2.0"), at("1.0")] : [at("2.0")];
}

/** The same emote for the overlay page, moving where Twitch has it moving: "default" is whichever there is, as the built-in chat asks for it. */
export const overlayEmoteUrls = (id: string): string[] =>
  CHAT_PICTURE_TOKEN.test(id)
    ? ["default/dark/2.0", "default/dark/1.0", "static/dark/2.0"].map((kind) => `https://static-cdn.jtvnw.net/emoticons/v2/${id}/${kind}`)
    : [];

export function createChatPictures(deps: ChatPicturesDeps): ChatPictures {
  const log = deps.logger.child("chat-pictures");
  const now = (): number => deps.clock.now().getTime();
  /** Badge and cheermote lists, by "badges:global", "badges:{id}" and "cheer:{id}" ("cheer:" when signed out). */
  let lists = new Map<string, Kept<BadgeTable | CheerTable>>();
  const shots = new Map<string, Shot>();
  let chars = 0;
  let fetching = 0;
  const waiting: (() => void)[] = [];
  let signedIn = deps.channel();

  // Lesson 41: another channel (or signing in after a read failed while signed out) reads every list again.
  const unwatch = deps.watchChannel(() => {
    const next = deps.channel();
    if (next === signedIn) return;
    signedIn = next;
    lists = new Map();
  });

  function list<T extends BadgeTable | CheerTable>(key: string, read: () => Promise<T>): Promise<T | null> {
    const kept = lists.get(key) as Kept<T> | undefined;
    if (kept) {
      const age = now() - kept.at;
      if (kept.done === undefined || (kept.done !== null && age < TABLE_KEPT_MS) || (kept.done === null && age < TABLE_RETRY_MS)) {
        lists.delete(key);
        lists.set(key, kept);
        return kept.value;
      }
    }
    const into = lists;
    const entry: Kept<T> = { at: now(), value: Promise.resolve(null), done: undefined };
    entry.value = read().then(
      (table) => {
        entry.done = table;
        entry.at = now();
        return table;
      },
      (err: unknown) => {
        log.info("could not read Twitch's list of chat pictures", { list: key.split(":")[0], error: err });
        entry.done = null;
        entry.at = now();
        return null;
      },
    );
    into.delete(key);
    into.set(key, entry);
    // Two lists a channel, and the global badges.
    while (into.size > MAX_CHANNELS * 2 + 1) into.delete(into.keys().next().value!);
    return entry.value;
  }

  const readBadges = (channel: string | null): Promise<BadgeTable | null> =>
    list(channel ? `badges:${channel}` : "badges:global", async () => {
      const { body } = await deps.helix.request<unknown>("broadcaster", {
        path: channel ? "chat/badges" : "chat/badges/global",
        ...(channel ? { query: { broadcaster_id: channel } } : {}),
        background: true,
      });
      return badgeTableOf(body);
    });

  const readCheermotes = (channel: string | null): Promise<CheerTable | null> =>
    list(`cheer:${channel ?? ""}`, async () => {
      const { body } = await deps.helix.request<unknown>("broadcaster", {
        path: "bits/cheermotes",
        ...(channel ? { query: { broadcaster_id: channel } } : {}),
        background: true,
      });
      return cheerTableOf(body);
    });

  function release(): void {
    const next = waiting.shift();
    if (next) next();
    else fetching--;
  }

  function forget(url: string): void {
    const shot = shots.get(url);
    if (!shot) return;
    shots.delete(url);
    if (typeof shot.done === "string") chars -= shot.done.length;
  }

  /** One picture by its address, kept; null when it is not on Twitch's servers or could not be fetched. */
  async function picture(url: string): Promise<string | null> {
    if (!CHAT_PICTURE_URL.test(url) || !deps.fetchPicture) return null;
    const kept = shots.get(url);
    if (kept && (kept.done !== null || now() - kept.at < PICTURE_RETRY_MS)) {
      shots.delete(url);
      shots.set(url, kept);
      return kept.picture;
    }
    if (kept) forget(url);
    if (fetching < MAX_FETCHING) fetching++;
    // Too many waiting: nothing is kept, as nothing was tried, so the next ask tries.
    else if (waiting.length >= MAX_WAITING) return null;
    else {
      // The slot is handed over by release(); another ask for the same picture may have started meanwhile.
      await new Promise<void>((go) => waiting.push(go));
      const meanwhile = shots.get(url);
      if (meanwhile) {
        release();
        return meanwhile.picture;
      }
    }
    const fetchPicture = deps.fetchPicture;
    const shot: Shot = { at: now(), picture: Promise.resolve(null), done: undefined };
    shot.picture = (async (): Promise<string | null> => {
      try {
        return await fetchPicture(url);
      } catch (err) {
        log.info("a chat picture could not be fetched", { error: err });
        return null;
      } finally {
        release();
      }
    })().then((result) => {
      // Lesson 18: kept only while this is still the ask for that address.
      if (shots.get(url) === shot) {
        shot.done = result;
        shot.at = now();
        if (result !== null) chars += result.length;
        while (shots.size > MAX_PICTURES || chars > MAX_PICTURE_CHARS) {
          const oldest = shots.keys().next().value;
          if (oldest === undefined) break;
          forget(oldest);
        }
      }
      return result;
    });
    shots.set(url, shot);
    return shot.picture;
  }

  /** The first of `urls` that can be had. */
  async function first(urls: readonly string[]): Promise<string | null> {
    for (const url of urls) {
      const got = await picture(url);
      if (got !== null) return got;
    }
    return null;
  }

  async function badge(setId: string, version: string, channel: string | null): Promise<ChatPictureResult> {
    const key = `${setId}/${version}`;
    const own = channel ? await readBadges(channel) : null;
    // The global picture only once the channel's list says it has none of its own, or the window would keep
    // Twitch's plain sub badge after one failed read.
    if (channel && own === null) return { picture: null };
    const row = own?.get(key) ?? (await readBadges(null))?.get(key);
    if (!row?.url) return { picture: null };
    const got = await picture(row.url);
    return got === null ? { picture: null } : { picture: got, ...(row.title ? { title: row.title } : {}) };
  }

  async function cheermote(request: Extract<ChatPictureRequest, { kind: "cheermote" }>, channel: string | null): Promise<ChatPictureResult> {
    const tiers = (await readCheermotes(channel))?.get(request.prefix.toLowerCase());
    const tier = tiers?.find((t) => t.minBits === request.tier) ?? tiers?.find((t) => t.id === String(request.tier));
    if (!tier) return { picture: null };
    const colour = tier.colour ? { colour: tier.colour } : {};
    const byScale = tier.images[request.theme]?.[request.animated ? "animated" : "static"] ?? {};
    const urls = (request.animated ? ["2", "1"] : ["2"]).map((scale) => byScale[scale]).filter((url): url is string => !!url);
    return { picture: await first(urls), ...colour };
  }

  return {
    async get(request) {
      // A Core built with a fake Twitch fetches nothing, so it asks Twitch for no lists either.
      if (!deps.fetchPicture) return { picture: null };
      try {
        switch (request.kind) {
          case "emote":
            return { picture: await first(emoteUrls(request.id, request.animated, request.theme)) };
          case "badge":
            if (!CHAT_PICTURE_TOKEN.test(request.setId) || !CHAT_PICTURE_TOKEN.test(request.version)) return { picture: null };
            return await badge(request.setId, request.version, request.channel ?? deps.channel());
          case "cheermote":
            if (!CHAT_PICTURE_TOKEN.test(request.prefix)) return { picture: null };
            return await cheermote(request, request.channel ?? deps.channel());
          default: {
            const never: never = request;
            return never;
          }
        }
      } catch (err) {
        log.info("a chat picture could not be had", { error: err });
        return { picture: null };
      }
    },
    emote: (id) => first(overlayEmoteUrls(id)),
    stop() {
      unwatch();
    },
  };
}
