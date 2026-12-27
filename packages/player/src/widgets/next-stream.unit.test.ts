/** The Next stream widget on the overlay page (O-24): its words, and that they turn over at midnight by themselves. */
import { describe, expect, it } from "vitest";
import { widgetHarness } from "../testing/fake-dom.js";
import { nextStream } from "./next-stream.js";

const HOUR = 3_600_000;
const harness = () => widgetHarness([nextStream]);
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
    h.place("n", "next-stream", { look: "neon", next: stream(start, { zone: "UTC" }) });
    const root = h.root("n");
    const when = () => root.one("ss-next__when")?.textContent;
    expect(root.dataset.look).toBe("neon");
    expect([root.one("ss-card__label")?.textContent, when(), root.one("ss-next__what")?.textContent]).toEqual([
      "Next stream",
      "Tomorrow 19:00",
      "Charity build night · Minecraft",
    ]);
    h.timers.advance(midnight - now - 1);
    expect(when()).toBe("Tomorrow 19:00");
    h.timers.advance(1);
    expect(when()).toBe("Today 19:00");
    h.place("n", "next-stream", {});
    expect(root.one("ss-card")?.hidden).toBe(true);
    expect(h.timers.pending()).toBe(0);
  });

  it("shows what is switched on, and the day back from a holiday", () => {
    const h = harness();
    const next = stream(Date.UTC(2027, 0, 25, 19), { holidayUntil: null });
    h.place("n", "next-stream", { next, streamTitle: false, category: false, timeZone: true, label: "", fontSize: 40 });
    const root = h.root("n");
    expect(root.one("ss-card__label")?.hidden).toBe(true);
    expect(root.one("ss-next__what")?.hidden).toBe(true);
    expect(root.one("ss-next__when")?.textContent).toMatch(/19:00 UK time$/);
    expect(root.styles.get("--ss-next-size")).toBe("40px");
    h.place("n", "next-stream", { next: { ...next, holidayUntil: "2027-01-24" } });
    expect([root.one("ss-next__when")?.textContent, root.one("ss-next__what")?.textContent]).toEqual(["Monday 25 January", "On holiday until then"]);
  });

  it("says what is wrong with settings it can't read, a time zone this browser doesn't know among them", () => {
    const h = harness();
    h.place("n", "next-stream", { next: stream(0, { zone: "Middle/Earth" }) });
    expect(h.reports.at(-1)).toContain("next must be a stream");
  });
});
