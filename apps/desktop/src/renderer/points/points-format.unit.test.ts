import { GAMES_STARTING_SETTINGS } from "@showsteward/protocol";
import { describe, expect, it } from "vitest";
import { priceFormOf, priceOut, priceProblem } from "../commands/command-price.js";
import { balanceNote } from "./points-tile.js";
import {
  changeProblem,
  currencyName,
  currencyNameProblem,
  currencyWords,
  gameCurrencyName,
  gameOffWords,
  heistCard,
  heistExample,
  importedBody,
  insertWord,
  lastHereCell,
  nobodyLine,
  oneUnit,
  raffleCard,
  raffleExample,
  raffleStartWhy,
  readLogins,
  readWhole,
  showingLine,
  slotsCard,
  slotsReturnLine,
  thisStreamCell,
  totalsLine,
} from "./points-format.js";

// Monday 21 December 2026, 20:42 on this PC.
const NOW = new Date(2026, 11, 21, 20, 42).getTime();
const at = (y: number, m: number, d: number): number => new Date(y, m - 1, d, 20, 0).getTime();

describe("S-50's words", () => {
  it("say the balances as drawn", () => {
    expect(totalsLine(1482, 2914330, "Coins")).toBe("1,482 viewers · 2,914,330 Coins in all");
    expect(totalsLine(1, 5, "Gems")).toBe("1 viewer · 5 Gems in all");
    expect(thisStreamCell(320)).toBe("+320");
    expect(thisStreamCell(null)).toBe("None");
    expect(thisStreamCell(-50)).toBe("-50");
    expect(lastHereCell(NOW, NOW)).toBe("Today");
    expect(lastHereCell(at(2026, 12, 18), NOW)).toBe("Fri 18 Dec");
    expect(lastHereCell(at(2025, 12, 18), NOW)).toBe("Thu 18 Dec 2025");
    expect(lastHereCell(null, NOW)).toBe("Never");
    expect(showingLine(6, 6, 1482, false)).toBe("Showing 6 of 1,482.");
    expect(showingLine(2, 12, 1482, true)).toBe("Showing 2 of 12 found.");
  });

  it("say the Firebot banner, who earns nothing and the money", () => {
    expect(importedBody(1482, "Coins", { amount: 5, everyMinutes: 5 })).toBe(
      "1,482 viewers' Coins, and watching as Firebot had it: 5 every 5 minutes. Chatting, supporting and the subscribers' rate start at ShowSteward's own amounts.",
    );
    expect(nobodyLine({ you: true, logins: ["nightbot", "streamelements"] })).toBe("You, Nightbot, StreamElements");
    expect(nobodyLine({ you: false, logins: [] })).toBe("Everyone in chat earns");
    expect(oneUnit("GBP")).toBe("£1");
    expect(oneUnit("USD")).toBe("US$1");
  });

  it("read what is typed", () => {
    expect(readWhole("20,000")).toBe(20000);
    expect(readWhole("1.5")).toBeNull();
    expect(readLogins("@Nightbot, streamelements\nnightbot")).toEqual({ ok: true, logins: ["nightbot", "streamelements"] });
    expect(readLogins("not a name!").ok).toBe(false);
    expect(currencyNameProblem(" coins ", ["Coins"])).toBe("You already have coins.");
    expect(currencyNameProblem("", [])).toBe("Give it a name.");
    expect(currencyNameProblem("Gems", ["Coins"])).toBeNull();
  });

  it("keep a change to whole numbers, and Remove to what they have", () => {
    expect(changeProblem("500", "add", 12050, "Coins")).toBeNull();
    expect(changeProblem("abc", "add", 0, "Coins")).toBe("Write a whole number.");
    expect(changeProblem("0", "remove", 10, "Coins")).toBe("Write a number above 0.");
    expect(changeProblem("0", "set", 10, "Coins")).toBeNull();
    expect(changeProblem("50", "remove", 40, "Coins")).toBe("They have only 40 Coins.");
  });
});

describe("S-51's words", () => {
  it("say the games as drawn", () => {
    const slots = { ...GAMES_STARTING_SETTINGS.slots, on: true };
    const heist = { ...GAMES_STARTING_SETTINGS.heist, on: true };
    expect(slotsCard(slots, "Coins")).toBe("On your own. 10 to 1,000 Coins, once in 30 seconds each.");
    expect(heistCard(heist, "Coins")).toBe("A crew of whoever joins within a minute. 10 to 5,000 Coins, every 10 minutes.");
    expect(heistCard(GAMES_STARTING_SETTINGS.heist, "Coins")).toBe("A crew of whoever joins within a minute. Switched off here.");
    expect(slotsReturnLine(slots, "Coins")).toEqual({ problem: false, text: "Over many spins, players get back about 95 of every 100 Coins they bet." });
    expect(slotsReturnLine({ ...slots, two: { oneIn: 1, pays: 2 } }, "Coins").problem).toBe(true);
    expect(heistExample(heist.chances, 2)).toBe("In a crew of 6, about 3 get away, and each of them doubles what they put in.");
    expect(heistExample({ small: 0, medium: 0, large: 0 }, 2)).toBe("In a crew of 6, nobody gets away.");
    expect(heistExample(heist.chances, 4)).toBe("In a crew of 6, about 3 get away, and each of them takes home 4 times what they put in.");
  });

  it("say the Coins raffle as drawn, with its worked example (decision 68)", () => {
    const raffle = { ...GAMES_STARTING_SETTINGS.raffle, on: true };
    expect(raffleCard(raffle, "Coins")).toBe("A pot of 1,000 Coins split between several winners. Free to enter.");
    expect(raffleCard(GAMES_STARTING_SETTINGS.raffle, "Coins")).toBe("A pot of Coins split between several winners. Free to enter. Off.");
    expect(raffleExample(raffle, "Coins")).toBe("With 20 joining and a pot of 1,000, 5 win 200 Coins each. Everyone who joins has the same chance.");
    expect(raffleExample(raffle, "Coins", 3)).toBe("With 3 joining and a pot of 1,000, 1 wins 1,000 Coins. Everyone who joins has the same chance.");
    expect(raffleExample({ ...raffle, pot: 1000 }, "Coins", 17)).toBe(
      "With 17 joining and a pot of 1,000, 4 win 250 Coins each. Everyone who joins has the same chance.",
    );
  });

  it("say why a raffle can't start now", () => {
    const ready = { settings: { raffle: { on: true } }, pointsOn: true, live: true, rehearsing: false, raffle: null, nextRaffleAt: null, giveawayOpen: false };
    expect(raffleStartWhy(ready, NOW)).toBeNull();
    expect(raffleStartWhy({ ...ready, settings: { raffle: { on: false } } }, NOW)).toBe("The raffle is switched off. Switch it on first.");
    expect(raffleStartWhy({ ...ready, live: false }, NOW)).toBe("A raffle runs only while you're live.");
    expect(raffleStartWhy({ ...ready, live: false, rehearsing: true }, NOW)).toBeNull();
    expect(raffleStartWhy({ ...ready, giveawayOpen: true }, NOW)).toBe("A giveaway is open. The raffle can wait until it's done.");
    expect(raffleStartWhy({ ...ready, nextRaffleAt: NOW + 90_000 }, NOW)).toMatch(/^The next raffle can start in /);
  });

  it("insert a word at the cursor, over what is chosen", () => {
    expect(insertWord("Hi !", "user", 3, 3)).toEqual({ text: "Hi {user}!", cursor: 9 });
    expect(insertWord("Hi there", "user", 3, 8)).toEqual({ text: "Hi {user}", cursor: 9 });
    expect(insertWord("Hi ", "user", null, null)).toEqual({ text: "Hi {user}", cursor: 9 });
  });
});

describe("a game's currency and switch, for the big wins (S-09, S-10, S-O25, S-17)", () => {
  const points = {
    currencies: [
      { id: "coins", name: "Coins" },
      { id: "gems", name: "Gems" },
    ],
  };
  const games = {
    settings: {
      ...GAMES_STARTING_SETTINGS,
      slots: { ...GAMES_STARTING_SETTINGS.slots, on: true },
      heist: { ...GAMES_STARTING_SETTINGS.heist, currency: "gems" },
    },
  };

  it("names each game's own currency, the first for one that has gone, and says points while not known", () => {
    expect(gameCurrencyName(points, games, "heist")).toBe("Gems");
    expect(gameCurrencyName(points, games, "slots")).toBe("Coins");
    expect(currencyName(points, "stars")).toBe("Coins");
    expect(currencyName(points, null)).toBe("Coins");
    expect(gameCurrencyName(null, games, "heist")).toBe("points");
    // Games not known yet: the first currency, as the Core falls back to.
    expect(gameCurrencyName(points, null, "heist")).toBe("Coins");
  });

  it("says a game is off in the drawn words, and nothing while it is on or not known", () => {
    expect(gameOffWords(games, "heist")).toBe("The heist is off");
    expect(gameOffWords(games, "slots")).toBeNull();
    expect(gameOffWords({ settings: GAMES_STARTING_SETTINGS }, "slots")).toBe("Slots is off");
    expect(gameOffWords(null, "slots")).toBeNull();
  });
});

describe("S-13's price and D-09's tile", () => {
  it("start off, and are sent only once a command has had one", () => {
    const fresh = priceFormOf(null, "hype");
    expect(fresh).toEqual({ on: false, amount: "100", currency: "", short: "{user}, !hype costs {price} {currency}. You have {balance}." });
    expect(priceOut(fresh, null, "coins")).toBeUndefined();
    expect(priceOut({ ...fresh, on: true }, null, "coins")).toEqual({ on: true, amount: 100, currency: "coins", short: fresh.short });
    const had = { on: true, amount: 100, currency: "coins", short: "" };
    // Off, it is kept, so switching it back on brings it back.
    expect(priceOut({ ...priceFormOf(had, "hype"), on: false }, had, "coins")).toEqual({ ...had, on: false });
    expect(priceProblem({ ...fresh, on: true, amount: "0" })).toMatch(/^The price: /);
    expect(priceProblem({ ...fresh, on: false, amount: "x" })).toBeNull();
    expect(currencyWords("gold_stars")).toBe("Gold stars");
  });

  it("say a viewer's place, and what someone with none yet hears", () => {
    expect(balanceNote({ place: 4, of: 1482, thisStream: 95 })).toBe("4th of 1,482 · +95 this stream");
    expect(balanceNote({ place: 1, of: 2, thisStream: null })).toBe("1st of 2");
    expect(balanceNote({ place: null, of: 0, thisStream: null })).toBe("Earning starts with their first minutes in chat while you're live");
  });
});
