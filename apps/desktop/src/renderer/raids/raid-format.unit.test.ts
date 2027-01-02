import { afterEach, describe, expect, it } from "vitest";
import { setClockStyle } from "../clock.js";
import { sentWhen, cardChips, cardLine, countdown, matchesFilter, meLine, raidBannerTitle, similarHeading } from "./raid-format.js";
import { type RaidChannel } from "@showsteward/protocol";

const at = (day: number, hour: number, minute: number): number => new Date(2026, 11, day, hour, minute).getTime();
const NOW = at(21, 20, 30);

afterEach(() => setClockStyle("24h"));

describe("the raid drawer's words, as drawn", () => {
  it("when a raid was sent: today, last night, yesterday, this week, then the date; and the 12-hour clock", () => {
    expect(sentWhen(at(21, 19, 2), NOW)).toBe("Today, 19:02");
    expect(sentWhen(at(20, 22, 41), NOW)).toBe("Last night, 22:41");
    expect(sentWhen(at(20, 15, 10), NOW)).toBe("Yesterday, 15:10");
    expect(sentWhen(at(19, 23, 5), NOW)).toBe("Saturday, 23:05");
    expect(sentWhen(at(14, 22, 58), NOW)).toBe("14 December, 22:58");
    setClockStyle("12h");
    expect(sentWhen(at(20, 22, 41), NOW)).toBe("Last night, 10:41 pm");
  });
});

describe("what the scenarios of a raid don't show", () => {
  const bea: RaidChannel = {
    id: "2001",
    login: "blockbybytebea",
    name: "BlockByBlockBea",
    title: "Cosy survival, building the lighthouse",
    game: "Minecraft",
    language: "en",
    viewers: 84,
    startedAt: NOW - (2 * 60 + 10) * 60_000,
    tags: ["Cozy", "Building"],
    sameGame: true,
    sharedTags: [],
    labels: [],
    exact: false,
  };

  it("counts down no further than 0:00, and then says the raid goes now", () => {
    expect(countdown(NOW - 5_000, NOW)).toBe("0:00");
    expect(["1:21", "0:00"].map((left) => raidBannerTitle("Bea", left))).toEqual(["Raiding Bea in", "Raiding Bea now"]);
  });

  it("says on a card who is playing what, for how many and how long, and why it is offered", () => {
    expect(cardLine(bea, NOW, true)).toBe("Minecraft · 84 viewers · live 2h 10m · tags: Cozy, Building");
    expect(cardLine({ ...bea, startedAt: NOW - 48 * 60_000 }, NOW, false)).toBe("Minecraft · 84 viewers · live 48m");
    expect(cardLine({ ...bea, tags: [], startedAt: null }, NOW, true)).toBe("Minecraft · 84 viewers");
    expect(cardChips({ ...bea, sharedTags: ["Cozy"], labels: ["Gambling"], exact: true }).map((c) => c.tone)).toEqual(["info", "good", null, "warn"]);
    expect([meLine({ live: false, viewers: null, game: "", language: "en" }), meLine({ live: true, viewers: 128, game: "Minecraft", language: "en" })]).toEqual(
      ["You are not live", "You have 128 viewers · Minecraft"],
    );
    expect(similarHeading({ live: true, viewers: 1, game: "Minecraft", language: "other" })).toBe("Similar streams · Minecraft");
  });

  it("finds a channel by every word typed, whatever the case, and all of them for none", () => {
    expect(["light COSY", "minecraft building", "bea stardew", "   "].map((typed) => matchesFilter(bea, typed))).toEqual([true, true, false, true]);
  });
});
