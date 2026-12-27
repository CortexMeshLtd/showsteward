import { describe, expect, it } from "vitest";
import { FEATURE_GROUPS, FEATURES, FEATURES_TO_START } from "@showsteward/protocol";
import { ICON_NAMES } from "@showsteward/ui";
import { ALWAYS, cardsChanged, cardsShown, entryOf, GROUP_LOOK, missingFromMenu, studioMenu } from "./features-format.js";
import { railGroups } from "./studio-rail.js";
import { studioTitle } from "./studio-routes.js";

const labels = (shown: Parameters<typeof studioMenu>[0]): string[] => studioMenu(shown).flatMap(({ entries }) => entries.map((e) => e.label));

describe("the Studio's menu (decision 85)", () => {
  it("has 14 pages with just the basics, 22 on a new copy and 41 with everything", () => {
    expect([labels([]), labels(null), labels(FEATURES_TO_START), labels(FEATURES)].map((l) => l.length)).toEqual([14, 14, 22, 41]);
    expect(labels([])).toEqual(ALWAYS.map((e) => e.label));
    for (const id of FEATURES) expect(entryOf(id)?.route, id).toBe(id);
  });

  it("leaves out a group with no pages, on the rail too, where a group goes to its first page in the menu", () => {
    expect(studioMenu([]).map((g) => g.group)).toEqual(["Stream", "Look", "Connections", "App"]);
    const rail = railGroups(studioMenu(["mixer", "recaps"]));
    expect(rail.find((g) => g.group === "Sound")?.href).toBe("#mixer");
    expect(rail.find((g) => g.group === "Your show")?.href).toBe("#recaps");
  });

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

  it("says a page isn't in the menu, but not in an editor, in the music library, or before the menu is known", () => {
    expect(["#wheels", "#wheels/w1", "#music/settings"].map((h) => missingFromMenu(h, []))).toEqual(["wheels", "wheels", "music"]);
    expect(["#home", "#features", "#counters/new", "#music", "#music/albums"].map((h) => missingFromMenu(h, []))).toEqual(Array(5).fill(null));
    expect([missingFromMenu("#wheels", null), missingFromMenu("#wheels", ["wheels"])]).toEqual([null, null]);
    expect(studioTitle("#features", { alertLabel: () => undefined, commandName: () => undefined })).toBe("Studio · Features");
  });
});
