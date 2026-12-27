/**
 * D-11's order, kept from V1 (src/twitch.js raidTargets): channels you follow that play your game
 * come first, then those with more of your tags, then the bigger ones; similar streams go closest to your
 * size first (raids land best on a channel your size or smaller), with shared tags counting a little.
 */
import { RAID_LIMITS, type RaidChannel } from "@showsteward/protocol";

/** One row of Get Streams or Get Followed Streams, as Twitch sends it (nothing is trusted). */
export interface StreamRow {
  user_id?: unknown;
  user_login?: unknown;
  user_name?: unknown;
  game_id?: unknown;
  game_name?: unknown;
  title?: unknown;
  viewer_count?: unknown;
  started_at?: unknown;
  language?: unknown;
  tags?: unknown;
  /** The stream's preview picture, with {width} and {height} to fill in. */
  thumbnail_url?: unknown;
}

/** What a card is compared with: your category and tags. */
export interface Mine {
  id: string;
  gameId: string;
  tags: readonly string[];
}

const text = (value: unknown, max: number): string => (typeof value === "string" ? value.slice(0, max) : "");
const TWITCH_ID = /^\d{1,20}$/;
const LOGIN = /^[a-z0-9_]{1,25}$/;

/** The tags Twitch sent, at most as many and as long as Twitch allows. */
export function tagsOf(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return value.filter((t): t is string => typeof t === "string" && t.length > 0 && t.length <= RAID_LIMITS.tagMax).slice(0, RAID_LIMITS.tagsMax);
}

/** A card from a stream row; null for a row without a usable id or login. */
export function channelOf(row: StreamRow, mine: Mine | null): RaidChannel | null {
  const id = text(row.user_id, 64);
  const login = text(row.user_login, 64).toLowerCase();
  if (!TWITCH_ID.test(id) || !LOGIN.test(login)) return null;
  const tags = tagsOf(row.tags);
  const own = new Set((mine?.tags ?? []).map((t) => t.toLowerCase()));
  const viewers = typeof row.viewer_count === "number" && Number.isFinite(row.viewer_count) && row.viewer_count >= 0 ? Math.round(row.viewer_count) : 0;
  const started = typeof row.started_at === "string" ? Date.parse(row.started_at) : Number.NaN;
  const gameId = text(row.game_id, 64);
  return {
    id,
    login,
    name: text(row.user_name, 64) || login,
    title: text(row.title, RAID_LIMITS.titleMax),
    game: text(row.game_name, 256),
    language: text(row.language, 8),
    viewers: Math.min(viewers, 100_000_000),
    startedAt: Number.isFinite(started) && started >= 0 ? started : null,
    tags,
    sameGame: mine !== null && mine.gameId !== "" && gameId === mine.gameId,
    sharedTags: tags.filter((t) => own.has(t.toLowerCase())),
    labels: [],
    exact: false,
  };
}

/** The card's picture: 320 by 180, and only from Twitch's picture server. */
export const PREVIEW_SIZE = { width: 320, height: 180 } as const;
const TWITCH_PICTURE = /^https:\/\/static-cdn\.jtvnw\.net\/[A-Za-z0-9\-._~/%]+$/;

/** Where a stream row's preview picture is, at the card's size; null when Twitch gave none or it is not on its picture server. */
export function previewOf(row: StreamRow): string | null {
  if (typeof row.thumbnail_url !== "string" || row.thumbnail_url.length > 500) return null;
  const url = row.thumbnail_url.replace("{width}", String(PREVIEW_SIZE.width)).replace("{height}", String(PREVIEW_SIZE.height));
  return TWITCH_PICTURE.test(url) ? url : null;
}

/** Followed channels: your game first, then more shared tags, then more viewers. */
export function rankFollowing(channels: readonly RaidChannel[]): RaidChannel[] {
  return [...channels].sort(
    (a, b) => Number(b.sameGame) - Number(a.sameGame) || b.sharedTags.length - a.sharedTags.length || b.viewers - a.viewers || a.login.localeCompare(b.login),
  );
}

/**
 * Similar streams: closest to your size first, on a log scale (84 and 128 are close; 12 and 1,200 are not), with
 * each shared tag worth a little. With no viewers (or not live) you count as 5, so the smallest channels don't all win.
 */
export function rankSimilar(channels: readonly RaidChannel[], myViewers: number | null, shown: number = RAID_LIMITS.similarShown): RaidChannel[] {
  const target = Math.log10(Math.max(myViewers ?? 0, 5) + 1);
  const score = (c: RaidChannel): number => c.sharedTags.length * 0.6 - Math.abs(Math.log10(c.viewers + 1) - target) * 1.5;
  return [...channels].sort((a, b) => score(b) - score(a) || a.viewers - b.viewers || a.login.localeCompare(b.login)).slice(0, shown);
}

/** D-12: the channel whose name is exactly what was searched for first, then the bigger ones. */
export function rankSearch(channels: readonly RaidChannel[], query: string): RaidChannel[] {
  const wanted = query.trim().replace(/^@/, "").toLowerCase();
  return channels
    .map((c) => ({ ...c, exact: c.login === wanted || c.name.toLowerCase() === wanted }))
    .sort((a, b) => Number(b.exact) - Number(a.exact) || b.viewers - a.viewers || a.login.localeCompare(b.login));
}
