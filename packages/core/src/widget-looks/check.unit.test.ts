import { LOOK_LIMITS, LOOK_TYPES, type LookContent, type LookType } from "@showsteward/protocol";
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
  it("passes every built-in look and almost empty one, with nothing to say about them", () => {
    for (const type of LOOK_TYPES)
      for (const content of [builtInLook(type), emptyLook(type)]) expect(checkLook(type, content), type).toMatchObject({ ok: true, problems: [] });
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
