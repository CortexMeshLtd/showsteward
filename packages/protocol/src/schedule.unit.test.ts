import { describe, expect, it } from "vitest";
import {
  briefDate,
  dayWords,
  instantOf,
  lengthWords,
  localDateSchema,
  mondayOf,
  nextStreamLines,
  nextStreamText,
  nextWeekly,
  shortLength,
  wallTime,
  weeklyOverlap,
  zoneWords,
  type NextStreamOnStream,
} from "./schedule.js";

const LONDON = "Europe/London";
const NEW_YORK = "America/New_York";
const at = (iso: string): number => Date.parse(iso);

describe("days and times in a time zone", () => {
  it("keeps a weekly 19:00 at 19:00 across both clock changes", () => {
    // The clocks go forward on Sunday 28 March 2027, and back on Sunday 31 October 2027.
    expect(nextWeekly(0, "19:00", LONDON, at("2027-03-26T12:00Z"))).toBe(at("2027-03-29T18:00Z"));
    expect(nextWeekly(0, "19:00", LONDON, at("2027-10-30T12:00Z"))).toBe(at("2027-11-01T19:00Z"));
    expect(nextWeekly(2, "19:00", NEW_YORK, at("2027-03-13T12:00Z"))).toBe(at("2027-03-17T23:00Z"));
  });

  it("puts a stream just before midnight on its own day, and in its own week", () => {
    expect(wallTime(at("2027-01-03T23:59Z"), LONDON)).toEqual({ date: "2027-01-03", time: "23:59", weekday: 6 });
    expect(mondayOf("2027-01-03")).toBe("2026-12-28");
    // The same moment is Monday already in Auckland.
    expect(wallTime(at("2027-01-03T23:59Z"), "Pacific/Auckland")).toEqual({ date: "2027-01-04", time: "12:59", weekday: 0 });
  });

  it("takes today for a weekly stream that is still to come today, else next week", () => {
    const now = at("2027-01-06T18:59Z");
    expect(nextWeekly(2, "19:00", LONDON, now)).toBe(at("2027-01-06T19:00Z"));
    expect(nextWeekly(2, "18:59", LONDON, now)).toBe(at("2027-01-13T18:59Z"));
  });

  it("gives an hour later for a time the clocks skip, and the first of one that comes twice", () => {
    expect(instantOf("2027-03-28", "01:30", LONDON)).toBe(at("2027-03-28T01:30Z"));
    expect(wallTime(at("2027-03-28T01:30Z"), LONDON).time).toBe("02:30");
    expect(instantOf("2027-10-31", "01:30", LONDON)).toBe(at("2027-10-31T00:30Z"));
  });

  it("takes only days there are", () => {
    expect(localDateSchema.safeParse("2028-02-29").success).toBe(true);
    expect(localDateSchema.safeParse("2027-02-29").success).toBe(false);
  });
});

describe("words", () => {
  it("says the day as a person would", () => {
    expect(["2027-01-06", "2027-01-07", "2027-01-12", "2027-01-13"].map((d) => dayWords(d, "2027-01-06"))).toEqual([
      "Today",
      "Tomorrow",
      "Tuesday",
      "Wednesday 13 January",
    ]);
    expect(briefDate("2027-01-24")).toBe("Sun 24 Jan");
    expect([lengthWords(180), lengthWords(61), lengthWords(30), shortLength(150)]).toEqual(["3 hours", "1 hour 1 minute", "30 minutes", "2 h 30 min"]);
  });

  it("names a time zone shortly and truly", () => {
    expect([LONDON, NEW_YORK, "America/Argentina/Buenos_Aires", "Asia/Calcutta", "Etc/GMT+5", "UTC"].map(zoneWords)).toEqual([
      "UK time",
      "New York time",
      "Buenos Aires time",
      "Kolkata time",
      "UTC-5",
      "UTC",
    ]);
  });
});

describe("the Next stream widget's words", () => {
  const next: NextStreamOnStream = { startsAt: at("2027-01-08T19:00Z"), title: "Charity build night", category: "Minecraft", zone: LONDON, holidayUntil: null };
  const all = { streamTitle: true, category: true, timeZone: true };

  it("turns over at midnight", () => {
    const when = (now: string): string => nextStreamLines(next, { ...all, timeZone: false }, at(now)).when;
    expect(when("2027-01-06T23:59:59Z")).toBe("Friday 19:00");
    expect(when("2027-01-07T00:00Z")).toBe("Tomorrow 19:00");
    expect(when("2027-01-08T00:00Z")).toBe("Today 19:00");
    expect(when("2027-01-01T12:00Z")).toBe("Friday 8 January 19:00");
  });

  it("shows only what is switched on", () => {
    const now = at("2027-01-06T12:00Z");
    expect(nextStreamLines(next, all, now)).toEqual({ when: "Friday 19:00 UK time", what: "Charity build night · Minecraft" });
    expect(nextStreamLines(next, { streamTitle: false, category: true, timeZone: false }, now).what).toBe("Minecraft");
    expect(nextStreamLines({ ...next, title: "" }, all, now).what).toBe("Minecraft");
  });

  it("says when the streamer is back from a holiday", () => {
    const back = { ...next, startsAt: at("2027-01-25T19:00Z"), holidayUntil: "2027-01-24" };
    expect(nextStreamLines(back, all, at("2027-01-10T12:00Z"))).toEqual({ when: "Monday 25 January", what: "On holiday until then" });
    expect(nextStreamLines({ ...back, startsAt: at("2027-01-27T19:00Z") }, all, at("2027-01-10T12:00Z")).what).toBe("On holiday until Sunday 24 January");
  });

  it("says the whole date in text", () => {
    expect(nextStreamText(at("2027-07-07T18:00Z"), LONDON)).toBe("Wednesday 7 July at 19:00 UK time");
  });
});

it("knows whether two weekly streams are ever on at once, across the end of the week too", () => {
  const sunday = { weekday: 6, time: "23:00", minutes: 180 };
  expect(weeklyOverlap(sunday, { weekday: 0, time: "01:00", minutes: 60 })).toBe(true);
  expect(weeklyOverlap(sunday, { weekday: 0, time: "02:00", minutes: 60 })).toBe(false);
  expect(weeklyOverlap(sunday, { weekday: 6, time: "20:00", minutes: 180 })).toBe(false);
  expect(weeklyOverlap(sunday, { weekday: 6, time: "20:30", minutes: 180 })).toBe(true);
  expect(weeklyOverlap(sunday, sunday)).toBe(true);
});
