import { describe, expect, it } from "vitest";
import { createKept, createTurns, hasSomething } from "./picture-turns.js";

describe("the pictures of a folder", () => {
  it("are drawn a few at a time, and one scrolled past gives up its place", () => {
    const drawn: string[] = [];
    const turns = createTurns(2);
    const [a, , c] = ["a", "b", "c", "d"].map((name) => turns.ask(() => drawn.push(name)));
    expect(drawn).toEqual(["a", "b"]);
    c!();
    a!();
    expect(drawn).toEqual(["a", "b", "d"]);
    a!();
    turns.ask(() => drawn.push("e"));
    expect(drawn).toEqual(["a", "b", "d"]);
  });

  it("are kept, the ones used last", () => {
    const kept = createKept<number>(2);
    kept.put("a", 1);
    kept.put("b", 2);
    kept.get("a");
    kept.put("c", 3);
    expect([kept.get("a"), kept.get("b"), kept.get("c")]).toEqual([1, null, 3]);
  });

  it("are only kept with something in them", () => {
    const empty = new Uint8ClampedArray(4 * 100);
    expect(hasSomething(empty)).toBe(false);
    empty[4 * 14 + 3] = 255;
    expect(hasSomething(empty)).toBe(true);
  });
});
