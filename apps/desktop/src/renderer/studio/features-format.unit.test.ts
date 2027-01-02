import { describe, expect, it } from "vitest";
import { FEATURE_GROUPS } from "@showsteward/protocol";
import { ICON_NAMES } from "@showsteward/ui";
import { cardsChanged, cardsShown, GROUP_LOOK, missingFromMenu } from "./features-format.js";
import { studioTitle } from "./studio-routes.js";

describe("the Studio's menu (decision 85)", () => {
  it("ticks a card while any of its pages is shown, and changes only the cards pressed", () => {
    for (const { id } of FEATURE_GROUPS) expect(ICON_NAMES, id).toContain(GROUP_LOOK[id]);
    const now = cardsShown(["quotes", "music"]);
    expect([...now]).toEqual(["music", "chat"]);
    expect(cardsChanged(now, new Map())).toEqual({ show: [], hide: [] });
    // Pressed twice is as it was: Chat extras keeps only Quotes.
    expect(
      cardsChanged(
        now,
        new Map([
          ["chat", true],
          ["music", false],
          ["buttons", true],
        ]),
      ),
    ).toEqual({ show: ["decks", "hotkeys"], hide: ["music"] });
  });

  it("says a page isn't in the menu, on the pages below it too, but not before the menu is known", () => {
    expect(["#wheels", "#wheels/w1", "#counters/new", "#music/albums"].map((h) => missingFromMenu(h, []))).toEqual(["wheels", "wheels", "counters", "music"]);
    expect(["#home", "#features"].map((h) => missingFromMenu(h, []))).toEqual([null, null]);
    expect([missingFromMenu("#wheels", null), missingFromMenu("#wheels", ["wheels"])]).toEqual([null, null]);
    expect(studioTitle("#features", { alertLabel: () => undefined, commandName: () => undefined })).toBe("Studio · Features");
  });
});
