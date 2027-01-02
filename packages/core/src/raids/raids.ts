/**
 * Raiding out from the dashboard (D-11 to D-13, and D-11's "Raids you sent"; V1's raid panel). Suggestions,
 * search and favourites are read from Twitch when the drawer asks; the raid in progress, the favourites and the
 * raids sent are kept in the settings area "raids", for each channel, and published as `raids.state`.
 *
 * Twitch's reference (https://dev.twitch.tv/docs/api/reference/), checked December 2026:
 * - Get Followed Streams, GET streams/followed (streams#get-followed-streams): user:read:follows (feature
 *   "raids"); user_id must be the token's user; first up to 100. Live channels you follow, most viewers first;
 *   only the first 2,000 channels followed are looked at.
 * - Get Streams, GET streams (streams#get-streams): any token, no scope. user_id up to 100 (repeated), game_id,
 *   language (ISO 639-1 or "other"), first up to 100 (ignored with user_id), after. Only live streams; tags may
 *   be null; is_mature is deprecated and always false, so it is not used.
 * - Get Channel Information, GET channels (channels#get-channel-information): any token, no scope.
 *   broadcaster_id up to 100. Your category, language and tags, and each card's content_classification_labels,
 *   which give the Mature chip.
 * - Search Channels, GET search/channels (search#search-channels): any token, no scope. query, live_only=true
 *   (then a word of the name or of the category matches), first up to 100. It gives no viewer count, so the
 *   results are asked of Get Streams too.
 * - Start a raid and Cancel a raid (raids#start-a-raid, raids#cancel-a-raid) are ../twitch-manage's: 10 requests
 *   in 10 minutes. Twitch sends everyone when the streamer presses Raid Now on Twitch, or after 90 seconds. No
 *   API skips the countdown, so D-13's "Raid now on Twitch" opens the streamer's own Twitch chat.
 * - EventSub channel.raid v1 with from_broadcaster_user_id (https://dev.twitch.tv/docs/eventsub/reference/channel,
 *   "No authorization required"), declared by ../eventsub and turned into "twitch.raid.outgoing": sent when the
 *   raid goes; "Creating or canceling a raid doesn't send a notification". So the countdown ends when that event
 *   comes, when the raid is cancelled here, or RAID_GRACE_MS after the 90 seconds, when the raid is noted as
 *   "unknown": Twitch didn't say whether it went.
 *
 * The countdown runs from when Twitch answered the start, by this PC's clock, so a PC clock that is off doesn't
 * move it. Rehearsal sends nothing to Twitch, so a raid is refused while one runs; its pretend events are ignored.
 */
import { randomUUID } from "node:crypto";
import {
  CONTENT_LABELS,
  MATURE_GAME_LABEL,
  RAID_LIMITS,
  type RaidChannel,
  type RaidList,
  type RaidOutcome,
  type RaidSearchResult,
  type RaidsState,
  type RaidsStore,
  type RaidStartParams,
  type RaidStartResult,
  type RaidSuggestions,
  type TwitchFeature,
  type TwitchUserRef,
} from "@showsteward/protocol";
import type { EventBus } from "../engine/index.js";
import { TwitchApiError, type HelixClient } from "../helix/index.js";
import { IpcMethodError } from "../ipc/index.js";
import type { Clock, Logger, Schedule } from "../ports/index.js";
import type { Settings } from "../settings/index.js";
import { NO_RAID_WAITING } from "../twitch-manage/index.js";
import { raidsArea } from "./area.js";
import { channelOf, previewOf, rankFollowing, rankSearch, rankSimilar, tagsOf, type Mine, type StreamRow } from "./rank.js";

/** After Twitch's 90 seconds, how long the countdown waits for Twitch to say the raid went. */
export const RAID_GRACE_MS = 15_000;
/** Twitch's word that a raid went, arriving after its countdown ended, still fills in its line this long after. */
export const LATE_EVENT_MS = 10 * 60_000;
/** Get Streams pages read for similar streams (100 each, most viewers first). */
const SIMILAR_PAGES = 5;
/** Get Channel Information requests (100 channels each) for the Mature chips. */
const LABEL_REQUESTS = 3;
const COUNTDOWN_MS = RAID_LIMITS.countdownSeconds * 1000;
/** Twitch makes a new preview every few minutes: a picture fetched is shown this long, then fetched again. */
export const PREVIEW_KEPT_MS = 5 * 60_000;
/** Preview addresses and pictures remembered, oldest forgotten first. */
const PREVIEWS_KEPT = 300;

const NOT_SIGNED_IN = "Connect Twitch first: there is no channel signed in.";
const NO_PERMISSION = "ShowSteward does not have Twitch's permission to list the channels you follow yet. Choose Allow on Twitch.";
const UNREACHABLE = "Twitch could not be reached. Try again in a moment.";
const SWITCHED = "You switched Twitch account while Twitch was being asked. Refresh to try again.";
export const REHEARSAL_REFUSAL = "A rehearsal is running, and nothing goes to Twitch during one. Raid after it ends.";
export const FAVOURITES_FULL = `You have ${RAID_LIMITS.favouritesMax} favourites, as many as ShowSteward keeps. Take the star off one first.`;

const LABEL_WORDS: ReadonlyMap<string, string> = new Map<string, string>([
  ...CONTENT_LABELS.map((l) => [l.id, l.label] as const),
  [MATURE_GAME_LABEL, "Mature-rated game"],
]);

type Problem = { ok: false; reason: string; feature: TwitchFeature | null };
type Pending = NonNullable<RaidsStore["pending"]>;
type Sent = RaidsStore["history"][number];

export interface RaidsDeps {
  settings: Pick<Settings, "get" | "update" | "subscribe">;
  helix: Pick<HelixClient, "request">;
  /** The signed-in channel, or null. */
  channel: () => TwitchUserRef | null;
  /** Told when the signed-in channel may have changed. */
  watchChannel?: (listener: () => void) => () => void;
  /** Start a raid and Cancel a raid (../twitch-manage), with their plain-words refusals. */
  manage: { start(params: RaidStartParams): Promise<RaidStartResult>; cancel(): Promise<null> };
  bus: Pick<EventBus, "subscribe">;
  rehearsal: { active(): boolean };
  clock: Clock;
  schedule: Schedule;
  logger: Logger;
  newId?: () => string;
  /** Fetches a picture from Twitch's picture server as a data: URL (../shared-chat/picture.ts); without it cards have no preview. */
  fetchPicture?: (url: string) => Promise<string | null>;
}

export interface Raids {
  start(): void;
  stop(): void;
  state(): RaidsState;
  subscribe(listener: (state: RaidsState) => void): () => void;
  suggestions(): Promise<RaidSuggestions>;
  search(query: string): Promise<RaidSearchResult>;
  favourite(channel: TwitchUserRef, on: boolean): Promise<RaidsState>;
  /** `raids.start`, for the drawer and the AI assistants: Twitch's countdown, then D-13 shows it. */
  startRaid(params: RaidStartParams): Promise<RaidStartResult>;
  /** `raids.cancel`. */
  cancel(): Promise<null>;
  /** `raids.preview`: a card's stream preview as a data: URL, by the channel's id; null when there is none. */
  preview(id: string): Promise<string | null>;
}

type Data<T> = { data?: T[] | null; pagination?: { cursor?: unknown } } | null;
interface ChannelRow {
  broadcaster_id?: unknown;
  broadcaster_language?: unknown;
  game_id?: unknown;
  game_name?: unknown;
  tags?: unknown;
  content_classification_labels?: unknown;
}
interface SearchRow {
  id?: unknown;
  is_live?: unknown;
}

const str = (value: unknown, max = 256): string => (typeof value === "string" ? value.slice(0, max) : "");
const TWITCH_ID = /^\d{1,20}$/;

export function createRaids(deps: RaidsDeps): Raids {
  const log = deps.logger.child("raids");
  const newId = deps.newId ?? randomUUID;
  const now = (): number => deps.clock.now().getTime();
  const listeners = new Set<(state: RaidsState) => void>();
  const cleanups: (() => void)[] = [];
  let cancelTimer: (() => void) | null = null;
  let started = false;

  const store = (): RaidsStore => deps.settings.get(raidsArea);
  const save = (change: (s: RaidsStore) => RaidsStore): Promise<void> => deps.settings.update(raidsArea, change);

  function state(): RaidsState {
    const me = deps.channel()?.id ?? null;
    if (!me) return { raid: null, favourites: [], history: [] };
    const s = store();
    const pending = s.pending?.channel === me ? s.pending : null;
    return {
      raid: pending ? { to: pending.to, startedAt: pending.startedAt, endsAt: pending.endsAt } : null,
      favourites: s.favourites.filter((f) => f.channel === me).map(({ channel: _c, ...f }) => f),
      history: s.history
        .filter((h) => h.channel === me)
        .sort((a, b) => b.at - a.at)
        .slice(0, RAID_LIMITS.historyMax)
        .map(({ channel: _c, ...h }) => h),
    };
  }

  const publish = (): void => {
    const current = state();
    for (const listener of [...listeners]) listener(current);
  };

  // ---------- reading Twitch ----------

  function problem(err: unknown, what: string): Problem {
    if (err instanceof TwitchApiError) {
      switch (err.code) {
        case "not-signed-in":
          return { ok: false, reason: err.message || NOT_SIGNED_IN, feature: null };
        case "missing-permission":
          return { ok: false, reason: NO_PERMISSION, feature: "raids" };
        case "rate-limited":
          return { ok: false, reason: err.message, feature: null };
        case "twitch-unavailable":
          return { ok: false, reason: UNREACHABLE, feature: null };
        case "request-failed":
          log.info(`Twitch refused ${what}`, { status: err.status, detail: err.detail });
          return { ok: false, reason: `Twitch did not give ${what}. Try again in a moment.`, feature: null };
      }
    }
    log.warn(`could not ask Twitch for ${what}`, { error: err });
    return { ok: false, reason: `Twitch did not give ${what}. Try again in a moment.`, feature: null };
  }

  async function read<T>(path: string, query: Record<string, string | number | readonly string[] | undefined>, feature?: "raids"): Promise<Data<T>> {
    return (await deps.helix.request<Data<T>>("broadcaster", { path, query, ...(feature ? { feature } : {}) })).body;
  }

  // ---------- previews ----------

  const previewAt = new Map<string, string>();
  const pictures = new Map<string, { at: number; picture: Promise<string | null> }>();
  const forgetOldest = (map: Map<string, unknown>): void => {
    while (map.size > PREVIEWS_KEPT) map.delete(map.keys().next().value!);
  };

  /** A card from a stream row, remembering where its preview is for `raids.preview`. */
  function card(row: StreamRow, mine: Mine | null): RaidChannel | null {
    const c = channelOf(row, mine);
    const url = c ? previewOf(row) : null;
    if (c && url) {
      previewAt.delete(c.id);
      previewAt.set(c.id, url);
      forgetOldest(previewAt);
    }
    return c;
  }

  async function preview(id: string): Promise<string | null> {
    const url = previewAt.get(id);
    if (!url || !deps.fetchPicture) return null;
    const kept = pictures.get(id);
    if (kept && now() - kept.at < PREVIEW_KEPT_MS) return kept.picture;
    const fetchPicture = deps.fetchPicture;
    const picture = fetchPicture(url).catch((err: unknown) => {
      log.info("a stream preview could not be fetched", { error: err });
      return null;
    });
    pictures.delete(id);
    pictures.set(id, { at: now(), picture });
    forgetOldest(pictures);
    const result = await picture;
    // Try again next time when it did not work (Twitch unreachable, say).
    if (result === null && pictures.get(id)?.picture === picture) pictures.delete(id);
    return result;
  }

  /** Live streams of up to 100 channels, by id. */
  async function streamsOf(ids: readonly string[]): Promise<Map<string, StreamRow>> {
    const out = new Map<string, StreamRow>();
    if (ids.length === 0) return out;
    const body = await read<StreamRow>("streams", { user_id: ids.slice(0, 100), type: "live" });
    for (const row of body?.data ?? []) if (typeof row.user_id === "string") out.set(row.user_id, row);
    return out;
  }

  /** The Mature chips: each channel's content labels, in plain words. A failure leaves cards without chips. */
  async function addLabels(lists: RaidChannel[][]): Promise<void> {
    const ids = [...new Set(lists.flat().map((c) => c.id))];
    const words = new Map<string, string[]>();
    for (let i = 0, asked = 0; i < ids.length && asked < LABEL_REQUESTS; i += 100, asked++) {
      try {
        const body = await read<ChannelRow>("channels", { broadcaster_id: ids.slice(i, i + 100) });
        for (const row of body?.data ?? []) {
          const labels = Array.isArray(row.content_classification_labels) ? row.content_classification_labels : [];
          const plain = labels.flatMap((l) => (typeof l === "string" ? [LABEL_WORDS.get(l) ?? l.slice(0, 80)] : [])).slice(0, 10);
          if (typeof row.broadcaster_id === "string") words.set(row.broadcaster_id, plain);
        }
      } catch (err) {
        log.info("could not ask Twitch for channels' content labels", { error: err });
        break;
      }
    }
    for (const list of lists) for (const c of list) c.labels = words.get(c.id) ?? [];
  }

  async function suggestions(): Promise<RaidSuggestions> {
    const me = deps.channel();
    if (!me) return { ok: false, reason: NOT_SIGNED_IN, feature: null };
    let info: ChannelRow | undefined;
    let own: StreamRow | undefined;
    try {
      const [channel, stream] = await Promise.all([read<ChannelRow>("channels", { broadcaster_id: me.id }), streamsOf([me.id])]);
      info = channel?.data?.[0] ?? undefined;
      own = stream.get(me.id);
    } catch (err) {
      return problem(err, "your channel's details");
    }
    const mine: Mine = { id: me.id, gameId: str(info?.game_id, 64), tags: tagsOf(info?.tags) };
    const myViewers = own && typeof own.viewer_count === "number" && own.viewer_count >= 0 ? Math.round(own.viewer_count) : null;
    const language = str(info?.broadcaster_language, 8);

    let following: RaidList;
    try {
      const body = await read<StreamRow>("streams/followed", { user_id: me.id, first: RAID_LIMITS.followingShown }, "raids");
      const channels = (body?.data ?? []).flatMap((row) => card(row, mine) ?? []).filter((c) => c.id !== me.id);
      following = { ok: true, channels: rankFollowing(channels).slice(0, RAID_LIMITS.followingShown) };
    } catch (err) {
      following = problem(err, "the channels you follow");
    }

    let similar: RaidList = { ok: true, channels: [] };
    if (mine.gameId) {
      try {
        const followed = new Set(following.ok ? following.channels.map((c) => c.id) : []);
        const pool: RaidChannel[] = [];
        let after: string | undefined;
        for (let page = 0; page < SIMILAR_PAGES; page++) {
          const body = await read<StreamRow>("streams", {
            game_id: mine.gameId,
            ...(language && language !== "other" ? { language } : {}),
            type: "live",
            first: 100,
            after,
          });
          for (const row of body?.data ?? []) {
            const c = card(row, mine);
            if (c && c.id !== me.id && !followed.has(c.id) && !pool.some((p) => p.id === c.id)) pool.push(c);
          }
          after = typeof body?.pagination?.cursor === "string" && body.pagination.cursor ? body.pagination.cursor : undefined;
          if (!after) break;
        }
        similar = { ok: true, channels: rankSimilar(pool, myViewers) };
      } catch (err) {
        similar = problem(err, "similar streams");
      }
    }

    // Favourites and raided channels that are live now: one request, as each list holds at most 50.
    const kept = state();
    const ids = [...new Set([...kept.favourites.map((f) => f.id), ...kept.history.map((h) => h.to.id)])].filter((id) => TWITCH_ID.test(id)).slice(0, 100);
    let favourites: RaidList;
    let history: RaidList;
    try {
      const live = await streamsOf(ids);
      const cards = (wanted: readonly string[]): RaidChannel[] => wanted.flatMap((id) => (live.has(id) ? (card(live.get(id)!, mine) ?? []) : []));
      favourites = { ok: true, channels: cards(kept.favourites.map((f) => f.id)) };
      history = { ok: true, channels: cards([...new Set(kept.history.map((h) => h.to.id))]) };
    } catch (err) {
      favourites = history = problem(err, "which of your favourites are live");
    }

    await addLabels([following, similar, favourites, history].flatMap((l) => (l.ok ? [l.channels] : [])));
    if (deps.channel()?.id !== me.id) return { ok: false, reason: SWITCHED, feature: null };
    return {
      ok: true,
      me: { live: own !== undefined, viewers: myViewers, game: str(info?.game_name) || str(own?.game_name), language },
      following,
      similar,
      favourites,
      history,
      at: now(),
    };
  }

  async function search(query: string): Promise<RaidSearchResult> {
    const me = deps.channel();
    if (!me) return { ok: false, reason: NOT_SIGNED_IN, feature: null };
    // Without the "@" a name is often copied with, as rankSearch looks for the exact one below.
    const words = query
      .trim()
      .replace(/^@\s*(?=.)/, "")
      .slice(0, RAID_LIMITS.queryMax);
    let channels: RaidChannel[];
    try {
      const body = await read<SearchRow>("search/channels", { query: words, live_only: "true", first: RAID_LIMITS.searchShown });
      const ids = (body?.data ?? []).flatMap((row) =>
        row.is_live === true && typeof row.id === "string" && TWITCH_ID.test(row.id) && row.id !== me.id ? [row.id] : [],
      );
      // Search Channels has no viewer count: Get Streams gives it, and leaves out a stream that has just ended.
      const live = await streamsOf([...new Set(ids)]);
      channels = ids.flatMap((id) => (live.has(id) ? (card(live.get(id)!, null) ?? []) : []));
    } catch (err) {
      return problem(err, "search results");
    }
    await addLabels([channels]);
    if (deps.channel()?.id !== me.id) return { ok: false, reason: SWITCHED, feature: null };
    return { ok: true, query: words, channels: rankSearch(channels, words).slice(0, RAID_LIMITS.searchShown) };
  }

  // ---------- favourites ----------

  async function favourite(channel: TwitchUserRef, on: boolean): Promise<RaidsState> {
    const me = deps.channel();
    if (!me) throw new IpcMethodError("unavailable", NOT_SIGNED_IN);
    if (!TWITCH_ID.test(channel.id)) throw new IpcMethodError("bad_request", "That is not a Twitch channel.");
    const mine = store().favourites.filter((f) => f.channel === me.id);
    const has = mine.some((f) => f.id === channel.id);
    if (on && !has && mine.length >= RAID_LIMITS.favouritesMax) throw new IpcMethodError("bad_request", FAVOURITES_FULL);
    if (on !== has)
      await save((s) => {
        const others = s.favourites.filter((f) => !(f.channel === me.id && f.id === channel.id));
        if (!on) return { ...s, favourites: others };
        const added: RaidsStore["favourites"][number] = { channel: me.id, id: channel.id, login: channel.login, name: channel.name, at: now() };
        // The store holds a few channels' favourites; another channel's oldest go first, never this one's.
        const all = [added, ...others];
        while (all.length > RAID_LIMITS.favouritesMax * 4) {
          const at = all
            .map((f, i) => [f, i] as const)
            .filter(([f]) => f.channel !== me.id)
            .sort((a, b) => a[0].at - b[0].at)[0]?.[1];
          if (at === undefined) break;
          all.splice(at, 1);
        }
        return { ...s, favourites: all };
      });
    return state();
  }

  // ---------- the raid in progress and the raids sent ----------

  /** Keeps each channel's newest raids, and the store's size. */
  function trimmed(history: readonly Sent[]): Sent[] {
    const sorted = [...history].sort((a, b) => b.at - a.at);
    const count = new Map<string, number>();
    return sorted
      .filter((h) => {
        const n = (count.get(h.channel) ?? 0) + 1;
        count.set(h.channel, n);
        return n <= RAID_LIMITS.historyMax;
      })
      .slice(0, RAID_LIMITS.historyMax * 4);
  }

  const lineOf = (p: Pending, outcome: RaidOutcome, viewers: number | null): Sent => ({
    id: p.id,
    channel: p.channel,
    to: p.to,
    at: p.startedAt,
    game: p.game,
    viewers: outcome === "sent" ? viewers : null,
    outcome,
  });

  /** Ends the raid in progress `id` (if it still is) as a line in the raids sent. */
  async function finish(id: string, outcome: RaidOutcome, viewers: number | null): Promise<void> {
    await save((s) => (s.pending?.id === id ? { ...s, pending: null, history: trimmed([lineOf(s.pending, outcome, viewers), ...s.history]) } : s));
    arm();
  }

  /** The countdown's end: Twitch said nothing (RAID_GRACE_MS after its 90 seconds), so it is "unknown". */
  function arm(): void {
    cancelTimer?.();
    cancelTimer = null;
    const p = store().pending;
    if (!p || !started) return;
    const id = p.id;
    cancelTimer = deps.schedule(
      () => {
        cancelTimer = null;
        void finish(id, "unknown", null).catch((err: unknown) => log.warn("could not note the raid's end", { error: err }));
      },
      Math.max(0, p.endsAt + RAID_GRACE_MS - now()),
    );
  }

  /** Fills in the raided channel's category, on the raid in progress or its line, by id. Never throws. */
  async function noteGame(id: string, to: string): Promise<void> {
    try {
      const body = await read<ChannelRow>("channels", { broadcaster_id: to });
      const game = str(body?.data?.[0]?.game_name);
      if (!game) return;
      await save((s) => {
        if (s.pending?.id === id) return { ...s, pending: { ...s.pending, game } };
        if (!s.history.some((h) => h.id === id && h.game === "")) return s;
        return { ...s, history: s.history.map((h) => (h.id === id ? { ...h, game } : h)) };
      });
    } catch (err) {
      log.info("could not ask Twitch for the raided channel's category", { error: err });
    }
  }

  async function startRaid(params: RaidStartParams): Promise<RaidStartResult> {
    if (deps.rehearsal.active()) throw new IpcMethodError("unavailable", REHEARSAL_REFUSAL);
    const me = deps.channel();
    const result = await deps.manage.start(params);
    // Twitch took it: whatever has happened since, the raid is this channel's and its countdown runs.
    if (!me) return result;
    const at = now();
    const id = newId();
    await save((s) => {
      // Twitch keeps one raid waiting: one noted here that hasn't ended was cancelled on Twitch, or has gone unheard.
      const earlier = s.pending ? [lineOf(s.pending, "unknown", null)] : [];
      return {
        ...s,
        pending: { id, channel: me.id, to: result.to, startedAt: at, endsAt: at + COUNTDOWN_MS, game: "" },
        history: earlier.length > 0 ? trimmed([...earlier, ...s.history]) : s.history,
      };
    });
    arm();
    void noteGame(id, result.to.id);
    log.info("raid started", { to: result.to.login });
    return result;
  }

  async function cancel(): Promise<null> {
    const me = deps.channel()?.id ?? null;
    try {
      await deps.manage.cancel();
    } catch (err) {
      // Twitch has none waiting: it went, or was cancelled on Twitch. Either way the countdown is over.
      const p = store().pending;
      if (err instanceof IpcMethodError && err.message === NO_RAID_WAITING && p && p.channel === me) await finish(p.id, "unknown", null);
      throw err;
    }
    const p = store().pending;
    if (p && p.channel === me) await finish(p.id, "cancelled", null);
    return null;
  }

  /** Twitch's word that this channel's raid went (channel.raid with from_broadcaster_user_id). */
  async function onRaidOut(to: TwitchUserRef, viewers: number): Promise<void> {
    const me = deps.channel()?.id;
    if (!me) return;
    const s = store();
    if (s.pending && s.pending.channel === me && s.pending.to.id === to.id) return finish(s.pending.id, "sent", viewers);
    const late = s.history.find((h) => h.channel === me && h.to.id === to.id && h.outcome === "unknown" && now() - h.at <= COUNTDOWN_MS + LATE_EVENT_MS);
    if (late) {
      await save((n) => ({ ...n, history: n.history.map((h) => (h.id === late.id ? { ...h, outcome: "sent", viewers } : h)) }));
      return;
    }
    // A raid started on Twitch's own page; one noted here for another channel can't still be waiting.
    if (s.pending && s.pending.channel === me) await finish(s.pending.id, "unknown", null);
    const id = newId();
    await save((n) => ({ ...n, history: trimmed([{ id, channel: me, to, at: now(), game: "", viewers, outcome: "sent" }, ...n.history]) }));
    void noteGame(id, to.id);
  }

  return {
    start() {
      if (started) return;
      started = true;
      // A raid whose countdown ended while ShowSteward was closed is noted; one still running is waited for.
      arm();
      cleanups.push(
        deps.settings.subscribe(raidsArea, () => publish()),
        deps.bus.subscribe(
          (event, meta) => {
            if (meta.test || meta.rehearsal) return;
            const p = event.payload as { user?: { id?: unknown; login?: unknown; displayName?: unknown }; viewers?: unknown };
            const id = str(p.user?.id, 64);
            if (!TWITCH_ID.test(id)) return;
            const login = str(p.user?.login, 64);
            const viewers = typeof p.viewers === "number" && p.viewers >= 0 ? Math.round(p.viewers) : 0;
            void onRaidOut({ id, login, name: str(p.user?.displayName, 64) || login }, viewers).catch((err: unknown) =>
              log.warn("could not note a raid that went", { error: err }),
            );
          },
          { types: ["twitch.raid.outgoing"] },
        ),
      );
      if (deps.watchChannel) cleanups.push(deps.watchChannel(() => publish()));
    },
    stop() {
      started = false;
      cancelTimer?.();
      cancelTimer = null;
      for (const undo of cleanups.splice(0)) undo();
    },
    state,
    subscribe(listener) {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },
    suggestions,
    search,
    favourite,
    startRaid,
    cancel,
    preview,
  };
}
