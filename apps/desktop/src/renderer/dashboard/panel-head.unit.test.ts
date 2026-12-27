import { describe, expect, it } from "vitest";
import { headSteps } from "./panel-frame.js";

const menu = () => [];

describe("UX-009 the order a panel's head gets narrower in", () => {
  it("shortens everything that shortens, lowest priority first, before anything moves", () => {
    const steps = headSteps([
      { key: "a", priority: 2, shortens: true, menu },
      { key: "b", priority: 1, shortens: true, menu },
      { key: "c", priority: 3, menu },
    ]);
    expect(steps.map((s) => `${s.key}:${s.move ? "move" : "short"}`)).toEqual(["b:short", "a:short", "b:move", "a:move", "c:move"]);
  });

  it("takes a move with its own movePriority among the shortenings: Chat modes moves before Chatters shortens", () => {
    const steps = headSteps([
      { key: "shield", priority: 5, movePriority: 11, shortens: true, menu },
      { key: "chatters", priority: 3, movePriority: 12, shortens: true, menu },
      { key: "raid", priority: 4, movePriority: 10, shortens: true, menu },
      { key: "modes", priority: 1, movePriority: 2, shortens: true, menu },
    ]);
    expect(steps.map((s) => `${s.key}:${s.move ? "move" : "short"}`)).toEqual([
      "modes:short",
      "modes:move",
      "chatters:short",
      "raid:short",
      "shield:short",
      "raid:move",
      "shield:move",
      "chatters:move",
    ]);
  });

  it("never moves an action with no menu entries", () => {
    expect(headSteps([{ key: "keep", priority: 1, shortens: true }])).toEqual([{ key: "keep", move: false }]);
  });
});
