import { describe, expect, it } from "vitest";
import { allOpenHeight, groupOpen, readGroups } from "./sidebar-groups.js";

describe("the sidebar's folding groups (UX-028)", () => {
  it("reads what was remembered, and nothing from anything else", () => {
    expect(readGroups('{"Look":true,"App":false,"Music":"yes"}')).toEqual({ Look: true, App: false });
    expect([readGroups(null), readGroups("not json"), readGroups("[true]"), readGroups("null")]).toEqual([{}, {}, {}, {}]);
  });

  it("opens the current page's group whatever was remembered, unless folded by hand on this page", () => {
    const base = { remembered: { Connections: false }, current: "Connections" as const, roomForAll: false };
    expect(groupOpen("Connections", { ...base, foldedHere: false })).toBe(true);
    expect(groupOpen("Connections", { ...base, foldedHere: true })).toBe(false);
  });

  it("keeps what was remembered for the others, and starts them folded unless the window has room for all", () => {
    const at = (roomForAll: boolean, remembered = {}) => ({ remembered, current: "Stream" as const, foldedHere: false, roomForAll });
    expect([
      groupOpen("Look", at(false)),
      groupOpen("Look", at(true)),
      groupOpen("Look", at(false, { Look: true })),
      groupOpen("Look", at(true, { Look: false })),
    ]).toEqual([false, true, true, false]);
    // Everything needs a portrait monitor; a short menu less.
    expect([allOpenHeight(41) > 1440, allOpenHeight(41) < 1920, allOpenHeight(14) < 1080]).toEqual([true, true, true]);
  });
});
