import type { AlertCardFault, AlertLookAlert, AlertLookNow, AlertLookState, LookListState, LookSummary } from "@showsteward/protocol";
import { describe, expect, it } from "vitest";
import { alertFaults, lookNews } from "./alert-look-routes.js";
import { alertCheckRows, leavesOut, artLook, showing, whereUsed } from "./alert-looks-format.js";
import { restingAt, seenOf, STILL } from "./alert-view.js";

const HOME = { theme: "own-punk", place: { kind: "type", type: "alert" } } as const;
const BOARD = {
  id: "look-board",
  type: "alert",
  home: HOME,
  hash: "board-hash",
  named: true,
  held: false,
  passes: true,
  fault: null,
} as unknown as LookSummary;
const now = (look: string | null, from: AlertLookNow["from"]): AlertLookNow => ({ look, from });
const board = now("look-board", "theme");
const alert = (id: string, label: string, more: Partial<AlertLookAlert> = {}): AlertLookAlert =>
  ({ id, type: id, name: `${label} alert`, label, editable: true, now: board, hasCard: true, variations: [], ...more }) as AlertLookAlert;
const state = (more: Partial<AlertLookState> = {}): AlertLookState => ({
  theme: { id: "own-punk", name: "Photocopy Punk", look: "look-board" },
  alerts: [
    alert("raid", "Raid"),
    alert("cheer", "Cheer", {
      now: now("look-ticket", "alert"),
      variations: [
        { number: 1, words: "1,000 or more", now: now("look-ticket", "alert"), hasCard: true },
        { number: 4, words: "1 to 99", now: now("look-gold", "variation"), hasCard: true },
      ],
    }),
  ],
  faults: [],
  ...more,
});
const fault = (more: Partial<AlertCardFault> = {}): AlertCardFault => ({
  ...{ id: "play-1", alert: "raid", variation: null, look: "look-board", home: HOME, how: "slow", at: 0 },
  ...{
    untilMs: 3_200,
    lengthMs: 7_000,
    fps: 14,
    smooth: 60,
    counts: [],
    likely: null,
    lookIs: { state: "off" },
    test: false,
    title: "",
    text: "",
    cause: null,
  },
  ...more,
});

describe("which HTML an alert has", () => {
  it("is drawn as the built-in card while it is off", () => {
    const raid = { type: "raid", variation: null } as const;
    expect(showing([BOARD], board, raid)).toEqual({ id: "look-board", hash: "board-hash" });
    for (const off of [{ fault: { kind: "slow" } }, { held: true }, { passes: false }])
      expect(showing([{ ...BOARD, ...off } as LookSummary], board, raid)).toBe("built-in");
    expect([showing([], board, raid), showing([BOARD], now(null, "built-in"), raid)]).toEqual(["built-in", "built-in"]);
  });
  it("is drawn as the built-in card where viewers see none of its words: the alert, or one size or tier alone", () => {
    const mine = { id: "look-board", hash: "board-hash" };
    const size = (number: number, words: string) => ({ number, words, hasCard: true, now: board });
    const drawn = (type: "cheer" | "subscription", hides: string[], variations = [size(1, "100 or more"), size(2, "1,000 or more")]) =>
      [null, 1, 2].map((number) => artLook([{ ...BOARD, hides }], { type, hasCard: true, now: board, variations }, number));
    expect(drawn("cheer", ["raid *"])).toEqual([mine, mine, mine]);
    expect(drawn("cheer", ["cheer *"])).toEqual(["built-in", "built-in", "built-in"]);
    expect(drawn("cheer", ["cheer variation-2"])).toEqual([mine, mine, "built-in"]);
    expect(drawn("subscription", ["subscription tier-1"], [])).toEqual(["built-in", "built-in", "built-in"]);
    expect(drawn("subscription", ["subscription tier-2 variation-1"], [size(1, "Tier 2"), size(2, "Tier 3")])).toEqual([mine, "built-in", mine]);
  });

  it("notices a line the HTML leaves out, but not one that is empty or only in a comment", () => {
    expect(leavesOut("<b>{title}</b><!-- {main} -->", "main", "{user} cheered")).toBe(true);
    expect(leavesOut("<b>{title}</b><p>{main}</p>", "main", "{user} cheered")).toBe(false);
    expect(leavesOut("<b>{title}</b>", "second", "  ")).toBe(false);
    expect(leavesOut(null, "main", "{user} cheered")).toBe(false);
  });

  it("opens a suggestion where its HTML is used, a variation's own among them (S-O69)", () => {
    const s = state();
    expect(whereUsed(s, "look-ticket")).toEqual({ kind: "cheer", id: "cheer" });
    expect(whereUsed(s, "look-gold")).toEqual({ kind: "cheer", id: "cheer", variation: 4 });
    expect([whereUsed(s, "look-none"), whereUsed(s, null), whereUsed(null, "look-ticket")]).toEqual([null, null, null]);
  });
});

describe("the HTML tab (S-O75)", () => {
  it("warns of a card that is empty half-way and one that is slow to be ready", () => {
    expect(alertCheckRows(null).map((r) => r.tone)).toEqual(["wait", "wait", "wait"]);
    const alerts = { done: true, stuck: null, blank: [] };
    expect(alertCheckRows({ blank: false, readyMs: 40, alerts }).map((r) => r.title)).toEqual([
      "Something shows half-way through",
      "Its words show in every kind of alert",
      "Ready in time: 0.1 seconds",
    ]);
    expect(alertCheckRows({ blank: true, readyMs: 2_400 }).map((r) => [r.tone, r.title])).toEqual([
      ["warn", "Its words don't show half-way through"],
      ["wait", "Trying it as every kind of alert"],
      ["warn", "Slow to be ready: 2.4 seconds"],
    ]);
  });

  it("shows the card as big as there is room for, or the whole screen", () => {
    const room = { width: 480, height: 270 };
    expect(seenOf("whole", undefined, room)).toMatchObject({ x: 0, y: 0, width: 1_920, height: 1_080, scale: 0.25, left: 0, top: 0 });
    const close = seenOf("close", { x: 0, y: 720, width: 960, height: 360 }, room);
    expect(close.scale).toBeCloseTo(0.47);
    // In the corner: nothing past the edge of the screen is asked for, and the card stays in the middle.
    expect([close.x, close.left > 0, close.y + close.height]).toEqual([0, true, 1_080]);
    // An animation with no card is seen whole.
    expect(seenOf("close", null, room).scale).toBe(0.25);
  });

  it("rests a small picture in the middle of a short alert, and where the others rest in a longer one", () => {
    expect(restingAt(STILL, { lengthMs: 3_000, inMs: 500, outMs: 600 })).toEqual({ ...STILL, at: 1_450, turn: 1_450 });
    expect(restingAt(STILL, { lengthMs: 9_000, inMs: 900, outMs: 700 })).toBe(STILL);
    expect(restingAt(STILL, null)).toBe(STILL);
  });
});

describe("HTML that failed (S-O71)", () => {
  it("is news on the dashboard for a viewer's alert, not for a test or for too many at once", () => {
    const faults = [fault(), fault({ id: "2", test: true }), fault({ id: "3", how: "crowded" }), fault({ id: "4", alert: null })];
    expect(alertFaults(state({ faults }))).toEqual([
      {
        ...{ key: "alert-look-play-1", title: "Your HTML couldn't show all of an alert", text: "The alert was still seen in full" },
        route: "#overlay-themes/own-punk/alert/html",
      },
    ]);
    // An alert's own HTML leads to its own place in the theme, and one that has gone since to the alert.
    const cheer = { theme: "own-punk", place: { kind: "alert", alert: "cheer", variation: 4 } } as const;
    expect(alertFaults(state({ faults: [fault({ home: cheer })] }))[0]!.route).toBe("#overlay-themes/own-punk/alert/cheer/4/html");
    expect(alertFaults(state({ faults: [fault({ home: null })] }))[0]!.route).toBe("#alerts/raid");
    // Started again since: only the HTML is known to be off.
    const looks = { looks: [{ ...BOARD, fault: { kind: "slow" }, alerts: "every alert", usedBy: [] }] } as unknown as LookListState;
    expect(lookNews(looks, state()).map((n) => [n.key, n.title])).toEqual([["look-board", "Alerts went back to the built-in card"]]);
    expect(lookNews(looks, state({ faults: [fault()] })).map((n) => n.key)).toEqual(["alert-look-play-1"]);
    expect(lookNews(looks, state({ faults: [fault({ test: true })] })).map((n) => n.key)).toEqual(["look-board"]);
    // One that stood the whole overlay still may have left it so.
    const froze = { looks: [{ ...looks.looks[0], fault: { kind: "stuck", since: 1, page: true, text: "" } }] } as unknown as LookListState;
    expect(lookNews(froze, state())[0]!.text).toBe("Your HTML made your whole overlay stand still. If it still does, refresh its browser source in OBS");
    expect(lookNews(null, null)).toEqual([]);
  });
});
