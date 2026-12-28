import { describe, expect, it } from "vitest";
import { LOOK_LIMITS } from "../widget-look-rules.js";
import { checkLookSource } from "./check.js";
import { readHtml } from "./html-tokens.js";

const names = (n: number): string => Array.from({ length: n }, (_, i) => `a${i.toString(36)}`).join(" ");
/** The quickest of three, in ms, so that a busy computer is not taken for slow HTML. */
const took = (run: () => unknown): number =>
  Math.min(
    ...[1, 2, 3].map(() => {
      const from = Date.now();
      run();
      return Date.now() - from;
    }),
  );

describe("reading a look's HTML", () => {
  it("takes the first of two attributes with one name, as a browser does", () => {
    expect(readHtml('<p ID=a id="b" class=c Class=d>')).toMatchObject([
      {
        kind: "open",
        name: "p",
        attributes: [
          { name: "id", value: "a" },
          { name: "class", value: "c" },
        ],
      },
    ]);
  });

  it("finds where a comment and a tag's own text end, and carries on after them", () => {
    const read = readHtml("<!-- a --><b>1</b><!-- <i> --!><script>x</b></script><!-- b --><script>y</script><u>2<!-- never ended <s>");
    expect(read.map((t) => (t.kind === "text" ? t.text : t.kind === "comment" ? `!${t.ended}` : `${t.kind} ${t.name}`))).toEqual([
      ...["!true", "open b", "1", "close b", "!true", "open script", "close script", "!true", "open script", "close script", "open u", "2", "!false"],
    ]);
  });

  // Each of these took time by the square of its length: a second or more at this size, and minutes at ten times it.
  it.each([
    ["different attributes on one tag", `<p ${names(100_000)}>`],
    ["comments that never end", "<!-- ".repeat(100_000)],
    ["scripts that never end", "<script>".repeat(60_000)],
  ])("takes no longer than there is of it: %s", (_name, html) => {
    expect(took(() => readHtml(html))).toBeLessThan(1_000);
  });

  it.each([
    ["attributes", `<p ${names(16_000)}>x</p>`],
    ["end tags for nothing", "<b>".repeat(4_000) + "</i>".repeat(12_000)],
    ["values there are none of", "{nmae}".repeat(10_000)],
    ["values nested in a list's own", `<p>${"{text}".repeat(10_000)}</p>`],
    ["elements and rules for all of them", "<b>".repeat(7_000), "b{}".repeat(10_000)],
    ["elements and rules with an address", `<svg id="a">${"<g/>".repeat(7_000)}</svg>`, "*{mask:url(#a)}".repeat(2_000)],
    ["rules inside each other", "<b>{name}</b>", `${"&,b{".repeat(8_000)}mask:url(#a)${"}".repeat(8_000)}`],
  ])("is checked in no time at its longest: %s", (_name, html, css = "") => {
    // The first run is slower for everything.
    checkLookSource("goal", { html: "<b>{name}</b>", css: "", files: [] });
    expect(took(() => checkLookSource("goal", { html, css, files: [], arriving: true }))).toBeLessThan(250);
  });
});

describe("how many attributes one tag may have", () => {
  const said = (n: number, arriving: boolean) => {
    const style = Array.from({ length: n }, (_, i) => `data-a${i}="1"`).join(" ");
    const { problems } = checkLookSource("goal", { html: `<b ${style}>{name}</b>`, css: "", files: [], arriving });
    return problems.filter((p) => p.short === "Too many attributes").map((p) => [p.severity, p.line]);
  };

  it("refuses more in a file that comes in, and only says so of a look that is here", () => {
    expect([said(LOOK_LIMITS.attributes, true), said(LOOK_LIMITS.attributes + 1, true), said(LOOK_LIMITS.attributes + 1, false)]).toEqual([
      [],
      [["error", 1]],
      [["warning", 1]],
    ]);
  });
});
