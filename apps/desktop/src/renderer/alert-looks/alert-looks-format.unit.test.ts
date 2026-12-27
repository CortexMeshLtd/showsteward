import type { AlertCardFault, AlertLookAlert, AlertLookNow, AlertLookState, LookListState, LookSummary } from "@showsteward/protocol";
import { describe, expect, it } from "vitest";
import { alertFaults, lookNews } from "./alert-look-routes.js";
import {
  alertCheckRows,
  causeWords,
  findGives,
  GIVES,
  givesCount,
  leavesOut,
  momentRows,
  ownWayMs,
  sawParts,
  setAnimation,
  showing,
  timeRows,
  tryAs,
  tryKey,
  tryOptions,
  tryWith,
  unseenRow,
  valueGroups,
  whereUsed,
} from "./alert-looks-format.js";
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
    expect(showing([BOARD], board)).toEqual({ id: "look-board", hash: "board-hash" });
    for (const off of [{ fault: { kind: "slow" } }, { held: true }, { passes: false }])
      expect(showing([{ ...BOARD, ...off } as LookSummary], board)).toBe("built-in");
    expect([showing([], board), showing([BOARD], now(null, "built-in"))]).toEqual(["built-in", "built-in"]);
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
  it("tries only what an alert has, and drops what the next one can't be tried with", () => {
    expect(tryWith("cheer")).toEqual({ longName: null, longMessage: null, big: null });
    expect(tryWith("follow")).toMatchObject({ longName: null, longMessage: "This alert has no message", big: expect.any(String) as string });
    expect(tryWith("hype-train").longName).toBe("This alert names nobody");
    const tried = { kind: "cheer", id: "cheer", variation: 4, animation: "neon-cheer", longName: true, longMessage: true, big: true } as const;
    expect(tryAs(tried, { kind: "follow" })).toEqual({ kind: "follow", animation: "neon-cheer", longName: true });
  });

  it("offers every alert there is and every kind there is none of", () => {
    const options = tryOptions(state());
    expect(options.slice(0, 2).map((o) => o.label)).toEqual(["Raid", "Cheer"]);
    expect(options).toHaveLength(GIVES.length);
    // Somebody else's HTML: donations before everything else, whether there is an alert for them or not.
    expect(tryOptions(state(), true).map((o) => o.label)).toEqual(["Donation", ...options.map((o) => o.label).filter((l) => l !== "Donation")]);
    expect(tryOptions(null, true)[0]!.is).toEqual({ kind: "donation" });
    expect(tryKey({ kind: "cheer", id: "cheer" }, options)).toBe("cheer");
    expect(tryKey({ kind: "follow" }, options)).toBe("kind:follow");
    expect([setAnimation("neon", "big", () => true), setAnimation("neon", "small", () => false), setAnimation(null, "big", () => true)]).toEqual([
      ...["neon-big-cheer", "marquee-small-cheer", "marquee-big-cheer"],
    ]);
  });

  it("lists the values with what they are now, the moments and the times", () => {
    const [every, own, some] = valueGroups("cheer", { texts: { title: "Wren", second: "" } });
    expect(every!.rows.map((r) => [r.written, r.now])).toEqual([
      ["{title}", "Wren"],
      ["{main}", "empty"],
      ["{second}", "empty"],
      ["{alert}", "empty"],
      ["{number}", "empty"],
    ]);
    expect([own!.heading, own!.rows.map((r) => r.written)]).toEqual(["Cheer also has", ["{user}", "{amount}", "{bits}", "{message}"]]);
    expect(some!.rows.map((r) => r.written)).toEqual([".cheer", ".has-message", ".long-name", ".tier-2", ".variation-1"]);
    const times = { lengthMs: 6_000, inMs: 600, outMs: 800 };
    expect(momentRows(times).map((r) => r.text)).toEqual(["The first 0.6 seconds", "The 4.6 seconds in between", "The last 0.8 seconds"]);
    expect(timeRows(times, 500).map((r) => r.now)).toEqual(["6.0s", "0.6s", "0.8s", "500"]);
  });

  it("takes a time as typed, within what an alert may have", () => {
    expect(["0.6", " 1,5 ", "0", "99", "", "soon"].map(ownWayMs)).toEqual([600, 1_500, 100, 3_000, null, null]);
  });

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

  it("names the alerts it never finishes, or doesn't show the words of", () => {
    const tried = (alerts: { stuck?: "donation"; blank?: Parameters<typeof unseenRow>[0] }) =>
      alertCheckRows({ alerts: { done: true, stuck: null, blank: [], ...alerts } as never })[1];
    expect(tried({ stuck: "donation" })).toMatchObject({ tone: "bad", title: "It never finishes drawing a donation" });
    expect(tried({ blank: ["donation"] })).toEqual({
      tone: "warn",
      title: "Its words can't be seen in one kind of alert",
      text: "Donation. Your viewers have the built-in card for that one",
    });
    expect(tried({ blank: ["donation", "cheer"] })).toMatchObject({
      title: "Its words can't be seen in 2 kinds of alert",
      text: "Donation and Cheer. Your viewers have the built-in card for those",
    });
    const every = tryOptions(null).map((o) => o.is.kind);
    expect(unseenRow(every.slice(0, 9))!.text).toContain("and 4 more. Your viewers");
    expect(unseenRow(every)!.title).toBe("Its words can't be seen in any alert");
    expect(unseenRow([])).toBeNull();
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

describe("what every alert gives (S-O68)", () => {
  it("is found by an alert's name, its class or a value", () => {
    expect(givesCount(findGives("").length)).toBe(`${GIVES.length} alerts`);
    expect(findGives("RAID").map((r) => r.label)).toEqual(["Raid"]);
    expect(findGives("{months}").map((r) => r.kind)).toContain("resub");
    expect(givesCount(findGives("{months}").length)).toMatch(new RegExp(`^\\d of ${GIVES.length} alerts$`));
    expect(findGives("nothing like it")).toEqual([]);
  });
});

describe("HTML that failed (S-O71)", () => {
  it("says what viewers saw, by the second", () => {
    expect(sawParts(fault()).map((p) => [p.name, p.text])).toEqual([
      ["Your HTML", "0 to 3.2 seconds"],
      ["Built-in card", "3.2 to 7 seconds, same words, same length"],
    ]);
    expect(sawParts(fault({ untilMs: 0 })).map((p) => p.text)).toEqual(["0 to 7 seconds, the whole alert"]);
    expect(causeWords({ cause: "Its pictures are big. Smaller ones are ready sooner." })).toEqual({
      title: "Its pictures are big",
      text: "Smaller ones are ready sooner.",
    });
    expect(causeWords({ cause: null })).toBeNull();
  });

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
