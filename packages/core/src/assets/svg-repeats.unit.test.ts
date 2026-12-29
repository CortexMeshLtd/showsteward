/** What an SVG comes to when it is drawn, counted before it is let in (decision 72). */
import { describe, expect, it } from "vitest";
import { MOST_SVG_ELEMENTS, svgTrouble } from "@showsteward/protocol";
import { checkSvg, svgSize } from "./svg.js";

const svg = (inside: string, defs = "", css = ""): string =>
  `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" width="100" height="100"><defs>${defs}</defs>${css && `<style>${css}</style>`}${inside}</svg>`;
const RECT = '<rect width="9" height="9"/>';
/** Ten of the one before it, so many times over. */
const bomb = (deep: number, one: (id: string, n: number) => string, first = `<g id="g0">${RECT}</g>`): string =>
  first + Array.from({ length: deep }, (_, i) => one(`g${i + 1}`, i)).join("");
const uses = (id: string, n: number): string => `<g id="${id}">${`<use href="#g${n}"/>`.repeat(10)}</g>`;

describe("drawings that repeat themselves", () => {
  it.each<[string, string]>([
    ["groups that each use the last one ten times", svg('<use href="#g9"/>', bomb(9, uses))],
    ["the same by its old address", svg('<use xlink:href="#g9"/>', bomb(9, uses).replaceAll("href", "xlink:href"))],
    ["with its address in character codes", svg('<use href="#g9"/>', bomb(9, uses).replaceAll("#g", "&#35;&#x67;"))],
    ["in symbols", svg('<use href="#g9"/>', bomb(9, uses).replaceAll("<g ", "<symbol ").replaceAll("</g>", "</symbol>"))],
    [
      "in patterns",
      svg(
        '<rect width="99" height="99" fill="url(#g9)"/>',
        bomb(
          9,
          (id, n) => `<pattern id="${id}" width="1" height="1">${RECT.replace("/>", ` fill="url(#g${n})"/>`).repeat(10)}</pattern>`,
          `<pattern id="g0" width="1" height="1">${RECT}</pattern>`,
        ),
      ),
    ],
    [
      "in masks, by their style",
      svg(
        '<rect width="99" height="99" style="mask: url(#g9)"/>',
        bomb(9, (id, n) => `<mask id="${id}">${RECT.replace("/>", ` style="mask:url( '#g${n}' )"/>`).repeat(10)}</mask>`, `<mask id="g0">${RECT}</mask>`),
      ),
    ],
    [
      "in markers, one for each corner",
      svg(
        `<path marker-mid="url(#g3)" d="${"L1 1 ".repeat(400)}"/>`,
        bomb(3, (id, n) => `<marker id="${id}"><path marker-mid="url(#g${n})" d="${"L1 1 ".repeat(400)}"/></marker>`, `<marker id="g0">${RECT}</marker>`),
      ),
    ],
    [
      "by a style sheet",
      svg(`<g class="a">${RECT.repeat(400)}</g>`, `<pattern id="p" width="1" height="1">${RECT.repeat(400)}</pattern>`, ".a rect { fill: url(#p) }"),
    ],
    ["one that is itself again", svg('<use href="#a"/>', '<g id="a"><use href="#b"/></g><g id="b"><use href="#a"/></g>')],
    ["one that is inside itself", svg('<g id="a"><use href="#a"/></g>')],
    ["one long list used again and again", svg('<use href="#a"/>'.repeat(1_000), `<g id="a">${RECT.repeat(1_000)}</g>`)],
  ])("refuses %s", (_name, text) => {
    expect(svgTrouble(text)).toBe("repeats");
    // Two of them are written in a way that is refused before anything is counted.
    expect(checkSvg(text)).toContain("so it cannot be used safely");
  });

  it.each<[string, string]>([
    ["an icon used forty times", svg('<use href="#g0"/>'.repeat(40), `<g id="g0">${RECT.repeat(30)}</g>`)],
    ["groups of groups, as a wallpaper is made", svg('<use href="#g3"/>', bomb(3, uses))],
    [
      "a gradient and a clip on every shape",
      svg(
        `<g clip-path="url(#c)">${'<path fill="url(#l)" stroke="url(#l)" d="M0 0L9 9"/>'.repeat(3_000)}</g>`,
        `<linearGradient id="l">${'<stop offset="0" stop-color="red"/>'.repeat(4)}</linearGradient><clipPath id="c">${RECT}</clipPath>`,
      ),
    ],
    ["an address of nothing", svg('<use href="#nowhere"/>')],
    ["one that moves, and a link", svg('<a href="#top"><rect width="1" height="1"><animate attributeName="x" values="0;9" dur="2s"/></rect></a>')],
  ])("takes %s", (_name, text) => {
    expect(svgTrouble(text)).toBeNull();
    expect(checkSvg(text)).toBeNull();
  });

  it("counts a drawing that repeats nothing by its own shapes, and has room for the largest", () => {
    expect(svgTrouble(svg('<path d="M0 0L9 9"/>'.repeat(60_000)))).toBeNull();
    expect(svgTrouble(svg("<g/>".repeat(MOST_SVG_ELEMENTS)))).toBe("repeats");
  });

  it("refuses what isn't a whole drawing, as a browser does", () => {
    expect(svgTrouble('<svg xmlns="http://www.w3.org/2000/svg"><rect width=9/></svg>')).toBe("damaged");
  });

  // Two million characters each. They take a second at most; by the square of their length, as they once did, it would be
  // minutes, which each test's own limit ends.
  it.each<[string, string]>([
    ["doctypes", "<!doctype ".repeat(200_000)],
    ["roots", "<svg ".repeat(400_000)],
    ["deep groups", "<g>".repeat(300_000)],
    ["comments", "<!--".repeat(500_000)],
    ["ids and addresses", Array.from({ length: 40_000 }, (_, i) => `<g id="i${i}"><use href="#i${i + 1}"/></g>`).join("")],
    ["rules", `<style>${".a{fill:url(#b)}".repeat(80_000)}</style>${'<g class="a"/>'.repeat(40_000)}`],
  ])("is quick on one made to be slow: %s", (_name, inside) => {
    const text = `<svg xmlns="http://www.w3.org/2000/svg">${inside}</svg>`.slice(0, 2_000_000);
    expect(() => [checkSvg(text), svgSize(text)]).not.toThrow();
  });
});
