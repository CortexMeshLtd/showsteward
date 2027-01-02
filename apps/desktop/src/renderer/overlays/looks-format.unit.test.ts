import {
  isLookCardType,
  lookKindOf,
  LOOK_MADE_UP,
  lookTestSchema,
  type Asset,
  type LookPlace,
  type LookProblem,
  type LookTest,
  type LookType,
} from "@showsteward/protocol";
import { lookNow } from "@showsteward/player";
import { describe, expect, it } from "vitest";
import { LOOK_KIND_SCREENS } from "./look-kind-screens.js";
import { themeRoute, themeRouteOf, themeTabRoute } from "./look-routes.js";
import {
  afterTest,
  changeEnd,
  checkRows,
  codeLines,
  drawRow,
  fileNameFor,
  indented,
  insertion,
  lineAt,
  lineSpan,
  nextProblem,
  previewWords,
  unusedSettings,
  usesStyle,
  valueRows,
  versionLine,
} from "./looks-format.js";

const problem = (where: "html" | "css", line: number, severity: LookProblem["severity"] = "error", text = "x"): LookProblem => ({
  severity,
  where,
  line,
  short: "x",
  text,
});

describe("the way into a theme (S-O06, S-O84, S-O91)", () => {
  it("keeps the tab, the place and its page in the address, and nothing else opens a theme", () => {
    const places: [LookPlace, string][] = [
      [{ kind: "type", type: "goal" }, "goal"],
      [{ kind: "type", type: "alert" }, "alert"],
      [{ kind: "type", type: "name-tag" }, "name-tag"],
      [{ kind: "widget", type: "wheel", widget: "w2" }, "wheel/widget/w2"],
      [{ kind: "widget", type: "now-playing", widget: "w1" }, "now-playing/widget/w1"],
      [{ kind: "alert", alert: "cheer", variation: null }, "alert/cheer"],
      [{ kind: "alert", alert: "cheer", variation: 4 }, "alert/cheer/4"],
    ];
    for (const [at, key] of places)
      for (const page of ["style", "html", "versions", null] as const) {
        const route = themeRoute("own-punk", at, page);
        expect(route).toBe(`#overlay-themes/own-punk/${key}${page ? `/${page}` : ""}`);
        expect(themeRouteOf(route)).toEqual({ id: "own-punk", tab: "look", at, page, alert: null });
      }
    // The part's address, from before a name tag had HTML of its own.
    expect(themeRouteOf("#overlay-themes/own-punk/tags")).toMatchObject({ at: { kind: "type", type: "name-tag" }, page: null });
    // A built-in theme has the same four tabs.
    for (const tab of ["look", "alerts", "animations", "files"] as const)
      expect(themeRouteOf(themeTabRoute("marquee", tab))).toEqual({ id: "marquee", tab, at: null, page: null, alert: null });
    expect(themeRouteOf(themeTabRoute("marquee", "alerts", "cheer/2"))).toMatchObject({ tab: "alerts", alert: "cheer/2" });
    for (const other of [
      "#overlay-themes",
      "#overlay-themes/animations",
      "#overlay-themes/files",
      "#overlay-themes/marquee/animations/own-mine",
      "#overlay-themes/own-punk/looks",
      "#overlay-themes/own-punk/alerts/Not a key",
      "#overlay-themes/own-punk/goal/widget",
      "#overlay-layout/main/goal",
    ])
      expect(themeRouteOf(other), other).toBeNull();
  });
});

describe("a widget's settings", () => {
  it("says which settings it takes no notice of, and doesn't take one setting's name for another's", () => {
    const source = { html: "<p>{name}</p>", css: "p { color: var(--ss-card-text); } /* var(--ss-align) */" };
    expect(unusedSettings("goal", source)).toEqual({ label: false, align: true });
    expect(unusedSettings("latest-follower", source).label).toBe(true);
    expect(unusedSettings("chat", source)).toMatchObject({ label: false, align: false, size: true, colours: true });
    expect(usesStyle(source, "--ss-card")).toBe(false);
    expect(usesStyle(source, "--ss-card-text")).toBe(true);
  });
});

describe("the values and the test buttons", () => {
  it("puts a value where it works", () => {
    expect(insertion('each="message"')).toEqual({ where: "html", text: 'each="message"' });
    expect(insertion('data-newest="top"')).toEqual({ where: "css", text: '[data-newest="top"]' });
    expect(insertion("{name}")).toEqual({ where: "html", text: "{name}" });
    expect(insertion("--percent")).toEqual({ where: "css", text: "var(--percent)" });
    expect(insertion(".reached")).toEqual({ where: "css", text: ".reached" });
  });
});

describe("the kinds whose preview is made of steps", () => {
  const types = Object.keys(LOOK_KIND_SCREENS) as LookType[];
  const card = { artwork: true, artist: true, requestText: "Requested by {name}" };
  const drawn = (type: LookType, now: LookTest | null) => ({
    look: "marquee",
    ...LOOK_MADE_UP[type]!.live({ props: {}, steps: now?.steps ?? [], since: 1_800_000_000_000, now: 1_800_000_000_000, card }),
  });

  it.each(types)("%s has something to draw to begin with and after each button, and says so in words", (type) => {
    const screen = LOOK_KIND_SCREENS[type]!;
    expect(screen.buttons.length).toBeGreaterThanOrEqual(3);
    // One for each stage, for a card that comes and goes.
    expect(screen.buttons.length).toBeLessThanOrEqual(isLookCardType(type) ? 7 : 5);
    let now: LookTest | null = null;
    const seen = [previewWords(type, drawn(type, now))];
    for (const { id, label } of screen.buttons) {
      now = afterTest(type, id, drawn(type, now), now);
      if (id === "reset") expect(now).toBeNull();
      else expect(lookTestSchema.safeParse(now).success, label).toBe(true);
      const props = drawn(type, now);
      expect(lookNow(type, props), label).not.toBeNull();
      seen.push(previewWords(type, props));
      expect(seen.at(-1), label).not.toMatch(/undefined|nothing to show/);
    }
    // Pressing one is seen, and "Start again" goes back to how it was.
    expect(new Set(seen).size).toBeGreaterThan(1);
    if (screen.buttons.at(-1)!.id === "reset") expect(seen.at(-1)).toBe(seen[0]);
    // Pressed for a long time: it starts afresh rather than asking for more than may be.
    for (let i = 0; i < 70; i++) now = afterTest(type, screen.buttons[0]!.id, drawn(type, now), now);
    expect(lookTestSchema.safeParse(now).success).toBe(true);
  });

  it.each(types)("%s lists each value once with what it is, and knows which settings a look leaves out", (type) => {
    const rows = valueRows(type, drawn(type, null), false);
    const kind = lookKindOf(type);
    const inLists = Object.values(kind.lists ?? {}).flatMap((l) => [...Object.keys(l.texts), ...Object.keys(l.classes)]);
    for (const name of [...Object.keys(kind.texts), ...Object.keys(kind.vars), ...Object.keys(kind.classes), ...inLists])
      expect(
        rows.some((r) => r.written.includes(name) || r.text.includes(name)),
        name,
      ).toBe(true);
    // A list may have a value of the same name as the widget, such as {name}, and says which it is.
    expect(new Set(rows.map((r) => `${r.written} ${r.text}`)).size).toBe(rows.length);
    // Everything a setting is said to be used by is something a look of this kind can have.
    const settings = Object.entries(LOOK_KIND_SCREENS[type]!.settings);
    const style = ["--ss-size", "--ss-align", "--ss-card-text"];
    for (const by of settings.flatMap(([, written]) => written)) expect(style.includes(by) || rows.some((r) => r.written.includes(by)), by).toBe(true);
    expect(Object.values(unusedSettings(type, { html: "<b>x</b>", css: "" }))).toEqual(settings.map(() => true));
    const html = settings.map(([, by]) => (by[0]!.startsWith("each") ? `<p ${by[0]}></p>` : by[0])).join("");
    const css = settings.map(([, by]) => (by[0]!.startsWith("--") ? `a { width: var(${by[0]}) }` : `${by[0]} { top: 0 }`)).join("");
    expect(Object.values(unusedSettings(type, { html, css }))).toEqual(settings.map(() => false));
  });
});

describe("the checks", () => {
  it("a wide blur is slow whatever the measurement says, until it is known to move smoothly here", () => {
    // A wide blur takes no time to lay out, so the measurement alone would call it quick.
    const blur = { ...problem("css", 9, "warning", "A blur of 60 px is slow to draw."), short: "Slow to draw", speed: true };
    expect(checkRows({ problems: [blur], bytes: 2_048, parts: 9 }, drawRow(0.2)).at(-1)).toMatchObject({ tone: "warn", title: "Slow to draw: CSS, line 9" });
    // Known to move smoothly here, nothing has to be guessed.
    const smooth = drawRow(0.2, null, { fps: 60, still: 60 });
    expect(checkRows({ problems: [blur], bytes: 2_048, parts: 9 }, smooth, true).at(-1)).toBe(smooth);
  });

  it("a preview drawn 30 times a second is no fault of the HTML's", () => {
    expect(drawRow(1, null, { fps: 30, still: 30 })).toMatchObject({ tone: "good" });
  });
});

describe("the code", () => {
  it("colours tags, values and comments, a comment over two lines too, and loses no letter", () => {
    const html = '<!-- a\nb -->\n<b class="x">{name}</b> 1 < 2';
    const lines = codeLines("html", html);
    expect(lines.map((l) => l.map((p) => p.text).join("")).join("\n")).toBe(html);
    expect(lines[1]).toEqual([{ tone: "c", text: "b -->" }]);
    expect(lines[2]?.filter((p) => p.tone).map((p) => `${p.tone}:${p.text}`)).toEqual(["t:<b", 's:"x"', "v:{name}", "t:</b"]);
    expect(
      codeLines("css", "a { color: #fff; width: var(--percent); }")[0]
        ?.filter((p) => p.tone)
        .map((p) => p.text),
    ).toEqual(["color", "#fff", "width", "var(--percent"]);
  });

  it("finds a line, the line of a place, and the next problem, round again after the last", () => {
    expect(lineSpan("ab\ncde\nf", 2)).toEqual([3, 6]);
    expect(lineAt("ab\ncde\nf", 4)).toBe(2);
    const all = [problem("css", 3), problem("html", 7), problem("html", 2)];
    expect(nextProblem(all, null)).toMatchObject({ where: "html", line: 2 });
    expect(nextProblem(all, { where: "html", line: 2 })).toMatchObject({ where: "html", line: 7 });
    expect(nextProblem(all, { where: "css", line: 3 })).toMatchObject({ where: "html", line: 2 });
    expect(nextProblem([], null)).toBeNull();
  });

  it("finds where a change ends, so the cursor goes there after Undo", () => {
    expect(changeEnd("a { top: 0 }", "a { top: 12px }")).toBe("a { top: 12px".length);
    expect(changeEnd("aaa", "aa")).toBe(2);
    expect(changeEnd("", "<b></b>")).toBe(7);
    expect(changeEnd("one\ntwo\nsix", "one\nsix")).toBe(4);
  });

  it("moves the lines chosen in and out, and not the one after them", () => {
    const text = "a\n  b\nc";
    expect(indented(text, 0, 6, false)).toEqual({ start: 0, end: 5, text: "  a\n    b" });
    expect(indented(text, 0, 5, true)).toEqual({ start: 0, end: 5, text: "a\nb" });
  });
});

it("names a picture or font for the code: its own name, in letters a look may use, and not one it has", () => {
  const name = (text: string, format: Asset["format"], ...taken: string[]) => fileNameFor({ name: text, format }, new Set(taken));
  expect(name("Lava trough (2).png", "png")).toBe("Lava-trough-2.png");
  expect(name("Café.jpeg", "jpeg")).toBe("Cafe.jpg");
  expect(name("溶岩", "png")).toBe("file.png");
  expect(name("lava", "png", "lava.png", "lava-2.png")).toBe("lava-3.png");
});

describe("versions and faults", () => {
  const now = new Date(2026, 11, 23, 20, 0).getTime();
  it("says who made each version, and when", () => {
    const at = new Date(2026, 11, 23, 19, 42).getTime();
    const you = { who: "you" as const, name: null };
    expect(versionLine({ number: 4, by: you, from: null, at }, 4, true, now)).toBe("On stream now · you, today 19:42");
    expect(
      versionLine({ number: 3, by: { who: "assistant", name: "Claude Desktop" }, from: null, at: new Date(2026, 11, 20, 21, 15).getTime() }, 4, true, now),
    ).toBe("Claude Desktop, and you said yes · 20 Dec 21:15");
    expect(versionLine({ number: 1, by: you, from: "A copy of the built-in one", at }, 4, true, now)).toBe("A copy of the built-in one · today 19:42");
    expect(versionLine({ number: 4, by: you, from: null, at }, 4, false, now)).toMatch(/^The newest/);
  });
});
