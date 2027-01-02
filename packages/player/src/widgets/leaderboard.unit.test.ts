/** The Leaderboard on the overlay page (O-29): its settings, its rows, someone moving up, and no flicker. */
import { describe, expect, it } from "vitest";
import { LEADERBOARD_DEFAULTS, LEADERBOARD_LIMITS, sampleLeaderboard, type LeaderboardOnStream } from "@showsteward/protocol";
import { drawnHarness } from "../testing/drawn.js";
import { leaderboard, parseLeaderboardProps } from "./leaderboard.js";

const harness = () => drawnHarness([leaderboard]);
const top5 = (): LeaderboardOnStream => ({ ...sampleLeaderboard(), rows: sampleLeaderboard().rows.slice(0, 5) });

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

    // Somebody moves up, and lighting that up is switched off.
    const up = { ...top5(), currency: "Gems", movedUp: { userId: top5().rows[3]!.user.id, until: h.timers.now() + 3_000 } };
    h.place("w", "leaderboard", { board: up, lightUpMoves: false });
    expect(h.rows("w", "viewer").filter((row) => row.endsWith("up"))).toEqual([]);

    // Reset everyone: drawn at once, however soon.
    h.timers.advance(500);
    h.place("w", "leaderboard", { board: { currency: "Coins", rows: [], movedUp: null } });
    expect(h.says("w").texts.nobody).toBe("Nobody has any Coins yet");
  });
});
