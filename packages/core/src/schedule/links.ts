/**
 * Which running order goes with which stream (S-41 "Running order to use").
 *
 * A stream is found by the ids it had at the last read, else by its day, time and title, as Twitch gives
 * each week of a weekly stream an id of its own and doesn't say what they share.
 */
import { SCHEDULE_MAX_IDS, SCHEDULE_MAX_LINKS, wallTime, type ScheduleLink } from "@showsteward/protocol";
import type { Settings } from "../settings/index.js";
import { scheduleArea } from "./area.js";
import { endOf } from "./next.js";
import type { Segment } from "./twitch.js";

const HOUR = 60 * 60_000;
const DAY = 24 * HOUR;
const WEEK = 7 * DAY;
/** The note about a stream that has not been on the schedule for this long goes. */
const FORGET_MS = 60 * DAY;

/** A stream's place in the week, or in the year for a one-off. */
export interface Slot {
  readonly weekly: boolean;
  readonly weekday: number;
  readonly date: string;
  readonly time: string;
  readonly title: string;
}

export const slotIn =
  (zone: () => string) =>
  (s: Pick<Segment, "weekly" | "startsAt" | "title">): Slot => ({ weekly: s.weekly, title: s.title, ...wallTime(s.startsAt, zone()) });

export const sameSlot = (a: Slot, b: Slot): boolean =>
  a.weekly === b.weekly && a.time === b.time && (a.weekly ? a.weekday === b.weekday : a.date === b.date) && a.title === b.title;

/**
 * `later` is a weekly stream's next one after `s`. Twitch keeps a weekly stream at its hour in the time zone
 * it was made in, so where only one zone's clocks change it comes an hour earlier or later here.
 */
const isWeekAfter = (s: Segment, later: Segment): boolean =>
  later.weekly && later.title === s.title && endOf(later) - later.startsAt === endOf(s) - s.startsAt && Math.abs(later.startsAt - s.startsAt - WEEK) <= HOUR;

export interface ScheduleLinks {
  of(s: Segment): ScheduleLink | undefined;
  /** The running order for the stream at `at`, in place of what it had there, and before as `was`. */
  set(at: Slot, show: string | null, was?: Segment): Promise<void>;
  /** After a read: each note follows its stream to the ids, day, time and title it has now. */
  follow(): Promise<void>;
}

export function createScheduleLinks(deps: {
  settings: Pick<Settings, "get" | "update">;
  channel: () => string | null;
  segments: () => readonly Segment[];
  slotOf: (s: Pick<Segment, "weekly" | "startsAt" | "title">) => Slot;
  now: () => number;
}): ScheduleLinks {
  const { settings, slotOf, now } = deps;
  const all = (): readonly ScheduleLink[] => settings.get(scheduleArea).links;

  function of(s: Segment): ScheduleLink | undefined {
    const mine = all().filter((l) => l.channel === deps.channel());
    return mine.find((l) => l.ids.includes(s.id)) ?? mine.find((l) => sameSlot(l, slotOf(s)));
  }

  /** A one-off further ahead than was read. */
  const isToCome = (l: ScheduleLink): boolean => !l.weekly && l.date >= slotOf({ weekly: false, startsAt: now(), title: "" }).date;

  /** Whether `s` is the next one of the weekly stream `before`: another an hour off counts only when none is at the same hour. */
  const isNext = (all: readonly Segment[], before: Segment | undefined, s: Segment): boolean =>
    before !== undefined && before.weekly && isWeekAfter(before, s) && !all.some((o) => isWeekAfter(before, o) && sameSlot(slotOf(o), slotOf(before)));

  function follow(l: ScheduleLink): ScheduleLink | null {
    if (l.channel !== deps.channel()) return l;
    const all = deps.segments();
    const byId = all.filter((s) => l.ids.includes(s.id)).at(-1);
    const slot: Slot = byId ? slotOf(byId) : l;
    const found: Segment[] = [];
    for (const s of all) if (l.ids.includes(s.id) || sameSlot(slotOf(s), slot) || isNext(all, found.at(-1), s)) found.push(s);
    const last = found.at(-1);
    if (!last) return now() - l.seenAt > FORGET_MS && !isToCome(l) ? null : l;
    const { weekly, weekday, date, time, title } = slotOf(last);
    const ids = found.slice(-SCHEDULE_MAX_IDS).map((s) => s.id);
    return { ...l, weekly, weekday, date, time, title, ids, seenAt: now() - l.seenAt > DAY ? now() : l.seenAt };
  }

  return {
    of,

    async set(at, show, was) {
      const channel = deps.channel();
      if (channel === null) return;
      const before = was && of(was);
      const goes = (l: ScheduleLink): boolean => l.channel === channel && (sameSlot(l, at) || (before !== undefined && sameSlot(l, before)));
      if (show === null && !all().some(goes)) return;
      const { weekly, weekday, date, time, title } = at;
      // Its ids too: it can get another title or time on Twitch's own site before the next read.
      const ids = deps
        .segments()
        .filter((s) => sameSlot(slotOf(s), at))
        .slice(-SCHEDULE_MAX_IDS)
        .map((s) => s.id);
      const made = show === null ? [] : [{ channel, show, weekly, weekday, date, time, title, ids, seenAt: now() }];
      await settings.update(scheduleArea, (s) => ({ ...s, links: [...s.links.filter((l) => !goes(l)), ...made].slice(-SCHEDULE_MAX_LINKS) }));
    },

    async follow() {
      const next = all().map(follow);
      if (JSON.stringify(next) !== JSON.stringify(all()))
        await settings.update(scheduleArea, (s) => ({ ...s, links: s.links.map(follow).filter((l) => l !== null) }));
    },
  };
}
