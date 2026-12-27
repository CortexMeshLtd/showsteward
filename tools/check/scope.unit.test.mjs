import { describe, expect, it } from "vitest";
import { batches, readArgs } from "./scope.mjs";

describe("the scope options", () => {
  it("reads a mode and a base", () => {
    expect(readArgs([])).toEqual({ mode: null, base: null, unknown: [] });
    expect(readArgs(["--part", "--base", "abc"])).toEqual({ mode: "--part", base: "abc", unknown: [] });
  });

  it("refuses what it doesn't know, and a base without --part", () => {
    expect(readArgs(["--parts"]).unknown).toEqual(["--parts"]);
    expect(readArgs(["--changed", "--part"]).unknown).toEqual(["--part"]);
    expect(readArgs(["--changed", "--base", "abc"]).unknown).toHaveLength(1);
  });
});

it("splits a long list without losing a file", () => {
  const files = Array.from({ length: 50 }, (_, at) => `packages/file-${at}.ts`);
  const split = batches(files, 200);
  expect(split.flat()).toEqual(files);
  expect(split.length).toBeGreaterThan(4);
  expect(split.every((batch) => batch.join(" ").length <= 200)).toBe(true);
  expect(batches([])).toEqual([]);
});
