import { describe, expect, it } from "vitest";
import { readAnimationTags, type HtmlAnimation } from "@showsteward/protocol";
import { EXAMPLES } from "./examples.js";
import {
  effectCode,
  effectLine,
  EFFECTS,
  effectsWords,
  fitsRow,
  LONG_NAME,
  longSamples,
  parseSeconds,
  sameWork,
  smoothRow,
  soundIn,
  timeNow,
  valuesFor,
  withSound,
  withTime,
} from "./html-editor-format.js";

const doc = EXAMPLES[0]!.make("new-one", "New one", "") as HtmlAnimation;

describe("what can be put in", () => {
  it("is what the checker knows, and works as it is typed", () => {
    for (const { kind } of EFFECTS) expect(readAnimationTags(effectCode(kind))).toMatchObject({ effects: [{ kind }], faults: [] });
    expect(valuesFor(doc)).toContain("{user}");
  });

  it("says which effects there are, and where", () => {
    const html = `<p>Hello</p>${effectCode("sparks")}`;
    expect(effectsWords(html)).toBe("Sparks from the top");
    expect(effectLine(html)).toBe(2);
    expect(effectsWords("<p>Hello</p>")).toBe("None");
    expect(effectLine("<p>Hello</p>")).toBeNull();
  });
});

describe("its sound", () => {
  it("is put in, changed where it is and taken out, and nothing else moves", () => {
    const none = withSound(doc.html, null);
    expect(soundIn(none)).toBe("none");
    const one = `<ss-sound name="coin-drop" at="0.4s" volume="0.5"></ss-sound>\n<p>Hello</p>`;
    const changed = withSound(one, { name: "whistle" });
    expect(soundIn(changed)).toMatchObject({ name: "whistle", at: 400, volume: 0.5 });
    expect(changed.endsWith("\n<p>Hello</p>")).toBe(true);
    expect(soundIn(withSound(none, { asset: "mine.ogg" }))).toMatchObject({ name: null, asset: "mine.ogg" });
    expect(soundIn(one + one)).toBe(2);
  });
});

describe("its times", () => {
  const times = { durationMs: 4000, comesInMs: 500, leavesAt: 3400 };

  it("are read as they are typed", () => {
    expect(["0.6 s", "0,6", "600ms", "2 seconds"].map(parseSeconds)).toEqual([600, 600, 600, 2000]);
    expect(["", "soon", "-1"].map(parseSeconds)).toEqual([null, null, null]);
  });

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

  it("try the longest a name is likely to be, in every value it is shown with", () => {
    expect(longSamples({ samples: { user: "mossy_owl", song: "Something" } })).toMatchObject({ user: LONG_NAME, song: "Something" });
  });
});

it("only its name being changed is no work to save", () => {
  expect(sameWork(doc, { ...doc, name: "Another" })).toBe(true);
  expect(sameWork(doc, { ...doc, css: "" })).toBe(false);
});
