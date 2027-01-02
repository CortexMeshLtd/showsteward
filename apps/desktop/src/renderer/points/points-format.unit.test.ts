import { describe, expect, it } from "vitest";
import {
  currencyNameProblem,
  readLogins,
  readWhole,
  changeProblem,
  currencyWords,
  heistCard,
  heistExample,
  insertWord,
  lastHereCell,
  oneUnit,
  raffleCard,
  raffleExample,
  showingLine,
  slotsCard,
  slotsReturnLine,
  thisStreamCell,
  totalsLine,
} from "./points-format.js";
import { GAMES_STARTING_SETTINGS } from "@showsteward/protocol";
import { priceFormOf, priceOut } from "../commands/command-price.js";
import { balanceNote } from "./points-tile.js";

describe("S-50's words", () => {
  it("read what is typed", () => {
    expect(readWhole("20,000")).toBe(20000);
    expect(readWhole("1.5")).toBeNull();
    expect(readLogins("@Nightbot, streamelements\nnightbot")).toEqual({ ok: true, logins: ["nightbot", "streamelements"] });
    expect(readLogins("not a name!").ok).toBe(false);
    expect(currencyNameProblem(" coins ", ["Coins"])).toBe("You already have coins.");
    expect(currencyNameProblem("", [])).toBe("Give it a name.");
    expect(currencyNameProblem("Gems", ["Coins"])).toBeNull();
  });
});

describe("what the scenarios of Viewer points don't show", () => {
  const { slots, heist, raffle } = GAMES_STARTING_SETTINGS;

  it("sums each game up as it is set, and off", () => {
    expect(slotsCard({ ...slots, on: true }, "Coins")).toBe("On your own. 10 to 1,000 Coins, once in 30 seconds each.");
    expect([0, 60, 90, 120].map((waitSeconds) => slotsCard({ ...slots, on: true, waitSeconds }, "Coins").split("Coins, ")[1])).toEqual([
      "as often as they like.",
      "once in a minute each.",
      "once in 90 seconds each.",
      "once in 2 minutes each.",
    ]);
    expect(heistCard({ ...heist, on: true }, "Coins")).toBe("A crew of whoever joins within a minute. 10 to 5,000 Coins, every 10 minutes.");
    expect(heistCard({ ...heist, on: false }, "Coins")).toBe("A crew of whoever joins within a minute. Switched off here.");
    expect(raffleCard({ ...raffle, on: true }, "Coins")).toBe("A pot of 1,000 Coins split between several winners. Free to enter.");
    expect([slotsCard({ ...slots, on: false }, "Coins"), raffleCard({ ...raffle, on: false }, "Coins")]).toEqual([
      "On your own. Switched off here.",
      "A pot of Coins split between several winners. Free to enter. Off.",
    ]);
  });

  it("works each game's example out", () => {
    const away = (pays: number) => heistExample(heist.chances, pays).split(", and ")[1];
    expect([2, 4].map(away)).toEqual(["each of them doubles what they put in.", "each of them takes home 4 times what they put in."]);
    expect(heistExample({ small: 0, medium: 0, large: 0 }, 2)).toBe("In a crew of 6, nobody gets away.");
    expect([20, 3].map((n) => raffleExample(raffle, "Coins", n).split(". ")[0])).toEqual([
      "With 20 joining and a pot of 1,000, 5 win 200 Coins each",
      "With 3 joining and a pot of 1,000, 1 wins 1,000 Coins",
    ]);
    expect([slotsReturnLine(slots, "Coins").problem, slotsReturnLine({ ...slots, two: { oneIn: 1, pays: 2 } }, "Coins").problem]).toEqual([false, true]);
  });

  it("writes balances, when they were last here and the money", () => {
    const NOW = new Date(2026, 11, 21, 20, 42).getTime();
    expect([totalsLine(1482, 2914330, "Coins"), totalsLine(1, 5, "Gems")]).toEqual(["1,482 viewers · 2,914,330 Coins in all", "1 viewer · 5 Gems in all"]);
    expect([320, null, -50].map(thisStreamCell)).toEqual(["+320", "None", "-50"]);
    expect([NOW, new Date(2025, 11, 18).getTime(), null].map((ms) => lastHereCell(ms, NOW))).toEqual(["Today", "Thu 18 Dec 2025", "Never"]);
    expect([showingLine(6, 6, 1482, false), showingLine(2, 12, 1482, true)]).toEqual(["Showing 6 of 1,482.", "Showing 2 of 12 found."]);
    expect([balanceNote({ place: 4, of: 1482, thisStream: 95 }), balanceNote({ place: 1, of: 2, thisStream: null })]).toEqual([
      "4th of 1,482 · +95 this stream",
      "1st of 2",
    ]);
    expect([oneUnit("GBP"), oneUnit("USD"), currencyWords("gold_stars")]).toEqual(["£1", "US$1", "Gold stars"]);
  });

  it("takes a balance to 0 with Set only, puts a word over what is chosen, and keeps the price of a command switched off", () => {
    expect([changeProblem("0", "set", 10, "Coins"), changeProblem("0", "add", 10, "Coins")]).toEqual([null, "Write a number above 0."]);
    expect(insertWord("Hi there", "user", 3, 8)).toEqual({ text: "Hi {user}", cursor: 9 });
    expect(insertWord("Hi ", "user", null, null)).toEqual({ text: "Hi {user}", cursor: 9 });
    const had = { on: true, amount: 100, currency: "coins", short: "" };
    expect(priceOut({ ...priceFormOf(had, "hype"), on: false }, had, "coins")).toEqual({ ...had, on: false });
    expect(priceOut(priceFormOf(null, "hype"), null, "coins")).toBeUndefined();
  });
});
