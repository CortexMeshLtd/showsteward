/** The Next stream widget on the overlay page (O-24): its words, and that they turn over at midnight by themselves. */
import { describe, expect, it } from "vitest";
import { drawnHarness } from "../testing/drawn.js";
import { nextStream } from "./next-stream.js";

const HOUR = 3_600_000;
const harness = () => drawnHarness([nextStream]);
const stream = (startsAt: number, over: object = {}) => ({
  startsAt,
  title: "Charity build night",
  category: "Minecraft",
  zone: "Europe/London",
  holidayUntil: null,
  ...over,
});

describe("the Next stream widget (O-24)", () => {
  it("turns from Tomorrow to Today at midnight without the Core, and stops when it is removed", () => {
    const h = harness();
    const now = h.timers.now();
    const midnight = (Math.floor(now / (24 * HOUR)) + 1) * 24 * HOUR;
    const start = midnight + 19 * HOUR;
    // The zone is the streamer's, so the day turns over then and not at the viewer's or OBS's midnight.
    h.place("n", "next-stream", { next: stream(start, { zone: "UTC" }) });
    const when = () => h.says("n").texts.when;
    expect(h.says("n").texts).toMatchObject({
      label: "Next stream",
      when: "Tomorrow 19:00",
      what: "Charity build night · Minecraft",
      title: "Charity build night",
      category: "Minecraft",
    });
    h.timers.advance(midnight - now - 1);
    expect(when()).toBe("Tomorrow 19:00");
    h.timers.advance(1);
    expect(when()).toBe("Today 19:00");
    h.place("n", "next-stream", {});
    expect(h.shows("n")).toBeNull();
    expect(h.timers.pending()).toBe(0);
  });

  it("shows what is switched on, and the day back from a holiday", () => {
    const h = harness();
    const next = stream(Date.UTC(2027, 0, 25, 19), { holidayUntil: null });
    h.place("n", "next-stream", { next, streamTitle: false, category: false, timeZone: true, label: "", fontSize: 40 });
    expect(h.says("n")).toMatchObject({ texts: { label: "", when: expect.stringMatching(/19:00 UK time$/) as unknown, what: "" }, size: 40 / 88 });
    h.place("n", "next-stream", { next: { ...next, holidayUntil: "2027-01-24" } });
    expect(h.says("n")).toMatchObject({ texts: { when: "Monday 25 January", what: "On holiday until then", title: "" }, classes: ["holiday"] });
  });

  it("says what is wrong with settings it can't read, a time zone this browser doesn't know among them", () => {
    const h = harness();
    h.place("n", "next-stream", { next: stream(0, { zone: "Middle/Earth" }) });
    expect(h.reports.at(-1)).toContain("next must be a stream");
  });
});
