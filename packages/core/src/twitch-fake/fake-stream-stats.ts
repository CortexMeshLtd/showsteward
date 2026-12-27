/**
 * Test helper: the Helix endpoints behind the top bar's figures (stream-stats), on the fake Twitch,
 * answering as Twitch's reference says (https://dev.twitch.tv/docs/api/reference/):
 *
 *   GET  /helix/streams                       title, viewer_count, game_name, started_at, thumbnail_url while live; [] offline
 *   GET  /helix/channels                      game_name (Get Channel Information)
 *   GET  /helix/channels/followers            total (no permission needed for the total)
 *   GET  /helix/subscriptions                 total and points; channel:read:subscriptions
 *   GET  /helix/channels/ads                  the ad schedule in Unix seconds, zeros offline; channel:read:ads
 *   POST /helix/channels/ads/schedule/snooze  next ad + 5 minutes; 400 offline or none, 429 none left; channel:manage:ads
 *   POST /helix/channels/commercial           length and retry_after; 400 offline, 429 cooling down; channel:edit:commercial
 *
 * Tests change `state` to move every figure, then let the module ask again.
 */
import type { HttpResponse } from "../ports/index.js";
import type { FakeTokenOwner, FakeTwitch } from "./fake-twitch.js";

export interface FakeAdSchedule {
  /** Unix seconds; 0 for none. */
  nextAdAt: number;
  duration: number;
  lastAdAt: number;
  prerollFreeTime: number;
  snoozeCount: number;
  snoozeRefreshAt: number;
}

export interface FakeStreamStatsState {
  /** The stream while live; null offline. `startedAt` is RFC 3339. */
  stream: { viewers: number; startedAt: string } | null;
  category: string;
  followers: number;
  subs: { total: number; points: number };
  ads: FakeAdSchedule;
  /** Start Commercial's cooldown, Unix seconds. */
  commercialAllowedAt: number;
}

export interface FakeStreamStats {
  state: FakeStreamStatsState;
}

const ok = (body: unknown): HttpResponse => ({ status: 200, headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
const err = (status: number, message: string): HttpResponse => ({ status, headers: {}, body: JSON.stringify({ status, message }) });

export function createFakeStreamStats(twitch: FakeTwitch, clock: { now(): Date }, initial: Partial<FakeStreamStatsState> = {}): FakeStreamStats {
  const state: FakeStreamStatsState = {
    stream: null,
    category: "Minecraft",
    followers: 4812,
    subs: { total: 96, points: 112 },
    ads: { nextAdAt: 0, duration: 90, lastAdAt: 0, prerollFreeTime: 0, snoozeCount: 3, snoozeRefreshAt: 0 },
    commercialAllowedAt: 0,
    ...initial,
  };
  const seconds = (): number => Math.floor(clock.now().getTime() / 1000);
  const missing = (owner: FakeTokenOwner, scope: string): HttpResponse | null => (owner.scopes.includes(scope) ? null : err(401, `Missing scope: ${scope}`));
  const own = (url: URL, owner: FakeTokenOwner, name = "broadcaster_id"): HttpResponse | null =>
    url.searchParams.get(name) === owner.user.id ? null : err(400, "The broadcaster ID is not valid.");

  twitch.route("GET /helix/streams", (_req, url, owner) => {
    const s = state.stream;
    if (!s || url.searchParams.get("user_id") !== owner.user.id) return ok({ data: [], pagination: {} });
    return ok({
      data: [
        {
          user_id: owner.user.id,
          user_login: owner.user.login,
          type: "live",
          title: "Cosy survival",
          viewer_count: s.viewers,
          game_name: state.category,
          started_at: s.startedAt,
          thumbnail_url: `https://static-cdn.jtvnw.net/previews-ttv/live_user_${owner.user.login}-{width}x{height}.jpg`,
        },
      ],
      pagination: {},
    });
  });

  twitch.route("GET /helix/channels", (_req, url, owner) => {
    const refused = own(url, owner);
    if (refused) return refused;
    return ok({ data: [{ broadcaster_id: owner.user.id, title: "Cosy survival", game_id: state.category ? "27471" : "", game_name: state.category }] });
  });

  twitch.route("GET /helix/channels/followers", (_req, url, owner) => own(url, owner) ?? ok({ total: state.followers, data: [], pagination: {} }));

  twitch.route("GET /helix/subscriptions", (_req, url, owner) => {
    const refused = missing(owner, "channel:read:subscriptions") ?? own(url, owner);
    return refused ?? ok({ data: [], pagination: {}, total: state.subs.total, points: state.subs.points });
  });

  twitch.route("GET /helix/channels/ads", (_req, url, owner) => {
    const refused = missing(owner, "channel:read:ads") ?? own(url, owner);
    if (refused) return refused;
    const a = state.ads;
    const live = state.stream !== null;
    return ok({
      data: [
        {
          next_ad_at: live ? a.nextAdAt : 0,
          last_ad_at: live ? a.lastAdAt : 0,
          duration: a.duration,
          preroll_free_time: live ? a.prerollFreeTime : 0,
          snooze_count: a.snoozeCount,
          snooze_refresh_at: a.snoozeRefreshAt,
        },
      ],
    });
  });

  twitch.route("POST /helix/channels/ads/schedule/snooze", (_req, url, owner) => {
    const refused = missing(owner, "channel:manage:ads") ?? own(url, owner);
    if (refused) return refused;
    if (!state.stream) return err(400, "The channel is not currently live.");
    if (state.ads.nextAdAt === 0) return err(400, "Channel does not have an upcoming scheduled ad break.");
    if (state.ads.snoozeCount === 0) return err(429, "Channel has no snoozes left.");
    state.ads.nextAdAt += 5 * 60;
    state.ads.snoozeCount--;
    if (state.ads.snoozeRefreshAt === 0) state.ads.snoozeRefreshAt = seconds() + 3600;
    return ok({ data: [{ snooze_count: state.ads.snoozeCount, snooze_refresh_at: state.ads.snoozeRefreshAt, next_ad_at: state.ads.nextAdAt }] });
  });

  twitch.route("POST /helix/channels/commercial", (req, _url, owner) => {
    const refused = missing(owner, "channel:edit:commercial");
    if (refused) return refused;
    const body = JSON.parse(req.body ?? "{}") as { broadcaster_id?: string; length?: number };
    if (body.broadcaster_id !== owner.user.id) return err(400, "The ID in broadcaster_id is not valid.");
    if (!state.stream) return err(400, "To start a commercial, the broadcaster must be streaming live.");
    if (state.commercialAllowedAt > seconds()) return err(429, "The broadcaster may not run another commercial until the cooldown period expires.");
    const length = Math.min(body.length ?? 30, 180);
    state.commercialAllowedAt = seconds() + 480;
    state.ads.lastAdAt = seconds();
    return ok({ data: [{ length, message: "", retry_after: 480 }] });
  });

  return { state };
}
