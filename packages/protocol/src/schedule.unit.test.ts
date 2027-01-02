import { describe, expect, it } from "vitest";
import { dayWords, instantOf, localDateSchema, mondayOf, nextWeekly, wallTime, weeklyOverlap, zoneWords } from "./schedule.js";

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
  it("gives the date of a stream a week from today, as its weekday alone would be today's", () => {
    expect(["2027-01-12", "2027-01-13"].map((day) => dayWords(day, "2027-01-06"))).toEqual(["Tuesday", "Wednesday 13 January"]);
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

it("knows whether two weekly streams are ever on at once, across the end of the week too", () => {
  const sunday = { weekday: 6, time: "23:00", minutes: 180 };
  expect(weeklyOverlap(sunday, { weekday: 0, time: "01:00", minutes: 60 })).toBe(true);
  expect(weeklyOverlap(sunday, { weekday: 0, time: "02:00", minutes: 60 })).toBe(false);
  expect(weeklyOverlap(sunday, { weekday: 6, time: "20:00", minutes: 180 })).toBe(false);
  expect(weeklyOverlap(sunday, { weekday: 6, time: "20:30", minutes: 180 })).toBe(true);
  expect(weeklyOverlap(sunday, sunday)).toBe(true);
});
