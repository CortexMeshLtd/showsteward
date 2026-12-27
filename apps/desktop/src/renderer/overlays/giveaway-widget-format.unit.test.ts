/** The Giveaway card's page (S-O30): its settings as shown, the still preview, and the pretend giveaway its button plays. */
import { describe, expect, it } from "vitest";
import { parseGiveawayCardProps } from "@showsteward/player";
import { GIVEAWAY_CARD_DEFAULTS, GIVEAWAY_DRAW_MS, type GiveawayOnStream } from "@showsteward/protocol";
import {
  giveawayCardSettingsOf,
  namesWhenOn,
  PRETEND_JOIN_MS,
  PRETEND_OPEN_MS,
  PRETEND_WINNER_MS,
  pretendGiveaway,
  pretendLengthMs,
  secondsWords,
  stillOpen,
} from "./giveaway-widget-format.js";
import { widgetPreviewState } from "./stream-widgets-format.js";

const pageTakes = (giveaway: GiveawayOnStream) => parseGiveawayCardProps({ giveaway }).ok;

describe("the Giveaway card's page (S-O30)", () => {
  it("reads the card's settings, each missing one as drawn, and switches names off and back to what they were", () => {
    expect(giveawayCardSettingsOf({ props: {} })).toEqual(GIVEAWAY_CARD_DEFAULTS);
    expect(giveawayCardSettingsOf({ props: { names: 5, title: "" } })).toMatchObject({ names: 5, title: "", winnerSeconds: 15 });
    // One that can't be used shows the defaults rather than a broken page.
    expect(giveawayCardSettingsOf({ props: { names: 7 } })).toEqual(GIVEAWAY_CARD_DEFAULTS);
    expect([namesWhenOn(0), namesWhenOn(3), namesWhenOn(5)]).toEqual([3, 3, 5]);
    expect([secondsWords(5), secondsWords(15), secondsWords(30)]).toEqual(["5 seconds", "15 seconds", "30 seconds"]);
  });

  it("previews the drawing's open giveaway, unmarked, on the right of a small game picture", () => {
    const g = stillOpen(1_000_000);
    expect(g).toMatchObject({ phase: "open", prize: "Elden Ring key (Steam)", count: 214, who: "Followers only", test: false });
    expect(pageTakes(g)).toBe(true);
    const state = widgetPreviewState(
      { id: "g", type: "giveaway-card", x: 0, y: 0, width: 706, height: 720, layer: 0, visible: true, props: { names: 5 } },
      { look: "neon" } as never,
      { giveaway: g },
    );
    expect(state.layout.canvas).toEqual({ width: 1200, height: 675 });
    expect(state.layout.widgets[0]).toMatchObject({ x: 422, y: 0, width: 764, height: 675, props: { names: 5 }, live: { look: "neon", giveaway: g } });
  });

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
