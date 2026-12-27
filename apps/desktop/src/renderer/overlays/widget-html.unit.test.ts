import { describe, expect, it } from "vitest";
import type { LookHome, LookListState, LookSummary } from "@showsteward/protocol";
import { alertHtmlWords, alertPlace, htmlDrawn, htmlOf, lineHtmlWords, offWords, widgetHtmlWords } from "./widget-html.js";

const look = (id: string, home: LookHome, more: Partial<LookSummary> = {}): LookSummary => ({
  id,
  home,
  type: home.place.kind === "alert" ? "alert" : home.place.type,
  name: "Goal bar",
  themeName: "My Marquee",
  named: true,
  revision: 1,
  version: 1,
  hash: "a".repeat(64),
  at: 1,
  by: { who: "you", name: null } as unknown as LookSummary["by"],
  draftAt: null,
  held: false,
  passes: true,
  usedBy: [],
  fault: null,
  ...more,
});
const MINE = { id: "own-mine", name: "My Marquee", own: true };
const kind = look("look-kind", { theme: "own-mine", place: { kind: "type", type: "goal" } });
const one = look("look-one", { theme: "own-mine", place: { kind: "widget", type: "goal", widget: "nether" } });
const elsewhere = look("look-other", { theme: "own-other", place: { kind: "widget", type: "goal", widget: "wool" } });
const state = (looks: LookSummary[], theme: LookListState["theme"] = MINE): LookListState => ({ looks, theme });
const nether = { id: "nether", type: "goal" } as const;
const wool = { id: "wool", type: "goal" } as const;

describe("which HTML a widget has (S-O77)", () => {
  it("is its own before its kind's, and only of the theme in use", () => {
    const all = state([elsewhere, kind, one]);
    expect(htmlOf(nether, all)).toMatchObject({ look: { id: "look-one" }, instead: false, place: { kind: "widget", widget: "nether" } });
    expect(htmlOf(wool, all)).toMatchObject({ look: { id: "look-kind" }, place: { kind: "type", type: "goal" } });
    expect(htmlOf(wool, state([elsewhere, one])).look).toBeNull();
    expect(htmlOf(nether, state([kind, one], { id: "marquee", name: "Marquee", own: false })).look).toBeNull();
  });

  it("leaves out what was only started, and says so where the built-in one shows in its place", () => {
    expect(htmlOf(nether, state([kind, { ...one, named: false }])).look?.id).toBe("look-kind");
    const undrawn = { kind: "undrawn", since: 0, tries: 1, nextAt: null, text: "" } as const;
    for (const off of [{ held: true }, { passes: false }, { fault: undrawn }]) {
      const html = htmlOf(nether, state([kind, { ...one, ...off }]));
      expect([html.look?.id, html.instead, htmlDrawn(html)]).toEqual(["look-one", true, "built-in"]);
    }
    expect(htmlDrawn(htmlOf(nether, state([one])))).toEqual({ id: "look-one", hash: one.hash });
  });
});

describe("the words of How it looks (S-O77)", () => {
  it("name the theme, and whose HTML it is", () => {
    expect(widgetHtmlWords(htmlOf(wool, state([kind])), "goal")).toBe("From your theme, My Marquee, which has its own HTML for goal bars.");
    expect(widgetHtmlWords(htmlOf(nether, state([one])), "goal")).toBe("From your theme, My Marquee, which has HTML just for this goal bar.");
    expect(widgetHtmlWords(htmlOf(nether, state([])), "goal")).toBe("From your theme, My Marquee, with the built-in HTML.");
    expect(alertHtmlWords({ id: "marquee", name: "Marquee" }, { from: "built-in" })).toBe("From your theme, Marquee, which is built in.");
    expect(alertHtmlWords(MINE, { from: "theme" })).toBe("From your theme, My Marquee, which has its own HTML for alerts.");
    expect(alertHtmlWords(MINE, { from: "alert" })).toBe("From your theme, My Marquee, which has HTML just for this alert.");
  });

  it("lead to the place it is changed", () => {
    expect(alertPlace({ from: "variation" }, "cheer", 2)).toEqual({ kind: "alert", alert: "cheer", variation: 2 });
    expect(alertPlace({ from: "alert" }, "cheer", 2)).toEqual({ kind: "alert", alert: "cheer", variation: null });
    expect(alertPlace({ from: "built-in" }, "cheer")).toEqual({ kind: "type", type: "alert" });
    expect([lineHtmlWords({ from: "variation" }, "Cheer"), lineHtmlWords({ from: "theme" }, "Cheer")]).toEqual(["HTML of its own", "Same as Cheer"]);
  });

  it("say why the built-in one is showing", () => {
    expect(offWords(kind, 0)).toBeNull();
    expect(offWords({ ...kind, held: true }, 0)?.title).toBe("Its HTML stays off until you have looked at it");
    expect(offWords({ ...kind, passes: false }, 0)?.title).toContain("doesn't pass the checks");
    const slow = { kind: "slow" as const, since: 0, fps: 20, smooth: 60, counts: [], likely: null, text: "" };
    expect(offWords({ ...kind, fault: slow }, 0)?.title).toMatch(/^Its HTML was slowing your stream/);
  });
});
