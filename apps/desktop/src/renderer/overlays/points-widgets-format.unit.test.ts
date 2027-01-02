/**
 * S-O25's "Play a pretend heist": the crew gathers one by one, then who got away shows, then the card goes.
 * S-O26's Currency: which of Viewer points' currencies a board shows, and what picking one saves.
 */
import { describe, expect, it } from "vitest";
import { currencyChange } from "./points-widgets-format.js";

describe("the leaderboard's currency", () => {
  const coins = { id: "coins", name: "Coins" };
  const gems = { id: "gems", name: "Gems" };
  const both = [coins, gems];

  it("saves the picked currency's id, and nothing when it is the one already shown", () => {
    expect(currencyChange(both, null, "gems")).toEqual({ currency: "gems" });
    // A new board already shows the first: picking it saves nothing, so it stays "the first".
    expect(currencyChange(both, null, "coins")).toBeNull();
    // Back from Gems to Coins saves Coins' id, not null: the board keeps Coins if the order changes.
    expect(currencyChange(both, "gems", "coins")).toEqual({ currency: "coins" });
    expect(currencyChange(both, "gems", "gems")).toBeNull();
    expect(currencyChange(both, null, "stars")).toBeNull();
  });
});
