/** The theme page's colour sums: the theme is drawn as it is, and the page's own words always stay readable on it. */
const rgb = (hex: string): [number, number, number] => [parseInt(hex.slice(1, 3), 16), parseInt(hex.slice(3, 5), 16), parseInt(hex.slice(5, 7), 16)];

function light(hex: string): number {
  const [r, g, b] = rgb(hex).map((v) => (v / 255 <= 0.04045 ? v / 255 / 12.92 : ((v / 255 + 0.055) / 1.055) ** 2.4)) as [number, number, number];
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

export function contrast(a: string, b: string): number {
  const x = light(a);
  const y = light(b);
  return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05);
}

/** `a` with `part` (0 to 1) of `b` in it. */
export function mix(a: string, b: string, part: number): string {
  const to = rgb(b);
  return `#${rgb(a)
    .map((v, i) =>
      Math.round(v + (to[i]! - v) * part)
        .toString(16)
        .padStart(2, "0"),
    )
    .join("")}`;
}

const DARK = "#17131c";
const LIGHT = "#ffffff";

/** The first of `like` that can be read on `on`; otherwise the better of near-black and white. */
export const ink = (on: string, ...like: string[]): string =>
  like.find((c) => contrast(c, on) >= 4.5) ?? (contrast(LIGHT, on) > contrast(DARK, on) ? LIGHT : DARK);
