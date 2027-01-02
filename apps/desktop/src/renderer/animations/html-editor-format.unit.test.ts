import { describe, expect, it } from "vitest";
import { type HtmlAnimation } from "@showsteward/protocol";
import { EXAMPLES } from "./examples.js";
import { fitsRow, sameWork, smoothRow, soundIn, timeNow, withSound, withTime } from "./html-editor-format.js";

const doc = EXAMPLES[0]!.make("new-one", "New one", "") as HtmlAnimation;

describe("its sound", () => {
  it("is changed where it is, with its time and loudness, or taken out, and nothing else moves", () => {
    const one = `<ss-sound name="coin-drop" at="0.4s" volume="0.5"></ss-sound>\n<p>Hello</p>`;
    const changed = withSound(one, { name: "whistle" });
    expect(soundIn(changed)).toMatchObject({ name: "whistle", at: 400, volume: 0.5 });
    expect(changed.endsWith("\n<p>Hello</p>")).toBe(true);
    expect(withSound(one, null)).toBe("\n<p>Hello</p>");
    expect(soundIn(one + one)).toBe(2);
  });
});

describe("its times", () => {
  const times = { durationMs: 4000, comesInMs: 500, leavesAt: 3400 };

  it("keep its way out as long as it was when it is made longer, and never overlap", () => {
    expect(withTime(times, "length", 6000)).toEqual({ ...times, durationMs: 6000, leavesAt: 5400 });
    expect(withTime(times, "leaves", 0)).toMatchObject({ leavesAt: null });
    expect(timeNow(times, "leaves")).toBe(600);
    for (const wrong of [withTime(times, "length", 900), withTime(times, "comesIn", 3500), withTime(times, "length", 61_000)])
      expect(wrong).toBeTypeOf("string");
  });
});

describe("its checks", () => {
  it("tell of missed frames once it has played for long enough", () => {
    expect(smoothRow(Array(10).fill(16)).tone).toBe("wait");
    expect(smoothRow(Array(120).fill(16.7)).tone).toBe("good");
    expect(smoothRow([...Array<number>(100).fill(16.7), ...Array<number>(20).fill(50)]).tone).toBe("warn");
    expect(fitsRow(true).tone).toBe("warn");
  });
});

it("only its name being changed is no work to save", () => {
  expect(sameWork(doc, { ...doc, name: "Another" })).toBe(true);
  expect(sameWork(doc, { ...doc, css: "" })).toBe(false);
});
