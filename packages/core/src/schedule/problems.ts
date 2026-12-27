/** Twitch's refusals in plain words, with the box of the form each is about. */
import { longDate, SCHEDULE_LIMITS, wallTime, weekdayName, weeklyOverlap, type ScheduleResult, type TwitchFeature } from "@showsteward/protocol";
import { TwitchApiError } from "../helix/index.js";
import { endOf } from "./next.js";
import type { Segment } from "./twitch.js";

export type Field = Extract<ScheduleResult, { ok: false }>["field"];

/** Why something can't be done, for the streamer. */
export class ScheduleProblem extends Error {
  constructor(
    message: string,
    readonly field: Field = null,
    readonly feature: TwitchFeature | null = null,
    /** Nobody can say whether Twitch did it. */
    readonly unsure = false,
  ) {
    super(message);
    this.name = "ScheduleProblem";
  }
}

export const NOT_SIGNED_IN = "Connect Twitch first: there is no channel signed in.";
export const GONE = "That stream is no longer on your schedule on Twitch.";
export const LENGTH_WORDS = "A stream on Twitch's schedule lasts from 30 minutes to 23 hours.";
export const TITLE_WORDS = `Twitch allows up to ${SCHEDULE_LIMITS.title} characters in a title.`;
export const ONE_OFF_WORDS = "Twitch lets only Affiliates and Partners add a one-off stream.";
export const GONE_BY = "That time has gone by. Choose a later one.";

/** True when Twitch never said whether it did it. */
export const isUnsure = (err: unknown): boolean => err instanceof TwitchApiError && err.unsure;
/** True when Twitch certainly did not do it. */
export const isGone = (err: unknown): boolean => err instanceof TwitchApiError && err.status === 404;

/** What a new or moved stream is asked for, to say what it runs into. */
export interface Asked {
  readonly startsAt: number;
  readonly minutes: number;
  readonly weekly: boolean;
}

export const minutesOf = (s: Pick<Segment, "startsAt" | "endsAt">): number => Math.max(1, Math.round((endOf(s) - s.startsAt) / 60_000));

export function overlapWords(asked: Asked, others: readonly Segment[], zone: string): string | null {
  const inWeek = (s: { startsAt: number; minutes: number }) => ({ ...wallTime(s.startsAt, zone), minutes: s.minutes });
  const hit = others.find((s) => {
    // One week cancelled leaves the weeks after.
    if (s.cancelled && !(asked.weekly && s.weekly)) return false;
    if (asked.weekly || s.weekly) return weeklyOverlap(inWeek(asked), inWeek({ startsAt: s.startsAt, minutes: minutesOf(s) }));
    return s.startsAt < asked.startsAt + asked.minutes * 60_000 && asked.startsAt < endOf(s);
  });
  if (!hit) return null;
  const at = wallTime(hit.startsAt, zone);
  const what = hit.title ? `"${hit.title}"` : "your stream";
  return `This overlaps ${what} on ${hit.weekly ? `${weekdayName(at.weekday)}s` : longDate(at.date)} at ${at.time}. Choose another time.`;
}

/** `what`: "add the stream". `asked` and `others`: to name the stream it overlaps, which Twitch doesn't. */
export function problemOf(err: unknown, what: string, context?: { asked: Asked; others: readonly Segment[]; zone: string }): ScheduleProblem {
  if (err instanceof ScheduleProblem) return err;
  if (!(err instanceof TwitchApiError)) return new ScheduleProblem(`ShowSteward could not ${what}. Try again.`);
  switch (err.code) {
    case "not-signed-in":
      return new ScheduleProblem(NOT_SIGNED_IN);
    case "missing-permission":
      return new ScheduleProblem("Twitch has to allow ShowSteward to change your schedule first.", null, "schedule");
    case "rate-limited":
      return new ScheduleProblem(`Twitch asked ShowSteward to slow down, so it did not ${what}. Try again in a minute.`);
    case "twitch-unavailable":
      return new ScheduleProblem(
        err.unsure
          ? "Twitch did not answer, so ShowSteward can't tell whether that happened. Press Read again before you try again."
          : `Twitch could not be reached, so it did not ${what}. Try again in a moment.`,
        null,
        null,
        err.unsure,
      );
    case "request-failed":
      break;
  }
  const said = (err.detail ?? "").toLowerCase();
  if (err.status === 404) return new ScheduleProblem(GONE);
  if (err.status === 403) return new ScheduleProblem(ONE_OFF_WORDS);
  if (err.status === 400) {
    // Before the rest: its fields are called vacation_start_time and the like.
    if (/vacation/.test(said)) return new ScheduleProblem("Twitch would not take those days. Choose others.", "holiday");
    if (/title|automod|moderat/.test(said)) return new ScheduleProblem("Twitch would not take that title. Change it and try again.", "title");
    if (/categor|game/.test(said)) return new ScheduleProblem("Twitch does not know that category. Choose one from the list.", "category");
    if (/duration/.test(said)) return new ScheduleProblem(LENGTH_WORDS, "length");
    if (/365|too many|maximum number|limit/.test(said))
      return new ScheduleProblem(`Twitch allows up to ${SCHEDULE_LIMITS.streams} streams on a schedule. Delete some first.`);
    const overlap = context ? overlapWords(context.asked, context.others, context.zone) : null;
    if (overlap) return new ScheduleProblem(overlap, "start");
    if (/overlap|conflict/.test(said)) return new ScheduleProblem("This overlaps another stream on your schedule. Choose another time.", "start");
    if (/past|start_time|start time/.test(said)) return new ScheduleProblem(GONE_BY, "start");
  }
  return new ScheduleProblem(`Twitch would not ${what}. It didn't say why: check the title, the day and the time.`);
}
