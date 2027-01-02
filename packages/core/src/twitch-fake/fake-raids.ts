/**
 * Test helper: the Helix endpoints behind raiding out (D-11 to D-13), on the fake Twitch, answering as Twitch's
 * reference says (https://dev.twitch.tv/docs/api/reference/), from a small world of channels:
 *
 *   GET    /helix/streams            live streams only: user_id (up to 100, then first is ignored), or game_id and
 *                                    language, most viewers first, first up to 100 and an `after` cursor
 *   GET    /helix/streams/followed   user:read:follows; user_id must be the token's user; most viewers first
 *   GET    /helix/channels           broadcaster_id up to 100: language, category, tags, content labels
 *   GET    /helix/search/channels    query; with live_only=true the start of any word of a name or the category matches
 *   GET    /helix/users              by login or id
 *   POST   /helix/raids              channel:manage:raids; 400 same channel or one that doesn't accept raids,
 *                                    404 no such channel, 409 a raid already waiting, 429 past 10 requests in 10 minutes
 *   DELETE /helix/raids              channel:manage:raids; 204, or 404 with none waiting
 *
 * The fake works the countdown out by itself: a raid waits 90 seconds by the fake clock, then has gone. `go()`
 * sends it at once, as Raid Now on Twitch would, and gives the channel.raid event Twitch sends.
 * This fake answers /helix/streams and /helix/channels for every channel, the signed-in one included, in place of
 * fake-stream-stats' answers: use one or the other.
 */
import type { HttpResponse } from "../ports/index.js";
import type { FakeTokenOwner, FakeTwitch } from "./fake-twitch.js";

export interface FakeRaidChannel {
  id: string;
  login: string;
  name: string;
  gameId: string;
  game: string;
  language: string;
  /** Twitch sends null for a stream without tags. */
  tags: string[] | null;
  /** content_classification_labels, by id. */
  labels: string[];
  /** Live: viewers, title and when it started (RFC 3339); null offline. */
  stream: { viewers: number; title: string; startedAt: string } | null;
  /** Its title, live or not; left out: the stream's. */
  title?: string;
}

export interface FakeRaidsState {
  /** Every channel Twitch knows here, the signed-in one included. */
  channels: FakeRaidChannel[];
  /** Ids the signed-in channel follows. */
  follows: string[];
  /** Channels that refuse raids from anyone (400). */
  refusing: string[];
  /** The raid waiting, by the fake clock (ms); it goes 90 seconds after. */
  raid: { from: string; to: string; createdAt: number } | null;
  /** When each raid request came (ms), for the limit of 10 in 10 minutes. */
  requests: number[];
}

export interface FakeRaids {
  state: FakeRaidsState;
  /** Sends the waiting raid now (Raid Now on Twitch): the channel.raid event's fields, or null with none waiting. */
  go(): Record<string, unknown> | null;
}

const ok = (body: unknown): HttpResponse => ({ status: 200, headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
const err = (status: number, message: string): HttpResponse => ({ status, headers: {}, body: JSON.stringify({ error: "x", status, message }) });
const COUNTDOWN_MS = 90_000;

export function createFakeRaids(twitch: FakeTwitch, clock: { now(): Date }, initial: Partial<FakeRaidsState> = {}): FakeRaids {
  const state: FakeRaidsState = { channels: [], follows: [], refusing: [], raid: null, requests: [], ...initial };
  const now = (): number => clock.now().getTime();
  const find = (id: string): FakeRaidChannel | undefined => state.channels.find((c) => c.id === id);
  const missing = (owner: FakeTokenOwner, scope: string): HttpResponse | null => (owner.scopes.includes(scope) ? null : err(401, `Missing scope: ${scope}`));
  const tooMany = (url: URL, name: string): boolean => url.searchParams.getAll(name).length > 100;
  /** A raid past its countdown has gone. */
  const waiting = (): FakeRaidsState["raid"] => {
    if (state.raid && now() - state.raid.createdAt >= COUNTDOWN_MS) state.raid = null;
    return state.raid;
  };
  const limited = (): boolean => {
    state.requests = state.requests.filter((at) => now() - at < 10 * 60_000);
    state.requests.push(now());
    return state.requests.length > 10;
  };
  const streamRow = (c: FakeRaidChannel) => ({
    id: `stream-${c.id}`,
    user_id: c.id,
    user_login: c.login,
    user_name: c.name,
    game_id: c.gameId,
    game_name: c.game,
    type: "live",
    title: c.stream?.title ?? "",
    tags: c.tags,
    viewer_count: c.stream?.viewers ?? 0,
    started_at: c.stream?.startedAt ?? "",
    language: c.language,
    thumbnail_url: `https://static-cdn.jtvnw.net/previews-ttv/live_user_${c.login}-{width}x{height}.jpg`,
    tag_ids: [],
    is_mature: false,
  });
  const byViewers = (a: FakeRaidChannel, b: FakeRaidChannel): number => (b.stream?.viewers ?? 0) - (a.stream?.viewers ?? 0);
  /** One page and its cursor (the offset, as Twitch's cursors are opaque). */
  const page = <T>(rows: T[], url: URL, fallback: number): { data: T[]; pagination: { cursor?: string } } => {
    const first = Number(url.searchParams.get("first") ?? fallback);
    const from = Number(url.searchParams.get("after") ?? 0);
    const data = rows.slice(from, from + first);
    return { data, pagination: from + first < rows.length ? { cursor: String(from + first) } : {} };
  };

  twitch.route("GET /helix/streams", (_req, url) => {
    if (tooMany(url, "user_id") || tooMany(url, "game_id") || tooMany(url, "language")) return err(400, "Too many values.");
    const first = Number(url.searchParams.get("first") ?? 20);
    if (!(first >= 1 && first <= 100)) return err(400, "The value in the first query parameter is not valid.");
    const ids = url.searchParams.getAll("user_id");
    const games = url.searchParams.getAll("game_id");
    const languages = url.searchParams.getAll("language");
    const live = state.channels.filter((c) => c.stream !== null).sort(byViewers);
    if (ids.length > 0) return ok({ data: live.filter((c) => ids.includes(c.id)).map(streamRow), pagination: {} });
    const rows = live.filter((c) => (games.length === 0 || games.includes(c.gameId)) && (languages.length === 0 || languages.includes(c.language)));
    return ok(page(rows.map(streamRow), url, 20));
  });

  twitch.route("GET /helix/streams/followed", (_req, url, owner) => {
    const refused = missing(owner, "user:read:follows");
    if (refused) return refused;
    if (url.searchParams.get("user_id") !== owner.user.id) return err(401, "The ID in user_id must match the user ID in the access token.");
    const rows = state.channels.filter((c) => c.stream !== null && state.follows.includes(c.id)).sort(byViewers);
    return ok(page(rows.map(streamRow), url, 100));
  });

  twitch.route("GET /helix/channels", (_req, url) => {
    const ids = url.searchParams.getAll("broadcaster_id");
    if (ids.length === 0) return err(400, "Missing required parameter broadcaster_id.");
    if (ids.length > 100) return err(400, "Too many IDs.");
    const rows = state.channels
      .filter((c) => ids.includes(c.id))
      .map((c) => ({
        broadcaster_id: c.id,
        broadcaster_login: c.login,
        broadcaster_name: c.name,
        broadcaster_language: c.language,
        game_id: c.gameId,
        game_name: c.game,
        title: c.title ?? c.stream?.title ?? "",
        delay: 0,
        tags: c.tags ?? [],
        content_classification_labels: c.labels,
        is_branded_content: false,
      }));
    return ok({ data: rows });
  });

  twitch.route("GET /helix/search/channels", (_req, url) => {
    const query = (url.searchParams.get("query") ?? "").trim().toLowerCase();
    if (!query) return err(400, "Missing required parameter query.");
    const liveOnly = url.searchParams.get("live_only") === "true";
    const words = query.split(/\s+/);
    const startsAWord = (text: string, word: string): boolean =>
      text
        .toLowerCase()
        .split(/[\s_]+/)
        .some((w) => w.startsWith(word));
    const rows = state.channels.filter((c) =>
      liveOnly
        ? c.stream !== null && words.every((w) => startsAWord(c.login, w) || startsAWord(c.name, w) || startsAWord(c.game, w))
        : c.login.startsWith(query) || c.name.toLowerCase().startsWith(query),
    );
    return ok(
      page(
        rows.map((c) => ({
          broadcaster_language: c.language,
          broadcaster_login: c.login,
          display_name: c.name,
          game_id: c.gameId,
          game_name: c.game,
          id: c.id,
          is_live: c.stream !== null,
          tag_ids: [],
          tags: c.tags ?? [],
          thumbnail_url: `https://static-cdn.jtvnw.net/jtv_user_pictures/${c.login}-profile_image-300x300.png`,
          title: c.stream?.title ?? "",
          started_at: c.stream?.startedAt ?? "",
        })),
        url,
        20,
      ),
    );
  });

  twitch.route("GET /helix/users", (_req, url) => {
    const logins = url.searchParams.getAll("login").map((l) => l.toLowerCase());
    const ids = url.searchParams.getAll("id");
    const rows = state.channels.filter((c) => logins.includes(c.login) || ids.includes(c.id));
    return ok({ data: rows.map((c) => ({ id: c.id, login: c.login, display_name: c.name, broadcaster_type: "" })) });
  });

  twitch.route("POST /helix/raids", (_req, url, owner) => {
    const refused = missing(owner, "channel:manage:raids");
    if (refused) return refused;
    const from = url.searchParams.get("from_broadcaster_id");
    const to = url.searchParams.get("to_broadcaster_id") ?? "";
    if (from !== owner.user.id) return err(401, "The ID in from_broadcaster_id must match the user ID in the access token.");
    if (limited()) return err(429, "The broadcaster exceeded the number of raid requests that they may make.");
    if (to === from) return err(400, "The broadcaster may not raid themselves.");
    if (!find(to)) return err(404, "The targeted channel was not found.");
    if (state.refusing.includes(to)) return err(400, "The targeted channel doesn't accept raids from this broadcaster.");
    if (waiting()) return err(409, "The broadcaster is already in the process of raiding another channel.");
    state.raid = { from, to, createdAt: now() };
    return ok({ data: [{ created_at: new Date(now()).toISOString(), is_mature: false }] });
  });

  twitch.route("DELETE /helix/raids", (_req, url, owner) => {
    const refused = missing(owner, "channel:manage:raids");
    if (refused) return refused;
    if (url.searchParams.get("broadcaster_id") !== owner.user.id) return err(401, "The ID in broadcaster_id must match the user ID in the access token.");
    if (limited()) return err(429, "The broadcaster exceeded the number of raid requests that they may make.");
    if (!waiting()) return err(404, "The broadcaster doesn't have a pending raid to cancel.");
    state.raid = null;
    return { status: 204, headers: {}, body: "" };
  });

  return {
    state,
    go() {
      const raid = waiting();
      if (!raid) return null;
      state.raid = null;
      const from = find(raid.from);
      const to = find(raid.to)!;
      return {
        from_broadcaster_user_id: raid.from,
        from_broadcaster_user_login: from?.login ?? "",
        from_broadcaster_user_name: from?.name ?? "",
        to_broadcaster_user_id: to.id,
        to_broadcaster_user_login: to.login,
        to_broadcaster_user_name: to.name,
        viewers: find(raid.from)?.stream?.viewers ?? 0,
      };
    },
  };
}
