import { describe, expect, it } from "vitest";
import { parseRange } from "./range.js";

describe("range parsing", () => {
  it("serves single ranges, suffixes and open ends, cutting an end past the file", () => {
    expect(parseRange("bytes=0-99", 1000)).toEqual({ kind: "range", start: 0, end: 99 });
    expect(parseRange("bytes=900-", 1000)).toEqual({ kind: "range", start: 900, end: 999 });
    expect(parseRange("bytes=-100", 1000)).toEqual({ kind: "range", start: 900, end: 999 });
    expect(parseRange("bytes=-5000", 1000)).toEqual({ kind: "range", start: 0, end: 999 });
    expect(parseRange("bytes=500-5000", 1000)).toEqual({ kind: "range", start: 500, end: 999 });
    expect(parseRange("BYTES=0-0", 1)).toEqual({ kind: "range", start: 0, end: 0 });
  });

  it("answers 416 for ranges that start past the end", () => {
    for (const [header, size] of [
      ["bytes=1000-", 1000],
      ["bytes=1000-2000", 1000],
      ["bytes=-0", 1000],
      ["bytes=0-", 0],
      ["bytes=99999999999999999999-", 1000],
    ] as const) {
      expect(parseRange(header, size), header).toEqual({ kind: "unsatisfiable" });
    }
  });

  it("ignores multiple ranges, other units and bad syntax, so the whole file is sent", () => {
    for (const header of [undefined, "bytes=0-1,5-6", "items=0-5", "bytes=-", "bytes=5-2", "bytes=a-b", "bytes 0-5"]) {
      expect(parseRange(header, 1000), String(header)).toEqual({ kind: "none" });
    }
  });
});
