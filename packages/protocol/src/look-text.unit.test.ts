import { describe, expect, it } from "vitest";
import {
  keptInBlock,
  linesNaming,
  lookBlockOf,
  lookFileBlockId,
  lookProblemWords,
  LOOK_KIND_WORDS,
  LOOK_TEXT_LIMITS,
  readLookTexts,
  writeLookText,
  type LookText,
} from "./look-text.js";
import { LOOK_TYPES } from "./widget-look-rules.js";

const read = (text: string, line = 1, files: string[] = []) => readLookTexts([{ text, line, files }])[0]!;
const LOOK: LookText = { name: "Tape measure", type: "goal", html: "<b>{name}</b>\n<i>{left} to go</i>", css: "b { color: red }" };

const KINDS = LOOK_TYPES.map((type) => LOOK_KIND_WORDS[type].one);

describe("a look as the words of a file (S-O61)", () => {
  it("is written as the example has it, and read back letter for letter", () => {
    expect(writeLookText(LOOK)).toBe(`// ============ A WIDGET LOOK. YOU CAN CHANGE THIS TOO ============
name: Tape measure
for: goal bar                 // ${KINDS.join(", ")}

[html]
<b>{name}</b>
<i>{left} to go</i>

[css]
b { color: red }
`);
    const awkward = [
      ["", ""],
      ["\n\n<b>a</b>\n\n", "\n"],
      ["[html]\n [css] \n<b>a</b>", "[css]\n[html]"],
      ["<!-- <script> </SCRIPT> <scRipt/ -->", "/* </script><!-- \\u003cscript \\u005c \\u0041 \\\\u003c \\u005B */"],
      ["a\r\nb\rc\td", 'b::after { content: "\\u005bcss]" }'],
      ["name: x\n// not a note\nfor: counter", "/* \u00e9 \u{1f3a9} */"],
    ] as const;
    for (const [html, css] of awkward) {
      const text = writeLookText({ ...LOOK, html, css, name: "Kerb // \\u003c </script>" });
      expect(text).not.toMatch(/<\/?script/i);
      const back = read(text);
      expect([back.name, back.type, back.html, back.css], JSON.stringify([html, css])).toEqual(["Kerb // \\u003c </script>", "goal", html, css]);
      // Read out of a file with Windows' line ends, only the line ends of the source itself are gone.
      expect(read(text.replaceAll("\n", "\r\n")).html).toBe(html);
    }
    expect(keptInBlock("a <b </SCRIPT <script")).toBe("a <b \\u003c/SCRIPT \\u003cscript");
  });

  it("carries an alert look's own way in and out, and only an alert's", () => {
    const own: LookText = { ...LOOK, type: "alert", html: "<b>{title}</b>", css: ".going-out b { opacity: 0 }", ownWay: { inMs: 1200, outMs: 950 } };
    const text = writeLookText(own);
    expect(text).toContain("\nown way: 1.2 0.95 ");
    expect(read(text)).toMatchObject({ ...own, ok: true, problems: [] });
    expect(writeLookText({ ...LOOK, ownWay: own.ownWay })).toBe(writeLookText(LOOK));
    for (const way of ["1.2", "0 1", "1 2 3", "4 1", "1s 1s", "1e3 1"]) expect(read(text.replace("1.2 0.95", way)).ok, way).toBe(false);
    expect(read(text.replace("for: alert", "for: chat")).problems.map((p) => p.text)).toContain("Only HTML for an alert has an own way line.");
  });

  it("reads a look for every kind back as that kind", () => {
    expect(new Set(KINDS).size).toBe(KINDS.length);
    expect(LOOK_TEXT_LIMITS.looks).toBeGreaterThan(KINDS.length);
    for (const type of LOOK_TYPES) expect(read(writeLookText({ ...LOOK, type, html: "<b>a</b>" })), type).toMatchObject({ type, ok: true });
  });

  it("says each mistake with the file's own line, and the line in the HTML or CSS", () => {
    const text = writeLookText({ ...LOOK, html: "<b>{nmae}</b>\n<script>a</script>", css: "b { color: red }\nb { background: url(http://a.test/x.png) }" });
    const { problems, ok, htmlLine } = read(`\n${text}`, 120);
    expect([ok, htmlLine]).toEqual([false, 126]);
    expect(problems.filter((p) => p.severity === "error").map((p) => [p.line, p.within, p.source])).toEqual([
      [126, { part: "html", line: 1 }, "<b>{nmae}</b>"],
      [127, { part: "html", line: 2 }, "\\u003cscript>a\\u003c/script>"],
      [131, { part: "css", line: 2 }, "b { background: url(http://a.test/x.png) }"],
    ]);
    expect(lookProblemWords("Tape measure", problems[0]!)).toMatch(/^Line 126 \(Tape measure\): .*\{nmae\}.*Did you mean \{name\}\?/);
    const cases: [string, RegExp][] = [
      [writeLookText(LOOK).replace("for: goal bar", "for: goals"), /^For must be goal bar, counter, latest follower, .* or [a-z ]+\. It says "goals"/],
      [writeLookText(LOOK).replace("name: Tape measure", "name:"), /^Name must be 1 to 40 characters/],
      [writeLookText(LOOK).replace("[css]", ""), /^The \[css\] line is missing/],
      [writeLookText(LOOK).replace("[html]", "[css]"), /\[css\]|\[html\]/],
      [writeLookText(LOOK).replace("name:", "size: 4\nname:"), /^"size" isn't something these lines can say/],
      [writeLookText(LOOK).replace("to go", "to\0go"), /hidden character/],
      ["", /missing/],
    ];
    for (const [bad, words] of cases) {
      const answer = read(bad);
      expect(answer.ok, String(words)).toBe(false);
      expect(
        answer.problems.some((p) => words.test(p.text)),
        `${words}: ${answer.problems.map((p) => p.text).join(" | ")}`,
      ).toBe(true);
    }
    // Two for one kind of widget: the second is the mistake.
    const [first, second] = readLookTexts([1, 20].map((line) => ({ text: writeLookText(LOOK), line, files: [] })));
    expect([first!.ok, second!.ok, second!.problems[0]!.line]).toEqual([true, false, 22]);
  });

  it("is quick on words made to be slow", () => {
    const size = LOOK_TEXT_LIMITS.length - 200;
    for (const piece of ["\\u003c", "[html]\n", "{nmae}", "<b", "\\", "url(", "name:", "/*", "a{", "\n", '"', "&#", "<!--", "--nmae:var(--nmae);"]) {
      const words = piece.repeat(Math.floor(size / 2 / piece.length));
      // No longer file is read, so each is read three times. By the square of its length one takes seconds, and the test's own limit ends it.
      for (let i = 0; i < 3; i++) {
        expect(read(`name: a\nfor: goal bar\n[html]\n${words}\n[css]\n${words}\n`), piece).toBeDefined();
        expect(read(words), piece).toBeDefined();
      }
    }
  });

  it("finds the channel's name typed in a look, but not inside another word", () => {
    expect(linesNaming("<b>a</b>\nCome to RookWood tv\nrookwood", ["rookwood", "Rookwood"]).map((l) => l.line)).toEqual([2, 3]);
    expect(linesNaming("the same\nsam's stream\n#sam", ["sam", ""]).map((l) => l.line)).toEqual([2, 3]);
  });

  it("names a look's own files in a page, and takes no other id for one", () => {
    expect(lookBlockOf(lookFileBlockId(3, "lava-2.png"))).toEqual({ number: 3, file: "lava-2.png" });
    expect(lookBlockOf("showsteward-look-12")).toEqual({ number: 12, file: null });
    for (const id of ["showsteward-look-", "showsteward-look-1-../x.png", "showsteward-look-1-x.html", "showsteward-look-1-", "showsteward-lookout-1"])
      expect(lookBlockOf(id)).toBeNull();
  });
});
