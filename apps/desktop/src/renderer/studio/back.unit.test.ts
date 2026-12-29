import { describe, expect, it } from "vitest";
import { pastAfter, samePage, wayBack, type Place } from "./back.js";

const place = (hash: string, name: string): Place => ({ hash, name });
const home = place("#home", "Home");
const wheels = place("#wheels", "Wheels");
const wheel = place("#wheels/w1", "Colour wheel");
const trail = [{ label: "Wheels", href: "#wheels" }, { label: "Colour wheel" }];

describe("Back (decision 94)", () => {
  it("goes to the page above when the page was opened straight from the menu or from outside", () => {
    for (const move of ["menu", "outside"] as const) {
      const past = pastAfter([wheels], home, "#wheels/w1", move);
      expect(wayBack(past, trail)).toEqual({ hash: "#wheels", label: "Back" });
    }
  });

  it("goes to where the streamer came from, and says where only when it isn't the page above", () => {
    expect(wayBack(pastAfter([], wheels, "#wheels/w1", "link"), trail)).toEqual({ hash: "#wheels", label: "Back" });
    const past = pastAfter([], home, "#wheels/w1", "link");
    expect(wayBack(past, trail)).toEqual({ hash: "#home", label: "Back to Home" });
    // On through another page, and back twice.
    const further = pastAfter(past, wheel, "#counters/c1", "link");
    expect(wayBack(further, [{ label: "Counters", href: "#counters" }, { label: "Deaths" }]).label).toBe("Back to Colour wheel");
    expect(pastAfter(further, place("#counters/c1", "Deaths"), "#wheels/w1", "back")).toEqual(past);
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
