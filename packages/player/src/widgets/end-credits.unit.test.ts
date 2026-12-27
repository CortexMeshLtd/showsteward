/** End credits on the overlay page (O-26): what rolls, when it ends, the last card, and starting again. */
import { describe, expect, it } from "vitest";
import { END_CREDITS_LOOP_PAUSE_MS, END_CREDITS_SAMPLE, endCreditsAutoSeconds, endCreditsLastCard, NO_CREDITS } from "@showsteward/protocol";
import type { FakeElement } from "../testing/fake-dom.js";
import { widgetHarness } from "../testing/fake-dom.js";
import { endCredits } from "./end-credits.js";

const HOUR = 3_600_000;
const harness = () => widgetHarness([endCredits]);
const texts = (root: FakeElement, name: string) => root.find(name).map((e) => e.textContent);
const next = (startsAt: number, over: object = {}) => ({ startsAt, title: "", category: "", zone: "UTC", holidayUntil: null, ...over });

describe("the End credits widget (O-26)", () => {
  it("rolls the groups that are on and have people, in their order, then stays on the last card", () => {
    const h = harness();
    const now = h.timers.now();
    const wednesday = Date.UTC(2027, 0, 6, 19); // a Wednesday
    h.timers.advance(wednesday - 2 * 24 * HOUR - now); // Monday 19:00
    const credits = { ...END_CREDITS_SAMPLE, raids: [] };
    h.place("c", "end-credits", { credits, next: next(wednesday, { zone: "Europe/London" }), look: "cosy" });
    const root = h.root("c");
    expect(root.dataset.look).toBe("cosy");
    expect(root.dataset.phase).toBe("roll");
    // The six on at first, without Raids (nobody raided) and without the two that start off.
    expect(texts(root, "ss-credits__group")).toEqual(["New followers", "Subscribers", "Gifted subs", "Donations and bits", "Looking after chat"]);
    expect(texts(root, "ss-credits__name").slice(0, 6)).toEqual([
      "mossy_owl",
      "new_neighbour",
      "Peat_and_Moss",
      "brick_by_brick",
      "alexplays · 14 months",
      "Rookwood · 7 months",
    ]);
    expect(
      root
        .one("ss-credits__roll")
        ?.find("ss-credits__big")
        .map((e) => e.textContent),
    ).toEqual(["Thank you for watching"]);
    // 10 names: 12 + 30 seconds, in fives.
    const seconds = endCreditsAutoSeconds(10);
    expect(seconds).toBe(40);
    expect(root.one("ss-credits__roll")?.styles.get("--ss-credits-time")).toBe(`${seconds * 1000}ms`);
    h.timers.advance(seconds * 1000 - 1);
    expect(root.dataset.phase).toBe("roll");
    h.timers.advance(1);
    expect(root.dataset.phase).toBe("end");
    const end = root.one("ss-credits__end")!;
    expect(texts(end, "ss-credits__big")).toEqual(["See you on Wednesday"]);
    expect(texts(end, "ss-credits__small")).toEqual(["19:00 UK time"]);
    // It stays there: nothing waits but the turn of the day.
    h.timers.advance(5 * 60_000);
    expect(root.dataset.phase).toBe("end");
  });

  it("goes round again after a while when asked, and starts from the top for a new run", () => {
    const h = harness();
    h.place("c", "end-credits", { credits: END_CREDITS_SAMPLE, speed: 30, loop: true });
    const root = h.root("c");
    const run = () => root.one("ss-credits__roll")?.dataset.run;
    expect(run()).toBe("a");
    h.timers.advance(30_000);
    expect(root.dataset.phase).toBe("end");
    h.timers.advance(END_CREDITS_LOOP_PAUSE_MS);
    expect([root.dataset.phase, run()]).toEqual(["roll", "b"]);
    // A new name joins the roll where it belongs, without starting it again.
    h.timers.advance(10_000);
    h.place("c", "end-credits", { credits: { ...END_CREDITS_SAMPLE, raids: [] }, speed: 30, loop: true });
    expect([root.dataset.phase, run()]).toEqual(["roll", "b"]);
    expect(texts(root, "ss-credits__group")).not.toContain("Raids");
    // "From the top".
    h.place("c", "end-credits", { credits: END_CREDITS_SAMPLE, speed: 30, loop: true, run: 1 });
    expect([root.dataset.phase, run()]).toEqual(["roll", "a"]);
    h.place("c", "end-credits", {});
    h.host.clear();
    expect(h.timers.pending()).toBe(0);
  });

  it("shows only the first line and the last card on a stream with nobody in it, and never an amount", () => {
    const h = harness();
    h.place("c", "end-credits", { credits: NO_CREDITS, firstLine: "", lastCard: "Back {next_stream}!", groups: ["chatters", "music"] });
    const root = h.root("c");
    expect(root.one("ss-credits__roll")?.children).toEqual([]);
    h.timers.advance(20_000);
    expect(texts(root.one("ss-credits__end")!, "ss-credits__big")).toEqual(["Back next time!"]);
    expect(root.one("ss-credits__small")?.hidden).toBe(true);
  });

  it("a long name goes in whole, as text", () => {
    const h = harness();
    const long = "<b>".padEnd(64, "x");
    h.place("c", "end-credits", { credits: { ...NO_CREDITS, followers: [{ name: long, detail: "" }] } });
    expect(texts(h.root("c"), "ss-credits__name")).toEqual([long]);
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
