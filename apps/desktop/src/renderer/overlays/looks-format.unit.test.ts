import {
  isLookCardType,
  lookKindOf,
  LOOK_MADE_UP,
  LOOK_TYPES,
  lookTestSchema,
  type Asset,
  type LookPlace,
  type LookProblem,
  type LookSummary,
  type LookTest,
  type LookType,
} from "@showsteward/protocol";
import { lookNow } from "@showsteward/player";
import { describe, expect, it } from "vitest";
import { LOOK_KIND_SCREENS } from "./look-kind-screens.js";
import { lookFaults, themeRoute, themeRouteOf, themeTabRoute } from "./look-routes.js";
import {
  afterTest,
  changeEnd,
  checkRows,
  codeLines,
  drawnAsAll,
  drawRow,
  faultWords,
  fileNameFor,
  frameBars,
  indented,
  insertion,
  isFull,
  lineAt,
  lineSpan,
  nextProblem,
  previewWords,
  problemsHead,
  testButtons,
  undrawnWords,
  unusedSettings,
  usesStyle,
  valueRows,
  versionLine,
} from "./looks-format.js";

const summary = (over: Partial<LookSummary> = {}): LookSummary => ({
  id: "look-nether",
  home: { theme: "own-punk", place: { kind: "widget", type: "goal", widget: "nether" } },
  type: "goal",
  name: "Goal: Nether fund",
  themeName: "Photocopy Punk",
  named: true,
  revision: 4,
  version: 4,
  hash: "a".repeat(16),
  at: 0,
  by: { who: "you", name: null },
  draftAt: null,
  held: false,
  passes: true,
  usedBy: [],
  fault: null,
  ...over,
});
const slow = { kind: "slow" as const, since: 0, fps: 22, smooth: 60, counts: [60, 22, 24, 58], likely: null, text: "" };
const goal = { label: "Nether fund", current: 35, target: 100, currency: "GBP" };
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

  it("is where the dashboard leads for HTML that failed, but only for one that a widget has", () => {
    const used = [{ layout: "main", layoutName: "Gameplay", widget: "nether" }];
    expect(lookFaults({ theme: null as never, looks: [summary({ fault: slow }), summary({ id: "look-b", fault: slow, usedBy: used })] })).toEqual([
      { title: "Goal: Nether fund went back to the built-in HTML", route: "#overlay-themes/own-punk/goal/widget/nether/html", look: "look-b" },
    ]);
    // Alerts have news of their own (alert-look-routes.ts).
    expect(lookFaults({ theme: null as never, looks: [summary({ type: "alert", fault: slow, usedBy: used })] })).toEqual([]);
    expect(lookFaults(null)).toEqual([]);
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
  it("lists every value with what it is now", () => {
    const rows = valueRows("goal", goal, false);
    expect(rows.map((r) => [r.written, r.now])).toEqual([
      ["{name}", "Nether fund"],
      ["{amount}", "£35"],
      ["{target}", "£100"],
      ["{left}", "£65"],
      ["{reached}", "nothing yet"],
      ["--percent", "35"],
      [".reached", "no"],
    ]);
    expect(valueRows("latest-follower", { label: "Latest follower" }, true).map((r) => r.now)).toEqual(["nobody yet", "nobody yet", "yes"]);
  });

  it("lists what each chat message has, and what else decides it", () => {
    expect(valueRows("chat", {}, false)).toEqual([
      { written: 'each="message"', text: "Repeats this piece of HTML for each message on show" },
      { written: "{name}", text: "Who said it", note: 'Badges are part of it while "Show badges" is on' },
      { written: "{message}", text: "What they said, with emotes as pictures" },
      { written: "{source}", text: "The channel it came from, in Twitch's shared chat. Empty for your own" },
      { written: ".mod", text: "On a moderator's message. Also .vip, .sub, .host, .action, .other and .leaving" },
      { written: "--name-colour", text: "The viewer's own colour on Twitch", note: 'The accent colour while "Name colours" is "Theme"' },
      { written: 'data-newest="top"', text: "On the widget when the newest message is at the top" },
    ]);
  });

  it("puts a value where it works", () => {
    expect(insertion('each="message"')).toEqual({ where: "html", text: 'each="message"' });
    expect(insertion('data-newest="top"')).toEqual({ where: "css", text: '[data-newest="top"]' });
    expect(insertion("{name}")).toEqual({ where: "html", text: "{name}" });
    expect(insertion("--percent")).toEqual({ where: "css", text: "var(--percent)" });
    expect(insertion(".reached")).toEqual({ where: "css", text: ".reached" });
  });

  it("adds £10 up to the target, fills it, and starts again from the widget's own numbers", () => {
    expect(testButtons("goal", goal).map((b) => b.label)).toEqual(["£10 donation", "Goal reached", "A very long name", "Start again"]);
    const once = afterTest("goal", "more", goal, null);
    expect(once).toEqual({ current: 45 });
    expect(afterTest("goal", "more", { ...goal, current: 95 }, once)).toEqual({ current: 100 });
    expect(isFull("goal", { ...goal, current: 100 })).toBe(true);
    expect(afterTest("goal", "reset", goal, once)).toBeNull();
    expect(testButtons("goal", { ...goal, currency: "", target: 500 })[0]?.label).toBe("50 more");
  });

  it("makes each follow somebody else, so it is seen", () => {
    expect(afterTest("latest-follower", "more", { name: "mossy_owl" }, null)).toEqual({ name: "new_neighbour" });
    expect(afterTest("latest-follower", "more", { name: "a_real_viewer" }, null)).toEqual({ name: "mossy_owl" });
    expect(afterTest("latest-donation", "none", {}, null)).toEqual({ name: null, amount: null });
  });

  it("adds made-up chat messages, each in its turn, and takes the newest off again", () => {
    expect(testButtons("chat", {}).map((b) => b.label)).toEqual(["Chat message", "A mod's message", "A very long message", "A message is removed"]);
    let now: LookTest | null = null;
    const press = (...tests: string[]) => tests.map((test) => (now = afterTest("chat", test, {}, now))?.lines?.at(-1)?.line);
    expect(press("more", "more", "mod", "more", "long", "removed")).toEqual(["cosiest", "found", "pinned", "gg", "long", "gg"]);
    expect(previewWords("chat", { lines: now!.lines })).toBe("7 made-up messages, the newest new_neighbour: GG");
    // As many as a chat box has room for, however often it is pressed, and never fewer than none.
    press(...Array.from({ length: 40 }, () => "more"));
    expect(now!.lines).toHaveLength(16);
    expect(lookTestSchema.safeParse(now).success).toBe(true);
    press(...Array.from({ length: 20 }, () => "removed"));
    expect(now).toEqual({ lines: [] });
    // There is no way to ask for anybody's own words.
    expect(lookTestSchema.safeParse({ lines: [{ n: 1, line: "a viewer's words" }] }).success).toBe(false);
    expect(lookTestSchema.safeParse({ lines: [{ n: 1, line: "gg", text: "a viewer's words" }] }).success).toBe(false);
  });

  it("says a preview in words", () => {
    expect(previewWords("goal", goal)).toBe("Nether fund, £35 of £100");
    expect(previewWords("latest-follower", {})).toBe("nothing to show yet");
  });
});

describe("the kinds whose preview is made of steps", () => {
  const types = Object.keys(LOOK_KIND_SCREENS) as LookType[];
  const card = { artwork: true, artist: true, requestText: "Requested by {name}" };
  const drawn = (type: LookType, now: LookTest | null) => ({
    look: "marquee",
    ...LOOK_MADE_UP[type]!.live({ props: {}, steps: now?.steps ?? [], since: 1_800_000_000_000, now: 1_800_000_000_000, card }),
  });

  it("are every kind but the goal, the counter, the latest ones, chat and alerts", () => {
    expect(types.sort()).toEqual(LOOK_TYPES.filter((t) => !["goal", "counter", "latest-follower", "latest-donation", "chat", "alert"].includes(t)).sort());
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
  it("counts what must be put right apart from what is only advice", () => {
    expect(problemsHead([])).toBe("No problems");
    expect(problemsHead([problem("css", 1, "warning")])).toBe("1 thing to know. You can still use it");
    expect(problemsHead([problem("css", 1, "warning"), problem("html", 2)])).toBe("1 problem to fix before you can save");
  });

  it("is quick under 4 ms, slow over it, and says when it isn't known yet", () => {
    expect(drawRow(0.4)).toMatchObject({ tone: "good", title: "Quick to draw: 0.4 ms a frame" });
    expect(drawRow(4)).toMatchObject({ tone: "good" });
    expect(drawRow(9.84)).toMatchObject({ tone: "warn", title: "Slow to draw: 9.8 ms a frame" });
    expect(drawRow(12.4)).toMatchObject({ tone: "warn", title: "Slow to draw: 12.4 ms a frame" });
    expect(drawRow(undefined).tone).toBe("wait");
    expect(
      checkRows({ problems: [problem("html", 1, "error", "onclick runs a script, so it can't be used.")], bytes: 2_048, parts: 9 }, drawRow(1)).map(
        (r) => r.tone,
      ),
    ).toEqual(["bad", "good", "good", "good"]);
    // A wide blur takes no time to lay out, so the measurement alone would call it quick.
    const blur = { ...problem("css", 9, "warning", "A blur of 60 px is slow to draw."), short: "Slow to draw", speed: true };
    expect(checkRows({ problems: [blur], bytes: 2_048, parts: 9 }, drawRow(0.2)).at(-1)).toMatchObject({ tone: "warn", title: "Slow to draw: CSS, line 9" });
    // Known to move smoothly here, nothing has to be guessed.
    const smooth = drawRow(0.2, null, { fps: 60, still: 60 });
    expect(checkRows({ problems: [blur], bytes: 2_048, parts: 9 }, smooth, true).at(-1)).toBe(smooth);
  });

  it("says when it drops frames while it moves, and what is likely to blame only where that was found", () => {
    const moves = { fps: 14.6, still: 60 };
    expect(drawRow(1, null, { ...moves, cause: { what: "blur", on: ".glow" } })).toEqual({
      tone: "warn",
      title: "This drops frames while it moves",
      text: "15 frames a second on this PC, and 60 while it stands still. The likely cause is the blur on .glow",
    });
    expect(drawRow(1, null, moves).text).not.toContain("cause");
    // A preview drawn 30 times a second is no fault of the HTML's.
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

  it("marks the slow counts, and says why one couldn't be drawn and when it is tried again", () => {
    expect(frameBars(slow)).toEqual([
      { percent: 100, slow: false },
      { percent: 37, slow: true },
      { percent: 40, slow: true },
      { percent: 97, slow: false },
    ]);
    const undrawn = {
      kind: "undrawn" as const,
      since: now,
      tries: 3,
      nextAt: now + 240_000,
      text: "Its HTML couldn't be drawn, so the built-in one is showing. Its file lava.png is missing or can't be read.",
    };
    expect(faultWords(undrawn, now)).toEqual({
      title: "Its HTML couldn't be drawn, so the built-in one is showing",
      text: "Since 20:00. Its file lava.png is missing or can't be read. ShowSteward tries again by itself: next in 4 minutes.",
    });
    expect(faultWords(slow, now).title).toBe("Its HTML was slowing your stream, so the built-in one is showing");
    const stuck = { kind: "stuck" as const, since: now, page: false, text: "" };
    expect(faultWords(stuck, now)).toEqual({
      title: "Its HTML stopped answering, so the built-in one is showing",
      text: "Since 20:00. It stays off until you change it or try it again.",
    });
    expect(faultWords({ ...stuck, page: true }, now)).toEqual({
      title: "Its HTML made your whole overlay stand still, so it is switched off",
      text: "Since 20:00. It stays off until you change it or try it again. If your overlay in OBS still doesn't move, refresh its browser source.",
    });
  });

  it("knows how HTML draws once it has been tried as all it is for, and says what it never finishes", () => {
    const tried = { done: true, stuck: null, blank: [] };
    expect([drawnAsAll("goal", { ms: 1 }), drawnAsAll("goal", {}), drawnAsAll("alert", { ms: 1 })]).toEqual([true, false, false]);
    expect([drawnAsAll("alert", { ms: 1, alerts: { ...tried, done: false } }), drawnAsAll("alert", { ms: 1, alerts: tried })]).toEqual([false, true]);
    expect(undrawnWords({ state: "shown", alerts: { ...tried, stuck: "gift" } })).toBe("It never finishes drawing a gift of subs");
    expect(undrawnWords({ state: "stuck" })).toBe("It never finishes drawing");
    expect(undrawnWords({ state: "shown", alerts: tried })).toBeNull();
  });
});
