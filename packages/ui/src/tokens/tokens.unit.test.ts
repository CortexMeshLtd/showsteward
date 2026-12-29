import { describe, expect, it } from "vitest";
import { composite, contrastRatio, parseColor, type Rgba } from "./contrast.js";
import tokensCss from "./tokens.css?raw";
import {
  ACCENT_COLOURS,
  COLOR_TOKENS,
  CONTRAST_PAIRS,
  LAYER_TOKENS,
  MOTION_TOKENS,
  SIZE_TOKENS,
  THEMES,
  TINT_TOKENS,
  type AccentColour,
  type Theme,
} from "./tokens.js";

/** A tint as CSS `color-mix(in srgb, <color> <pct>%, transparent)` computes it. */
const tint = (color: Rgba, percent: number): Rgba => ({ ...color, a: color.a * (percent / 100) });

/** The custom properties a [data-theme=<theme>] element (with [data-accent=<accent>], S-19) ends up with, in source order. */
function themeDeclarations(css: string, theme: Theme, accent: AccentColour = "pink"): Map<string, string> {
  const props = new Map<string, string>();
  const applies = (selector: string): boolean =>
    selector === ":root" ||
    selector === "[data-theme]" ||
    selector === `[data-theme="${theme}"]` ||
    selector === `[data-accent="${accent}"]` ||
    selector === `[data-theme="${theme}"][data-accent="${accent}"]`;
  for (const [, selectors = "", body = ""] of css.replace(/\/\*[\s\S]*?\*\//g, "").matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
    if (!selectors.split(",").some((s) => applies(s.trim()))) continue;
    for (const [, name = "", value = ""] of body.matchAll(/(--[\w-]+)\s*:\s*([^;]+);/g)) props.set(name, value.trim());
  }
  return props;
}

function resolveColor(props: Map<string, string>, value: string, depth = 0): Rgba {
  if (depth > 8) throw new Error(`var() loop at ${value}`);
  const v = /^var\((--[\w-]+)\)$/.exec(value);
  if (v) return resolveColor(props, lookup(props, v[1]!), depth + 1);
  const mix = /^color-mix\(in srgb,\s*(.+?)\s+(var\(--[\w-]+\)|[\d.]+%),\s*transparent\)$/.exec(value);
  if (mix) {
    const pct = mix[2]!.startsWith("var(") ? lookup(props, mix[2]!.slice(4, -1)) : mix[2]!;
    return tint(resolveColor(props, mix[1]!, depth + 1), parseFloat(pct));
  }
  const parsed = parseColor(value);
  if (!parsed) throw new Error(`not a colour: ${value}`);
  return parsed;
}

function lookup(props: Map<string, string>, name: string): string {
  const value = props.get(name);
  if (value === undefined) throw new Error(`${name} is not defined`);
  return value;
}

describe("design tokens", () => {
  it.each(THEMES)("defines every named token in the %s theme", (theme) => {
    const props = themeDeclarations(tokensCss, theme);
    const names = [...COLOR_TOKENS, ...TINT_TOKENS, ...SIZE_TOKENS, ...MOTION_TOKENS, ...LAYER_TOKENS];
    expect(names.filter((n) => !props.has(n))).toEqual([]);
  });

  it.each(THEMES.flatMap((theme) => ACCENT_COLOURS.map((accent) => [theme, accent] as const)))(
    "meets WCAG 2.2 AA for every listed pair in the %s theme with the %s accent",
    (theme, accent) => {
      const props = themeDeclarations(tokensCss, theme, accent);
      const color = (name: string): Rgba => resolveColor(props, lookup(props, name));
      const failures = CONTRAST_PAIRS.flatMap((pair) => {
        const under = pair.over ? color(pair.over) : undefined;
        const bg = under ? composite(color(pair.on), under) : color(pair.on);
        const fg = composite(color(pair.fg), bg);
        const ratio = contrastRatio(fg, bg);
        return ratio >= pair.min ? [] : [`${pair.fg} on ${pair.on}${pair.over ? ` over ${pair.over}` : ""}: ${ratio.toFixed(2)} < ${pair.min} (${pair.use})`];
      });
      expect(failures).toEqual([]);
    },
  );

  it.each(ACCENT_COLOURS.filter((a) => a !== "pink"))("gives the %s accent a colour of its own in both themes", (accent) => {
    for (const theme of THEMES) {
      const own = themeDeclarations(tokensCss, theme, accent);
      const pink = themeDeclarations(tokensCss, theme);
      for (const name of ["--accent", "--accent-fg"]) expect(own.get(name), `${theme} ${name}`).not.toBe(pink.get(name));
    }
  });

  it("computes contrast as WCAG defines it", () => {
    const black = parseColor("#000")!;
    const white = parseColor("rgb(255 255 255)")!;
    expect(contrastRatio(black, white)).toBeCloseTo(21, 5);
    expect(contrastRatio(parseColor("#777777")!, white)).toBeCloseTo(4.48, 2);
    expect(parseColor("color(srgb 1 0 0 / 0.5)")).toEqual({ r: 255, g: 0, b: 0, a: 0.5 });
    expect(composite(tint(white, 50), black).r).toBeCloseTo(127.5, 5);
  });
});
