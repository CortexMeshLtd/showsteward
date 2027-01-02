import { describe, expect, it } from "vitest";
import type { ScheduleStream } from "@showsteward/protocol";
import { cancelQuestion, deleteWords, dueWords, formOf, holidayDays, moveQuestion, readLength, untilWords, whatChanged } from "./schedule-format.js";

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

describe("the schedule's words", () => {
  it("says how far away a stream is", () => {
    const until = (iso: string): string => untilWords(at(iso), NOW, ZONE);
    expect(until("2027-01-06T19:00Z")).toBe("in 2 days");
    expect(until("2027-01-05T01:00Z")).toBe("tomorrow");
    expect(until("2027-01-04T19:00Z")).toBe("in 7 hours");
    expect(until("2027-01-04T12:10Z")).toBe("in 10 minutes");
    expect(until("2027-01-04T11:30Z")).toBe("30 minutes ago");
  });
});

describe("the top bar's chip (D-44)", () => {
  it("begins a holiday with next week", () => {
    expect(holidayDays("2027-01-06")).toEqual({ from: "2027-01-11", until: "2027-01-17" });
    expect(holidayDays("2027-01-04")).toEqual({ from: "2027-01-11", until: "2027-01-17" });
  });
});

describe("the form (S-41)", () => {
  it("reads a length however it is typed", () => {
    for (const [typed, minutes] of [
      ["2.5", 150],
      ["2 hours 30 minutes", 150],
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
});

describe("the questions", () => {
  it("asks about a one-off by its date when that is further away", () => {
    const far = stream({ weekly: false, startsAt: at("2027-01-27T19:00Z") });
    expect(cancelQuestion(far, NOW, ZONE)).toMatchObject({
      title: "Cancel the stream on Wednesday 27 January?",
      body: "Viewers see it as cancelled on Twitch. ShowSteward can't bring it back afterwards.",
      done: "The stream on Wednesday 27 January is cancelled on Twitch",
    });
  });

  it("says where a weekly stream goes on another day", () => {
    const was = { ...formOf(stream(), "2027-01-06", ZONE), weekday: 4 };
    const moved = moveQuestion(was, { ...was, weekday: 5, time: "20:00", title: "Other" });
    expect(moved).toMatchObject({ title: "Move every Friday's stream to Saturday at 20:00?", cancelLabel: "Keep Friday" });
    expect(moved.body).toContain("on Saturday at 20:00, with the title and category you chose.");
  });

  it("offers to cancel only what Twitch can cancel", () => {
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
