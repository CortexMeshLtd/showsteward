import { describe, expect, it } from "vitest";
import { FEATURE_GROUPS, FEATURES, FEATURES_TO_START } from "@showsteward/protocol";
import { ICON_NAMES } from "@showsteward/ui";
import { ALWAYS, cardsChanged, cardsShown, entryOf, GROUP_LOOK, missingFromMenu, studioMenu } from "./features-format.js";
import { STUDIO_SIDEBAR, studioTitle } from "./studio-routes.js";

const labels = (shown: Parameters<typeof studioMenu>[0]): string[] => studioMenu(shown).flatMap(({ entries }) => entries.map((e) => e.label));

describe("the Studio's menu (decision 85)", () => {
  it("has 12 pages with just the basics, 20 on a new copy and 38 with everything", () => {
    expect([labels([]), labels(null), labels(FEATURES_TO_START), labels(FEATURES)].map((l) => l.length)).toEqual([12, 12, 20, 38]);
    expect(labels([])).toEqual(ALWAYS.map((e) => e.label));
    for (const id of FEATURES) expect(entryOf(id)?.route, id).toBe(id);
  });

  it("leaves out a group with no pages", () => {
    expect(studioMenu([]).map((g) => g.group)).toEqual(["Home", "Alerts and chat", "Look", "Connections", "App"]);
  });

  it("is Home and eight small groups, every page in one of them (decision 97)", () => {
    expect(STUDIO_SIDEBAR.map(({ group, entries }) => [group, entries.map((e) => e.label).join(", ")])).toEqual([
      ["Home", "Home"],
      ["Alerts and chat", "Alerts, Commands, Channel rewards, Automation, Counters, Quotes"],
      ["Sound", "Music, Mixer, Sounds, Read aloud"],
      ["Viewers and games", "Viewers, Viewer points, Games, Wheels, Giveaways"],
      ["Your show", "Running order, Schedule, Raid welcome, Recaps"],
      ["Safety", "Chat filters, Warnings, Panic button, Mod view"],
      ["Look", "Themes, Overlay layouts, Game layouts"],
      ["Connections", "Twitch, OBS, Integrations, Decks, AI assistants"],
      ["App", "General, Appearance, Hotkeys, Backups and moving, Diagnostics, About and support"],
    ]);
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

  it("says a page isn't in the menu, on the pages below it too, but not before the menu is known", () => {
    expect(["#wheels", "#wheels/w1", "#counters/new", "#music/albums"].map((h) => missingFromMenu(h, []))).toEqual(["wheels", "wheels", "counters", "music"]);
    expect(["#home", "#features"].map((h) => missingFromMenu(h, []))).toEqual([null, null]);
    expect([missingFromMenu("#wheels", null), missingFromMenu("#wheels", ["wheels"])]).toEqual([null, null]);
    expect(studioTitle("#features", { alertLabel: () => undefined, commandName: () => undefined })).toBe("Studio · Features");
  });
});
