// The main window's icons (D-62): what is kept of the choice, whatever is in the file.
import { describe, expect, it } from "vitest";
import { DEFAULT_MAIN_ICONS, parseMainIcons, toggleMainIcon } from "./main-icons.js";

describe("the main window's icons", () => {
  it("start with Music and Mixer, and keep an empty bar empty", () => {
    expect(parseMainIcons({})).toEqual({ icons: ["music", "mixer"] });
    expect(parseMainIcons({ icons: [] })).toEqual({ icons: [] });
  });

  it("are put in and taken out, always in the menu's order", () => {
    const more = toggleMainIcon(toggleMainIcon(DEFAULT_MAIN_ICONS, "giveaway"), "counters");
    expect(more.icons).toEqual(["music", "mixer", "counters", "giveaway"]);
    expect(toggleMainIcon(more, "music").icons).toEqual(["mixer", "counters", "giveaway"]);
  });

  it("leave out one a newer copy had and one listed twice, and refuse what isn't a list", () => {
    expect(parseMainIcons({ icons: ["mixer", "polls", "music", "mixer"] })).toEqual({ icons: ["music", "mixer"] });
    expect(() => parseMainIcons({ icons: "music" })).toThrow("must be a list");
    expect(() => parseMainIcons(null)).toThrow("must be an object");
  });
});
