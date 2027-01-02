/**
 * Changing the Twitch schedule (S-40, S-41; decision record 56). One change at a time; each is read back
 * before it counts as done.
 *
 * Moving a weekly stream means adding it again and deleting the old one. It is added first, so the old one
 * is there until the new one is. Where the two times overlap Twitch may refuse that, so the old one goes
 * first: it is written down before, and put back if the new one can't be added. If that fails as well, the
 * page offers it ("Put it back"), also after a restart. The note goes only when it is certain that the
 * stream is on the schedule, the old way or the new.
 */
import {
  addDays,
  instantOf,
  longDate,
  mondayOf,
  nextWeekly,
  SCHEDULE_LIMITS,
  SCHEDULE_MAX_CHANNELS,
  wallTime,
  weekdayName,
  weeklyOverlap,
  type ScheduleForm,
  type ScheduleMoving,
  type ScheduleResult,
  type ScheduleState,
  type ScheduleStream,
} from "@showsteward/protocol";
import type { Logger, Schedule } from "../ports/index.js";
import { unsavedWords, type Settings } from "../settings/index.js";
import { scheduleArea } from "./area.js";
import { sameSlot, type ScheduleLinks, type Slot } from "./links.js";
import { endOf, holidayDays } from "./next.js";
import {
  GONE,
  GONE_BY,
  isGone,
  isUnsure,
  LENGTH_WORDS,
  minutesOf,
  NOT_SIGNED_IN,
  ONE_OFF_WORDS,
  overlapWords,
  problemOf,
  ScheduleProblem,
  TITLE_WORDS,
} from "./problems.js";
import type { Holiday, ScheduleApi, Segment, SegmentFields } from "./twitch.js";

/** Twitch can show a change a moment after it took it. */
export const SCHEDULE_SETTLE_MS = 2_000;
/** Until this long after a change, Twitch can still carry it out, or show the schedule as it was before. */
export const SCHEDULE_SURE_MS = 5 * 60_000;
/** For how long the schedule is read more often after a move that nobody could be sure of. */
const WATCH_MS = 60 * 60_000;
const WEEK = 7 * 24 * 60 * 60_000;

const NOT_YET = "Twitch took the change but doesn't show it yet. Press Read again in a moment.";
const NOT_READ = "ShowSteward could not read your schedule from Twitch, so nothing was changed. Try again in a moment.";
const NOT_LINKED = "It is on Twitch, but ShowSteward could not save which running order goes with it. Open it and choose that again.";
const PERMISSION = "Twitch has to allow ShowSteward to change your schedule first.";

export interface ScheduleChangesDeps {
  api: ScheduleApi;
  settings: Pick<Settings, "get" | "update">;
  links: ScheduleLinks;
  slotOf: (s: Pick<Segment, "weekly" | "startsAt" | "title">) => Slot;
  channel: () => string | null;
  /** What was last read, in order. */
  segments: () => readonly Segment[];
  /** What is on the schedule around a moment, also one further ahead than was read. Null when it couldn't be read. */
  around: (startsAt: number) => Promise<readonly Segment[] | null>;
  holiday: () => Holiday | null;
  view: { canCancel: (s: Segment) => boolean; state: () => ScheduleState };
  readNow: () => Promise<boolean>;
  emit: () => void;
  hasFeature: (feature: "schedule" | "stream-info") => boolean;
  broadcasterType: () => "affiliate" | "partner" | "" | null;
  saveStreamInfo: (params: { title?: string; categoryId?: string }) => Promise<unknown>;
  zone: () => string;
  now: () => number;
  later: Schedule;
  log: Logger;
}

type List = readonly Segment[];
type Ids = ReadonlySet<string>;
type Seen = "seen" | "not-seen" | "unread";
/** Where a weekly stream is, what it is called there and its running order. Made anew it has new ids, so that is all it is known by. */
type Place = ScheduleMoving["to"];
interface Add {
  startsAt: number;
  minutes: number;
  title: string;
  categoryId: string;
  weekly: boolean;
}

const together = (...said: (string | null)[]): string | null => said.filter((w) => w !== null).join(" ") || null;

export function createScheduleChanges(deps: ScheduleChangesDeps) {
  const { api, settings, links, slotOf, segments, around, readNow, zone, now, log } = deps;
  let queue: Promise<unknown> = Promise.resolve();
  let waiting = 0;
  /** The channel the change now running was asked for. */
  let acting: string | null = null;
  /** A weekly stream is between the two places. */
  let moving = false;
  let lost = false;
  /** A week is waiting to be cancelled again. */
  let cancelling = false;

  const wait = (ms: number): Promise<void> => new Promise((resolve) => deps.later(resolve, ms));
  const words = (err: unknown): string => (err instanceof Error ? err.message : String(err));
  const noted = (): ScheduleMoving | null => settings.get(scheduleArea).moving.find((m) => m.channel === deps.channel()) ?? null;

  const done = (note: string | null = null): ScheduleResult => ({ ok: true, state: deps.view.state(), note });
  const refused = (err: ScheduleProblem, asksToMove = false): ScheduleResult => ({
    ok: false,
    state: deps.view.state(),
    reason: err.message,
    field: err.field,
    feature: err.feature,
    asksToMove,
  });
  const noteFor = (found: Seen): string | null => (found === "seen" ? null : NOT_YET);

  const sameChannel = (): boolean => deps.channel() === acting;
  /** The channel this change is for. Another one signed in meanwhile ends it. */
  function who(): string {
    const id = deps.channel();
    if (id === null) throw new ScheduleProblem(NOT_SIGNED_IN);
    if (!sameChannel()) throw new ScheduleProblem("Another channel is signed in now, so this was stopped.");
    return id;
  }
  function mayChange(): void {
    if (!deps.hasFeature("schedule")) throw new ScheduleProblem(PERMISSION, null, "schedule");
  }

  function inTurn(what: string, run: () => Promise<ScheduleResult>): Promise<ScheduleResult> {
    const asked = deps.channel();
    waiting++;
    const mine = queue.then(async (): Promise<ScheduleResult> => {
      acting = asked;
      let answer: ScheduleResult;
      try {
        who();
        answer = await run();
      } catch (err) {
        if (!(err instanceof ScheduleProblem)) log.warn("the schedule was not changed", { what, error: words(err) });
        answer = refused(problemOf(err, what));
      }
      waiting--;
      deps.emit();
      return { ...answer, state: deps.view.state() };
    });
    queue = mine;
    return mine;
  }

  /** Which running order goes with a stream that is on Twitch by now: what to say when that could not be saved. */
  async function link(at: Slot, show: string | null, was?: Segment): Promise<string | null> {
    if (!sameChannel()) return NOT_LINKED;
    try {
      await links.set(at, show, was);
      return null;
    } catch (err) {
      log.warn("could not save which running order goes with a stream", { error: words(err) });
      return unsavedWords(err) ?? NOT_LINKED;
    }
  }

  /**
   * Reads until Twitch shows a change, twice at most. "unread": it could not be read. `at`: when the stream
   * starts, as a one-off can be further ahead than was read.
   */
  async function seen(shows: (list: List) => boolean, at?: number): Promise<Seen> {
    for (let tries = 0; tries < 2; tries++) {
      if (tries > 0) await wait(SCHEDULE_SETTLE_MS);
      const list = !(await readNow()) ? null : at === undefined ? segments() : await around(at);
      if (!list || !sameChannel()) return "unread";
      if (shows(list)) return "seen";
    }
    return "not-seen";
  }
  const idsOf = (list: List): Ids => new Set(list.map((s) => s.id));
  /** Shows the stream that was added, and not one that was there before. */
  const shows =
    (add: Add, before: Ids) =>
    (list: List): boolean =>
      list.some((s) => s.startsAt === add.startsAt && s.weekly === add.weekly && s.title === add.title && !before.has(s.id));
  const weeklyOn = (list: List, at: Pick<Place, "weekday" | "time">): Segment | undefined =>
    list.find((s) => {
      const is = slotOf(s);
      return s.weekly && s.startsAt > now() && is.weekday === at.weekday && is.time === at.time;
    });
  const isAt = (list: List, at: Place): boolean => weeklyOn(list, at)?.title === at.title;
  /** What a stream can run into: all but itself, and of the weekly ones only the weeks near now, as later ones can be at another hour. */
  const othersThan = (self?: Slot): Segment[] => segments().filter((s) => !(self && sameSlot(slotOf(s), self)) && !(s.weekly && s.startsAt > now() + WEEK));

  /** Opened on a week that has begun or gone by: a weekly stream is changed through its next one, as Twitch no longer knows the others. */
  function stillToCome<T extends Segment>(was: T): T {
    if (!was.weekly || was.startsAt > now()) return was;
    const next = segments().find((s) => s.startsAt > now() && sameSlot(slotOf(s), slotOf(was)));
    return next ? { ...was, id: next.id, startsAt: next.startsAt, endsAt: next.endsAt } : was;
  }

  /** The form, checked against what Twitch says it takes. */
  function wanted(form: ScheduleForm): { title: string; startsAt: number; slot: Slot } {
    const title = form.title.replace(/\s+/g, " ").trim();
    if ([...title].length > SCHEDULE_LIMITS.title) throw new ScheduleProblem(TITLE_WORDS, "title");
    if (form.minutes < SCHEDULE_LIMITS.minMinutes || form.minutes > SCHEDULE_LIMITS.maxMinutes) throw new ScheduleProblem(LENGTH_WORDS, "length");
    const startsAt = form.weekly ? nextWeekly(form.weekday, form.time, zone(), now()) : instantOf(form.date, form.time, zone());
    return { title, startsAt, slot: slotOf({ weekly: form.weekly, startsAt, title }) };
  }

  /**
   * Adds a stream, and answers with it as Twitch made it when Twitch said so. When Twitch doesn't answer, what it
   * shows says whether it did. `before`: what was there. `settling`: one was just taken off, which Twitch can
   * still have in the way, so a refusal is tried once more.
   */
  async function addOne(add: Add, before: Ids, others: List, settling = false): Promise<Segment | null> {
    for (let tries = 0; ; tries++) {
      try {
        return await api.add(who(), add, zone());
      } catch (err) {
        if (isUnsure(err)) {
          const found = await seen(shows(add, before), add.startsAt);
          if (found === "seen") return null;
          if (found === "not-seen")
            throw new ScheduleProblem("Twitch did not answer, and the stream isn't on your schedule. Press Read again before you try again.", null, null, true);
        }
        const why = problemOf(err, "add the stream", { asked: add, others, zone: zone() });
        if (!settling || tries > 0 || isUnsure(err) || (why.field !== "start" && why.field !== null)) throw why;
        await wait(SCHEDULE_SETTLE_MS);
      }
    }
  }
  /** As addOne. One that may turn up yet has its running order waiting for it. */
  async function addWith(show: string | null, at: Slot, add: Add, before: Ids, others: List): Promise<{ made: Segment | null; unlinked: string | null }> {
    try {
      const made = await addOne(add, before, others);
      return { made, unlinked: await link(at, show) };
    } catch (err) {
      if (err instanceof ScheduleProblem && err.unsure) await link(at, show);
      throw err;
    }
  }

  async function addNew(form: ScheduleForm): Promise<ScheduleResult> {
    mayChange();
    const { title, startsAt, slot } = wanted(form);
    if (!form.weekly && deps.broadcasterType() === "") throw new ScheduleProblem(ONE_OFF_WORDS);
    if (startsAt <= now()) throw new ScheduleProblem(GONE_BY, "start");
    const add: Add = { startsAt, minutes: form.minutes, title, categoryId: form.category?.id ?? "", weekly: form.weekly };
    const before = idsOf(segments());
    const { unlinked } = await addWith(form.show, slot, add, before, othersThan());
    await noteOf(slot, null);
    log.info("a stream was added to the schedule", { weekly: form.weekly });
    return done(unlinked ?? noteFor(await seen(shows(add, before), startsAt)));
  }

  // ------------------------------------------------------------ moving a weekly stream

  async function note(channel: string, record: ScheduleMoving | null): Promise<void> {
    try {
      await settings.update(scheduleArea, (s) => ({
        ...s,
        moving: [...s.moving.filter((m) => m.channel !== channel), ...(record ? [record] : [])].slice(-SCHEDULE_MAX_CHANNELS),
      }));
    } catch (err) {
      // Without the note nothing is taken off. One that stays is cleared at the next read.
      if (record !== null) throw new ScheduleProblem("ShowSteward could not save its settings, so nothing has moved. Try again.");
      log.warn("could not clear the note of a move", { error: words(err) });
    }
    if (record === null) lost = false;
  }
  const slotAt = ({ weekday, time, title }: Pick<Place, "weekday" | "time" | "title">): Slot =>
    slotOf({ weekly: true, startsAt: nextWeekly(weekday, time, zone(), now()), title });
  const placeWords = (at: Pick<Place, "weekday" | "time">): string => `${weekdayName(at.weekday)} at ${at.time}`;
  const titleWords = (title: string): string => (title ? `"${title}"` : "a stream");
  const dayOf = (at: number): string => longDate(wallTime(at, zone()).date);
  const oldOne = (r: ScheduleMoving): Add => ({
    startsAt: nextWeekly(r.weekday, r.time, zone(), now()),
    minutes: Math.min(Math.max(r.minutes, SCHEDULE_LIMITS.minMinutes), SCHEDULE_LIMITS.maxMinutes),
    title: r.title,
    categoryId: r.category?.id ?? "",
    weekly: true,
  });
  /** The streamer has changed the stream that a note is about, or added or deleted it (null). */
  async function noteOf(at: Slot, change: Pick<ScheduleMoving, "title" | "category" | "minutes" | "show"> | null): Promise<void> {
    const record = noted();
    if (record && sameSlot(slotAt(record), at)) await note(record.channel, change && { ...record, ...change });
  }

  /**
   * A stream made anew has no cancelled weeks, so the one that was cancelled (`off`, when it was to start) is
   * cancelled again where the stream is now. `made`: that stream, when Twitch answered with it; `before`: what was
   * there before it. `said`: how that went; null when there was nothing to do.
   */
  async function keepCancelled(
    off: number | null,
    at: Place,
    made: Segment | null = null,
    before: Ids = new Set(),
  ): Promise<{ kept: boolean; said: string | null }> {
    if (off === null) return { kept: true, said: null };
    const day = addDays(mondayOf(wallTime(off, zone()).date), at.weekday);
    const startsAt = instantOf(day, at.time, zone());
    if (startsAt <= now()) return { kept: true, said: null };
    if (startsAt !== nextWeekly(at.weekday, at.time, zone(), now()))
      return { kept: false, said: `You had cancelled that week, and ${longDate(day)} is on. Twitch can cancel it once it is the next one.` };
    const kept = { kept: true, said: `${longDate(day)} stays cancelled.` };
    const isOn = { kept: false, said: `${longDate(day)} was cancelled and is on again. Cancel it once more if you are not streaming.` };
    const find = (list: List): Segment | undefined => list.find((s) => s.weekly && s.startsAt === startsAt && s.title === at.title && !before.has(s.id));
    let s = made ? find([made]) : undefined;
    if (!s && (await seen((list) => find(list) !== undefined)) === "seen") s = find(segments());
    if (s?.cancelled) return kept;
    if (!s || !deps.view.canCancel(s)) return isOn;
    let unsure = false;
    try {
      await api.change(who(), s.id, { cancelled: true }, zone());
    } catch (err) {
      log.warn("could not cancel a week again", { error: words(err) });
      if (!isUnsure(err)) return isOn;
      unsure = true;
    }
    const found = await seen((list) => find(list)?.cancelled === true);
    if (found === "seen") return kept;
    if (!unsure) return { kept: true, said: `${longDate(day)} stays cancelled. Twitch doesn't show it yet: press Read again in a moment.` };
    if (found === "not-seen") return isOn;
    return { kept: false, said: `${longDate(day)} was cancelled, and may be on again. Press Read again and look.` };
  }

  /** The stream is at `at` for certain, the new place or the old: what went with it goes there, and the note goes. */
  async function settle(record: ScheduleMoving, at: Place, made: Segment | null, before: Ids, was?: Segment): Promise<string | null> {
    who();
    if (at !== record) await link(slotAt(record), null, was);
    const unlinked = await link(slotAt(at), at.show);
    const { said } = await keepCancelled(record.cancelled, at, made, before);
    await note(record.channel, null);
    return together(unlinked, said);
  }

  /** Takes a weekly stream off. "refused": Twitch said no. "still": it didn't answer, and shows the stream yet. "unsure": nobody can say. */
  async function takeOff(was: Segment, old: Slot): Promise<"gone" | "refused" | "still" | "unsure"> {
    try {
      await api.remove(who(), was.id);
      return "gone";
    } catch (err) {
      if (isGone(err)) return "gone";
      log.warn("Twitch did not take a stream off the schedule", { error: words(err) });
      if (!isUnsure(err)) return "refused";
      const found = await seen((list) => !weeklyOn(list, old));
      return found === "seen" ? "gone" : found === "not-seen" ? "still" : "unsure";
    }
  }

  /** The weekly stream that was opened, in any week, as its next one is on Twitch now. */
  async function nextOfIt(was: ScheduleStream): Promise<Segment> {
    const there = await around(was.startsAt);
    if (!there) throw new ScheduleProblem(NOT_READ);
    const opened = [...segments(), ...there].find((s) => s.id === was.id);
    const slot = slotOf(opened ?? was);
    const next = segments().find((s) => s.startsAt > now() && sameSlot(slotOf(s), slot)) ?? opened;
    if (!next) throw new ScheduleProblem(GONE);
    return next;
  }

  async function moveWeekly(was: ScheduleStream, form: ScheduleForm, move: boolean): Promise<ScheduleResult> {
    // All that can be checked is checked first, against what Twitch has now: deleting can't be undone.
    if (!(await readNow())) throw new ScheduleProblem(NOT_READ);
    const is = await nextOfIt(was);
    const { title, startsAt, slot } = wanted(form);
    const old = slotOf(is);
    const add: Add = { startsAt, minutes: form.minutes, title, categoryId: form.category?.id ?? "", weekly: true };
    const others = othersThan(old);
    const clash = overlapWords(
      add,
      others.filter((s) => s.weekly),
      zone(),
    );
    if (clash) throw new ScheduleProblem(clash, "start");
    if (!move) return refused(new ScheduleProblem("Twitch can't move a weekly stream. It has to be added again at the new time."), true);

    const before = idsOf(segments());
    const cancelled = segments().find((s) => s.cancelled && endOf(s) > now() && sameSlot(slotOf(s), old))?.startsAt ?? null;
    const to: Place = { weekday: slot.weekday, time: slot.time, title, show: form.show };
    if (!weeklyOverlap({ ...slot, minutes: form.minutes }, { ...old, minutes: minutesOf(is) })) return moveApart(is, add, to, before, others, cancelled);

    const open = noted();
    if (open && !sameSlot(slotAt(open), old) && (lost || now() - open.offAt < SCHEDULE_SURE_MS))
      throw new ScheduleProblem(
        lost
          ? `First put ${titleWords(open.title)} back, or leave it off: it is not on your schedule now, and this page offers both.`
          : `Twitch has not said yet whether it took ${titleWords(open.title)} off. Try again in a few minutes.`,
      );
    const record: ScheduleMoving = {
      channel: who(),
      weekday: old.weekday,
      time: old.time,
      title: is.title,
      category: is.category,
      minutes: minutesOf(is),
      show: was.show,
      to,
      cancelled,
      offAt: now(),
    };
    moving = true;
    try {
      return await moveOver(record, is, add, before, others);
    } finally {
      moving = false;
    }
  }

  /** The two times don't overlap, so the new one is there before the old one goes. */
  async function moveApart(is: Segment, add: Add, to: Place, before: Ids, others: List, cancelled: number | null): Promise<ScheduleResult> {
    const old = slotOf(is);
    const { made, unlinked } = await addWith(to.show, slotAt(to), add, before, others).catch((err: unknown) => {
      if (cancelled === null || !(err instanceof ScheduleProblem && err.unsure)) throw err;
      throw new ScheduleProblem(`${err.message} If it is there, look at that week too: you had cancelled ${dayOf(cancelled)}.`, err.field);
    });
    const { said } = await keepCancelled(cancelled, to, made, before);
    const gone = await takeOff(is, old);
    if (gone !== "gone") {
      await readNow();
      const how =
        gone === "refused"
          ? `It is on your schedule at the new time, but Twitch would not take the old one off, so ${placeWords(old)} is there too. Delete that one.`
          : `It is on your schedule at the new time. Twitch did not say whether ${placeWords(old)} has gone: press Read again and look.`;
      throw new ScheduleProblem(said ? `${how} ${said}` : how);
    }
    await link(old, null, is);
    const found = await seen((list) => isAt(list, to) && !weeklyOn(list, old));
    return done(together(unlinked, said) ?? noteFor(found));
  }

  /** They do, so the old one goes first. `record` is what it is put back from. */
  async function moveOver(record: ScheduleMoving, is: Segment, add: Add, before: Ids, others: List): Promise<ScheduleResult> {
    const oldWords = placeWords(record);
    await note(record.channel, record);
    const gone = await takeOff(is, slotAt(record));
    if (gone === "refused") {
      await note(record.channel, null);
      throw new ScheduleProblem("Twitch would not take the old one off, so nothing has moved. Try again in a moment.");
    }
    if (gone === "still")
      throw new ScheduleProblem(
        `Twitch did not answer, and still shows ${oldWords} on your schedule. Nothing was added at the new time. If the old one goes after all, this page offers to put it back.`,
      );
    if (gone === "unsure")
      throw new ScheduleProblem(`Twitch did not say whether it took ${oldWords} off. Press Read again: if it has gone, this page offers to put it back.`);
    let made: Segment | null;
    try {
      made = await addOne(add, before, others, true);
    } catch (err) {
      return putOldBack(record, is, add, before, others, problemOf(err, "add the stream"));
    }
    return hasMoved(record, is, made, before);
  }

  async function hasMoved(record: ScheduleMoving, is: Segment, made: Segment | null, before: Ids): Promise<ScheduleResult> {
    const said = await settle(record, record.to, made, before, is);
    const found = await seen((list) => isAt(list, record.to));
    return done(said ?? noteFor(found));
  }

  /** The new one was not added, and `why` says how. */
  async function putOldBack(record: ScheduleMoving, is: Segment, add: Add, before: Ids, others: List, why: ScheduleProblem): Promise<ScheduleResult> {
    const oldWords = placeWords(record);
    const old = oldOne(record);
    let made: Segment | null = null;
    try {
      made = await addOne(old, before, others, true);
    } catch (err) {
      const second = problemOf(err, "put the old one back");
      log.warn("a stream that was being moved could not be put back", { error: words(err) });
      // One of the two may have got there after all.
      const read = await readNow();
      // The note stays for when this channel is back.
      if (!sameChannel()) throw second;
      if (read && shows(add, before)(segments())) return hasMoved(record, is, null, before);
      if (!read && (why.unsure || second.unsure)) {
        const look = record.cancelled === null ? "" : ` Look at ${dayOf(record.cancelled)} too: it was cancelled, and may be on again.`;
        throw new ScheduleProblem(
          `Twitch did not answer, so ShowSteward can't tell whether ${oldWords} is on your schedule. Press Read again: if it has gone, this page offers to put it back.${look}`,
        );
      }
      if (!read || !shows(old, before)(segments())) {
        lost = true;
        throw new ScheduleProblem(
          why.unsure || second.unsure
            ? `Twitch did not answer, and it doesn't show ${oldWords} on your schedule now. This page offers to put it back.`
            : `${why.message} Twitch would not take the old one back either: ${oldWords} is not on your schedule now.`,
        );
      }
    }
    const said = await settle(record, record, made, before);
    await seen((list) => isAt(list, record));
    const back = `${why.message} The old one is back on ${oldWords}.`;
    throw new ScheduleProblem(said ? `${back} ${said}` : back, why.field);
  }

  async function putBackNow(back: boolean): Promise<ScheduleResult> {
    const record = noted();
    if (!record) return done();
    if (!back) {
      await note(record.channel, null);
      return done();
    }
    mayChange();
    // It may be on the schedule again by now, from Twitch's own site. A good read says so.
    if (!(await readNow())) throw new ScheduleProblem(NOT_READ);
    if (!noted() || !lost) return done();
    moving = true;
    try {
      const before = idsOf(segments());
      const made = await addOne(oldOne(record), before, othersThan());
      const said = await settle(record, record, made, before);
      const found = await seen((list) => isAt(list, record));
      return done(said ?? noteFor(found));
    } catch (err) {
      moving = false;
      // Nobody knows until a read says so.
      if (err instanceof ScheduleProblem && err.unsure && !(await readNow())) lost = false;
      throw err;
    } finally {
      moving = false;
    }
  }

  /** The stream turned up after a move nobody was sure of. Its cancelled week is cancelled again, at the next read too while that fails. */
  function cancelLater(record: ScheduleMoving, at: Place): void {
    if (cancelling) return;
    cancelling = true;
    void inTurn("cancel the week again", async () => {
      moving = true;
      try {
        if ((await keepCancelled(record.cancelled, at)).kept) await note(record.channel, null);
        return done();
      } finally {
        moving = false;
      }
    }).finally(() => (cancelling = false));
  }

  // ------------------------------------------------------------ changing, cancelling, deleting

  async function changeOne(opened: ScheduleStream, form: ScheduleForm, move: boolean): Promise<ScheduleResult> {
    const was = stillToCome(opened);
    if (form.weekly !== was.weekly)
      throw new ScheduleProblem(
        `Twitch can't turn a ${was.weekly ? "weekly stream into a one-off" : "one-off stream into a weekly one"}. Delete it and add it again.`,
      );
    const { title, startsAt, slot } = wanted(form);
    const old = slotOf(was);
    const moved = was.weekly ? slot.weekday !== old.weekday || slot.time !== old.time : startsAt !== was.startsAt;
    if (was.weekly && moved) {
      mayChange();
      return moveWeekly(was, form, move);
    }
    if (form.category === null && was.category !== null)
      throw new ScheduleProblem("A stream on the schedule can't lose its category. Choose another one.", "category");
    if (moved) {
      if (was.startsAt <= now()) throw new ScheduleProblem("This stream has started, so its day and time can't change.", "start");
      if (startsAt <= now()) throw new ScheduleProblem(GONE_BY, "start");
      if (deps.broadcasterType() === "") throw new ScheduleProblem("Twitch lets only Affiliates and Partners move a stream.", "start");
    }
    const fields: SegmentFields = {
      ...(moved ? { startsAt } : {}),
      ...(was.endsAt === null || form.minutes !== minutesOf(was) ? { minutes: form.minutes } : {}),
      ...(title === was.title ? {} : { title }),
      ...(form.category && form.category.id !== was.category?.id ? { categoryId: form.category.id } : {}),
    };
    let found: Seen = "seen";
    let unlinked: string | null = null;
    if (Object.keys(fields).length > 0) {
      mayChange();
      const others = othersThan(old).filter((s) => s.id !== was.id);
      const before = idsOf(others);
      const isSo = (list: List): boolean =>
        list.some((s) => {
          const is = slotOf(s);
          return (
            !before.has(s.id) &&
            s.weekly === was.weekly &&
            (s.weekly ? is.weekday === slot.weekday && is.time === slot.time : s.startsAt === startsAt) &&
            s.title === title &&
            (fields.minutes === undefined || minutesOf(s) === form.minutes) &&
            (fields.categoryId === undefined || s.category?.id === fields.categoryId)
          );
        });
      // A weekly one is in what was read, whichever week was opened.
      const at = was.weekly ? undefined : startsAt;
      try {
        await api.change(who(), was.id, fields, zone());
        // Before it is read: the note is found by the day, time and title it has from now on.
        unlinked = await link(slot, form.show, was);
        found = await seen(isSo, at);
      } catch (err) {
        if (!isUnsure(err) || (await seen(isSo, at)) !== "seen")
          throw problemOf(err, "change the stream", { asked: { startsAt, minutes: form.minutes, weekly: was.weekly }, others, zone: zone() });
      }
    }
    if ((links.of(was)?.show ?? null) !== form.show) unlinked = await link(slot, form.show, was);
    await noteOf(old, { title, category: form.category, minutes: form.minutes, show: form.show });
    return done(unlinked ?? noteFor(found));
  }

  async function cancelOne(id: string, startsAt: number): Promise<ScheduleResult> {
    mayChange();
    // It can't be taken back, so it goes by what Twitch has now.
    const list = (await readNow()) ? await around(startsAt) : null;
    if (!list) throw new ScheduleProblem("ShowSteward could not read your schedule from Twitch, so nothing was cancelled. Try again in a moment.");
    const s = list.find((x) => x.id === id && x.startsAt === startsAt);
    if (!s) throw new ScheduleProblem(GONE);
    if (s.cancelled) return done();
    if (!deps.view.canCancel(s))
      throw new ScheduleProblem("ShowSteward can only cancel the next one of a weekly stream, and only until a minute before it starts.");
    const slot = slotOf(s);
    const before = idsOf(list.filter((x) => x.cancelled));
    let unsure: ScheduleProblem | null = null;
    try {
      await api.change(who(), id, { cancelled: true }, zone());
    } catch (err) {
      const why = problemOf(err, "cancel the stream");
      if (!why.unsure) throw why;
      unsure = why;
    }
    const found = await seen((l) => l.some((x) => x.startsAt === startsAt && x.weekly === s.weekly && x.cancelled), startsAt);
    if (found === "not-seen") {
      const other = s.weekly ? segments().find((x) => x.cancelled && !before.has(x.id) && sameSlot(slotOf(x), slot)) : undefined;
      if (other)
        throw new ScheduleProblem(
          `${dayOf(startsAt)} had begun by then, so Twitch cancelled ${dayOf(other.startsAt)} instead. ShowSteward can't bring that one back.`,
        );
    }
    if (found !== "seen" && unsure) throw unsure;
    log.info("a stream was cancelled");
    return done(noteFor(found));
  }

  async function removeOne(opened: ScheduleStream): Promise<ScheduleResult> {
    mayChange();
    const was = stillToCome(opened);
    const slot = slotOf(was);
    const isGoneFrom = (list: List): boolean =>
      ![...list, ...segments()].some((x) => x.id === was.id || (was.weekly && x.startsAt > now() && sameSlot(slotOf(x), slot)));
    try {
      await api.remove(who(), was.id);
    } catch (err) {
      if (!isGone(err) && !(isUnsure(err) && (await seen(isGoneFrom, was.startsAt)) === "seen")) throw problemOf(err, "delete the stream");
    }
    await noteOf(slot, null);
    await link(slot, null, was);
    log.info("a stream was deleted from the schedule");
    return done(noteFor(await seen(isGoneFrom, was.startsAt)));
  }

  /** Twitch doesn't say whether a holiday is on while the schedule is empty, so ShowSteward keeps the one it set. */
  async function keepHoliday(to: Holiday | null): Promise<void> {
    const channel = who();
    const own = to ? [{ channel, ...to, setAt: now() }] : [];
    try {
      await settings.update(scheduleArea, (s) => ({
        ...s,
        holidays: [...s.holidays.filter((h) => h.channel !== channel), ...own].slice(-SCHEDULE_MAX_CHANNELS),
      }));
    } catch (err) {
      log.warn("could not keep the holiday", { error: words(err) });
    }
  }

  async function holidayTo(days: { from: string; until: string } | null): Promise<ScheduleResult> {
    mayChange();
    let to: Holiday | null = null;
    if (days) {
      if (days.until < days.from) throw new ScheduleProblem("The last day is before the first. Change one of them.", "holiday");
      if (days.until < wallTime(now(), zone()).date) throw new ScheduleProblem("Those days have gone by. Choose later ones.", "holiday");
      to = { startsAt: Math.max(instantOf(days.from, "00:00", zone()), now()), endsAt: instantOf(addDays(days.until, 1), "00:00", zone()) - 1_000 };
    }
    const isSo = (): boolean => (holidayDays(deps.holiday(), zone(), now())?.until ?? null) === (days?.until ?? null);
    try {
      await api.setHoliday(who(), to, zone());
    } catch (err) {
      if (!isUnsure(err) || (await seen(isSo)) !== "seen") throw problemOf(err, days ? "put you on holiday" : "take you off holiday");
    }
    await keepHoliday(to);
    return done(noteFor(await seen(isSo)));
  }

  async function useDueNow(startsAt: number): Promise<ScheduleResult> {
    const { due } = deps.view.state();
    if (due?.stream.startsAt !== startsAt) throw new ScheduleProblem("That stream isn't the one that is due any more.");
    if (!due.offer) return done();
    if (!deps.hasFeature("stream-info"))
      throw new ScheduleProblem("Twitch has to allow ShowSteward to change your title and category first.", null, "stream-info");
    const { title, category } = due.stream;
    try {
      await deps.saveStreamInfo({
        ...(due.offer.title === null ? {} : { title }),
        ...(due.offer.category === null || !category ? {} : { categoryId: category.id }),
      });
    } catch (err) {
      throw new ScheduleProblem(err instanceof Error && err.message ? err.message : "Twitch did not take the change. Try again.");
    }
    return done();
  }

  return {
    done,
    refused,
    busy: (): boolean => waiting > 0,
    forget(): void {
      lost = false;
    },
    lost(): ScheduleState["lost"] {
      const record = lost ? noted() : null;
      return record && { title: record.title, weekday: record.weekday, time: record.time };
    },
    /** A move nobody was sure of is still open, so the schedule is worth reading more often. */
    watching(): boolean {
      const record = noted();
      return record !== null && now() - record.offAt < WATCH_MS;
    },
    /** After a read that began at `began`: a stream that was being moved is on the schedule the old way or the new, or it is lost. */
    async lookForLost(began: number): Promise<void> {
      const record = noted();
      if (moving || !record) return;
      const at = isAt(segments(), record.to) ? record.to : isAt(segments(), record) ? record : null;
      if (!at) {
        lost = true;
        return;
      }
      // The old one can still go, or Twitch shows the schedule as it was before.
      if (at === record && began - record.offAt < SCHEDULE_SURE_MS) return;
      lost = false;
      if (at !== record) {
        await links.set(slotAt(record), null);
        await links.set(slotAt(at), at.show);
      }
      if (record.cancelled !== null && record.cancelled > now()) cancelLater(record, at);
      else await note(record.channel, null);
    },

    add: (form: ScheduleForm) => inTurn("add the stream", () => addNew(form)),
    change: (was: ScheduleStream, form: ScheduleForm, move: boolean) => inTurn("change the stream", () => changeOne(was, form, move)),
    cancel: (id: string, startsAt: number) => inTurn("cancel the stream", () => cancelOne(id, startsAt)),
    remove: (was: ScheduleStream) => inTurn("delete the stream", () => removeOne(was)),
    setHoliday: (days: { from: string; until: string } | null) => inTurn(days ? "put you on holiday" : "take you off holiday", () => holidayTo(days)),
    /** The day after: only while the one that ended is still on. */
    endHoliday: (endedAt: number) =>
      inTurn("take you off holiday", async () => {
        if (!(await readNow()) || deps.holiday()?.endsAt !== endedAt) return done();
        await api.setHoliday(who(), null, zone());
        await keepHoliday(null);
        await readNow();
        log.info("the holiday has ended, so it was switched off");
        return done();
      }),
    useDue: (startsAt: number) => inTurn("change your title and category", () => useDueNow(startsAt)),
    putBack: (back: boolean) => inTurn("put the stream back", () => putBackNow(back)),
  };
}
