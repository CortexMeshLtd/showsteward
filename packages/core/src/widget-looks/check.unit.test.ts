import { LOOK_LIMITS, LOOK_TYPES, OVERLAY_THEME_IDS, type LookContent, type LookType } from "@showsteward/protocol";
import { describe, expect, it } from "vitest";
import { builtInLook, emptyLook } from "./built-in.js";
import { checkLook, checkLookHere, lookHash } from "../look-files/index.js";
import { HOSTILE_LOOKS } from "./testing/hostile.js";

const look = (html: string, css = "", files: LookContent["files"] = []): LookContent => ({ html, css, files });
const LAVA = [{ name: "lava.png", asset: "a1" }];
/** The errors as "tab:line short", in order. */
const said = (content: LookContent, type: LookType = "goal", severity = "error") =>
  checkLook(type, content)
    .problems.filter((p) => p.severity === severity)
    .map((p) => `${p.where}:${p.line} ${p.short}`);

describe("the checker for widgets' own looks", () => {
  it("passes every theme's own HTML and every almost empty one, with nothing to say about them", () => {
    for (const type of LOOK_TYPES)
      for (const content of [...OVERLAY_THEME_IDS.map((theme) => builtInLook(type, theme)), emptyLook(type)]) {
        expect(checkLook(type, content), type).toMatchObject({ ok: true, problems: [] });
        // A place for a live picture can't be in a closed frame.
        expect(content.html, type).not.toContain("<slot");
      }
  });

  it.each(HOSTILE_LOOKS.map((h) => [h.name, h] as const))("refuses %s", (_name, { html = "<p>{name}</p>", css = "" }) => {
    const { ok, problems } = checkLook("goal", look(html, css));
    expect(ok).toBe(false);
    for (const p of problems) expect(p.line).toBeGreaterThan(0);
  });

  it("names the line of each mistake, in the HTML and the CSS", () => {
    const html = `<div>\n  <p onclick="x">{nam}</p>\n  <script>\n  </script>\n<b>\n</div>`;
    expect(said(look(html, "p {\n  background: url(lava.png);\n}\n@import 'x.css';"))).toEqual([
      "html:2 onclick can't be used",
      "html:2 No value called {nam}",
      "html:3 Scripts can't be used",
      "html:5 <b> is never closed",
      "css:2 Not one of its files",
      "css:4 @import can't be used",
    ]);
    expect(checkLook("goal", look("<p>{nam}</p>")).problems[0]!.text).toContain("Did you mean {name}?");
  });

  it("tells a look for alerts what most alerts leave empty, and when nobody's name or way out is there", () => {
    const own = (html: string, css = "", ownWay?: LookContent["ownWay"]) => said({ ...look(html, css), ...(ownWay ? { ownWay } : {}) }, "alert", "warning");
    expect(own("<b>{title}</b> {message} {number}")).toEqual([]);
    expect(own("<i>{alert}</i>\n<b>{bits}</b>")).toEqual(["html:1 Nobody's name is shown", "html:2 Empty in most alerts"]);
    expect(checkLook("alert", look("<b>{title}{bits}</b>")).problems[0]!.text).toBe(
      "Only Cheer, Catch-up and Power-up have {bits}. The other alerts using this HTML leave it empty.",
    );
    expect(own("{title}", ".card { color: red }", { inMs: 600, outMs: 600 })).toEqual(["css:1 It just disappears"]);
    expect(own("{title}", ".going-out .card { color: red }", { inMs: 600, outMs: 600 })).toEqual([]);
    // Another kind's value is no value here.
    expect(said(look("{title} {left}"), "alert")).toEqual(["html:1 No value called {left}"]);
  });

  it("lets a look use its own files, parts of its own drawings, and any value of its kind", () => {
    const html = `<img src="lava.png" alt="Lava"><svg viewBox="0 0 9 9"><defs><linearGradient id="g"><stop offset="0" stop-color="red"/></linearGradient></defs><rect fill="url(#g)" width="9" height="9"/></svg><p>{name} {amount} {target} {left}</p>`;
    const css = `.reached p { color: var(--ss-accent); width: calc(var(--percent) * 1%); background: url("lava.png") }`;
    expect(checkLook("goal", look(html, css, LAVA))).toMatchObject({ ok: true, problems: [] });
    // Another kind has other values.
    expect(said(look("<p>{target}</p>"), "counter")).toEqual(["html:1 No value called {target}"]);
  });

  it("allows whatever else HTML, CSS and SVG can draw, with nothing to say about it", () => {
    const html = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 90 90"><defs>
      <filter id="f"><feTurbulence baseFrequency=".02"/><feDisplacementMap in="SourceGraphic" scale="9"/></filter>
      <pattern id="dots" width="9" height="9" patternUnits="userSpaceOnUse"><circle r="2"/></pattern>
      <mask id="m"><rect width="90" height="90" fill="white"/></mask><symbol id="star"><path d="M0 0L9 9"/></symbol></defs>
      <use href="#star" mask="url(#m)"/><rect width="90" height="90" fill="url(#dots)" filter="url(#f)"><animate attributeName="x" values="0;9;0" dur="2s" repeatCount="indefinite"/></rect>
      <image href="lava.png" width="9" height="9"/><foreignObject width="90" height="20"><p class="n">{name}</p></foreignObject></svg>
      <math><mfrac><mi>a</mi><mn>2</mn></mfrac></math><lava-glow data-heat="9" aria-hidden="true" role="none" title="a // b">{amount}</lava-glow>
      <details open><summary>{left}</summary><progress value="3" max="9"></progress></details><textarea rows="2">{target}</textarea>`;
    const css = `@charset "utf-8"; @namespace svg url(http://www.w3.org/2000/svg);
      @layer look { @property --turn { syntax: "<angle>"; inherits: false; initial-value: 0deg } }
      @container style(--ss-align: left) { .n { text-align: start } } @scope (.n) to (.m) { b { color: red } }
      @starting-style { .n { opacity: 0 } } @counter-style ticks { system: cyclic; symbols: "x"; suffix: " " }
      .n { --mine: 4px; view-timeline: --in; animation-timeline: --in; clip-path: path("M0 0L9 9"); background: image-set("lava.png" type("image/png") 1x);
        filter: url("#f"); translate: calc(sin(var(--turn)) * 1px); padding: var(--mine); &:hover { color: oklch(0.7 0.1 200) } }`;
    expect(checkLook("goal", look(html, css, LAVA)).problems).toEqual([]);
  });

  it("says where a slip leaves something out, without refusing it", () => {
    const warned = (html: string, css = "") => said(look(html, css), "goal", "warning");
    expect(warned("<svg><p>{name}</p></svg>")).toEqual(["html:1 <p> in a drawing"]);
    expect(warned("<p nonce='a' autofocus>{name}</p>")).toEqual(["html:1 nonce does nothing", "html:1 autofocus does nothing"]);
    expect(warned("<p>{name}</p>", "@medai print { p { color: red } }")).toEqual(["css:1 @medai does nothing"]);
    expect(warned("<p>{name}</p>", ".a { --ss-accent: red }")).toEqual(["css:1 One of the theme's settings"]);
    expect(checkLook("goal", look("<sectoin>{name}</sectoin>")).problems[0]!.text).toBe(
      "There is no <sectoin>. Did you mean <section>? A name of your own needs a hyphen in it, such as <my-box>.",
    );
    expect(said(look("<circle r='4'/></circle>"))).toEqual(["html:1 <circle> outside a drawing"]);
  });

  it("refuses a few words that come to more than a browser can draw, however they are repeated", () => {
    const again = (of: (n: number) => string) => `<svg><path id="a0" d="M0 0L9 9"/>${Array.from({ length: 7 }, (_, n) => of(n)).join("")}</svg>`;
    const uses = again((n) => `<g id="a${n + 1}">${`<use href="#a${n}"/>`.repeat(8)}</g>`);
    const masks = again((n) => `<g id="a${n + 1}">${`<rect style="mask:url(#a${n})"/>`.repeat(8)}</g>`);
    for (const html of [uses, masks]) expect(said(look(html))).toEqual(["html:1 Drawn too many times"]);
    // By the CSS, and as often as a list may hold items.
    const shapes = `<svg><mask id="m">${"<rect/>".repeat(600)}</mask></svg>`;
    expect(said(look(`${shapes}<p class="line" each="message">{name}</p>`, ".line { mask: url(#m) }"), "chat")).toEqual(["html:1 Drawn too many times"]);
    expect(said(look(`${shapes}<p class="line">a</p>`, ".line { mask: url(#m) }"), "chat")).toEqual([]);
    // A comma in brackets doesn't make it about everything there is, the mask itself among it.
    expect(said(look(`${shapes}<p class="line">a</p>`, ":is(.a, .b) .line { mask: url(#m) }"), "chat")).toEqual([]);
    // Where it is on can't be told, so it isn't guessed.
    expect(said(look(`${shapes}<p>{name}</p>`, ":root { --m: url(#m) } p { mask: var(--m) }"))).toEqual(["html:1 An address on its own"]);
  });

  it("leaves a variable nothing sets alone where the CSS says what to use instead, unless it is a known one spelt wrong", () => {
    const own = (css: string) => said(look("<p>{name}</p>", css), "goal", "warning");
    expect(own("p { width: calc(1px * var(--mine, 1)) }")).toEqual([]);
    expect(own("p { width: calc(1px * var(--mine)) }")).toEqual(["css:1 Not set anywhere"]);
    expect(own("p { width: calc(1px * var(--percnt, 0)) }")).toEqual(["css:1 Not set anywhere"]);
    // Two names of their own may be alike, and what makes words fit is given to them as they are drawn.
    expect(own("p { --third: 1; opacity: var(--thick, 1); font-size: calc(9px * var(--fit)) }")).toEqual([]);
    expect(said(look('<p style="--along: 1">{name}</p>', "p { width: calc(1px * var(--along)) }"), "goal", "warning")).toEqual([]);
  });

  it("knows a chat message's values by where they are: inside the part that is repeated", () => {
    const css = ".line { color: var(--name-colour) } .line.mod { color: var(--name-color) }";
    expect(checkLook("chat", look('<p class="line" each="message"><b>{name}</b> {message}</p>', css.replace("--name-color)", "--ss-accent)")))).toMatchObject({
      ok: true,
      problems: [],
    });
    expect(said(look('<p each="message">{mesage}</p>\n<b>{name}</b>\n<p each="line"></p>'), "chat")).toEqual([
      "html:1 No value called {mesage}",
      'html:2 {name} is outside each="message"',
      "html:3 No such list",
    ]);
    expect(checkLook("chat", look("", css)).problems[0]!.text).toContain("--name-colour");
    expect(said(look('<p each="message">{name}</p>'), "goal")).toEqual(["html:1 No such list"]);
  });

  it("refuses an address kept in a value for another rule to load, and leaves words and separators there alone", () => {
    const loads = "div { background: image-set(var(--art) 1x) }";
    for (const kept of ['"https://example.com/a.png"', "'//example.com/a.png'", '"\\\\\\\\example.com\\\\a.png"', '"data:text/html,x"'])
      expect(said(look("<p>{name}</p>", `:root { --art: ${kept} }\n${loads}`)), kept).toHaveLength(1);
    expect(said(look(`<p style="--art: 'https://example.com/a.png'">{name}</p>`, loads))).toHaveLength(1);
    expect(said(look("<p>{name}</p>", `p { --between: " // "; --word: "Note: live"; --slash: "/" } p::after { content: var(--between) }`))).toEqual([]);
  });

  it("warns of what is slow to draw, without refusing it", () => {
    const css = "p { filter: blur(60px); animation: grow 2s infinite }\n@keyframes grow {\n  to { width: 90% }\n}";
    const { ok, problems } = checkLook("goal", look("<p>{name}</p>", css));
    expect(ok).toBe(true);
    expect(problems.map((p) => [p.line, p.severity, p.speed])).toEqual([
      [1, "warning", true],
      [3, "warning", true],
    ]);
  });

  it("keeps to the limits: size, parts and depth", () => {
    expect(said(look("a".repeat(LOOK_LIMITS.bytes + 1)))).toEqual(["html:1 Too long"]);
    expect(said(look("<br>".repeat(LOOK_LIMITS.parts)))).toEqual([]);
    expect(said(look("<br>".repeat(LOOK_LIMITS.parts + 1)))).toEqual(["html:1 Too many parts"]);
    const deep = (n: number) => look(`${"<div>".repeat(n)}${"</div>".repeat(n)}`);
    expect(said(deep(LOOK_LIMITS.depth))).toEqual([]);
    expect(said(deep(LOOK_LIMITS.depth + 1))).toEqual(["html:1 Too deep"]);
    // In a drawing's own HTML as anywhere else.
    expect(said(look(`<svg><foreignObject>${"<div>".repeat(LOOK_LIMITS.depth)}${"</div>".repeat(LOOK_LIMITS.depth)}</foreignObject></svg>`))).toEqual([
      "html:1 Too deep",
    ]);
  });

  it("is about one exact version: any change of kind, HTML, CSS or file is another, and the order of the files isn't", () => {
    const base = look("<p>a</p>", "p{}", [...LAVA, { name: "b.ttf", asset: "b" }]);
    const hash = lookHash("goal", base);
    expect(checkLook("goal", base).hash).toBe(hash);
    expect(lookHash("goal", { ...base, files: [...base.files].reverse() })).toBe(hash);
    const others = [lookHash("counter", base), lookHash("goal", { ...base, html: "<p>b</p>" }), lookHash("goal", { ...base, css: "p{} " })];
    others.push(lookHash("goal", { ...base, files: [{ name: "lava.png", asset: "a2" }, base.files[1]!] }));
    expect(new Set([hash, ...others]).size).toBe(5);
  });

  it("refuses a file that has left the media library, on this PC only", () => {
    const content = look(`<p>\n<img src="lava.png"></p>`, "", LAVA);
    expect(checkLook("goal", content).ok).toBe(true);
    expect(checkLookHere("goal", content, () => null)).toMatchObject({ ok: false, problems: [{ line: 2, short: "File missing" }] });
  });
});
