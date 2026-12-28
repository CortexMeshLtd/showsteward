/** The Leaderboard on the overlay page (O-29): its settings, its rows, someone moving up, and no flicker. */
import { describe, expect, it } from "vitest";
import { LEADERBOARD_DEFAULTS, LEADERBOARD_LIMITS, POINTS_SAMPLE_PEOPLE as P, sampleLeaderboard, type LeaderboardOnStream } from "@showsteward/protocol";
import { drawnHarness } from "../testing/drawn.js";
import { leaderboard, parseLeaderboardProps } from "./leaderboard.js";

const harness = () => drawnHarness([leaderboard]);
const top5 = (): LeaderboardOnStream => ({ ...sampleLeaderboard(), rows: sampleLeaderboard().rows.slice(0, 5) });
/** O-29 "Someone moves up": Kettle_Kat into fourth, lit until `until`. */
const movedUp = (until: number): LeaderboardOnStream => {
  const rows = top5().rows;
  return {
    currency: "Coins",
    rows: [...rows.slice(0, 3), { place: 4, user: P.kettle, balance: 13_315 }, { ...rows[3]!, place: 5 }],
    movedUp: { userId: P.kettle.id, until },
  };
};

describe("the Leaderboard's props (S-O26)", () => {
  it("starts with the drawing's settings, and refuses a setting or a board it can't have", () => {
    const parsed = parseLeaderboardProps({});
    expect(parsed.ok && parsed.value).toEqual({ look: "marquee", settings: LEADERBOARD_DEFAULTS, board: null });
    expect(parseLeaderboardProps({ howMany: 4 }).ok).toBe(false);
    expect(parseLeaderboardProps({ showAmounts: "yes" }).ok).toBe(false);
    expect(parseLeaderboardProps({ board: { currency: "Coins", rows: [{ place: 0 }] } }).ok).toBe(false);
    expect(parseLeaderboardProps({ board: top5() }).ok).toBe(true);
  });
});

describe("the Leaderboard (O-29)", () => {
  it("says the top viewers under Top Coins, the first of them marked, and follows its settings", () => {
    const h = harness();
    h.place("w", "leaderboard", { board: sampleLeaderboard() });
    expect(h.says("w").texts).toEqual({ label: "Top Coins", nobody: "" });
    expect(h.rows("w", "viewer")).toEqual([
      "1 alexplays 48,210 | first",
      "2 Rookwood 31,905 | ",
      "3 DeeDeeBricks 22,640 | ",
      "4 mossy_owl 12,050 | ",
      "5 tin_can_tom 9,880 | ",
    ]);

    // O-29 "Top 3, no title": settings are drawn at once.
    h.place("w", "leaderboard", { board: sampleLeaderboard(), howMany: 3, title: "", showAmounts: false });
    expect(h.says("w").texts.label).toBe("");
    expect(h.rows("w", "viewer")).toEqual(["1 alexplays | first", "2 Rookwood | ", "3 DeeDeeBricks | "]);
    h.place("w", "leaderboard", { board: sampleLeaderboard(), howMany: 10, title: "Richest" });
    expect(h.rows("w", "viewer")).toHaveLength(10);
    expect(h.says("w").texts.label).toBe("Richest");
  });

  it("shows nothing before the Core fills it, and says so in one line before anyone has any", () => {
    const h = harness();
    h.place("w", "leaderboard", {});
    expect(h.shows("w")).toBeNull();
    h.place("w", "leaderboard", { board: { currency: "Gems", rows: [], movedUp: null } });
    expect(h.says("w")).toMatchObject({ texts: { label: "Top Gems", nobody: "Nobody has any Gems yet" }, classes: ["empty"], lists: { viewer: [] } });
  });

  it("lights someone who moves up until the Core's time, unless that is switched off", () => {
    const h = harness();
    h.place("w", "leaderboard", { board: movedUp(3_000) });
    const lit = (of: typeof h) => of.rows("w", "viewer").filter((r) => r.endsWith("up"));
    expect(lit(h)).toEqual(["4 Kettle_Kat 13,315 | up"]);
    h.timers.advance(3_000);
    expect(lit(h)).toEqual([]);

    const off = harness();
    off.place("w", "leaderboard", { board: movedUp(3_000), lightUpMoves: false });
    expect(lit(off)).toEqual([]);
  });

  it("redraws a changed board at most once every few seconds, keeping the newest, but empties at once", () => {
    const h = harness();
    const first = () => h.rows("w", "viewer")[0];
    h.place("w", "leaderboard", { board: top5() });
    h.timers.advance(1_000);
    const richer = (n: number): LeaderboardOnStream => ({ ...top5(), rows: top5().rows.map((r, i) => (i === 0 ? { ...r, balance: n } : r)) });
    h.place("w", "leaderboard", { board: richer(50_000) });
    h.place("w", "leaderboard", { board: richer(51_000) });
    expect(first()).toBe("1 alexplays 48,210 | first");
    h.timers.advance(LEADERBOARD_LIMITS.minRedrawMs - 1_000);
    expect(first()).toBe("1 alexplays 51,000 | first");

    // Another currency (S-O26's preview once the currencies are known, UX-136): drawn at once, so its title is right.
    h.timers.advance(500);
    h.place("w", "leaderboard", { board: sampleLeaderboard("points") });
    expect(h.says("w").texts.label).toBe("Top points");
    h.place("w", "leaderboard", { board: sampleLeaderboard("Coins") });
    expect(h.says("w").texts.label).toBe("Top Coins");

    // Reset everyone: drawn at once, however soon.
    h.timers.advance(500);
    h.place("w", "leaderboard", { board: { currency: "Coins", rows: [], movedUp: null } });
    expect(h.says("w").texts.nobody).toBe("Nobody has any Coins yet");
  });
});
