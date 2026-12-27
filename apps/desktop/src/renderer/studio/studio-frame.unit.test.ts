// The Studio's page frame (decision 62): the page box each route gets (UX-005) and the crumb trail (UX-032).
import { describe, expect, it } from "vitest";
import { pageWidthOf, studioCrumbs } from "./studio-routes.js";

describe("the page box", () => {
  it("gives settings and list pages 1,040 px, pages with a side column 1,400, canvases the window", () => {
    expect(["#general", "#hotkeys", "#commands", "#integrations/kofi", "#wheels"].map(pageWidthOf)).toEqual(Array(5).fill("settings"));
    expect(
      ["#home", "#mixer", "#viewer-points", "#chat-filters", "#wheels/w1", "#running-order", "#running-order/check", "#integrations/discord"].map(pageWidthOf),
    ).toEqual(Array(8).fill("wide"));
    expect(["#schedule", "#widgets", "#overlay-layout", "#decks/layout", "#overlay-themes"].map(pageWidthOf)).toEqual(Array(5).fill("full"));
  });
});

describe("the crumbs", () => {
  it("start at the sidebar group, then the entry in the sidebar's words, then the page", () => {
    expect(studioCrumbs("about", { label: "Licences and notices" })).toEqual([
      { label: "App" },
      { label: "About and support", href: "#about" },
      { label: "Licences and notices" },
    ]);
    expect(studioCrumbs("music")[0]).toEqual({ label: "Sound" });
    expect(studioCrumbs("music")[1]).toEqual({ label: "Music", href: "#music/settings" });
  });
});
