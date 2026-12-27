/** The Leaderboard on the overlay page (O-29): its settings, its rows, someone moving up, and no flicker. */
import { describe, expect, it } from "vitest";
import { LEADERBOARD_DEFAULTS, LEADERBOARD_LIMITS, POINTS_SAMPLE_PEOPLE as P, sampleLeaderboard, type LeaderboardOnStream } from "@showsteward/protocol";
import { widgetHarness } from "../testing/fake-dom.js";
import { leaderboard, parseLeaderboardProps } from "./leaderboard.js";

const harness = () => widgetHarness([leaderboard]);
const texts = (els: { textContent: string }[]) => els.map((e) => e.textContent);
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
  it("draws the top viewers under Top Coins, the first place in the accent, and follows its settings", () => {
    const h = harness();
    h.place("w", "leaderboard", { board: sampleLeaderboard() });
    const root = h.root("w");
    expect(root.one("ss-card__label")?.textContent).toBe("Top Coins");
    expect(texts(root.find("ss-board__place"))).toEqual(["1", "2", "3", "4", "5"]);
    expect(texts(root.find("ss-board__name"))).toEqual(["alexplays", "Rookwood", "DeeDeeBricks", "mossy_owl", "tin_can_tom"]);
    expect(texts(root.find("ss-board__amount"))).toEqual(["48,210", "31,905", "22,640", "12,050", "9,880"]);
    expect(root.find("is-first").map((r) => r.one("ss-board__name")?.textContent)).toEqual(["alexplays"]);

    // O-29 "Top 3, no title": settings are drawn at once.
    const rows = root.find("ss-board__row");
    h.place("w", "leaderboard", { board: sampleLeaderboard(), howMany: 3, title: "", showAmounts: false });
    expect(root.one("ss-card__label")?.hidden).toBe(true);
    expect(root.find("ss-board__row")).toEqual(rows.slice(0, 3));
    expect(root.find("ss-board__amount").every((a) => a.hidden)).toBe(true);
    h.place("w", "leaderboard", { board: sampleLeaderboard(), howMany: 10, title: "Richest" });
    expect(root.find("ss-board__row")).toHaveLength(10);
    expect(root.one("ss-card__label")?.textContent).toBe("Richest");
  });

  it("draws nothing before the Core fills it, and says so in one line before anyone has any", () => {
    const h = harness();
    h.place("w", "leaderboard", {});
    const root = h.root("w");
    expect(root.one("ss-board__card")?.hidden).toBe(true);
    h.place("w", "leaderboard", { board: { currency: "Gems", rows: [], movedUp: null } });
    expect(root.one("ss-board__card")?.hidden).toBe(false);
    expect(root.one("ss-card__label")?.textContent).toBe("Top Gems");
    expect(root.one("ss-board__none")?.textContent).toBe("Nobody has any Gems yet");
    expect(root.find("ss-board__row")).toHaveLength(0);
  });

  it("lights someone who moves up until the Core's time, unless that is switched off", () => {
    const h = harness();
    h.place("w", "leaderboard", { board: movedUp(3_000) });
    const root = h.root("w");
    expect(root.find("is-up").map((r) => r.one("ss-board__name")?.textContent)).toEqual(["Kettle_Kat"]);
    h.timers.advance(3_000);
    expect(root.find("is-up")).toHaveLength(0);

    const off = harness();
    off.place("w", "leaderboard", { board: movedUp(3_000), lightUpMoves: false });
    expect(off.root("w").find("is-up")).toHaveLength(0);
  });

  it("redraws a changed board at most once every few seconds, keeping the newest, but empties at once", () => {
    const h = harness();
    h.place("w", "leaderboard", { board: top5() });
    const root = h.root("w");
    const first = root.find("ss-board__row")[0];
    h.timers.advance(1_000);
    const richer = (n: number): LeaderboardOnStream => ({ ...top5(), rows: top5().rows.map((r, i) => (i === 0 ? { ...r, balance: n } : r)) });
    h.place("w", "leaderboard", { board: richer(50_000) });
    h.place("w", "leaderboard", { board: richer(51_000) });
    expect(root.one("ss-board__amount")?.textContent).toBe("48,210");
    h.timers.advance(LEADERBOARD_LIMITS.minRedrawMs - 1_000);
    expect(root.one("ss-board__amount")?.textContent).toBe("51,000");
    expect(root.find("ss-board__row")[0]).toBe(first);

    // Another currency (S-O26's preview once the currencies are known, UX-136): drawn at once, so its title is right.
    h.timers.advance(500);
    h.place("w", "leaderboard", { board: sampleLeaderboard("points") });
    expect(root.one("ss-card__label")?.textContent).toBe("Top points");
    h.place("w", "leaderboard", { board: sampleLeaderboard("Coins") });
    expect(root.one("ss-card__label")?.textContent).toBe("Top Coins");

    // Reset everyone: drawn at once, however soon.
    h.timers.advance(500);
    h.place("w", "leaderboard", { board: { currency: "Coins", rows: [], movedUp: null } });
    expect(root.one("ss-board__none")?.textContent).toBe("Nobody has any Coins yet");
  });
});
