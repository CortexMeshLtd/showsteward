/** Next stream and the countdown: what they say turns with the clock, so each is worked out for one moment. */
import { NEXT_STREAM_SIZE, nextStreamLines } from "@showsteward/protocol";
import { formatTimeLeft, type CountdownProps } from "../../widgets/countdown.js";
import type { NextStreamProps } from "../../widgets/next-stream.js";
import type { LookNow } from "../look-now.js";

export function nextStreamNow(p: NextStreamProps, now: number): LookNow | null {
  const { next } = p;
  if (!next) return null;
  const holiday = next.holidayUntil !== null;
  return {
    texts: {
      label: p.label,
      ...nextStreamLines(next, p, now),
      title: p.streamTitle && !holiday ? next.title : "",
      category: p.category && !holiday ? next.category : "",
    },
    vars: {},
    classes: holiday ? ["holiday"] : [],
    newness: null,
    size: p.fontSize === NEXT_STREAM_SIZE ? null : p.fontSize / NEXT_STREAM_SIZE,
    align: p.align,
  };
}

/** In whole seconds, all of it, so nothing here changes more than once a second. */
export function countdownNow(p: CountdownProps, now: number): LookNow | null {
  if (p.endsAt === null) return null;
  const seconds = Math.max(0, Math.ceil((p.endsAt - now) / 1000));
  // One started before its beginning was kept: full until it is over.
  const whole = p.startedAt === null || p.startedAt >= p.endsAt ? null : (p.endsAt - p.startedAt) / 1000;
  const share = seconds === 0 ? 0 : whole === null ? 1 : Math.min(1, seconds / whole);
  return {
    texts: { label: p.label, time: seconds === 0 && p.doneText !== "" ? p.doneText : formatTimeLeft(seconds * 1000) },
    vars: { "--percent": Math.round(share * 10_000) / 100, "--seconds": seconds },
    classes: seconds === 0 ? ["over"] : [],
    newness: null,
    size: p.fontSize === 64 ? null : p.fontSize / 64,
    align: p.align,
  };
}
