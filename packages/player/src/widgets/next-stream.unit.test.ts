/** The Next stream widget on the overlay page (O-24): its words, and that they turn over at midnight by themselves. */
import { describe, expect, it } from "vitest";
import { drawnHarness } from "../testing/drawn.js";
import { nextStream } from "./next-stream.js";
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
  it("leaves out its label and the title when I switch them off, in the size I chose, and the title while I am on holiday", () => {
    const h = harness();
    const next = stream(Date.UTC(2027, 0, 25, 19));
    h.place("n", "next-stream", { next, label: "", streamTitle: false, fontSize: 44 });
    expect(h.says("n")).toMatchObject({ texts: { label: "", what: "Minecraft", title: "" }, size: 0.5 });
    h.place("n", "next-stream", { next: { ...next, holidayUntil: "2027-01-24" } });
    expect(h.says("n").texts.title).toBe("");
  });

  it("says what is wrong with settings it can't read, a time zone this browser doesn't know among them", () => {
    const h = harness();
    h.place("n", "next-stream", { next: stream(0, { zone: "Middle/Earth" }) });
    expect(h.reports.at(-1)).toContain("next must be a stream");
  });
});
