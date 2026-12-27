import { describe, expect, it } from "vitest";
import { widgetHarness } from "../testing/fake-dom.js";
import { COUNTER_BUMP_MS, counter } from "./counter.js";

function setup(props: Record<string, unknown>) {
  const h = widgetHarness([counter]);
  const place = (p: Record<string, unknown>) => h.place("deaths", "counter", p);
  place(props);
  const root = () => h.root("deaths");
  const value = () => root().one("ss-counter__value");
  return { ...h, place, root, value, card: () => root().one("ss-counter__card"), label: () => root().one("ss-counter__label") };
}

describe("counter widget", () => {
  it("shows the label and value from its props at once, as text, and nothing without a value", () => {
    const h = setup({ counter: "deaths", label: '<img src=x onerror="alert(1)">', value: 1234, align: "left", fontSize: 120 });
    expect(h.label()?.textContent).toBe('<img src=x onerror="alert(1)">');
    expect(h.value()?.textContent).toBe("1,234");
    expect(h.value()?.dataset.bump).toBeUndefined(); // a page that loads does not bump
    expect(h.root().dataset).toMatchObject({ align: "left", valign: "middle", textAlign: "center", look: "marquee" });
    expect(h.root().styles.get("--ss-counter-value-size")).toBe("120px");
    expect(h.doc.created.map((e) => e.tagName)).not.toContain("img");

    // O-08 in another theme, placed at top right, lined up on the left, number only.
    h.place({ counter: "deaths", label: "", value: 3, align: "right", valign: "top", textAlign: "left", look: "neon" });
    expect(h.label()?.hidden).toBe(true);
    expect(h.root().dataset).toMatchObject({ align: "right", valign: "top", textAlign: "left", look: "neon" });
    h.place({ counter: "gone" }); // the counter was removed
    expect(h.card()?.hidden).toBe(true);
    expect(h.value()?.textContent).toBe("");
    expect(h.reports).toEqual([]);
  });

  it("bumps when the value changes, restarting on a quick second change, without animation frames", () => {
    const h = setup({ counter: "deaths", label: "Deaths", value: 4 });
    const element = h.value();
    h.place({ counter: "deaths", label: "Deaths", value: 5 });
    expect(h.value()).toBe(element); // updated in place, not re-created
    expect(h.value()?.textContent).toBe("5");
    expect(h.value()?.dataset).toMatchObject({ bump: "a", direction: "up" });
    expect(h.frames.running()).toBe(false);

    h.timers.advance(100);
    h.place({ counter: "deaths", label: "Deaths", value: 4 });
    expect(h.value()?.dataset).toMatchObject({ bump: "b", direction: "down" });
    h.timers.advance(COUNTER_BUMP_MS);
    expect(h.value()?.dataset.bump).toBeUndefined();
    expect(h.timers.pending()).toBe(0);

    h.place({ counter: "deaths", label: "Deaths!", value: 4 }); // a new label alone does not bump
    expect(h.value()?.dataset.bump).toBeUndefined();
  });

  it("refuses settings it cannot use", () => {
    const h = setup({ value: 1.5 });
    expect(h.reports).toEqual(['Widget "deaths" (counter) has settings it cannot use: value must be a whole number']);
    const look = setup({ value: 1, look: "vaporwave" });
    expect(look.reports).toEqual(['Widget "deaths" (counter) has settings it cannot use: look must be marquee, clean, neon, cosy']);
  });
});
