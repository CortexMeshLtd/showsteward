// The Studio's page frame (decisions 62 and 94): the page box each route gets (UX-005), the path its Back bar shows, and
// the addresses pages had before.
import { describe, expect, it } from "vitest";
import { addressNow, pageWidthOf, studioCrumbs } from "./studio-routes.js";

describe("the page box", () => {
  it("gives settings and list pages 1,040 px, pages with a side column 1,400, canvases the window", () => {
    expect(["#general", "#hotkeys", "#commands", "#integrations/kofi", "#wheels"].map(pageWidthOf)).toEqual(Array(5).fill("settings"));
    expect(
      ["#home", "#mixer", "#viewer-points", "#chat-filters", "#wheels/w1", "#running-order", "#running-order/check", "#integrations/discord"].map(pageWidthOf),
    ).toEqual(Array(8).fill("wide"));
    expect(["#schedule", "#overlay-layout/-/chat", "#overlay-layout", "#decks/layout", "#overlay-themes"].map(pageWidthOf)).toEqual(Array(5).fill("full"));
  });
});

describe("the path", () => {
  it("starts at the menu's entry in the menu's words, without its group, then the page", () => {
    expect(studioCrumbs("about", { label: "Licences and notices" })).toEqual([
      { label: "About and support", href: "#about" },
      { label: "Licences and notices" },
    ]);
    expect(studioCrumbs("overlay-themes")).toEqual([{ label: "Themes", href: "#overlay-themes" }]);
  });
});

describe("an address from before", () => {
  it("opens Overlay layouts where it was Overlay preview's, on the same layout, and Themes where it was Animation Studio's", () => {
    expect(["#overlay-preview", "#overlay-preview/main", "#animations", "#animations/assets", "#overlay-themes"].map(addressNow)).toEqual([
      "#overlay-layout",
      "#overlay-layout/main",
      "#overlay-themes/animations",
      "#overlay-themes/files",
      "#overlay-themes",
    ]);
  });

  it("opens Backups and moving where General had the backups, and Warnings where Twitch had ad breaks (decision 99)", () => {
    const old = ["#general/backups", "#general/scheduled-backups", "#general/restore-whole", "#general/restore-whole/2", "#twitch/ad-breaks"];
    expect(old.map(addressNow)).toEqual([
      "#import-export/backups",
      "#import-export/scheduled-backups",
      "#import-export/restore-whole",
      "#import-export/restore-whole/2",
      "#warnings/ad-breaks",
    ]);
    // What stayed keeps its address, the importer's pages and a profile to export too.
    const same = ["#general", "#twitch", "#import-export", "#import-export/firebot/quotes", "#import-export/last", "#import-export/profile/p1"];
    expect(same.map(addressNow)).toEqual(same);
  });

  it("opens a widget's settings in Overlay layouts where they were on Widgets, and the Now playing card's where they were in Music", () => {
    expect(
      ["#widgets", "#widgets/goal", "#widgets/heist-card", "#widgets/brb/goal%202", "#widgets/brb/-", "#widgets/-", "#music/display", "#music/settings"].map(
        addressNow,
      ),
    ).toEqual([
      "#overlay-layout",
      "#overlay-layout/-/goal",
      "#overlay-layout/-/heist-card",
      "#overlay-layout/brb/goal%202",
      "#overlay-layout/brb",
      "#overlay-layout",
      "#overlay-layout/-/now-playing",
      "#music/settings",
    ]);
  });
});
