/** Next stream and the countdown: the streamer's own, or something to draw where there is none. */
import { addDays, nextWeekly, wallTime, type NextStreamOnStream } from "../schedule.js";
import { lastStep, type LookMadeUp } from "../look-steps.js";

const LONG_TITLE = "Moving the whole village one block to the left, and then finding out why that was a mistake";

export const NEXT_STREAM_MADE_UP: LookMadeUp = {
  viewers: false,
  live({ props, steps, now }) {
    const step = steps.at(-1)?.id;
    const own = (props.next ?? null) as NextStreamOnStream | null;
    if (own && !step) return null;
    const zone = own?.zone ?? Intl.DateTimeFormat().resolvedOptions().timeZone;
    // O-24's stream, on the next Friday; "Another stream" is the Sunday after a different one.
    const friday = { startsAt: nextWeekly(4, "19:00", zone, now), title: "Charity build night", category: "Minecraft" };
    const sunday = { startsAt: nextWeekly(6, "14:30", zone, now), title: "Sunday tidy-up", category: "Stardew Valley" };
    const base = own ?? { ...friday, zone, holidayUntil: null };
    if (step === "holiday") return { next: { ...base, holidayUntil: addDays(wallTime(base.startsAt, base.zone).date, -1) } };
    if (step === "long") return { next: { ...base, title: LONG_TITLE, category: "Software and Game Development", holidayUntil: null } };
    if (step !== "more") return { next: base };
    return { next: { ...(steps.filter((s) => s.id === "more").length % 2 === 1 ? sunday : friday), zone, holidayUntil: null } };
  },
};

const MINUTE = 60_000;
export const COUNTDOWN_MADE_UP: LookMadeUp = {
  viewers: false,
  live({ props, steps, since }) {
    const label = steps.some((s) => s.id === "long") ? { label: "Back when the kettle has boiled and the cat has been let in" } : {};
    const step = lastStep(steps, "soon", "over", "start")?.id;
    if (!step && typeof props.endsAt === "number") return Object.keys(label).length > 0 ? label : null;
    // Long enough to write a look by: three quarters of it left.
    const [gone, left] = step === "over" ? [5 * MINUTE, 0] : step === "soon" ? [5 * MINUTE - 10_000, 10_000] : [5 * MINUTE, 15 * MINUTE];
    return { ...label, startedAt: since - gone, endsAt: since + left };
  },
};
