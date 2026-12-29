import { describe, expect, it } from "vitest";
import { columnStarts, groupFirsts } from "./page-columns.js";

describe("where the columns of a page begin (decision 98)", () => {
  it("keeps the order and makes the tallest column as short as it can be", () => {
    expect(columnStarts([300, 100, 100, 100], 2)).toEqual([1]);
    expect(columnStarts([100, 100, 100, 300], 2)).toEqual([3]);
    expect(columnStarts([200, 200, 200, 200, 200, 200], 3)).toEqual([2, 4]);
    expect(columnStarts([500, 100, 100, 400, 100], 3)).toEqual([1, 3]);
  });

  it("never has more columns than groups, nor an empty one", () => {
    expect([columnStarts([100, 100], 3), columnStarts([100], 3), columnStarts([], 2), columnStarts([900, 1, 1], 1)]).toEqual([[1], [], [], []]);
    expect(columnStarts([0, 0, 0], 3)).toEqual([1, 2]);
  });

  it("keeps a banner with the group after it and a closing line with the one before", () => {
    expect(groupFirsts(["leads", "group", "group", "ends"])).toEqual([0, 2]);
    expect(groupFirsts(["group", "leads", "leads", "group", "ends"])).toEqual([0, 1]);
    expect(groupFirsts(["ends", "group", "leads"])).toEqual([0]);
    expect(groupFirsts(["leads", "ends"])).toEqual([]);
  });
});
