/**
 * WCAG 2.2 contrast maths. Pure; used by the token test and by the gallery, which reads the
 * computed colours of the live page.
 */

/** sRGB channels 0-255 and alpha 0-1. */
export interface Rgba {
  r: number;
  g: number;
  b: number;
  a: number;
}

const channel = (text: string): number => (text.endsWith("%") ? (parseFloat(text) / 100) * 255 : parseFloat(text));
const alpha = (text: string | undefined): number => (text === undefined ? 1 : text.endsWith("%") ? parseFloat(text) / 100 : parseFloat(text));

/**
 * Parses #rgb, #rrggbb, #rrggbbaa, rgb()/rgba() (comma or space syntax) and
 * `color(srgb r g b / a)` (what Chromium returns for a computed color-mix). Null otherwise.
 */
export function parseColor(input: string): Rgba | null {
  const text = input.trim().toLowerCase();
  if (text === "transparent") return { r: 0, g: 0, b: 0, a: 0 };
  const hex = /^#([0-9a-f]{3}|[0-9a-f]{6}|[0-9a-f]{8})$/.exec(text)?.[1];
  if (hex) {
    const full = hex.length === 3 ? [...hex].map((c) => c + c).join("") : hex;
    const n = (i: number): number => parseInt(full.slice(i, i + 2), 16);
    return { r: n(0), g: n(2), b: n(4), a: full.length === 8 ? n(6) / 255 : 1 };
  }
  const fn = /^(rgba?|color)\((.*)\)$/.exec(text);
  if (!fn) return null;
  let body = fn[2]!.trim();
  const isColor = fn[1] === "color";
  if (isColor) {
    if (!body.startsWith("srgb ")) return null;
    body = body.slice(5);
  }
  const [main = "", a] = body.split("/").map((s) => s.trim());
  const parts = main.split(/[\s,]+/).filter(Boolean);
  let rest: string | undefined = a;
  if (parts.length === 4 && rest === undefined) rest = parts.pop();
  if (parts.length !== 3) return null;
  const [r, g, b] = parts.map((p) => (isColor ? parseFloat(p) * 255 : channel(p))) as [number, number, number];
  const result = { r, g, b, a: alpha(rest) };
  return Object.values(result).every(Number.isFinite) ? result : null;
}

/** `fg` painted over an opaque `bg`. */
export function composite(fg: Rgba, bg: Rgba): Rgba {
  const mix = (f: number, b: number): number => f * fg.a + b * (1 - fg.a);
  return { r: mix(fg.r, bg.r), g: mix(fg.g, bg.g), b: mix(fg.b, bg.b), a: 1 };
}

/** A tint as CSS `color-mix(in srgb, <color> <pct>%, transparent)` computes it. */
export function tint(color: Rgba, percent: number): Rgba {
  return { ...color, a: color.a * (percent / 100) };
}

function luminance({ r, g, b }: Rgba): number {
  const lin = (c: number): number => {
    const s = c / 255;
    return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
}

/** WCAG contrast ratio of two opaque colours, 1 to 21. */
export function contrastRatio(a: Rgba, b: Rgba): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x) as [number, number];
  return (hi + 0.05) / (lo + 0.05);
}
