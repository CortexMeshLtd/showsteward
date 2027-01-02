/**
 * Recaps (S-45) and who is in the end credits (O-26), Core side (decision record 58).
 *
 * - A record of the stream starts when it goes live, and is kept in "recap-now", so a restart keeps it.
 *   Who chats, and how many alerts and commands there were, wait up to a minute to be saved (a raid brings hundreds of
 *   names at once); the rest is saved as it happens, so a crash loses no follower, sub, raid or money.
 *   It counts only while the stream is live, and only real events: tests never, and a rehearsal's
 *   pretend audience goes into the end credits while it runs and is thrown away at its end.
 * - Coming back within 10 minutes (stream status says it is the same stream) carries on the same
 *   record. When the stream ends, its recap goes in the list at once (and leaves it while the stream is
 *   back on). "Your recap is ready" is said in the windows and as a Windows message when the streamer
 *   ended it (OBS says its stream stopped), or else once it can't come back: a drop is not the end.
 * - Discord is told (`onFinished`) once, 10 minutes after the end, when it can't come back any more, or
 *   as the next stream begins; not when it was posted already (Post to Discord) or is on its way, and not
 *   when the stream ended over an hour before (ShowSteward was closed): Activity says so instead.
 * - When chat goes wild a marker is put on Twitch (if switched on), at most one in 5 minutes, never
 *   during a rehearsal. Chat bots (the list Regulars leaves out) are neither in the credits nor counted.
 * - With no past stream on Twitch for any part of it (past streams switched off, most likely), the recap
 *   gives the times alone. Twitch is asked as it ends and again when it can't come back.
 * - The list keeps recaps for the time chosen; a deleted recap is gone from this computer, with the names
 *   the record of the stream kept for the end credits.
 */
import { randomBytes } from "node:crypto";
import {
  RECAP_LIMITS,
  RECAP_WILD,
  pastStreamGoneAt,
  recapLength,
  recapSegmentAt,
  STREAM_TOP_LIMITS,
  type EndCreditsOnStream,
  type Recap,
  type RecapEntry,
  type RecapForDiscord,
  type RecapNow,
  type RecapSettings,
  type RecapsResult,
  type RecapsState,
  type RecapWatchResult,
  recapTooOld,
  type ShowsState,
  type StreamEvent,
} from "@showsteward/protocol";
import { personOf, type DeliveryMeta, type EventBus, type EventPerson } from "../engine/index.js";
import type { HelixClient } from "../helix/index.js";
import type { Clock, Logger, Schedule } from "../ports/index.js";
import type { Rehearsal } from "../rehearsal/index.js";
import { unsavedWords, useThenSay, type AreaStatus, type Settings } from "../settings/index.js";
import type { LastStream, StreamStatusState } from "../stream-status/index.js";
import { recapNowArea, recapsArea, recapSettingsArea } from "./area.js";
import {
  countEvent,
  countMarker,
  countPart,
  countTrack,
  countWelcome,
  countWild,
  creditsOf,
  forDiscord,
  minutesOnAir,
  newRecord,
  RECAP_EVENTS,
  recapOf,
} from "./record.js";
import { pastStreamOf, pastStreamThere, pastStreamUrl, readPastStreams } from "./twitch.js";
import { createWildWatch } from "./wild.js";

/** How often the viewers, the title and the category are read while live. */
export const SAMPLE_MS = 60_000;

/** The end credits are told of new people at most this often: each telling sends the overlay out again. */
export const CREDITS_MS = 1_000;

const MARKER_NOTE = "Chat went wild";
/** A stream that drops for less than this is the same stream (stream status decides; this is when it can't come back). */
const SAME_STREAM_MS = STREAM_TOP_LIMITS.sameStreamMs;
/** Discord isn't told by itself of a stream that ended longer ago than this: "thanks for watching" a day later reads as tonight's. */
export const LATE_POST_MS = 60 * 60_000;

export interface RecapsDeps {
  /** Open, with recapsArea, recapNowArea and recapSettingsArea registered. */
  settings: Settings;
  bus: Pick<EventBus, "subscribe">;
  /** Stream status: whether it is live, and the stream it is (the same one back after a drop keeps `since`). */
  stream: { state(): StreamStatusState; subscribe(listener: (state: StreamStatusState) => void): () => void; last(): LastStream | null };
  viewers: () => number | null;
  title: () => string | null;
  category: () => string | null;
  shows: { state(): ShowsState; subscribe(listener: (state: ShowsState) => void): () => void };
  /** What plays on stream now (viewers hear it), or null. */
  music: { now(): { key: string; title: string; artist: string } | null; subscribe(listener: () => void): () => void };
  /**
   * S-01's last stream line: an alert played on stream (not a test, nor a reading after one), and one of the streamer's
   * own commands used (a real run, not a test or a replay). Counted only while live and not rehearsing.
   */
  plays?: { onAlert(listener: () => void): () => void; onCommand(listener: () => void): () => void };
  /** Markers: ShowSteward's own, and the streamer's being made. `add` throws stream info's errors. */
  markers: { add(note: string): Promise<unknown>; onMarker(listener: (marker: { note: string; at: number }) => void): () => void };
  /** The streamer, their bot account and well-known chat bots, as Regulars leaves them out: not in the credits, and not counted as chat. */
  neverCounted: (person: EventPerson) => boolean;
  /** A line in Activity: a recap that wasn't posted to Discord. */
  note: (text: string) => void;
  helix: Pick<HelixClient, "request">;
  rehearsal: Rehearsal;
  /** A Windows (or macOS) message. */
  notify: (title: string, text: string) => void;
  /** A name as it may be shown in public (family friendly), for Discord. */
  publicName: (name: string) => string;
  /**
   * Discord (S-47), once it is joined: whether a recap can be posted, whether the recap's switch posts it by itself,
   * posting it by hand (on its way, not arrived: `posted` is called when Discord takes it), and the recaps on their way.
   */
  discord?: {
    ready(): boolean;
    autoPosts(): boolean;
    postRecap(recap: RecapForDiscord, recapId: string): Promise<void>;
    waiting(): readonly string[];
  };
  clock: Clock;
  schedule: Schedule;
  logger: Logger;
  newId?: () => string;
}

export interface Recaps {
  start(): void;
  /** Saves what waited too (flush); settings.flush() then puts it on disk. */
  stop(): void;
  /** Saves what waited for the next minute, now. */
  flush(): void;
  state(): RecapsState;
  /** After every change of state(). */
  subscribe(listener: (state: RecapsState) => void): () => void;
  read(id: string): Recap | null;
  saveSettings(patch: Partial<RecapSettings>): Promise<RecapsResult>;
  remove(id: string): Promise<RecapsResult>;
  /** "Your recap is ready" was opened or closed. */
  seen(id: string): Promise<RecapsResult>;
  watch(id: string, at: number): Promise<RecapWatchResult>;
  /** Post to Discord. Refused while it is on its way, and for one posted already unless `again` (the streamer was asked). */
  postToDiscord(id: string, options?: { again?: boolean }): Promise<RecapsResult>;
  /** Discord took a recap's post, by itself or by hand. */
  posted(id: string, at: number): void;
  /** The end credits now: the rehearsal's pretend people while one runs. */
  credits(): EndCreditsOnStream;
  /** S-O24's preview: this stream's people, or null before the first stream. */
  creditsForPage(): EndCreditsOnStream | null;
  /** After each change of credits(). */
  onCredits(listener: () => void): () => void;
  /** Discord's recap (F): once for each stream, when it can't come back any more, unless posted already. With the recap's id. */
  onFinished(listener: (recap: RecapForDiscord, id: string) => void): () => void;
  /** Raid welcome (B): "You welcomed them" on that raid's moment: the raid by that name that came at `at`. */
  welcomed(raid: { name: string; at: number }): void;
  /** Discord was set up or taken away: the state says so. */
  discordChanged(): void;
}

const newRecapId = (): string => `rc-${randomBytes(6).toString("hex")}`;
const entryOf = (r: Recap): RecapEntry => ({
  id: r.id,
  startedAt: r.startedAt,
  endedAt: r.endedAt,
  minutes: r.minutes,
  followers: r.followers,
  alerts: r.alerts ?? null,
  commands: r.commands ?? null,
});
const readyWords = (r: Recap): string => `${recapLength(r.minutes)}, ${r.followers.toLocaleString("en-GB")} new follower${r.followers === 1 ? "" : "s"}`;
/** "Friday 18 December". */
const dayOf = (ms: number): string => new Date(ms).toLocaleDateString("en-GB", { weekday: "long", day: "numeric", month: "long" }).replace(",", "");
/** The settings store's states that mean the recaps can't be saved; typed, so a misspelt one doesn't build. */
const UNREADABLE: readonly AreaStatus["state"][] = ["unreadable"];
const NEWER: readonly AreaStatus["state"][] = ["too-new"];
/** The record of a stream that is on now. */
const openOf = (r: RecapNow | null): RecapNow | null => (r !== null && r.segments.at(-1)?.endedAt === null ? r : null);
const isOpen = (r: RecapNow | null): boolean => openOf(r) !== null;
const endOf = (r: RecapNow): number => r.segments.at(-1)?.endedAt ?? r.since;
/** A deleted recap's record: the stream's times and nothing about anybody, and never put back in the list or posted. */
const forgotten = (r: RecapNow): RecapNow => ({
  ...newRecord(r.id, r.channel, r.since),
  segments: r.segments,
  seenAt: r.seenAt,
  archived: r.archived,
  finished: true,
  told: true,
});

export function createRecaps(deps: RecapsDeps): Recaps {
  const log = deps.logger.child("recaps");
  const { settings } = deps;
  const now = (): number => deps.clock.now().getTime();
  const newId = deps.newId ?? newRecapId;
  const wild = createWildWatch();
  const listeners = new Set<(state: RecapsState) => void>();
  const creditListeners = new Set<() => void>();
  const finishedListeners = new Set<(recap: RecapForDiscord, id: string) => void>();
  const stops: (() => void)[] = [];
  let finishTimer: (() => void) | null = null;
  let sampleTimer: (() => void) | null = null;
  let creditsTimer: (() => void) | null = null;
  /** The record with what waits to be saved (the next sample at the latest), or null when all of it is saved. */
  let held: RecapNow | null = null;
  /** The rehearsal's own record: what its pretend audience did, for the end credits only. */
  let pretend: RecapNow | null = null;
  let wasLive = false;
  /** When ShowSteward began to hear this stream's chat: "wild" isn't judged on minutes it didn't hear. */
  let listeningSince = 0;
  /** When OBS last said its stream stopped (the streamer ended it), while it hasn't started again. */
  let obsStoppedAt: number | null = null;

  const record = (): RecapNow | null => held ?? settings.get(recapNowArea).now;
  const kept = () => settings.get(recapsArea);
  const prefs = (): RecapSettings => settings.get(recapSettingsArea);
  const inState = (states: readonly AreaStatus["state"][]): boolean => [recapsArea, recapNowArea].some((area) => states.includes(settings.status(area).state));

  function state(): RecapsState {
    const { recaps, ready } = kept();
    // A stream back on air after a drop isn't over: its recap is in the list again when it ends.
    const on = openOf(record())?.id;
    const list = recaps.filter((r) => r.id !== on);
    const shown = ready ? list.find((r) => r.id === ready) : undefined;
    const waiting = deps.discord?.waiting() ?? [];
    return {
      recaps: list.map(entryOf),
      ready: shown ? entryOf(shown) : null,
      live: isOpen(record()),
      settings: prefs(),
      discord: deps.discord?.ready() ?? false,
      sending: list.filter((r) => waiting.includes(r.id)).map((r) => r.id),
      unreadable: inState(UNREADABLE),
      newer: inState(NEWER),
    };
  }

  function emit(): void {
    const s = state();
    for (const listener of [...listeners]) {
      try {
        listener(s);
      } catch (err) {
        log.error("a recaps listener failed", { error: err });
      }
    }
  }

  /** Saves the record, with what was held; the same object saves nothing. */
  function save(next: RecapNow | null): void {
    if (next !== record()) write(next);
  }

  function write(next: RecapNow | null): void {
    const before = held;
    const was = settings.get(recapNowArea);
    held = null;
    settings.set(recapNowArea, { now: next }).catch((err: unknown) => log.warn("could not save this stream's recap so far", { error: err }));
    // Refused outright (it isn't one the settings take): what was held before it still waits.
    if (settings.get(recapNowArea) === was) held = before;
  }

  /** Keeps a change in memory until the next save: for what comes many times a minute, and is no loss in a crash. */
  function hold(next: RecapNow): void {
    if (next !== record()) held = next;
  }

  function flush(): void {
    if (held) write(held);
  }

  /** Puts a recap in the list, newest first, in place of the one with its id, kept to the most kept in the same save; then old ones go. */
  async function keep(recap: Recap, ready: boolean): Promise<void> {
    const { recaps, ready: was } = kept();
    const others = recaps.filter((r) => r.id !== recap.id);
    const all = [recap, ...others].sort((a, b) => b.startedAt - a.startedAt);
    const list = all.slice(0, RECAP_LIMITS.recaps);
    const shown = ready ? recap.id : was;
    const next = { recaps: list, ready: list.some((r) => r.id === shown) ? shown : null };
    // One let go to keep within the most kept is gone from this computer, as prune lets them go.
    await (list.length < all.length ? settings.setAndForget(recapsArea, next) : settings.set(recapsArea, next));
    await prune();
  }

  /** Drops recaps older than "Keep recaps for", and past the most kept. Gone from this computer. */
  async function prune(): Promise<void> {
    const { keep: keepFor } = prefs();
    const { recaps, ready } = kept();
    const list = recaps.filter((r) => !recapTooOld(r, keepFor, now())).slice(0, RECAP_LIMITS.recaps);
    if (list.length === recaps.length) return;
    await settings.setAndForget(recapsArea, { recaps: list, ready: list.some((r) => r.id === ready) ? ready : null });
    log.info("old recaps let go", { count: recaps.length - list.length });
  }

  // ------------------------------------------------------------ the stream starting and ending

  function syncPart(r: RecapNow, at: number): RecapNow {
    const running = deps.shows.state().running;
    if (!running) return countPart(r, null, at);
    const show = deps.shows.state().shows.find((s) => s.show.id === running.show)?.show;
    const part = show?.parts.find((p) => p.id === running.part);
    return countPart(r, part ? { id: part.id, name: part.name, plannedMinutes: part.minutes } : null, at);
  }

  function sample(): void {
    sampleTimer?.();
    sampleTimer = null;
    const r = openOf(record());
    if (!r) return;
    const viewers = deps.viewers();
    const live = deps.stream.state().state === "live";
    const title = deps.title()?.slice(0, RECAP_LIMITS.title) ?? "";
    const category = deps.category()?.slice(0, RECAP_LIMITS.category) ?? "";
    save({
      ...r,
      viewers:
        viewers === null || !live ? r.viewers : { most: Math.max(r.viewers.most ?? 0, viewers), sum: r.viewers.sum + viewers, count: r.viewers.count + 1 },
      seenAt: live ? now() : r.seenAt,
      title: title || r.title,
      category: category || r.category,
    });
    sampleTimer = deps.schedule(sample, SAMPLE_MS);
  }

  function started(): void {
    const last = deps.stream.last();
    if (!last) return;
    const at = now();
    let r = record();
    if (r && r.channel === last.channel && r.since === last.since) {
      if (isOpen(r)) return sample();
      // Back after a drop: the same recap carries on, and "ready" waits for its real end.
      wild.clear();
      r = {
        ...r,
        segments: [...r.segments, { startedAt: last.startedAt, endedAt: null, video: null }].slice(-RECAP_LIMITS.segments),
        archived: false,
        told: false,
      };
      save(syncPart(r, at));
      if (kept().ready === r.id) unready();
    } else {
      if (r) void finish(r, { closing: true });
      wild.clear();
      save(syncPart(newRecord(newId(), last.channel, last.since), at));
      log.info("a new stream's recap begins");
      // A new stream: the last one's "Your recap is ready" is over.
      if (kept().ready !== null) unready();
    }
    finishTimer?.();
    finishTimer = null;
    tellCredits();
    sample();
    emit();
  }

  function unready(): void {
    void settings.set(recapsArea, { ...kept(), ready: null }).catch((err: unknown) => log.warn("could not take the message away", { error: err }));
  }

  /** The streamer ended it: OBS said its stream stopped during the part of the stream that has just ended. */
  const endedByStreamer = (r: RecapNow): boolean => obsStoppedAt !== null && obsStoppedAt >= r.segments.at(-1)!.startedAt;

  /** It ended at `endedAt`: the recap goes in the list. It is said to be ready now if the streamer ended it, or else once it can't come back. */
  async function ended(endedAt: number): Promise<void> {
    const open = openOf(record());
    if (!open) return;
    sampleTimer?.();
    sampleTimer = null;
    const closed = syncPart({ ...open, segments: open.segments.map((s, i, all) => (i === all.length - 1 ? { ...s, endedAt } : s)) }, endedAt);
    const r = countPart(closed, null, endedAt);
    save(r);
    emit();
    await archive(r, endedByStreamer(r));
    scheduleFinish();
  }

  /**
   * The recap of a stream that has ended, with its past streams on Twitch if they can be found, in the list. Asked again
   * (once it can't come back) while a part has none; a recap deleted meanwhile is not put back.
   */
  async function archive(r: RecapNow, ready: boolean): Promise<void> {
    let withVideos = r;
    if (r.segments.some((s) => s.video === null)) {
      try {
        const list = await readPastStreams(deps.helix, r.channel);
        const segments = r.segments.map((s) => (s.video ? s : { ...s, video: pastStreamOf(list, s.startedAt) }));
        // Twitch has no past stream for any part of it: past streams are switched off, most likely.
        withVideos = { ...r, segments, noPastStreams: segments.every((s) => s.video === null) };
      } catch (err) {
        log.info("could not ask Twitch for the past stream yet", { error: err instanceof Error ? err.message : String(err) });
      }
    }
    // After the wait: back on air, it isn't over; deleted, it stays deleted.
    const current = record();
    if (current?.id === r.id && isOpen(current)) return;
    const before = findRecap(r.id);
    if (r.archived && !before) return;
    const recap: Recap = { ...recapOf(withVideos, endOf(withVideos), endOf(withVideos)), postedAt: before?.postedAt ?? null };
    try {
      await keep(recap, ready);
    } catch (err) {
      log.warn("could not put the recap in the list; it stays with the stream and is tried again", { error: err });
      return;
    }
    const latest = record();
    if (latest?.id === r.id)
      save({ ...latest, segments: withVideos.segments, noPastStreams: withVideos.noPastStreams, archived: true, told: latest.told || ready });
    emit();
    if (ready) deps.notify("Your recap is ready", readyWords(recap));
  }

  /** "Your recap is ready", for a recap already in the list. */
  async function sayReady(id: string): Promise<void> {
    const recap = findRecap(id);
    if (!recap) return;
    try {
      await settings.set(recapsArea, { ...kept(), ready: id });
    } catch (err) {
      log.warn("could not say the recap is ready", { error: err });
      return;
    }
    const r = record();
    if (r?.id === id) save({ ...r, told: true });
    deps.notify("Your recap is ready", readyWords(recap));
  }

  function scheduleFinish(): void {
    finishTimer?.();
    finishTimer = null;
    const r = record();
    if (!r || r.finished || isOpen(r)) return;
    finishTimer = deps.schedule(
      () => {
        finishTimer = null;
        const now = record();
        if (now && !isOpen(now)) void finish(now, { closing: false });
      },
      Math.max(0, endOf(r) + SAME_STREAM_MS - now()),
    );
  }

  /**
   * The stream can't come back now: it is said to be ready if it wasn't, and Discord is told, once. `closing`: a new
   * stream is taking its place, so it isn't said to be ready now.
   */
  async function finish(r: RecapNow, how: { closing: boolean }): Promise<void> {
    let done = r;
    if (isOpen(done)) {
      // A new stream began without this one's end being heard (ShowSteward was closed, or the end was missed).
      const end = Math.max(done.seenAt, done.segments.at(-1)!.startedAt);
      done = countPart({ ...done, segments: done.segments.map((s, i, all) => (i === all.length - 1 ? { ...s, endedAt: end } : s)) }, null, end);
    }
    if (done.finished) return;
    if (!done.archived || done.segments.some((s) => s.video === null)) await archive(done, false);
    const told = record()?.id === done.id ? record()!.told : done.told;
    if (!how.closing && !told) await sayReady(done.id);
    if (record()?.id === done.id) save({ ...record()!, finished: true });
    const recap = findRecap(done.id);
    if (!recap) return;
    // Posted by hand already, or on its way: not again.
    if (recap.postedAt !== null || deps.discord?.waiting().includes(recap.id) === true) return;
    if (now() - recap.endedAt > LATE_POST_MS) {
      log.info("a recap was not posted to Discord: the stream ended too long ago");
      if (deps.discord?.ready() && deps.discord.autoPosts())
        deps.note(`The recap of ${dayOf(recap.startedAt)} wasn't posted to Discord because ShowSteward was closed. Post it from Recaps.`);
      return;
    }
    const post = forDiscord(recap, deps.publicName);
    for (const listener of [...finishedListeners]) {
      try {
        listener(post, recap.id);
      } catch (err) {
        log.error("a recaps listener failed", { error: err });
      }
    }
  }

  /** ShowSteward was closed when it ended, or the end was missed: it ended when it was last known to be on. */
  function onStatus(s: StreamStatusState): void {
    const before = wasLive;
    wasLive = s.state === "live";
    // Straight from live to offline, stream.ended is on its way with the time it ended. From not knowing, it isn't.
    if (s.state !== "offline" || before) return;
    const r = openOf(record());
    if (!r) return;
    const last = deps.stream.last();
    const at = last && last.channel === r.channel && last.since === r.since ? Math.max(last.endedAt ?? last.seenAt, r.seenAt) : r.seenAt;
    void ended(Math.max(at, r.segments.at(-1)!.startedAt));
  }

  // ------------------------------------------------------------ what happens on stream

  /** Once for everybody who came in the last second. */
  function tellCreditsSoon(): void {
    creditsTimer ??= deps.schedule(tellCredits, CREDITS_MS);
  }

  function tellCredits(): void {
    creditsTimer?.();
    creditsTimer = null;
    for (const listener of [...creditListeners]) {
      try {
        listener();
      } catch (err) {
        log.error("an end credits listener failed", { error: err });
      }
    }
  }

  function onEvent(event: StreamEvent, meta: DeliveryMeta): void {
    if (meta.test) return;
    if (event.type === "obs.stream.started" || event.type === "obs.stream.stopped") {
      if (!meta.rehearsal) obsStreaming(event.type === "obs.stream.started");
      return;
    }
    if (event.type === "chat.message") {
      const person = personOf(event);
      if (person && deps.neverCounted(person)) return;
    }
    if (event.type === "stream.started") {
      if (!meta.rehearsal) started();
      return;
    }
    if (event.type === "stream.ended") {
      if (!meta.rehearsal) void ended(Math.max(event.timestamp, record()?.segments.at(-1)?.startedAt ?? 0));
      return;
    }
    const at = now();
    if (meta.rehearsal || deps.rehearsal.active()) {
      // Seen and heard as real, and kept nowhere.
      if (!pretend) return;
      const next = countEvent(pretend, event, at);
      if (next.credits !== pretend.credits) {
        pretend = next;
        tellCreditsSoon();
      } else pretend = next;
      return;
    }
    const r = openOf(record());
    if (!r || event.timestamp < r.since - 60_000) return;
    let next = countEvent(r, event, at);
    if (event.type === "chat.message") next = chatLine(next, event, at);
    if (next === r) return;
    // Somebody new in chat, or a wild minute growing, can wait; a wild minute that begins, and every other event, can't.
    if (event.type === "chat.message" && next.lastWildAt === r.lastWildAt) hold(next);
    else save(next);
    if (next.credits !== r.credits) tellCreditsSoon();
  }

  /** One more alert played, or command used. A record that wasn't counting from its start stays as it is (null). */
  function countPlay(kind: "alerts" | "commands"): void {
    if (deps.rehearsal.active()) return;
    const r = openOf(record());
    const was = r?.[kind];
    if (!r || was === null || was === undefined) return;
    hold(kind === "alerts" ? { ...r, alerts: was + 1 } : { ...r, commands: was + 1 });
  }

  function chatLine(r: RecapNow, event: StreamEvent, at: number): RecapNow {
    const p = event.payload as { user?: { id?: unknown; roles?: unknown }; text?: unknown; fromShowSteward?: unknown };
    if (p.fromShowSteward === true || typeof p.user?.id !== "string" || typeof p.text !== "string") return r;
    if (Array.isArray(p.user.roles) && p.user.roles.includes("broadcaster")) return r;
    const busy = wild.line({ at, who: p.user.id, text: p.text }, Math.max(r.segments.at(-1)!.startedAt, listeningSince));
    if (!busy) return r;
    const { record: next, isNew } = countWild(r, busy, RECAP_WILD.apartMs);
    if (isNew) {
      log.info("chat went wild", { times: busy.times });
      if (prefs().wildMarker && deps.stream.state().state === "live") void putMarker();
    }
    return next;
  }

  /**
   * Twitch's refusal is only logged: its 404 means "not live" or "past streams are switched off", so it says nothing
   * for sure about the recap (whether Twitch has the past stream is asked as it ends).
   */
  async function putMarker(): Promise<void> {
    if (deps.rehearsal.active()) return;
    try {
      await deps.markers.add(MARKER_NOTE);
    } catch (err) {
      log.warn("could not put a marker where chat went wild", { error: err });
    }
  }

  /** OBS started or stopped its stream. Stopped after Twitch's end was heard: the streamer ended it, so the recap is ready. */
  function obsStreaming(on: boolean): void {
    obsStoppedAt = on ? null : now();
    if (on) return;
    const r = record();
    if (r && !isOpen(r) && r.archived && !r.told && !r.finished && endedByStreamer(r)) void sayReady(r.id);
  }

  // ------------------------------------------------------------ what windows ask

  const result = (ok: true | string): RecapsResult => (ok === true ? { ok: true, state: state() } : { ok: false, state: state(), reason: ok });
  const findRecap = (id: string): Recap | null => kept().recaps.find((r) => r.id === id) ?? null;
  const GONE = "That recap isn't here any more.";

  return {
    start() {
      if (stops.length > 0) return;
      stops.push(
        deps.bus.subscribe(onEvent, { types: ["stream.started", "stream.ended", "obs.stream.started", "obs.stream.stopped", ...RECAP_EVENTS] }),
        deps.stream.subscribe(onStatus),
        deps.shows.subscribe(() => {
          const r = openOf(record());
          if (r) save(syncPart(r, now()));
        }),
        deps.music.subscribe(() => {
          const track = deps.music.now();
          if (!track || deps.rehearsal.active()) return;
          const r = openOf(record());
          if (!r) return;
          const next = countTrack(r, track);
          if (next === r) return;
          save(next);
          tellCreditsSoon();
        }),
        deps.markers.onMarker(({ note, at }) => {
          const r = openOf(record());
          if (r && !deps.rehearsal.active()) save(countMarker(r, note, at));
        }),
        ...(deps.plays ? [deps.plays.onAlert(() => countPlay("alerts")), deps.plays.onCommand(() => countPlay("commands"))] : []),
        deps.rehearsal.subscribe((on) => {
          pretend = on ? newRecord("rc-rehearsal", "rehearsal", now()) : null;
          tellCredits();
        }),
        // Saved here, or put in its place from outside: nothing held is newer.
        settings.subscribe(recapNowArea, () => void (held = null)),
        settings.subscribe(recapsArea, () => emit()),
        settings.subscribe(recapSettingsArea, () => emit()),
      );
      listeningSince = now();
      // Ended while ShowSteward was closed: in the list now, and said to be ready once it can't come back (at once, mostly).
      const r = record();
      if (r && !isOpen(r) && !r.archived && !r.finished) void archive(r, false).then(scheduleFinish);
      else scheduleFinish();
      if (isOpen(r)) sample();
      void prune().catch((err: unknown) => log.warn("could not let old recaps go", { error: err }));
    },

    stop() {
      flush();
      for (const stop of stops.splice(0)) stop();
      finishTimer?.();
      sampleTimer?.();
      creditsTimer?.();
      finishTimer = sampleTimer = creditsTimer = null;
      wasLive = false;
    },

    flush,
    state,
    subscribe(listener) {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },

    read: findRecap,

    async saveSettings(patch) {
      const next = { ...prefs(), ...patch };
      try {
        await useThenSay(settings.set(recapSettingsArea, next), () => (patch.keep === undefined ? undefined : prune()));
      } catch (err) {
        log.warn("could not save the recap settings", { error: err });
        return result(unsavedWords(err) ?? "The settings could not be saved. Try again.");
      }
      return result(true);
    },

    async remove(id) {
      const { recaps, ready } = kept();
      if (!recaps.some((r) => r.id === id)) return result(GONE);
      try {
        await settings.setAndForget(recapsArea, { recaps: recaps.filter((r) => r.id !== id), ready: ready === id ? null : ready });
        // The record it was made from (kept for the end credits until the next stream) goes too, with its backup.
        const r = record();
        if (r?.id === id) await settings.setAndForget(recapNowArea, { now: forgotten(r) });
      } catch (err) {
        log.warn("could not delete a recap", { error: err });
        return result("The recap could not be deleted. Try again.");
      }
      return result(true);
    },

    async seen(id) {
      const k = kept();
      if (k.ready !== id) return result(true);
      try {
        await settings.set(recapsArea, { ...k, ready: null });
      } catch (err) {
        log.warn("could not take the message away", { error: err });
        return result(unsavedWords(err) ?? "That could not be saved. Try again.");
      }
      return result(true);
    },

    async watch(id, at) {
      const recap = findRecap(id);
      if (!recap) return { ok: false, reason: GONE, gone: false };
      if (pastStreamGoneAt(recap, at)) return { ok: false, reason: "Twitch has deleted this past stream.", gone: true };
      const segment = recapSegmentAt(recap, at);
      let video = segment.video;
      if (!video) {
        try {
          video = pastStreamOf(await readPastStreams(deps.helix, recap.channel), segment.startedAt);
        } catch (err) {
          log.info("could not ask Twitch for a past stream", { error: err instanceof Error ? err.message : String(err) });
          return { ok: false, reason: "Twitch could not be asked. Try again in a moment.", gone: false };
        }
        if (!video) return { ok: false, reason: "Twitch has no past stream for this. Past streams may be switched off.", gone: false };
      }
      let there: boolean;
      try {
        there = await pastStreamThere(deps.helix, video);
      } catch (err) {
        log.info("could not ask Twitch whether a past stream is there", { error: err instanceof Error ? err.message : String(err) });
        return { ok: false, reason: "Twitch could not be asked. Try again in a moment.", gone: false };
      }
      // After the wait: it may have been deleted meanwhile.
      const still = findRecap(id);
      if (still) {
        const segments = still.segments.map((s) => (s.startedAt === segment.startedAt ? { ...s, video, ...(there ? {} : { gone: true }) } : s));
        const changed: Recap = { ...still, segments, pastStreamGone: segments.every((s) => s.gone), noPastStreams: false };
        if (JSON.stringify(changed) !== JSON.stringify(still))
          await keep(changed, false).catch((err: unknown) => log.warn("could not save what Twitch said about the past stream", { error: err }));
      }
      if (!there) return { ok: false, reason: "Twitch has deleted this past stream.", gone: true };
      return { ok: true, url: pastStreamUrl(video, at - segment.startedAt) };
    },

    async postToDiscord(id, options = {}) {
      const recap = findRecap(id);
      if (!recap) return result(GONE);
      if (!deps.discord?.ready()) return result("Set up Discord first, in Integrations.");
      if (deps.rehearsal.active()) return result("Nothing goes to Discord while you rehearse. End the rehearsal first.");
      if (deps.discord.waiting().includes(id)) return result("It is on its way to Discord already.");
      if (recap.postedAt !== null && options.again !== true) return result("It was posted to Discord already.");
      try {
        await deps.discord.postRecap(forDiscord(recap, deps.publicName), id);
      } catch (err) {
        return result(err instanceof Error && err.message ? err.message.slice(0, 300) : "Discord did not take it. Try again in a moment.");
      }
      return result(true);
    },

    posted(id, at) {
      const recap = findRecap(id);
      if (!recap) return;
      void keep({ ...recap, postedAt: at }, false).catch((err: unknown) => log.warn("could not note that the recap was posted", { error: err }));
    },

    credits: () => creditsOf(deps.rehearsal.active() && pretend ? pretend : record()),
    creditsForPage: () => {
      const r = deps.rehearsal.active() && pretend ? pretend : record();
      return r ? creditsOf(r) : null;
    },
    onCredits(listener) {
      creditListeners.add(listener);
      return () => void creditListeners.delete(listener);
    },
    onFinished(listener) {
      finishedListeners.add(listener);
      return () => void finishedListeners.delete(listener);
    },
    welcomed(raid) {
      const r = record();
      if (!r || deps.rehearsal.active()) return;
      save(countWelcome(r, raid.name, raid.at));
    },
    discordChanged: emit,
  };
}

export { minutesOnAir };
