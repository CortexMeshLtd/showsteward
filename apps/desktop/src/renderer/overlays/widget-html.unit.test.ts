import { describe, expect, it } from "vitest";
import type { LookHome, LookListState, LookSummary } from "@showsteward/protocol";
import { htmlDrawn, htmlOf } from "./widget-html.js";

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
const state = (looks: LookSummary[], theme: LookListState["theme"] = MINE): LookListState => ({ looks, theme });
const nether = { id: "nether", type: "goal" } as const;

describe("which HTML a widget has (S-O77)", () => {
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
