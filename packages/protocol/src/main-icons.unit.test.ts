// The main window's icons (D-62): what is kept of the choice, whatever is in the file, none of them too.
import { describe, expect, it } from "vitest";
import { parseMainIcons } from "./main-icons.js";

describe("the main window's icons", () => {
  it("leave out one a newer copy had and one listed twice, and refuse what isn't a list", () => {
    expect(parseMainIcons({ icons: ["mixer", "polls", "music", "mixer"] })).toEqual({ icons: ["music", "mixer"] });
    expect(parseMainIcons({ icons: [] })).toEqual({ icons: [] });
    expect(() => parseMainIcons({ icons: "music" })).toThrow("must be a list");
    expect(() => parseMainIcons(null)).toThrow("must be an object");
  });
});
