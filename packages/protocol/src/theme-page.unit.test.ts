/**
 * The lines of a theme page (decision 73): what is written is read back the same, whatever the theme
 * is called; every setting has a line; each mistake is told of with its line, in S-O46's words; and a
 * hostile text is read as quickly as any other.
 */
import { describe, expect, it } from "vitest";
import { builtInThemeParts, mayBeTheme, OWN_THEME_LIMITS } from "./overlay-own-themes.js";
import { ownThemePartSchema } from "./overlay-player.js";
import { themePageRules } from "./theme-page-rules.js";
import { linesOf, readThemeLines, THEME_PAGE_LIMITS, themePageFileName, writeThemeLines, type ThemePageValues } from "./theme-page.js";

const rules = themePageRules();
const values = (over: Partial<ThemePageValues> = {}): ThemePageValues => ({
  version: 1,
  name: "Midnight Arcade",
  madeFrom: "Neon",
  look: "neon",
  alertSet: "neon",
  picture: "stars.png",
  font: "BlockyCraft.ttf",
  fontFamily: "",
  parts: builtInThemeParts("neon", { accent: "#6fa88a", font: "rounded" }),
  knobs: { number: "#12ab34", name: "bungee" },
  ...over,
});
const both = { picture: true, font: true };
const text = writeThemeLines(values(), rules);
/** The good lines with one changed, read as if the first were the file's 18th, as in an exported page. */
const changed = (from: string, to: string) => {
  expect(text).toContain(from);
  const at = linesOf(text).findIndex((l) => l.startsWith(from)) + 18;
  return { at, read: readThemeLines(text.replace(from, to), rules, 18, both) };
};

describe("a theme page's lines", () => {
  it("read back as they were written, for every setting and any name", () => {
    expect(rules.part.map((l) => l.field).sort()).toEqual(Object.keys(ownThemePartSchema.shape).sort());
    for (const name of [
      "Midnight Arcade",
      "</script><script>alert(1)</script>",
      "<!-- %%SHOWSTEWARD-FONT%% $& $1",
      "// not a note: [alerts]",
      "\\u003c isn't \\ a <",
      "Ünïcode 🎉 \u2028 café",
      "corners: 8",
    ]) {
      const theme = values({ name, picture: `${name}.png`, fontFamily: "Blocky // Craft" });
      const written = writeThemeLines(theme, rules);
      expect(written).not.toContain("<");
      const read = readThemeLines(written.replaceAll("\n", "\r\n"), rules, 1, both);
      expect(read, name).toEqual({ values: theme, problems: [], problemCount: 0, newer: false });
    }
  });

  it("tell of each mistake with its line, in one plain sentence", () => {
    for (const [from, to, words] of [
      ["corners: ", "corners: 9", /^alerts corners must be a whole number from 0 to 80\. It says "9\d+"$/],
      ["text: ", "text: pink", /^alerts text must be a colour such as #ff5fa8\. It says "pink/],
      ["shadow: ", "shadow: huge", /^alerts shadow must be none, soft, glow or hard\. It says "huge/],
      ["opacity: ", "see through: ", /^"see through" isn't something a theme has$/],
      ["name: ", `name: ${"x".repeat(OWN_THEME_LIMITS.name)}`, /^name must be 1 to 40 characters\. It says "x{40}"$/],
      ["[chat]", "[chatter]", /^"chatter" isn't a part of a theme$/],
      ["[chat]", "[alerts]", /^alerts is here twice$/],
      ["shapes: ", "constructor: ", /^"constructor" isn't something a theme has$/],
      ["picture: stars.png", "picture:", /^there is a picture in the file, but the picture line is empty$/],
    ] as const) {
      const { at, read } = changed(from, to);
      expect(read.problems.find((p) => p.line === at)?.words, `${from} -> ${to}`).toMatch(words);
      expect(read.newer).toBe(false);
    }
    // The settings only one theme has go with its shapes: another's are left alone, and one nobody has is a mistake.
    expect(changed("shapes: neon", "shapes: cosy").read).toMatchObject({ problems: [], values: { look: "cosy", knobs: {} } });
    expect(changed("number: ", "sparkle: ").read.problems.map((p) => p.words)).toEqual(['"sparkle" isn\'t something a theme has']);
    const missing = readThemeLines(text.replace(/^size: .*\n/m, "").replace("alert set: neon", "// gone"), rules, 18, { picture: false, font: true });
    expect(missing.problems.map((p) => p.words)).toEqual([
      'picture says "stars.png", but there is no picture in the file',
      "alerts is missing: size",
      "the alert set line is missing",
    ]);
    // A page of a later version isn't judged by this one's lines.
    expect(changed("version: 1", "version: 2").read.newer).toBe(true);
  });

  it("count the mistakes past the most it lists, and are quick on text made to be slow", () => {
    const most = THEME_PAGE_LIMITS.valuesLength;
    for (const hostile of [
      "nonsense\n".repeat(most / 9),
      `[${" ".repeat(most)}`,
      `name: ${"\\u".repeat(most / 2)}`,
      ":/".repeat(most / 2),
      "\r".repeat(most),
    ]) {
      // No more is read, so it is read twenty times: a moment. By the square of its length one takes a second, and the test's own limit ends it.
      for (let i = 0; i < 19; i++) readThemeLines(hostile, rules, 1, { picture: false, font: false });
      const read = readThemeLines(hostile, rules, 1, { picture: false, font: false });
      expect(read.problems.length).toBeLessThanOrEqual(THEME_PAGE_LIMITS.problems);
      expect(read.problemCount).toBeGreaterThan(0);
    }
  });

  it("can be in a theme file or any web page, as far as a file's name says", () => {
    expect(["a.showsteward.html", "A.SHOWSTEWARD.HTML", "a.showsteward (1).html", "a.htm", "a.showsteward-theme"].every((n) => mayBeTheme(n))).toBe(true);
    expect(["a.png", "html", "a.html.exe", "a.zip"].some((n) => mayBeTheme(n))).toBe(false);
  });

  it("give the page a file name any computer takes", () => {
    expect(["Creeper Cosy!", "../../Été <b>", "🎉", "CON", "a".repeat(200)].map((n) => themePageFileName(n))).toEqual([
      "creeper-cosy.showsteward.html",
      "e-te-b.showsteward.html",
      "theme.showsteward.html",
      "con-theme.showsteward.html",
      `${"a".repeat(60)}.showsteward.html`,
    ]);
  });
});
