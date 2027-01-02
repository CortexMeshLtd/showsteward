/** The Giveaway card's page (S-O30): its settings as shown, the still preview, and the pretend giveaway its button plays. */
import { describe, expect, it } from "vitest";
import { parseGiveawayCardProps } from "@showsteward/player";
import { GIVEAWAY_DRAW_MS, type GiveawayOnStream } from "@showsteward/protocol";
import { PRETEND_JOIN_MS, PRETEND_OPEN_MS, PRETEND_WINNER_MS, pretendGiveaway, pretendLengthMs } from "./giveaway-widget-format.js";

const pageTakes = (giveaway: GiveawayOnStream) => parseGiveawayCardProps({ giveaway }).ok;

describe("the Giveaway card's page (S-O30)", () => {
  it("plays a pretend giveaway: entries with someone in every 1.5 seconds, the draw, the winner, accepted, then gone", () => {
    const start = 50_000;
    const at = (ms: number) => pretendGiveaway(1, start, ms, 15);
    const first = at(0);
    expect(first).toMatchObject({ phase: "open", id: "pretend-1", openedAt: start, endsAt: start + PRETEND_OPEN_MS, count: 206 });
    expect(first?.phase === "open" && first.last.map((e) => e.name)).toEqual(["tin_can_tom"]);
    const later = at(PRETEND_JOIN_MS * 2);
    expect(later?.phase === "open" && later.last.map((e) => e.name)).toEqual(["Rookwood", "alexplays", "tin_can_tom"]);
    expect(later?.phase === "open" && later.last[0]!.at).toBe(start + PRETEND_JOIN_MS * 2);

    const draw = at(PRETEND_OPEN_MS);
    expect(draw).toMatchObject({ phase: "drawing", startedAt: start + PRETEND_OPEN_MS, winner: "mossy_owl", onWheel: false });
    expect(draw?.phase === "drawing" && draw.shuffle).toContain("mossy_owl");
    const won = at(PRETEND_OPEN_MS + GIVEAWAY_DRAW_MS);
    expect(won).toMatchObject({ phase: "winner", winner: "mossy_owl", claimUntil: start + PRETEND_OPEN_MS + GIVEAWAY_DRAW_MS + 60_000 });
    const accepted = at(PRETEND_OPEN_MS + GIVEAWAY_DRAW_MS + PRETEND_WINNER_MS);
    // It stays for the card's own "Keep the winner up for".
    expect(accepted).toMatchObject({ phase: "accepted", showUntil: start + pretendLengthMs(15) });
    expect(pretendGiveaway(1, start, pretendLengthMs(5), 5)).toBeNull();
    expect(pretendGiveaway(1, start, pretendLengthMs(5) - 1, 5)).toMatchObject({ phase: "accepted" });

    // Every step passes the overlay page's own check, so the preview never goes blank (lesson 166).
    for (let ms = 0; ms < pretendLengthMs(30); ms += 500) expect(pageTakes(pretendGiveaway(1, start, ms, 30)), String(ms)).toBe(true);
  });
});
