/** End credits on the overlay page (O-26): what rolls, when it ends, the last card, and starting again. */
import { describe, expect, it } from "vitest";
import { END_CREDITS_LOOP_PAUSE_MS, END_CREDITS_SAMPLE, endCreditsAutoSeconds, endCreditsLastCard, NO_CREDITS } from "@showsteward/protocol";
import { drawnHarness } from "../testing/drawn.js";
import { endCredits } from "./end-credits.js";

const HOUR = 3_600_000;
const harness = () => {
  const h = drawnHarness([endCredits]);
  return {
    ...h,
    /** Each group's heading, and the lines under it. */
    groups: () => (h.says("c").lists?.group ?? []).map(({ texts, lines }) => [texts.label, ...(lines?.names ?? []).map((l) => l.text + (l.detail ?? ""))]),
    /** Whether they roll, and which time round it is. */
    at: () => [h.says("c").classes.join(), h.says("c").start?.run],
  };
};
const next = (startsAt: number, over: object = {}) => ({ startsAt, title: "", category: "", zone: "UTC", holidayUntil: null, ...over });

describe("the End credits widget (O-26)", () => {
  it("rolls the groups that are on and have people, in their order, then stays on the last card", () => {
    const h = harness();
    const now = h.timers.now();
    const wednesday = Date.UTC(2027, 0, 6, 19); // a Wednesday
    h.timers.advance(wednesday - 2 * 24 * HOUR - now); // Monday 19:00
    const credits = { ...END_CREDITS_SAMPLE, raids: [] };
    h.place("c", "end-credits", { credits, next: next(wednesday, { zone: "Europe/London" }) });
    expect(h.at()).toEqual(["rolling", 1]);
    // The six on at first, without Raids (nobody raided) and without the two that start off.
    expect(h.groups().map(([label]) => label)).toEqual(["New followers", "Subscribers", "Gifted subs", "Donations and bits", "Looking after chat"]);
    expect(h.groups()[1]).toEqual(["Subscribers", "alexplays · 14 months", "Rookwood · 7 months"]);
    expect(h.says("c").texts).toEqual({ first: "Thank you for watching", last: "See you on Wednesday", time: "19:00 UK time" });
    // 10 names: 12 + 30 seconds, in fives.
    const seconds = endCreditsAutoSeconds(10);
    expect(seconds).toBe(40);
    expect(h.says("c").vars["--length"]).toBe(seconds);
    h.timers.advance(seconds * 1000 - 1);
    expect(h.at()).toEqual(["rolling", 1]);
    h.timers.advance(1);
    expect(h.at()).toEqual(["over", 1]);
    // It stays there: nothing waits but the turn of the day.
    h.timers.advance(5 * 60_000);
    expect(h.at()).toEqual(["over", 1]);
  });

  it("goes round again after a while when asked, and starts from the top for a new run", () => {
    const h = harness();
    h.place("c", "end-credits", { credits: END_CREDITS_SAMPLE, speed: 30, loop: true });
    h.timers.advance(30_000);
    expect(h.at()).toEqual(["over", 1]);
    h.timers.advance(END_CREDITS_LOOP_PAUSE_MS);
    expect(h.at()).toEqual(["rolling", 2]);
    // A new name joins the roll where it belongs, without starting it again.
    h.timers.advance(10_000);
    h.place("c", "end-credits", { credits: { ...END_CREDITS_SAMPLE, raids: [] }, speed: 30, loop: true });
    expect([h.at(), h.says("c").start?.vars["--passed"]]).toEqual([["rolling", 2], 10]);
    expect(h.groups().map(([label]) => label)).not.toContain("Raids");
    // "From the top".
    h.place("c", "end-credits", { credits: END_CREDITS_SAMPLE, speed: 30, loop: true, run: 1 });
    expect([h.at(), h.says("c").start?.vars["--passed"]]).toEqual([["rolling", 3], 0]);
    h.place("c", "end-credits", {});
    h.host.clear();
    expect(h.timers.pending()).toBe(0);
  });

  it("with less movement, says each second how much of their time has gone, and gives every boxful long enough to read", () => {
    const h = harness();
    (h.doc as unknown as { defaultView: unknown }).defaultView = {
      getComputedStyle: () => ({ getPropertyValue: (name: string) => (name === "--ss-calm" ? "1" : "") }),
    };
    h.place("c", "end-credits", { credits: END_CREDITS_SAMPLE, speed: 30 });
    const { "--length": length, "--share": share } = h.says("c").vars;
    expect([h.says("c").classes, share]).toEqual([["rolling", "still"], 0]);
    expect(length).toBeGreaterThanOrEqual(30);
    h.timers.advance(length! * 500);
    expect(h.says("c").vars["--share"]).toBeCloseTo(0.5, 1);
    h.timers.advance(length! * 500);
    expect(h.says("c").classes).toEqual(["over"]);
    expect(h.timers.pending()).toBe(0);
  });

  it("shows only the first line and the last card on a stream with nobody in it, and never an amount", () => {
    const h = harness();
    h.place("c", "end-credits", { credits: NO_CREDITS, firstLine: "", lastCard: "Back {next_stream}!", groups: ["chatters", "music"] });
    expect(h.groups()).toEqual([]);
    expect(h.says("c").texts).toEqual({ first: "", last: "Back next time!", time: "" });
    h.timers.advance(20_000);
    expect(h.at()).toEqual(["over", 1]);
  });

  it("a long name goes in whole, as text", () => {
    const h = harness();
    const long = "<b>".padEnd(64, "x");
    h.place("c", "end-credits", { credits: { ...NO_CREDITS, followers: [{ name: long, detail: "" }] } });
    expect(h.groups()).toEqual([["New followers", long]]);
  });

  it("says what is wrong with credits it can't read", () => {
    const h = harness();
    h.place("c", "end-credits", { credits: { followers: "everyone" } });
    expect(h.reports.at(-1)).toContain("credits must be this stream's people");
  });
});

describe("the last card's words", () => {
  const monday = Date.UTC(2027, 0, 4, 12);
  it("says the day, today and tomorrow without their 'on', and a date after a holiday", () => {
    expect(endCreditsLastCard("See you on {next_stream}", next(Date.UTC(2027, 0, 6, 19)), monday)).toEqual({
      big: "See you on Wednesday",
      small: "19:00 UTC",
    });
    expect(endCreditsLastCard("See you on {next_stream}", next(Date.UTC(2027, 0, 5, 19)), monday).big).toBe("See you tomorrow");
    expect(endCreditsLastCard("See you on {next_stream}", next(Date.UTC(2027, 0, 4, 19)), monday).big).toBe("See you today");
    expect(endCreditsLastCard("See you on {next_stream}", next(Date.UTC(2027, 0, 25, 19), { holidayUntil: "2027-01-24" }), monday).big).toBe(
      "See you on Monday 25 January",
    );
    expect(endCreditsLastCard("See you on {next_stream}", null, monday)).toEqual({ big: "See you next time", small: "" });
    expect(endCreditsLastCard("Goodnight", next(Date.UTC(2027, 0, 6, 19)), monday)).toEqual({ big: "Goodnight", small: "" });
  });
});
