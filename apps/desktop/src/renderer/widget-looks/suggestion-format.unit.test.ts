import type { LookPlace, LookSummary } from "@showsteward/protocol";
import { describe, expect, it } from "vitest";
import {
  changedTab,
  checkWords,
  diffLines,
  noticeText,
  nowDrawn,
  SAMPLES_FOR,
  shownLine,
  suggestionOf,
  suggestionRoute,
  suggestionTitle,
  whereText,
} from "./suggestion-format.js";

const now = new Date(2026, 11, 23, 22, 0).getTime();
const at = new Date(2026, 11, 23, 21, 15).getTime();
const use = (layoutName: string) => ({ layout: layoutName.toLowerCase(), layoutName, widget: "goal" });
const assistant = { id: "a1b2c3d4", name: "Claude Desktop" };
const s = { assistant, look: "look-1", name: "Goal: Nether fund", themeName: "My Marquee", type: "goal" as const, at };

describe("suggested HTML's words", () => {
  it("say who suggests what, for which theme, when it was sent and where it would show", () => {
    expect(suggestionTitle(s)).toBe("Claude Desktop suggests a change to Goal: Nether fund");
    expect(suggestionTitle({ ...s, look: null })).toBe("Claude Desktop suggests HTML for Goal: Nether fund");
    expect(noticeText(s, now)).toBe("In My Marquee · sent at 21:15 · your stream hasn't changed");
    expect(noticeText(s, now + 86_400_000)).toBe("In My Marquee · sent on 23 Dec at 21:15 · your stream hasn't changed");
    const where = (layouts: string[], inUse = true) => whereText({ ...s, usedBy: layouts.map(use) }, now, { inUse });
    expect(where(["Gameplay", "Gameplay", "Just Chatting"])).toBe("21:15 · in My Marquee, for the goal bar in Gameplay and Just Chatting");
    expect(where(["A", "B", "C", "D", "E"])).toBe("21:15 · in My Marquee, for the goal bar in A, B, C and 2 more layouts");
    expect(where([])).toBe("21:15 · in My Marquee, and no widget uses it now");
    expect(where([], false)).toBe("21:15 · in My Marquee, which isn't on your overlay now");
    // An alert's HTML is used by alerts, not in a layout.
    const alert = { ...s, type: "alert" as const, usedBy: [] };
    const alerts = "Cheer and 2 of its 3 variations";
    expect(whereText(alert, now, { inUse: true, alerts })).toBe("21:15 · in My Marquee, used by Cheer and 2 of its 3 variations");
    expect(whereText(alert, now, { inUse: true })).toBe("21:15 · in My Marquee");
  });

  it("draw beside it what the place has now: its own, its kind's, or the built-in one, and only in that theme", () => {
    const one: LookPlace = { kind: "widget", type: "goal", widget: "w1" };
    const look = (id: string, theme: string, place: LookPlace, more: Partial<LookSummary> = {}) =>
      ({ id, home: { theme, place }, hash: `${id}-hash`, named: true, held: false, passes: true, ...more }) as LookSummary;
    const kind = look("kind", "own-a", { kind: "type", type: "goal" });
    const drawn = (looks: LookSummary[], theme = "own-a") => nowDrawn({ theme, place: one }, looks)?.look ?? null;
    expect(drawn([kind, look("one", "own-a", one)])).toBe("one");
    expect(drawn([kind])).toBe("kind");
    // Only started, waiting to be looked at, or not passing: none of these is on stream.
    for (const off of [{ named: false }, { held: true }, { passes: false }]) expect(drawn([kind, look("one", "own-a", one, off)])).toBe("kind");
    expect(drawn([kind], "own-b")).toBeNull();
  });

  it.each(["event-list", "leaderboard", "stream-tops", "now-playing", "next-stream", "countdown", "text-label", "end-credits"] as const)(
    "has buttons to try a %s with",
    (type) => {
      const samples = SAMPLES_FOR[type].map((b) => b.sample);
      expect(samples.length).toBeGreaterThan(1);
      expect(samples).not.toContain("reset");
    },
  );

  it("say what the checks found: nothing, slow, or an error since it came", () => {
    const problem = { where: "css" as const, line: 32, short: "x", text: "This blurs a large area." };
    expect(checkWords({ ok: true, problems: [] })).toEqual({ chip: { text: "Passed every check", tone: "good" }, banner: null });
    expect(checkWords({ ok: true, problems: [{ ...problem, severity: "warning", speed: true }] })).toMatchObject({
      chip: { text: "Can be used, but slow to draw" },
      banner: { text: "Line 32 of its CSS: This blurs a large area. If it does, ShowSteward puts the built-in one back by itself." },
    });
    expect(checkWords({ ok: false, problems: [{ ...problem, severity: "error" }] }).chip).toEqual({ text: "Can't be used now", tone: "bad" });
  });

  it("find the suggestion in the page's address and nothing else", () => {
    const id = "sug-0123456789ab";
    expect(suggestionOf(suggestionRoute(id))).toBe(id);
    for (const hash of ["#assistants", "#assistants/suggestion/", "#assistants/suggestion/look-1", `#assistants/suggestion/${id}/x`])
      expect(suggestionOf(hash)).toBeNull();
  });
});

describe("the lines that change", () => {
  const text = (lines: ReturnType<typeof diffLines>) => lines.map((l) => (l.kind === "gap" ? "…" : `${{ same: " ", add: "+", del: "-" }[l.kind]}${l.text}`));

  it("are shown with two lines either side, and a gap for the rest", () => {
    const before = "1\n2\n3\n4\n5\n6\n7\n8";
    expect(text(diffLines(before, "1\n2\n3\n4\nfive\n6\n7\n8"))).toEqual(["…", " 3", " 4", "-5", "+five", " 6", " 7", "…"]);
    expect(text(diffLines(before, "0\n1\n2\n3\n4\n5\n6\n7"))).toEqual(["+0", " 1", " 2", "…", " 6", " 7", "-8"]);
    expect(diffLines(before, before.replaceAll("\n", "\r\n"))).toEqual([]);
    expect(text(diffLines("", "a\nb"))).toEqual(["+a", "+b"]);
  });

  it("write out hidden characters, so what is read is what is used", () => {
    expect(shownLine("a\u202Eb\u0000\tc\u200B")).toBe("a[U+202E]b[U+0000]\tc[U+200B]");
    expect(text(diffLines("a", "a\u2066"))).toEqual(["-a", "+a[U+2066]"]);
  });

  it("are all of them, both ways, when there is too much to compare", () => {
    const many = (word: string) => Array.from({ length: 3000 }, (_, n) => `${word} ${n}`).join("\n");
    expect(diffLines(many("a"), many("b"))).toHaveLength(6000);
  });
});

describe("the tab the lines that change open on", () => {
  const look = { html: "<b>{name}</b>", css: "b { color: red }" };
  it("is the CSS when only the CSS changes, and the HTML otherwise", () => {
    expect(changedTab(look, { ...look, css: "b { color: blue }" })).toBe(1);
    expect(changedTab(look, { ...look, html: "<i>{name}</i>" })).toBe(0);
    expect(changedTab(look, { html: "<i>{name}</i>", css: "" })).toBe(0);
    expect(changedTab(look, look)).toBe(0);
    expect(changedTab(null, look)).toBe(0);
  });
});
