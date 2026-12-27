/**
 * Name colours for the chat widget, pure. A viewer's Twitch colour is kept when it reads well on
 * the chat's background; otherwise it is lightened (dark background) or darkened (light
 * background) just enough to reach the contrast ratio below. A viewer with no colour gets one
 * from a fixed palette, picked by their user id so it stays the same all stream.
 */

/** What the chat lines are drawn on. "dark" covers the dark cards and text over the game picture. */
export type ChatSurface = "dark" | "light";

/** Reference backgrounds: the Marquee card and the Cosy paper card from the approved mock-ups. */
export const SURFACE_BACKGROUND: Readonly<Record<ChatSurface, string>> = { dark: "#1a0d1d", light: "#fff4ea" };

/** WCAG AA for normal text. */
export const MIN_NAME_CONTRAST = 4.5;

/** Used when a viewer has no colour: bright, distinct, and all readable on the dark surface. */
export const FALLBACK_NAME_COLOURS = ["#ff7ab8", "#8ef6ff", "#f6ff5c", "#b8ffcf", "#e4c6ff", "#ffd27a", "#7fd4ff", "#ff9e7a"] as const;

type Rgb = readonly [number, number, number];
const WHITE: Rgb = [255, 255, 255];
const BLACK: Rgb = [0, 0, 0];

export function parseHex(colour: string): Rgb | null {
  const m = /^#([0-9a-f]{6})$/i.exec(colour);
  if (!m?.[1]) return null;
  const n = Number.parseInt(m[1], 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

const toHex = (rgb: Rgb): string => `#${rgb.map((c) => Math.round(c).toString(16).padStart(2, "0")).join("")}`;

/** WCAG relative luminance, 0 (black) to 1 (white). */
export function luminance([r, g, b]: Rgb): number {
  const lin = (c: number) => {
    const s = c / 255;
    return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
}

export function contrastRatio(a: Rgb, b: Rgb): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x) as [number, number];
  return (hi + 0.05) / (lo + 0.05);
}

const mix = (from: Rgb, to: Rgb, t: number): Rgb => [0, 1, 2].map((i) => from[i]! + (to[i]! - from[i]!) * t) as unknown as Rgb;

/** A small, stable hash of a string (FNV-1a). */
function hash(text: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 0x01000193);
  return h >>> 0;
}

/** The colour to draw a name in: the viewer's own when readable, adjusted when not, a palette colour when absent. */
export function readableNameColour(colour: string | undefined, userId: string, surface: ChatSurface): string {
  const background = parseHex(SURFACE_BACKGROUND[surface]) ?? BLACK;
  const fallback = FALLBACK_NAME_COLOURS[hash(userId) % FALLBACK_NAME_COLOURS.length] ?? FALLBACK_NAME_COLOURS[0];
  const start = (colour !== undefined ? parseHex(colour) : null) ?? parseHex(fallback) ?? WHITE;
  if (contrastRatio(start, background) >= MIN_NAME_CONTRAST) return toHex(start);
  const target = surface === "dark" ? WHITE : BLACK;
  for (let step = 1; step <= 20; step++) {
    const next = mix(start, target, step / 20);
    if (contrastRatio(next, background) >= MIN_NAME_CONTRAST) return toHex(next);
  }
  return toHex(target);
}
