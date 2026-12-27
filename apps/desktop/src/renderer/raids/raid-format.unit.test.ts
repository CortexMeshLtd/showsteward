import type { RaidChannel, RaidSent } from "@showsteward/protocol";
import { afterEach, describe, expect, it } from "vitest";
import { setClockStyle } from "../clock.js";
import {
  cardChips,
  cardLine,
  countdown,
  matchesFilter,
  meLine,
  raidBannerTitle,
  RAID_NOW_NOTE,
  sentLine,
  sentRows,
  sentWhen,
  similarHeading,
} from "./raid-format.js";

const at = (day: number, hour: number, minute: number): number => new Date(2026, 11, day, hour, minute).getTime();
const NOW = at(21, 20, 30);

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

const sent = (change: Partial<RaidSent>): RaidSent => ({
  id: "r1",
  to: { id: "2001", login: "blockbybytebea", name: "BlockByBlockBea" },
  at: at(20, 22, 41),
  game: "Minecraft",
  viewers: 128,
  outcome: "sent",
  ...change,
});

afterEach(() => setClockStyle("24h"));

describe("the raid drawer's words, as drawn", () => {
  it("the head, the similar streams' heading and a card's line and chips", () => {
    expect(meLine({ live: true, viewers: 128, game: "Minecraft", language: "en" })).toBe("You have 128 viewers · Minecraft");
    expect(meLine({ live: false, viewers: null, game: "", language: "en" })).toBe("You are not live");
    expect(similarHeading({ live: true, viewers: 1, game: "Minecraft", language: "en" })).toBe("Similar streams · Minecraft, English");
    expect(similarHeading({ live: true, viewers: 1, game: "Minecraft", language: "other" })).toBe("Similar streams · Minecraft");
    expect(cardLine(bea, NOW, true)).toBe("Minecraft · 84 viewers · live 2h 10m · tags: Cozy, Building");
    expect(cardLine({ ...bea, viewers: 1204, startedAt: NOW - 48 * 60_000 }, NOW, false)).toBe("Minecraft · 1,204 viewers · live 48m");
    expect(cardChips({ ...bea, sharedTags: ["Cozy", "Building"], labels: ["Gambling"], exact: true }).map((c) => [c.label, c.tone])).toEqual([
      ["Exact match", "info"],
      ["Same game", "good"],
      ["2 shared tags", null],
      ["Mature", "warn"],
    ]);
  });

  it("filters as you type: every word, in the name, title, category or a tag, whatever the case", () => {
    expect(matchesFilter(bea, "light COSY")).toBe(true);
    expect(matchesFilter(bea, "minecraft building")).toBe(true);
    expect(matchesFilter(bea, "bea stardew")).toBe(false);
    expect(matchesFilter(bea, "   ")).toBe(true);
  });

  it("UX-045: the countdown banner is one line, and says the raid goes now once the time is up", () => {
    expect(raidBannerTitle("BlockByBlockBea", "1:21")).toBe("Raiding BlockByBlockBea in");
    expect(raidBannerTitle("BlockByBlockBea", "0:00")).toBe("Raiding BlockByBlockBea now");
    expect(RAID_NOW_NOTE).toBe("Raid now opens your Twitch chat, where Twitch's own button skips the wait.");
  });

  it("D-13's countdown never goes below 0:00", () => {
    expect(countdown(NOW + 72_000, NOW)).toBe("1:12");
    expect(countdown(NOW + 90_000, NOW + 500)).toBe("1:30");
    expect(countdown(NOW - 5_000, NOW)).toBe("0:00");
  });

  it("when a raid was sent: today, last night, yesterday, this week, then the date; and the 12-hour clock", () => {
    expect(sentWhen(at(21, 19, 2), NOW)).toBe("Today, 19:02");
    expect(sentWhen(at(20, 22, 41), NOW)).toBe("Last night, 22:41");
    expect(sentWhen(at(20, 15, 10), NOW)).toBe("Yesterday, 15:10");
    expect(sentWhen(at(19, 23, 5), NOW)).toBe("Saturday, 23:05");
    expect(sentWhen(at(14, 22, 58), NOW)).toBe("14 December, 22:58");
    setClockStyle("12h");
    expect(sentWhen(at(20, 22, 41), NOW)).toBe("Last night, 10:41 pm");
  });

  it("raids sent: one row per channel, its newest raid, raids that went counted, and why none went", () => {
    const rows = sentRows([
      sent({ id: "a", at: at(10, 21, 0) }),
      sent({ id: "b" }),
      sent({ id: "c", at: at(12, 21, 0), outcome: "cancelled", viewers: null }),
      sent({ id: "d", to: { id: "2002", login: "fernandflint", name: "FernAndFlint" }, at: at(14, 22, 58), outcome: "cancelled", viewers: null }),
    ]);
    expect(rows.map((r) => [r.last.id, r.times])).toEqual([
      ["b", 2],
      ["d", 0],
    ]);
    expect(sentLine(rows[0]!.last, NOW)).toBe("Last night, 22:41 · Minecraft · 128 viewers sent");
    expect(sentLine(rows[1]!.last, NOW)).toBe("14 December, 22:58 · Cancelled before Twitch sent anyone");
    expect(sentLine(sent({ outcome: "unknown", viewers: null, game: "" }), NOW)).toBe("Last night, 22:41 · Twitch didn't say whether it went");
  });
});
