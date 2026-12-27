/**
 * The spacing and type scales (decision 62, UX-100 and UX-152). New CSS takes its sizes from the tokens:
 * spacing on the 4 px scale (--space-1 to --space-7, --pad, --gap), text in the nine sizes (--fs-xs to --fs-h1).
 * app.css's sheets still have older written values; this test is a ratchet: their count may fall, never rise. When a page
 * is moved onto the tokens, lower the ceiling to the new count. The shared parts' own page.css has none.
 */
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { cssOf } from "./testing/style-sheets.js";

const root = fileURLToPath(new URL("../../../../", import.meta.url));
const withoutComments = (css: string): string => css.replace(/\/\*[\s\S]*?\*\//g, "");
const read = (file: string): string => withoutComments(readFileSync(root + file, "utf8"));

/** Font sizes written in px rather than a token, in `font-size:` or the `font:` shorthand. */
function rawFontSizes(css: string): number {
  const sizes = css.match(/\bfont(?:-size)?\s*:[^;{}]*?\b\d+(?:\.\d+)?px/g) ?? [];
  return sizes.length;
}

/** Spacing values off the 4 px scale (2, 6, 10, 14 px and the like) in padding, margin and gap. */
function offScaleSpacing(css: string): number {
  let count = 0;
  for (const [, value = ""] of css.matchAll(/\b(?:padding|margin|gap|row-gap|column-gap)(?:-[a-z-]+)?\s*:([^;{}]+)/g)) {
    for (const [, n] of value.replace(/var\([^)]*\)|calc\([^)]*\)|max\([^)]*\)|min\([^)]*\)/g, "").matchAll(/(-?\d+(?:\.\d+)?)px/g)) {
      if (Math.abs(Number(n)) % 4 !== 0) count++;
    }
  }
  return count;
}

describe("the spacing and type scales", () => {
  it("the shared page parts use only tokens and the 4 px scale", () => {
    const css = read("packages/ui/src/components/page.css");
    expect(rawFontSizes(css)).toBe(0);
    expect(offScaleSpacing(css)).toBe(0);
  });

  it("app.css has no more written font sizes or off-scale spacing than before (lower these as pages move)", () => {
    const css = withoutComments(cssOf("app.css"));
    expect(rawFontSizes(css)).toBeLessThanOrEqual(FONT_CEILING);
    expect(offScaleSpacing(css)).toBeLessThanOrEqual(SPACING_CEILING);
  });
});

// Raised once, from 202 and 640, when phase 1 of decision 62 (written before this check) was merged. Only lower them.
const FONT_CEILING = 208;
const SPACING_CEILING = 666;
