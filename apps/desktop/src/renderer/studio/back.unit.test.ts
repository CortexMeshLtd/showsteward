import { describe, expect, it } from "vitest";
import { pastAfter, samePage, type Place } from "./back.js";

const place = (hash: string, name: string): Place => ({ hash, name });
const home = place("#home", "Home");

describe("Back (decision 94)", () => {
  it("goes back one page at a time, never to the page it is on", () => {
    const look = place("#overlay-themes/bramble", "Bramble");
    const animation = place("#overlay-themes/bramble/animations/follow", "Follow");
    expect(pastAfter([home, look], animation, look.hash, "back")).toEqual([home]);
  });

  it("keeps the place when a new thing gets its own address, and between the tabs of one page", () => {
    expect(pastAfter([home], place("#giveaways/new", "New giveaway"), "#giveaways/g1", "replace")).toEqual([home]);
    const look = place("#overlay-themes/bramble", "Bramble");
    expect(pastAfter([home], look, "#overlay-themes/bramble/alerts", "link")).toEqual([home]);
    expect(pastAfter([home], look, "#overlay-themes/bramble/goal/style", "link")).toEqual([home]);
    for (const below of ["animations/follow", "goal/html", "alert/cheer/2/versions"])
      expect(pastAfter([home], look, `#overlay-themes/bramble/${below}`, "link"), below).toEqual([home, look]);
    expect([
      samePage("#overlay-themes/bramble", "#overlay-themes/marquee"),
      samePage("#overlay-themes/animations", "#overlay-themes/animations/files"),
      samePage("#commands/built-in/title", "#commands/built-in/game"),
    ]).toEqual([false, false, true]);
  });

  it("forgets what was below a page when the path goes up to it", () => {
    const theme = place("#overlay-themes/bramble", "Bramble");
    const animation = place("#overlay-themes/bramble/animations/follow", "Follow");
    expect(pastAfter([home, theme], animation, "#overlay-themes/bramble", "up")).toEqual([home]);
    expect(pastAfter([home], animation, "#overlay-themes/bramble", "up")).toEqual([]);
  });
});
