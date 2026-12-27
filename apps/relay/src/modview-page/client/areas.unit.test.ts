import type { ModTick } from "@showsteward/protocol/modview";
import { describe, expect, it } from "vitest";
import { areaOfPath, areasFor, hasArea, moreFor, navFor, offlineAreas, phoneTabs, viewsToWatch } from "./areas.js";

const ticks = (...list: ModTick[]): Set<ModTick> => new Set(list);

describe("areas from ticks (MV-03)", () => {
  it("shows Home always and nothing the mod hasn't been given", () => {
    expect(areasFor(ticks())).toEqual(["home"]);
    expect(areasFor(ticks("chat.watch", "chat.moderate", "quotes.add"))).toEqual(["home", "chat", "quotes"]);
    expect(navFor(ticks("chat.watch"))).toEqual([
      { heading: null, areas: ["home"] },
      { heading: "Chat and viewers", areas: ["chat"] },
    ]);
  });

  it("puts the rest under More on a phone, and has no More when nothing is left for it", () => {
    expect(phoneTabs(ticks("chat.watch", "viewers.look"))).toEqual(["home", "chat", "viewers"]);
    expect(phoneTabs(ticks("chat.watch", "games.change", "live.deck"))).toEqual(["home", "chat", "more"]);
    expect(moreFor(ticks("games.change", "points.change", "live.deck")).map((entry) => entry.label)).toEqual(["Wheels, games and points", "Deck buttons"]);
  });

  it("puts Giveaways beside Wheels and Games, and in More on a phone (MV-19)", () => {
    expect(navFor(ticks("wheels.spin", "giveaways.see"))).toEqual([
      { heading: null, areas: ["home"] },
      { heading: "Games and rewards", areas: ["wheels", "giveaways"] },
    ]);
    expect(moreFor(ticks("wheels.spin", "giveaways.run", "rewards.redemptions")).map((entry) => entry.label)).toEqual([
      "Wheels, games and points",
      "Giveaways",
      "Channel rewards",
    ]);
    expect(areaOfPath("giveaways")).toBe("giveaways");
    expect(hasArea(ticks("giveaways.change"), "giveaways")).toBe(true);
    expect(hasArea(ticks("wheels.spin"), "giveaways")).toBe(false);
  });

  it("has no live area for MV-09's waiting list, or for anything else", () => {
    expect(hasArea(ticks("wheels.change"), "waiting")).toBe(false);
    expect(hasArea(ticks("wheels.change"), "constructor")).toBe(false);
    expect(hasArea(ticks(), "home")).toBe(true);
  });

  it("reads an address's area, and refuses one that isn't an area", () => {
    expect(areaOfPath(null)).toBe("home");
    expect(areaOfPath("filters")).toBe("filters");
    expect(areaOfPath("admin")).toBeNull();
  });

  it("watches only views the mod has, with the deck beside Activity", () => {
    expect(viewsToWatch("chat", ticks("chat.watch"), false)).toEqual(["home", "chat"]);
    expect(viewsToWatch("viewers", ticks("chat.watch", "viewers.look", "live.panic"), true)).toEqual(["home", "viewers", "chat", "live"]);
    expect(viewsToWatch("activity", ticks("live.activity", "live.deck"), false)).toEqual(["home", "activity", "deck"]);
    expect(viewsToWatch("activity", ticks("live.activity"), false)).toEqual(["home", "activity"]);
  });

  it("lists what can be prepared while ShowSteward is closed (MV-09)", () => {
    expect(offlineAreas({ wheels: true, games: false, points: false, giveaways: false, rewards: true })).toEqual(["home", "wheels", "rewards", "waiting"]);
    expect(offlineAreas({ wheels: false, games: false, points: false, giveaways: true, rewards: false })).toEqual(["home", "giveaways", "waiting"]);
  });
});
