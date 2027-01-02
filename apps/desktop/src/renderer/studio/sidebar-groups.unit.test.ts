import { describe, expect, it } from "vitest";
import { readGroups, startingGroups } from "./sidebar-groups.js";

describe("the groups of the Studio's menu (decision 94)", () => {
  it("reads what was remembered, and nothing from anything else", () => {
    expect(readGroups('{"Look":true,"App":false,"Music":"yes"}')).toEqual({ Look: true, App: false });
    expect([readGroups(null), readGroups("not json"), readGroups("[true]"), readGroups("null")]).toEqual([{}, {}, {}, {}]);
  });

  it("keeps a group closed that was left closed, also where the window has room for all", () => {
    expect(startingGroups({ Look: false }, true)).toMatchObject({ Sound: true, Look: false, App: true });
  });
});
