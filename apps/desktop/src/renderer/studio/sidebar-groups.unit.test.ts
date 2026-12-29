import { describe, expect, it } from "vitest";
import { allOpenHeight, readGroups, startingGroups, withOpen } from "./sidebar-groups.js";

describe("the groups of the Studio's menu (decision 94)", () => {
  it("reads what was remembered, and nothing from anything else", () => {
    expect(readGroups('{"Look":true,"App":false,"Music":"yes"}')).toEqual({ Look: true, App: false });
    expect([readGroups(null), readGroups("not json"), readGroups("[true]"), readGroups("null")]).toEqual([{}, {}, {}, {}]);
  });

  it("opens the arriving page's group and closes none", () => {
    const left = { Sound: true, Look: true, App: false };
    expect(withOpen(left, "App")).toEqual({ Sound: true, Look: true, App: true });
    expect(withOpen(left, "Look")).toBe(left);
  });

  it("starts with every group open only where the window has room, and keeps what was left", () => {
    expect(startingGroups({}, false)).toMatchObject({ Sound: false, Look: false, App: false });
    expect(startingGroups({ Look: false }, true)).toMatchObject({ Sound: true, Look: false, App: true });
    // Everything needs a portrait monitor; a short menu less.
    expect([allOpenHeight(40) > 1440, allOpenHeight(40) < 1920, allOpenHeight(13) < 1080]).toEqual([true, true, true]);
  });
});
