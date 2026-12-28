import { describe, expect, it } from "vitest";
import { drawnHarness } from "../testing/drawn.js";
import { counter } from "./counter.js";

function setup(props: Record<string, unknown>) {
  const h = drawnHarness([counter]);
  const place = (p: Record<string, unknown>) => h.place("deaths", "counter", p);
  place(props);
  return { ...h, place, says: () => h.says("deaths"), shows: () => h.shows("deaths") };
}

describe("counter widget", () => {
  it("says the label and value from its props at once, as they are, and nothing without a value", () => {
    const h = setup({ counter: "deaths", label: '<img src=x onerror="alert(1)">', value: 1234, align: "left", fontSize: 120 });
    expect(h.says()).toMatchObject({ texts: { name: '<img src=x onerror="alert(1)">', amount: "1,234" }, classes: ["at-left"], size: 1.25, align: "center" });
    // O-08 at top right, lined up on the left, number only.
    h.place({ counter: "deaths", label: "", value: 3, align: "right", valign: "top", textAlign: "left" });
    expect(h.says()).toMatchObject({ texts: { name: "", amount: "3" }, classes: ["at-right", "at-top"], size: null, align: "left" });
    h.place({ counter: "gone" }); // the counter was removed
    expect(h.shows()).toBeNull();
    expect(h.reports).toEqual([]);
  });

  it("is new when the value changes, without a timer or animation frames, and not for a new label alone", () => {
    const h = setup({ counter: "deaths", label: "Deaths", value: 4 });
    const { newness } = h.says();
    h.place({ counter: "deaths", label: "Deaths!", value: 4 });
    expect(h.says().newness).toBe(newness);
    h.place({ counter: "deaths", label: "Deaths!", value: 5 });
    expect(h.says().newness).not.toBe(newness);
    expect([h.frames.running(), h.timers.pending()]).toEqual([false, 0]);
  });

  it("refuses settings it cannot use", () => {
    const h = setup({ value: 1.5 });
    expect(h.reports).toEqual(['Widget "deaths" (counter) has settings it cannot use: value must be a whole number']);
    const look = setup({ value: 1, look: "vaporwave" });
    expect(look.reports).toEqual([expect.stringContaining('Widget "deaths" (counter) has settings it cannot use: look must be marquee')]);
  });
});
