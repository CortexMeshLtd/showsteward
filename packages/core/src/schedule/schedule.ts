/**
 * The Twitch schedule (D-44, S-40, S-41, O-24; decision record 56).
 *
 * - Twitch sends no event when a schedule changes, so it is read when ShowSteward starts, when its page
 *   opens, after each change, and every half hour, or every few minutes after a move that nobody could be
 *   sure of. A read covers last night to the week after next, and further when the next stream is further
 *   away; other weeks are read when the page turns to them.
 * - Everything else (which stream is next or due, whether a holiday is on) is worked out again each
 *   minute from what was read, so it turns over at midnight and after the PC has slept.
 * - A change is done when it has been read back. Changes wait for each other.
 */
import {
  addDays,
  instantOf,
  mondayOf,
  NEXT_STREAM_VARIABLE,
  NEXT_STREAM_WIDGET,
  nextStreamText,
  SCHEDULE_DUE_MS,
  SCHEDULE_LIMITS,
  wallTime,
  withLive,
  withFilledText,
  type NextStreamOnStream,
  type PlayerState,
  type ScheduleForm,
  type ScheduleOwnHoliday,
  type ScheduleResult,
  type ScheduleState,
  type ScheduleStream,
  type ScheduleWeek,
  type StreamCategory,
} from "@showsteward/protocol";
import type { HelixClient } from "../helix/index.js";
import { systemSchedule, type Clock, type Logger, type Schedule } from "../ports/index.js";
import type { Settings } from "../settings/index.js";
import { scheduleArea } from "./area.js";
import { createScheduleChanges, SCHEDULE_SURE_MS } from "./changes.js";
import { createScheduleLinks, sameSlot, slotIn } from "./links.js";
import { endOf, holidayDays, nextOf, type LastLive } from "./next.js";
import { NOT_SIGNED_IN, problemOf, ScheduleProblem } from "./problems.js";
import { createScheduleApi, type Holiday, type Segment } from "./twitch.js";

export const SCHEDULE_READ_EVERY_MS = 30 * 60_000;
export const SCHEDULE_RETRY_MS = 5 * 60_000;
const MINUTE = 60_000;
const DAY = 24 * 60 * MINUTE;
const WEEK = 7 * DAY;
/** Never more requests than this for one read: 200 streams. */
const MAX_PAGES = 8;

export interface TwitchScheduleDeps {
  helix: Pick<HelixClient, "request">;
  broadcasterId: () => string | null;
  hasFeature: (feature: "schedule" | "stream-info") => boolean;
  /** Get Users' broadcaster_type; null while it isn't known. */
  broadcasterType: () => "affiliate" | "partner" | "" | null;
  settings: Pick<Settings, "get" | "update">;
  /** Whether the channel is live; null while that isn't known. */
  live: () => boolean | null;
  /** When this channel's last stream began, the one that runs now included. */
  lastStream: (channel: string) => number | null;
  /** What Twitch shows for the channel now, as last heard. */
  channel: () => { title: string; category: StreamCategory | null } | null;
  streamInfo: { refresh(): Promise<void>; save(params: { title?: string; categoryId?: string }): Promise<unknown> };
  shows: { ids: () => readonly string[]; pickDue: (showId: string) => void };
  /** The computer's time zone. */
  zone: () => string;
  clock: Clock;
  logger: Logger;
  schedule?: Schedule;
}

/** What !schedule answers with. */
export type ForChat =
  | { kind: "unknown" }
  | { kind: "none"; holidayUntil: string | null }
  | { kind: "stream"; when: string; title: string; game: string; holidayUntil: string | null };

export interface TwitchSchedule {
  state(): ScheduleState;
  subscribe(listener: (state: ScheduleState) => void): () => void;
  start(): () => void;
  /** Something it goes by has changed: sign-in, permissions, live or not, the title, the running orders. */
  changed(): void;
  refresh(): Promise<ScheduleResult>;
  /** Throws a ScheduleProblem when Twitch can't be read. */
  week(monday: string): Promise<ScheduleWeek>;
  add(form: ScheduleForm): Promise<ScheduleResult>;
  /** `move`: the streamer said yes to a weekly stream being taken off and added again. */
  change(was: ScheduleStream, form: ScheduleForm, move: boolean): Promise<ScheduleResult>;
  cancel(id: string, startsAt: number): Promise<ScheduleResult>;
  remove(was: ScheduleStream): Promise<ScheduleResult>;
  setHoliday(days: { from: string; until: string } | null): Promise<ScheduleResult>;
  useDue(startsAt: number): Promise<ScheduleResult>;
  putBack(back: boolean): Promise<ScheduleResult>;
  /** {next_stream}. */
  variables(): Record<string, string>;
  forChat(): ForChat;
  /** The overlay state with the Next stream widget and {next_stream} in text filled in. */
  withNextStream(state: PlayerState): PlayerState;
  /** The next stream as widgets get it (the end credits' last card, O-26); null when nothing is on the schedule. */
  nextOnStream(): NextStreamOnStream | null;
}

export function createTwitchSchedule(deps: TwitchScheduleDeps): TwitchSchedule {
  const log = deps.logger.child("schedule");
  const later = deps.schedule ?? systemSchedule;
  const now = (): number => deps.clock.now().getTime();
  const api = createScheduleApi(deps.helix);
  const listeners = new Set<(state: ScheduleState) => void>();

  /** Whose schedule this is; null while nobody is signed in. */
  let channel: string | null = null;
  let segments: Segment[] = [];
  /** What `segments` holds all of: from, and up to but not including. */
  let covers = { from: 0, until: 0 };
  let holiday: Holiday | null = null;
  /** How far Twitch's clock was ahead of this computer's at the last read. */
  let ahead = 0;
  let readAt: number | null = null;
  let triedAt = 0;
  let problem: string | null = null;
  let revision = 0;
  let holidayOffTriedAt: number | null = null;
  let dueAsked: number | null = null;
  let pickedNow: string | null = null;
  /** Reads are numbered, so an answer that comes late never replaces a newer one's. */
  let asked = 0;
  let newest = 0;
  let reading: Promise<boolean> | null = null;
  let sent = "";

  const lastLive = (): LastLive | null => {
    const startedAt = channel === null ? null : deps.lastStream(channel);
    return startedAt === null ? null : { startedAt, liveNow: deps.live() === true };
  };
  const slotOf = slotIn(deps.zone);
  const links = createScheduleLinks({ settings: deps.settings, channel: () => channel, segments: () => segments, slotOf, now });

  // ------------------------------------------------------------ what windows see

  function canCancel(s: Segment): boolean {
    const left = s.startsAt - (now() + ahead);
    if (s.cancelled || left <= 0) return false;
    if (!s.weekly) return true;
    // Twitch cancels only the next one by its own clock, whichever it is told: never one that may begin before it is asked.
    if (left <= MINUTE) return false;
    // While one of the series is on, "the next" could be that one.
    const slot = slotOf(s);
    return s.startsAt - now() < WEEK && !segments.some((o) => o.weekly && o.startsAt < s.startsAt && endOf(o) > now() && sameSlot(slotOf(o), slot));
  }
  function viewOf(s: Segment): ScheduleStream {
    const show = links.of(s)?.show ?? null;
    return { ...s, canCancel: canCancel(s), show: show !== null && deps.shows.ids().includes(show) ? show : null };
  }

  const next = (): Segment | null => nextOf(segments, holiday, lastLive(), now());
  const holidayNow = (): string | null => {
    const days = holidayDays(holiday, deps.zone(), now());
    return days?.now ? days.until : null;
  };

  function offerFor(s: Segment): NonNullable<ScheduleState["due"]>["offer"] {
    const shown = deps.channel();
    if (!shown) return null;
    const title = s.title !== "" && s.title !== shown.title;
    const category = s.category !== null && s.category.id !== shown.category?.id;
    if (!title && !category) return null;
    return { title: title ? shown.title : null, category: category ? (shown.category?.name ?? "") : null };
  }

  function state(): ScheduleState {
    const type = deps.broadcasterType();
    const upcoming = next();
    const due = upcoming && deps.live() === false && upcoming.startsAt - SCHEDULE_DUE_MS <= now() ? upcoming : null;
    return {
      status: channel === null ? "signed-out" : readAt !== null ? "ready" : problem !== null ? "failed" : "reading",
      problem,
      revision,
      readAt,
      zone: deps.zone(),
      canChange: channel !== null && deps.hasFeature("schedule"),
      canOneOff: type === null ? null : type !== "",
      any: segments.some((s) => endOf(s) > now()),
      next: upcoming && viewOf(upcoming),
      due: due && { stream: viewOf(due), offer: offerFor(due) },
      holiday: holidayDays(holiday, deps.zone(), now()),
      lost: changes.lost(),
    };
  }

  /** Picks the due stream's show, once for each stream: one the streamer picks after that stays. */
  function pickShow(due: ScheduleState["due"]): void {
    const show = due?.stream.show;
    if (!due || !show || channel === null) return;
    const { startsAt } = due.stream;
    const key = `${channel} ${startsAt} ${show}`;
    const before = deps.settings.get(scheduleArea).picked;
    if (pickedNow === key || (before && `${before.channel} ${before.startsAt} ${before.show}` === key)) return;
    pickedNow = key;
    const picked = { channel, startsAt, show };
    void deps.settings
      .update(scheduleArea, (s) => ({ ...s, picked }))
      .catch((err: unknown) => log.warn("could not note which running order was picked", { error: err }));
    log.info("picked the running order for a stream that is due");
    deps.shows.pickDue(show);
  }

  function emit(): void {
    const is = state();
    const due = is.due?.stream.startsAt ?? null;
    if (due !== dueAsked) {
      dueAsked = due;
      // What Twitch shows may not have been looked at for hours.
      if (due !== null) void deps.streamInfo.refresh().then(emit, () => undefined);
    }
    pickShow(is.due);
    const words = JSON.stringify(is);
    if (words === sent) return;
    sent = words;
    for (const listener of [...listeners]) listener(is);
  }

  // ------------------------------------------------------------ reading

  function forget(id: string | null): void {
    channel = id;
    newest = ++asked;
    reading = null;
    segments = [];
    covers = { from: 0, until: 0 };
    holiday = null;
    readAt = null;
    problem = null;
    holidayOffTriedAt = null;
    changes.forget();
    revision++;
  }

  const inOrder = (list: readonly Segment[]): Segment[] => [...new Map(list.map((s) => [s.id, s])).values()].sort((a, b) => a.startsAt - b.startsAt);

  const ownHoliday = (): ScheduleOwnHoliday | undefined => deps.settings.get(scheduleArea).holidays.find((h) => h.channel === channel);
  /** A holiday ShowSteward set that was ended or changed on Twitch's own site since. Right after it was set Twitch may not show it yet. */
  async function followHoliday(): Promise<void> {
    const own = ownHoliday();
    if (!own || now() - own.setAt < SCHEDULE_SURE_MS || (holiday && Math.abs(holiday.endsAt - own.endsAt) < 60 * MINUTE)) return;
    await deps.settings.update(scheduleArea, (s) => ({ ...s, holidays: s.holidays.filter((h) => h.channel !== own.channel) }));
  }

  /** What is on the schedule around a moment: from the last read, or one of its own when that didn't go so far. */
  async function around(startsAt: number): Promise<readonly Segment[] | null> {
    if (startsAt >= covers.from && startsAt < covers.until) return segments;
    const mine = channel;
    if (mine === null) return null;
    try {
      const got = await api.read(mine, startsAt - 1_000, () => true, 1);
      return mine === channel ? inOrder(got.segments) : null;
    } catch (err) {
      log.warn("could not read a later part of the schedule", { error: err instanceof Error ? err.message : String(err) });
      return null;
    }
  }

  /** Reads it from Twitch now. False when it couldn't. */
  async function readNow(): Promise<boolean> {
    const mine = channel;
    if (mine === null) return false;
    const turn = ++asked;
    const began = now();
    const zone = deps.zone();
    const monday = mondayOf(wallTime(now(), zone).date);
    // Last night's stream may still be running on Monday morning.
    const from = Math.min(instantOf(monday, "00:00", zone), now() - DAY);
    const until = instantOf(addDays(monday, 14), "00:00", zone);
    triedAt = now();
    try {
      const got = await api.read(
        mine,
        from,
        (so) => (so.segments.at(-1)?.startsAt ?? 0) >= until && nextOf(so.segments, so.holiday, lastLive(), now()) !== null,
        MAX_PAGES,
      );
      if (mine !== channel) return false;
      if (turn < newest) return true;
      newest = turn;
      segments = inOrder(got.segments);
      covers = { from, until: got.whole ? Number.MAX_SAFE_INTEGER : (segments.at(-1)?.startsAt ?? from) };
      const own = got.empty ? ownHoliday() : undefined;
      holiday = own ? { startsAt: own.startsAt, endsAt: own.endsAt } : got.holiday;
      readAt = now();
      ahead = got.sentAt === null ? 0 : got.sentAt - readAt;
      problem = null;
      revision++;
      try {
        await links.follow();
        await followHoliday();
        await changes.lookForLost(began);
      } catch (err) {
        log.warn("could not save what goes with the schedule", { error: err });
      }
      emit();
      return true;
    } catch (err) {
      if (mine !== channel || turn < newest) return false;
      problem = problemOf(err, "say what is on your schedule").message;
      log.warn("could not read the schedule", { error: err instanceof Error ? err.message : String(err) });
      emit();
      return false;
    }
  }

  /** One read for everybody who asks while it is on its way. */
  function read(): Promise<boolean> {
    if (reading) return reading;
    const mine = readNow().finally(() => {
      if (reading === mine) reading = null;
    });
    reading = mine;
    return mine;
  }

  const changes = createScheduleChanges({
    api,
    settings: deps.settings,
    links,
    slotOf,
    channel: () => channel,
    segments: () => segments,
    around,
    holiday: () => holiday,
    view: { canCancel, state },
    readNow,
    emit,
    hasFeature: deps.hasFeature,
    broadcasterType: deps.broadcasterType,
    saveStreamInfo: (params) => deps.streamInfo.save(params),
    zone: deps.zone,
    now,
    later,
    log,
  });

  /** The day after a holiday, if it is still the one that is on. */
  function endHoliday(): void {
    if (!holiday || now() < holiday.endsAt || !deps.hasFeature("schedule")) return;
    if (holidayOffTriedAt !== null && now() - holidayOffTriedAt < SCHEDULE_READ_EVERY_MS) return;
    holidayOffTriedAt = now();
    void changes.endHoliday(holiday.endsAt);
  }

  function tick(): void {
    const every = problem === null && !changes.watching() ? SCHEDULE_READ_EVERY_MS : SCHEDULE_RETRY_MS;
    if (channel !== null && !changes.busy() && now() - triedAt >= every) void read();
    endHoliday();
    emit();
  }

  function changed(): void {
    const id = deps.broadcasterId();
    if (id !== channel) {
      forget(id);
      if (id !== null) void read();
    }
    emit();
  }

  // ------------------------------------------------------------ on the overlay and in chat

  function onStream(): NextStreamOnStream | null {
    const s = next();
    return s && { startsAt: s.startsAt, title: s.title, category: s.category?.name ?? "", zone: deps.zone(), holidayUntil: holidayNow() };
  }
  const variables = (): Record<string, string> => {
    const s = next();
    return { [NEXT_STREAM_VARIABLE]: s ? nextStreamText(s.startsAt, deps.zone()) : "" };
  };
  const HOLE = `{${NEXT_STREAM_VARIABLE}}`;

  return {
    state,
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },

    start() {
      let cancel: (() => void) | null = null;
      // On the minute, so a day turns over at midnight and a stream is due on time.
      const plan = (): void => {
        cancel = later(
          () => {
            plan();
            tick();
          },
          MINUTE - (now() % MINUTE),
        );
      };
      plan();
      changed();
      return () => {
        cancel?.();
        forget(null);
      };
    },

    changed,

    async refresh() {
      const why = channel === null ? NOT_SIGNED_IN : (await read()) ? null : (problem ?? "Twitch could not be read. Try again in a moment.");
      return why === null ? changes.done() : changes.refused(new ScheduleProblem(why));
    },

    async week(monday) {
      const mine = channel;
      if (mine === null) throw new ScheduleProblem(NOT_SIGNED_IN);
      if (readAt === null) await read();
      const zone = deps.zone();
      const from = instantOf(monday, "00:00", zone);
      const until = instantOf(addDays(monday, 7), "00:00", zone);
      const as = revision;
      let list = segments;
      if (from < covers.from || until > covers.until) {
        try {
          // A second before: Twitch doesn't say whether a stream at that very moment counts.
          list = inOrder((await api.read(mine, from - 1_000, (so) => (so.segments.at(-1)?.startsAt ?? 0) >= until, MAX_PAGES)).segments);
        } catch (err) {
          throw problemOf(err, "say what is on your schedule");
        }
        if (mine !== channel) throw new ScheduleProblem("Another channel is signed in now.");
      }
      const streams = list.filter((s) => s.startsAt >= from && s.startsAt < until).slice(0, SCHEDULE_LIMITS.inOneWeek);
      return { monday, revision: as, streams: streams.map(viewOf) };
    },

    add: changes.add,
    change: changes.change,
    cancel: changes.cancel,
    remove: changes.remove,
    setHoliday: changes.setHoliday,
    useDue: changes.useDue,
    putBack: changes.putBack,
    variables,
    nextOnStream: onStream,

    forChat() {
      if (readAt === null) return { kind: "unknown" };
      const s = next();
      if (!s) return { kind: "none", holidayUntil: holidayNow() };
      return { kind: "stream", when: nextStreamText(s.startsAt, deps.zone()), title: s.title, game: s.category?.name ?? "", holidayUntil: holidayNow() };
    },

    withNextStream(player) {
      const filled = withFilledText(player, HOLE, (t) => t.replaceAll(HOLE, variables()[NEXT_STREAM_VARIABLE] ?? ""));
      return withLive(filled, NEXT_STREAM_WIDGET, () => ({ next: onStream() }));
    },
  };
}
