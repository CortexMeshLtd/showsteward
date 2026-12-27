import { describe, expect, it } from "vitest";
import type { ScheduleState, ScheduleStream } from "@showsteward/protocol";
import {
  cancelQuestion,
  chipWords,
  deleteWords,
  detailWords,
  dueWords,
  formOf,
  holidayDays,
  holidayWords,
  moveQuestion,
  oftenNote,
  readLength,
  untilWords,
  weekWords,
  whatChanged,
} from "./schedule-format.js";

const ZONE = "Europe/London";
const at = (iso: string): number => Date.parse(iso);
const NOW = at("2027-01-04T12:00Z");
const stream = (over: Partial<ScheduleStream> = {}): ScheduleStream => ({
  id: "a",
  startsAt: at("2027-01-06T19:00Z"),
  endsAt: at("2027-01-06T22:00Z"),
  title: "Building the nether hub",
  category: { id: "1", name: "Minecraft", boxArtUrl: null } as ScheduleStream["category"],
  weekly: true,
  cancelled: false,
  canCancel: true,
  show: null,
  ...over,
});
const state = (over: Partial<ScheduleState> = {}): ScheduleState => ({
  status: "ready",
  problem: null,
  revision: 1,
  readAt: NOW,
  zone: ZONE,
  canChange: true,
  canOneOff: true,
  any: true,
  next: stream(),
  due: null,
  holiday: null,
  lost: null,
  ...over,
});

describe("the schedule's words", () => {
  it("names a week, within a month and across two", () => {
    expect(weekWords("2027-01-04")).toBe("4 to 10 January");
    expect(weekWords("2026-12-28")).toBe("28 December to 3 January");
  });

  it("says how far away a stream is", () => {
    const until = (iso: string): string => untilWords(at(iso), NOW, ZONE);
    expect(until("2027-01-06T19:00Z")).toBe("in 2 days");
    expect(until("2027-01-05T01:00Z")).toBe("tomorrow");
    expect(until("2027-01-04T19:00Z")).toBe("in 7 hours");
    expect(until("2027-01-04T12:10Z")).toBe("in 10 minutes");
    expect(until("2027-01-04T11:30Z")).toBe("30 minutes ago");
  });

  it("leaves out what a stream doesn't have", () => {
    expect(detailWords(stream())).toBe("Building the nether hub · Minecraft · 3 hours");
    expect(detailWords(stream({ title: "", category: null, endsAt: null }))).toBe("");
  });
});

describe("the top bar's chip (D-44)", () => {
  it("shows a stream within 7 days, and a holiday", () => {
    expect(chipWords(state(), NOW)).toMatchObject({ holiday: false, bold: "Wed 19:00" });
    expect(chipWords(state(), at("2027-01-06T09:00Z"))).toMatchObject({ bold: "today 19:00" });
    expect(chipWords(state(), at("2026-12-29T09:00Z"))).toBeNull();
    expect(chipWords(state({ next: null }), NOW)).toBeNull();
    const holiday = { from: "2027-01-04", until: "2027-01-24", now: true };
    expect(chipWords(state({ holiday }), NOW)).toEqual({ holiday: true, words: "On holiday until", bold: "Sun 24 Jan" });
    expect(holidayWords(holiday)).toEqual({
      title: "You are on holiday until Sunday 24 January",
      text: "It switches itself off on Monday, while ShowSteward is open.",
    });
  });

  it("begins a holiday with next week", () => {
    expect(holidayDays("2027-01-06")).toEqual({ from: "2027-01-11", until: "2027-01-17" });
    expect(holidayDays("2027-01-04")).toEqual({ from: "2027-01-11", until: "2027-01-17" });
  });
});

describe("the form (S-41)", () => {
  it("reads a length however it is typed", () => {
    for (const [typed, minutes] of [
      ["3 h", 180],
      ["3", 180],
      ["2.5", 150],
      ["2h30", 150],
      ["2 hours 30 minutes", 150],
      ["1:30", 90],
      ["90 min", 90],
      ["90", 90],
      ["30m", 30],
      ["23 h", 1380],
    ] as const)
      expect(readLength(typed), typed).toBe(minutes);
    for (const typed of ["", "long", "h", "3 days"]) expect(readLength(typed), typed).toBeNull();
  });

  it("knows what a save changes, and where", () => {
    const was = formOf(stream(), "2027-01-06", ZONE);
    expect(was).toMatchObject({ weekday: 2, time: "19:00", minutes: 180 });
    // A weekly stream's date is only the week it was opened on.
    expect(whatChanged(was, { ...was, date: "2027-02-03" })).toBe("nothing");
    expect(whatChanged(was, { ...was, show: "sh-normal" })).toBe("here");
    expect(whatChanged(was, { ...was, title: "Other" })).toBe("twitch");
  });

  it("says who may add a one-off, and what a change counts for", () => {
    const form = { weekly: true, weekday: 4 };
    expect(oftenNote(form, true, true)).toBe("Changes count for every Friday. Twitch can't change one week only.");
    expect(oftenNote(form, false, false)).toBe("Twitch lets only Affiliates and Partners add a one-off stream.");
    expect(oftenNote(form, false, null)).toBeNull();
  });
});

describe("the questions", () => {
  it("asks about the stream by its day, or its date when that is further away", () => {
    expect(cancelQuestion(stream(), NOW, ZONE)).toMatchObject({
      title: "Cancel Wednesday's stream?",
      body: "Viewers see it as cancelled on Twitch. The weeks after stay as they are. ShowSteward can't bring it back afterwards.",
      done: "Wednesday's stream is cancelled on Twitch",
    });
    const far = stream({ weekly: false, startsAt: at("2027-01-27T19:00Z") });
    expect(cancelQuestion(far, NOW, ZONE)).toMatchObject({
      title: "Cancel the stream on Wednesday 27 January?",
      body: "Viewers see it as cancelled on Twitch. ShowSteward can't bring it back afterwards.",
      done: "The stream on Wednesday 27 January is cancelled on Twitch",
    });
  });

  it("says where a weekly stream goes", () => {
    const was = { ...formOf(stream(), "2027-01-06", ZONE), weekday: 4 };
    expect(moveQuestion(was, { ...was, time: "20:00" })).toMatchObject({
      title: "Move every Friday's stream to 20:00?",
      body: "Twitch can't move a weekly stream, so ShowSteward takes it off your schedule and adds it again at 20:00, with the same title and category. If that can't be added, the old one is put back.",
      cancelLabel: "Keep 19:00",
    });
    const moved = moveQuestion(was, { ...was, weekday: 5, time: "20:00", title: "Other" });
    expect(moved).toMatchObject({ title: "Move every Friday's stream to Saturday at 20:00?", cancelLabel: "Keep Friday" });
    expect(moved.body).toContain("on Saturday at 20:00, with the title and category you chose.");
  });

  it("offers to cancel only what Twitch can cancel", () => {
    expect(deleteWords(stream(), NOW, ZONE)).toMatchObject({ title: "Delete every Wednesday's stream?", cancel: "Cancel the next one" });
    expect(deleteWords(stream({ canCancel: false }), NOW, ZONE)).toMatchObject({ body: "All the Wednesdays go from your schedule on Twitch.", cancel: null });
    expect(deleteWords(stream({ weekly: false }), NOW, ZONE)).toMatchObject({ title: "Delete Wednesday's stream?", cancel: "Cancel it" });
  });
});

describe("the line in the running order (D-44)", () => {
  const due = (title: string | null, category: string | null) => ({
    stream: stream(),
    offer: title === null && category === null ? null : { title, category },
  });
  const early = at("2027-01-06T17:30Z");
  const line = (d: ReturnType<typeof due>, picked: boolean, now = early): string | null => {
    const w = dueWords(d, picked, now, ZONE);
    return w && `${w.words}${w.still && ` ${w.still}`}${w.end}`;
  };
  it("says what was picked, and what Twitch still shows", () => {
    expect(line(due("Old title", null), true)).toBe('Picked for tonight, 19:00. Title on Twitch is still "Old title".');
    expect(line(due("Old title", "Just Chatting"), true)).toBe('Picked for tonight, 19:00. Title on Twitch is still "Old title", in Just Chatting.');
    expect(line(due(null, "Just Chatting"), false)).toBe("Tonight, 19:00. Category on Twitch is still Just Chatting.");
    expect(line(due(null, ""), false)).toBe("Tonight, 19:00. Twitch shows no category yet.");
    expect(line(due(null, null), true)).toBe("Picked for tonight, 19:00.");
    expect(line(due(null, null), false)).toBeNull();
  });
  it("names the day", () => {
    expect(dueWords({ ...due("Old", null), stream: stream({ startsAt: at("2027-01-06T14:00Z") }) }, true, early, ZONE)?.use).toBe("Use today's");
    expect(dueWords({ ...due("Old", null), stream: stream({ startsAt: at("2027-01-07T00:15Z") }) }, true, at("2027-01-06T23:00Z"), ZONE)?.use).toBe(
      "Use tomorrow's",
    );
  });
});
