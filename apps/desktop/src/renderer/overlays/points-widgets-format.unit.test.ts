/**
 * S-O25's "Play a pretend heist": the crew gathers one by one, then who got away shows, then the card goes.
 * S-O26's Currency: which of Viewer points' currencies a board shows, and what picking one saves.
 */
import { describe, expect, it } from "vitest";
import { heistOnStreamSchema, leaderboardSettings } from "@showsteward/protocol";
import { PRETEND_GATHER_MS, PRETEND_JOIN_MS, currencyChange, leaderboardCurrency, pretendHeist } from "./points-widgets-format.js";

describe("a pretend heist", () => {
  it("gathers a crew newest first, shows who got away for the card's own time, then nothing; each run is a new heist", () => {
    const start = 1_000_000;
    const first = pretendHeist(1, start, 0, 10, "Coins");
    expect(first?.phase).toBe("gathering");
    expect(first?.phase === "gathering" && first.crew.map((c) => c.user.displayName)).toEqual(["tin_can_tom"]);
    const later = pretendHeist(1, start, PRETEND_JOIN_MS * 2 + 10, 10, "Coins");
    expect(later?.phase === "gathering" && later.crew.map((c) => c.user.displayName)).toEqual(["Rookwood", "alexplays", "tin_can_tom"]);
    expect(later?.phase === "gathering" && later.endsAt).toBe(start + PRETEND_GATHER_MS);
    const result = pretendHeist(1, start, PRETEND_GATHER_MS, 5, "Coins");
    expect(result?.phase).toBe("result");
    expect(result?.phase === "result" && result.showUntil).toBe(start + PRETEND_GATHER_MS + 5_000);
    expect(pretendHeist(1, start, PRETEND_GATHER_MS + 5_000, 5, "Coins")).toBeNull();
    expect(pretendHeist(2, start, 0, 10, "Coins")?.id).not.toBe(first?.id);
    // Each one is what the points engine would send.
    for (const at of [0, 5_000, PRETEND_GATHER_MS]) expect(heistOnStreamSchema.safeParse(pretendHeist(1, start, at, 10, "Coins")).success).toBe(true);
  });

  it("is in the heist's own currency while gathering and in the result (not always Coins)", () => {
    expect(pretendHeist(1, 0, 0, 10, "Gems")?.currency).toBe("Gems");
    expect(pretendHeist(1, 0, PRETEND_GATHER_MS, 10, "Gems")?.currency).toBe("Gems");
  });
});

describe("the leaderboard's currency", () => {
  const coins = { id: "coins", name: "Coins" };
  const gems = { id: "gems", name: "Gems" };
  const both = [coins, gems];

  it("shows the first for a new board (null), the one picked by its id, and the first again when the picked one has gone", () => {
    expect(leaderboardSettings({})?.currency).toBeNull();
    expect(leaderboardCurrency(both, null)).toEqual(coins);
    expect(leaderboardCurrency(both, "gems")).toEqual(gems);
    // As the Core reads it (points.ts boardKey): a name works too, whatever its case.
    expect(leaderboardCurrency(both, "GEMS")).toEqual(gems);
    expect(leaderboardCurrency(both, "stars")).toEqual(coins);
    expect(leaderboardCurrency([], null)).toBeNull();
  });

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
