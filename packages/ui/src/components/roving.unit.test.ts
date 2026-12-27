import { describe, expect, it } from "vitest";
import { nextIndex } from "./roving.js";

describe("roving focus keys", () => {
  const all = [true, true, true, true];

  it("moves with the arrows for its orientation and wraps at the ends", () => {
    expect(nextIndex(0, "ArrowRight", all)).toBe(1);
    expect(nextIndex(3, "ArrowRight", all)).toBe(0);
    expect(nextIndex(0, "ArrowLeft", all)).toBe(3);
    expect(nextIndex(1, "ArrowDown", all, "vertical")).toBe(2);
    expect(nextIndex(0, "ArrowUp", all, "vertical")).toBe(3);
  });

  it("jumps to the first and last enabled items with Home and End", () => {
    const enabled = [false, true, true, false];
    expect(nextIndex(2, "Home", enabled)).toBe(1);
    expect(nextIndex(1, "End", enabled)).toBe(2);
  });

  it("skips disabled items", () => {
    expect(nextIndex(0, "ArrowRight", [true, false, false, true])).toBe(3);
    expect(nextIndex(3, "ArrowRight", [true, false, false, true])).toBe(0);
  });

  it("lets other keys through, including the other orientation's arrows", () => {
    expect(nextIndex(0, "Enter", all)).toBeNull();
    expect(nextIndex(0, "ArrowDown", all, "horizontal")).toBeNull();
    expect(nextIndex(0, "ArrowRight", all, "vertical")).toBeNull();
    expect(nextIndex(0, "ArrowRight", [false, false])).toBeNull();
  });
});
