/**
 * The top bar's figures (mock-ups D-01, D-03, D-14, D-18): viewers, followers, subs, the category
 * and Twitch's ad schedule, kept current for the signed-in channel from Twitch's own API only.
 *
 * Twitch's reference (https://dev.twitch.tv/docs/api/reference/, read December 2026), and how each
 * figure stays current:
 * - Viewers: Get Streams (GET /helix/streams?user_id=) `viewer_count`, no permission. EventSub has
 *   no viewer event, so it is asked once a minute while live (Twitch's figure changes about that
 *   often). Null offline.
 * - Category: Get Streams' `game_name` while live; offline, Get Channel Information as stream info
 *   reads it (`category`). EventSub channel.update (no permission) changes it at once.
 * - Followers: Get Channel Followers (GET /helix/channels/followers?broadcaster_id=) `total`, which
 *   Twitch gives without moderator:read:followers. Each channel.follow adds one; it is read again
 *   every five minutes while live, as unfollows send no event.
 * - Subs: Get Broadcaster Subscriptions (GET /helix/subscriptions?broadcaster_id=) `total` and
 *   `points`, channel:read:subscriptions (the "alerts" permission). Affiliates and Partners only:
 *   for other channels it is not asked. Each channel.subscribe adds one (gifted subs too: Twitch
 *   sends one for every person gifted, so channel.subscription.gift is not counted again). Ended
 *   subs send no event ShowSteward follows, so it is read again every five minutes while live.
 * - Ads: Get Ad Schedule (GET /helix/channels/ads, channel:read:ads, the "ads" permission). Twitch
 *   schedules ads only for Affiliates and Partners while live, so it is asked once a minute then,
 *   just after the next ad is due, and after an ad break (channel.ad_break.begin) ends.
 *   Snooze Next Ad (POST /helix/channels/ads/schedule/snooze, channel:manage:ads) is `snooze()`;
 *   an ad started with Start Commercial (twitch-manage) is told here with `noteAdStarted()`.
 *
 * Nothing is asked while no channel account is signed in, and nothing repeats while the stream is
 * offline: offline, the counts and category are read once (at sign-in, when the stream ends, and
 * when the live event connection comes back), and events keep them current. A failed read keeps
 * the last figures; it is tried again at the next turn.
 */
import type { AdSchedule, AdSnoozeResult, AdStartResult, StreamStats, TwitchAuthState, TwitchConnectionState } from "@showsteward/protocol";
import type { EventSub, TwitchNotification } from "../eventsub/index.js";
import { TwitchApiError, type HelixClient } from "../helix/index.js";
import { IpcMethodError } from "../ipc/index.js";
import { systemSchedule, type Clock, type Logger, type Schedule } from "../ports/index.js";
import type { StreamStatusState } from "../stream-status/index.js";
import type { TwitchAuth } from "../twitch-auth/index.js";

/** Viewers and the ad schedule, while live. */
export const POLL_MS = 60_000;
/** Followers and subs again, while live (unfollows and ended subs send no event). */
export const COUNTS_MS = 5 * 60_000;
/** After an ad is due or a break ends, Twitch is asked for the next one this long after. */
export const AD_SETTLE_MS = 10_000;

export const NOT_SIGNED_IN = "Connect Twitch first: there is no channel signed in.";
const NO_PERMISSION = "ShowSteward does not have Twitch's permission to snooze ads yet. Choose Allow on Twitch, then try again.";

export interface StreamStatsDeps {
  auth: Pick<TwitchAuth, "state" | "subscribe">;
  eventSub: Pick<EventSub, "onNotification" | "state" | "subscribe">;
  helix: Pick<HelixClient, "request">;
  /** Whether the stream is live (stream-status). */
  live: { state(): StreamStatusState; subscribe(listener: (state: StreamStatusState) => void): () => void };
  /** The category from Get Channel Information, as stream info reads it; null for none. May throw. */
  category: () => Promise<string | null>;
  clock: Clock;
  logger: Logger;
  schedule?: Schedule;
}

export interface StreamStatsService {
  /** Follows sign-in, the stream and Twitch's events, and asks Twitch. Never throws. Again does nothing. */
  start(): void;
  /** Cancels every timer and read; back to nothing known. */
  stop(): void;
  state(): StreamStats;
  /** Called after every change of state(). Returns an unsubscribe function. */
  subscribe(listener: (state: StreamStats) => void): () => void;
  /** D-14 "Snooze the next ad". Throws IpcMethodError with Twitch's reason in plain words. */
  snooze(): Promise<AdSnoozeResult>;
  /** An ad ShowSteward started (Start Commercial's answer): the break runs now, and the next waits for Twitch's cooldown. */
  noteAdStarted(result: AdStartResult): void;
}

const SIGNED_OUT: StreamStats = {
  signedIn: false,
  viewers: null,
  followers: null,
  subs: null,
  subsWhy: null,
  category: null,
  ads: null,
  adsWhy: null,
};

const whole = (v: unknown): number | null => (typeof v === "number" && Number.isFinite(v) && v >= 0 ? Math.floor(v) : null);

/**
 * A time from the ad schedule as milliseconds, or null for none. Twitch documents Unix seconds with
 * 0 for none; an RFC 3339 string (as an older page described) is read too.
 */
export function adTime(v: unknown): number | null {
  if (typeof v === "number") return Number.isFinite(v) && v > 0 ? Math.floor(v * 1000) : null;
  if (typeof v === "string" && v) {
    if (/^\d+$/.test(v)) return adTime(Number(v));
    const ms = Date.parse(v);
    return Number.isFinite(ms) && ms > 0 ? ms : null;
  }
  return null;
}

/** Sub points for one sub of a tier: Twitch counts Tier 1 as 1, Tier 2 as 2 and Tier 3 as 6. */
const TIER_POINTS: Readonly<Record<string, number>> = { "1000": 1, "2000": 2, "3000": 6 };

const words = (err: unknown): string => (err instanceof Error ? err.message : String(err));

export function createStreamStats(deps: StreamStatsDeps): StreamStatsService {
  const { auth, eventSub, helix } = deps;
  const log = deps.logger.child("stream-stats");
  const schedule = deps.schedule ?? systemSchedule;
  const now = (): number => deps.clock.now().getTime();

  const listeners = new Set<(state: StreamStats) => void>();
  const cleanups: (() => void)[] = [];
  let started = false;
  let current: StreamStats = { ...SIGNED_OUT };
  /** The signed-in channel's user id, or null. */
  let user: string | null = null;
  let type: "affiliate" | "partner" | "" | null = null;
  let live = false;
  let connection: TwitchConnectionState["state"] = "off";
  /** The event connection has been up since this sign-in: coming back after that is a gap. */
  let connectedOnce = false;
  /** Bumped by sign-in changes and stop(): answers to older reads are dropped. */
  let generation = 0;
  let pollTimer: (() => void) | null = null;
  let adTimer: (() => void) | null = null;
  let countsReadAt = 0;
  const reading = { stream: false, counts: false, ads: false, category: false };

  function emit(next: StreamStats): void {
    if (JSON.stringify(next) === JSON.stringify(current)) return;
    current = next;
    for (const listener of [...listeners]) {
      try {
        listener({ ...current });
      } catch (err) {
        log.error("a stream stats listener failed", { error: err });
      }
    }
  }
  const patch = (changes: Partial<StreamStats>): void => emit({ ...current, ...changes });

  const affiliate = (): boolean => type !== "";

  // ------------------------------------------------------------ reading Twitch

  /** One read of one kind, dropped when the sign-in changed meanwhile, never two of a kind at once. */
  async function read(kind: keyof typeof reading, run: (id: string) => Promise<void>): Promise<void> {
    const id = user;
    if (!started || id === null || reading[kind]) return;
    reading[kind] = true;
    const gen = generation;
    try {
      await run(id);
    } catch (err) {
      if (gen === generation) log.debug(`could not read the ${kind} from Twitch`, { error: words(err) });
    } finally {
      if (gen === generation) reading[kind] = false;
    }
  }
  /** True while an answer still belongs to the sign-in it was asked for. */
  const fresh = (gen: number): boolean => started && gen === generation;

  const readStream = (): Promise<void> =>
    read("stream", async (id) => {
      const gen = generation;
      const { body } = await helix.request<{ data?: { user_id?: unknown; viewer_count?: unknown; game_name?: unknown }[] } | null>("broadcaster", {
        path: "streams",
        query: { user_id: id },
      });
      if (!fresh(gen) || !live) return;
      const row = body?.data?.find((r) => r.user_id === id);
      // Twitch's stream list can trail the stream starting: nothing is changed until it has the stream.
      if (!row) return;
      const name = typeof row.game_name === "string" ? row.game_name.slice(0, 200) : "";
      patch({ viewers: whole(row.viewer_count), category: name || null });
    });

  const readCategory = (): Promise<void> =>
    read("category", async () => {
      const gen = generation;
      const name = await deps.category();
      if (fresh(gen) && !live) patch({ category: name ? name.slice(0, 200) : null });
    });

  const readCounts = (): Promise<void> =>
    read("counts", async (id) => {
      const gen = generation;
      countsReadAt = now();
      const followers = helix
        .request<{ total?: unknown } | null>("broadcaster", { path: "channels/followers", query: { broadcaster_id: id, first: 1 } })
        .then(({ body }) => {
          if (fresh(gen)) patch({ followers: whole(body?.total) });
        });
      const subs = affiliate()
        ? helix
            .request<{ total?: unknown; points?: unknown } | null>("broadcaster", {
              path: "subscriptions",
              query: { broadcaster_id: id, first: 1 },
              feature: "alerts",
            })
            .then(
              ({ body }) => {
                if (fresh(gen)) patch({ subs: { total: whole(body?.total) ?? 0, points: whole(body?.points) ?? 0 }, subsWhy: null });
              },
              (err: unknown) => {
                if (!fresh(gen)) return;
                if (err instanceof TwitchApiError && err.code === "missing-permission") patch({ subs: null, subsWhy: "permission" });
                else if (current.subs === null) patch({ subsWhy: "not-read" });
                throw err;
              },
            )
        : Promise.resolve(patch({ subs: null, subsWhy: "not-affiliate" }));
      const results = await Promise.allSettled([followers, subs]);
      const failed = results.find((r) => r.status === "rejected");
      if (failed) throw failed.reason;
    });

  const readAds = (): Promise<void> =>
    read("ads", async (id) => {
      const gen = generation;
      if (!affiliate()) return patch({ ads: null, adsWhy: "not-affiliate" });
      if (!live) return patch({ ads: null, adsWhy: "offline" });
      let body: { data?: Record<string, unknown>[] } | null;
      try {
        ({ body } = await helix.request<typeof body>("broadcaster", { path: "channels/ads", query: { broadcaster_id: id }, feature: "ads" }));
      } catch (err) {
        if (!fresh(gen)) return;
        if (err instanceof TwitchApiError && err.code === "missing-permission") patch({ ads: null, adsWhy: "permission" });
        else if (current.ads === null) patch({ adsWhy: "not-read" });
        throw err;
      }
      if (!fresh(gen) || !live) return;
      const row = body?.data?.[0] ?? {};
      const at = now();
      const before = current.ads;
      const preroll = whole(row.preroll_free_time) ?? 0;
      const ads: AdSchedule = {
        nextAdAt: adTime(row.next_ad_at),
        durationSeconds: whole(row.duration) ?? 0,
        lastAdAt: adTime(row.last_ad_at),
        prerollFreeUntil: preroll > 0 ? at + preroll * 1000 : null,
        snoozeCount: whole(row.snooze_count) ?? 0,
        snoozeRefreshAt: adTime(row.snooze_refresh_at),
        // What ShowSteward learned itself stays while it is still ahead.
        breakEndsAt: before?.breakEndsAt != null && before.breakEndsAt > at ? before.breakEndsAt : null,
        runAgainAt: before?.runAgainAt != null && before.runAgainAt > at ? before.runAgainAt : null,
      };
      patch({ ads, adsWhy: null });
      planAdRead();
    });

  /** Asks again just after the next ad is due or the running break ends, so the countdown moves on to the next one. */
  function planAdRead(): void {
    adTimer?.();
    adTimer = null;
    const ads = current.ads;
    if (!live || !ads) return;
    const due = [ads.breakEndsAt, ads.nextAdAt].filter((t): t is number => t !== null && t > now());
    if (due.length === 0) return;
    const wait = Math.min(...due) - now() + AD_SETTLE_MS;
    adTimer = schedule(() => {
      adTimer = null;
      void readAds();
    }, wait);
  }

  // ------------------------------------------------------------ when to read

  function stopPolling(): void {
    pollTimer?.();
    pollTimer = null;
    adTimer?.();
    adTimer = null;
  }

  function poll(): void {
    pollTimer?.();
    pollTimer = schedule(() => {
      pollTimer = null;
      if (!started || user === null || !live) return;
      void readStream();
      void readAds();
      if (now() - countsReadAt >= COUNTS_MS) void readCounts();
      poll();
    }, POLL_MS);
  }

  /** Everything once: at sign-in, when the stream starts or ends, and when the event connection comes back. */
  function readAll(): void {
    if (!started || user === null) return;
    void readCounts();
    if (live) {
      void readStream();
      void readAds();
      poll();
    } else {
      stopPolling();
      void readCategory();
      if (!affiliate()) patch({ ads: null, adsWhy: "not-affiliate" });
      else patch({ ads: null, adsWhy: "offline" });
    }
  }

  function onAuth(state: TwitchAuthState): void {
    const b = state.broadcaster;
    const next = state.available && b.status === "signed-in" && b.account ? b.account.userId : null;
    const nextType = next === null ? null : (b.broadcasterType ?? null);
    if (next === user) {
      if (next !== null && nextType !== type) {
        // Twitch said what kind of channel it is (or it became an Affiliate): read what that changes.
        type = nextType;
        void readCounts();
        if (live) void readAds();
        else patch({ adsWhy: affiliate() ? "offline" : "not-affiliate" });
      }
      return;
    }
    user = next;
    type = nextType;
    generation++;
    reading.stream = reading.counts = reading.ads = reading.category = false;
    stopPolling();
    countsReadAt = 0;
    connectedOnce = connection === "connected";
    if (user === null) return emit({ ...SIGNED_OUT });
    emit({ ...SIGNED_OUT, signedIn: true });
    readAll();
  }

  function onLive(state: StreamStatusState): void {
    const next = state.state === "live";
    if (next === live) return;
    live = next;
    if (!live) patch({ viewers: null });
    readAll();
  }

  function onConnection(state: TwitchConnectionState): void {
    const before = connection;
    connection = state.state;
    if (connection !== "connected" || before === "connected") return;
    // Back after a gap: follows or a category change may have been missed meanwhile.
    if (connectedOnce) readAll();
    connectedOnce = user !== null;
  }

  function onNotification(n: TwitchNotification): void {
    if (!started || user === null) return;
    const e = n.event;
    if (typeof e.broadcaster_user_id === "string" && e.broadcaster_user_id !== user) return;
    switch (n.type) {
      case "channel.follow":
        if (current.followers !== null) patch({ followers: current.followers + 1 });
        return;
      case "channel.subscribe":
        if (current.subs !== null) patch({ subs: { total: current.subs.total + 1, points: current.subs.points + (TIER_POINTS[String(e.tier)] ?? 1) } });
        return;
      case "channel.update": {
        const name = typeof e.category_name === "string" ? e.category_name.slice(0, 200) : null;
        if (name !== null) patch({ category: name || null });
        return;
      }
      case "channel.ad_break.begin": {
        const seconds = whole(e.duration_seconds) ?? 0;
        const startedAt = (typeof e.started_at === "string" ? Date.parse(e.started_at) : Number.NaN) || n.timestamp || now();
        const ends = startedAt + seconds * 1000;
        if (current.ads) {
          // The scheduled ad has started (or one was run): the next one is not known until Twitch is asked after the break.
          const due = current.ads.nextAdAt !== null && current.ads.nextAdAt <= ends + AD_SETTLE_MS ? null : current.ads.nextAdAt;
          patch({ ads: { ...current.ads, breakEndsAt: ends > now() ? ends : null, lastAdAt: startedAt, nextAdAt: due } });
          planAdRead();
        } else if (live) void readAds();
        return;
      }
    }
  }

  // ------------------------------------------------------------ snooze

  function snoozeProblem(err: unknown): Error {
    if (err instanceof IpcMethodError || !(err instanceof TwitchApiError)) return err instanceof Error ? err : new Error(String(err));
    switch (err.code) {
      case "not-signed-in":
        return new IpcMethodError("unavailable", err.message);
      case "missing-permission":
        return new IpcMethodError("unavailable", NO_PERMISSION);
      case "rate-limited":
        return new IpcMethodError("unavailable", err.message);
      case "twitch-unavailable":
        return new IpcMethodError(
          "unavailable",
          "Twitch could not be reached, so ShowSteward cannot tell whether the ad was snoozed. Check the next ad's time before trying again.",
        );
      case "request-failed":
        break;
    }
    const detail = err.detail ?? "";
    log.info("Twitch refused to snooze the next ad", { status: err.status, detail });
    if (err.status === 400) {
      if (/live/i.test(detail)) return new IpcMethodError("bad_request", "Twitch only snoozes ads while you are live.");
      return new IpcMethodError("bad_request", "Twitch has no ad scheduled to snooze.");
    }
    if (err.status === 429) {
      if (/progress/i.test(detail))
        return new IpcMethodError("bad_request", "Another ad or snooze is already starting on your channel. Try again in a moment.");
      return new IpcMethodError("bad_request", "You have no snoozes left. Twitch gives you another one later.");
    }
    return new IpcMethodError("bad_request", "Twitch would not snooze the next ad.");
  }

  return {
    start() {
      if (started) return;
      started = true;
      try {
        cleanups.push(eventSub.onNotification(onNotification));
        connection = eventSub.state().state;
        cleanups.push(eventSub.subscribe(onConnection));
        live = deps.live.state().state === "live";
        cleanups.push(deps.live.subscribe(onLive));
        cleanups.push(auth.subscribe(onAuth));
        onAuth(auth.state());
      } catch (err) {
        log.error("stream stats could not start following Twitch", { error: err });
      }
    },

    stop() {
      if (!started) return;
      started = false;
      generation++;
      stopPolling();
      for (const cleanup of cleanups.splice(0)) cleanup();
      user = null;
      type = null;
      live = false;
      reading.stream = reading.counts = reading.ads = reading.category = false;
      emit({ ...SIGNED_OUT });
    },

    state: () => ({ ...current }),

    subscribe(listener) {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },

    async snooze() {
      const id = user;
      if (!started || id === null) throw new IpcMethodError("unavailable", NOT_SIGNED_IN);
      const gen = generation;
      let body: { data?: Record<string, unknown>[] } | null;
      try {
        ({ body } = await helix.request<typeof body>("broadcaster", {
          method: "POST",
          path: "channels/ads/schedule/snooze",
          query: { broadcaster_id: id },
          feature: "ads",
        }));
      } catch (err) {
        if (fresh(gen) && live) void readAds();
        throw snoozeProblem(err);
      }
      const row = body?.data?.[0] ?? {};
      const result: AdSnoozeResult = {
        nextAdAt: adTime(row.next_ad_at),
        snoozeCount: whole(row.snooze_count) ?? 0,
        snoozeRefreshAt: adTime(row.snooze_refresh_at),
      };
      log.info("the next ad was snoozed");
      if (fresh(gen) && current.ads) {
        patch({ ads: { ...current.ads, ...result } });
        planAdRead();
      }
      return result;
    },

    noteAdStarted(result) {
      if (!started || user === null) return;
      const at = now();
      const ads: AdSchedule = current.ads ?? {
        nextAdAt: null,
        durationSeconds: 0,
        lastAdAt: null,
        prerollFreeUntil: null,
        snoozeCount: 0,
        snoozeRefreshAt: null,
        breakEndsAt: null,
        runAgainAt: null,
      };
      patch({
        ads: {
          ...ads,
          lastAdAt: at,
          breakEndsAt: result.lengthSeconds > 0 ? at + result.lengthSeconds * 1000 : ads.breakEndsAt,
          runAgainAt: result.retryAfterSeconds > 0 ? at + result.retryAfterSeconds * 1000 : null,
        },
        adsWhy: null,
      });
      planAdRead();
    },
  };
}
