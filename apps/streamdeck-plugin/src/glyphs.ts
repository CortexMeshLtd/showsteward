/**
 * The line icons a Stream Deck key draws: the design system's icons (packages/ui/src/icons/icons.tsx),
 * on the same 24 px grid with round strokes, copied here because the plugin runs without React.
 * Drawn for ShowSteward, like the rest of its icons; no third-party icon set.
 *
 * Only the icons the deck's actions use (each action's `icon` in the action list) and the mixer's
 * sounds' are here; the unit tests check every one has its shapes.
 */

type Shape = readonly ["path", string] | readonly ["circle", number, number, number] | readonly ["rect", number, number, number, number, number];

const p = (d: string): Shape => ["path", d];
const c = (cx: number, cy: number, r: number): Shape => ["circle", cx, cy, r];
const r = (x: number, y: number, w: number, h: number, rx = 0): Shape => ["rect", x, y, w, h, rx];

export const GLYPHS = {
  alert: [p("M12 3 2.5 20h19zM12 10v4.5M12 17.5v.2")],
  award: [c(12, 9, 6), p("m8.5 14-1.5 7 5-3 5 3-1.5-7")],
  ban: [c(12, 12, 9), p("m5.7 5.7 12.6 12.6")],
  bell: [p("M6 16V11a6 6 0 0 1 12 0v5l2 2H4zM10 21h4")],
  chat: [p("M4 5h16v11H9l-5 4z")],
  check: [p("m5 12.5 4.5 4.5L19 7.5")],
  clock: [c(12, 12, 9), p("M12 7v5l3.5 2")],
  coin: [c(12, 12, 9), c(12, 12, 5.5), p("M12 9.5v5")],
  command: [p("M5 8l4 4-4 4M12 17h7")],
  dice: [r(4, 4, 16, 16, 3), c(8.5, 8.5, 0.9), c(15.5, 8.5, 0.9), c(12, 12, 0.9), c(8.5, 15.5, 0.9), c(15.5, 15.5, 0.9)],
  disc: [c(12, 12, 9), c(12, 12, 2.5)],
  eye: [p("M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12z"), c(12, 12, 3)],
  eyeoff: [p("M3 3l18 18M10 5.3A10 10 0 0 1 12 5c6.5 0 10 7 10 7a17 17 0 0 1-3 3.8M6.5 6.7C3.7 8.5 2 12 2 12s3.5 7 10 7a10 10 0 0 0 4-.8")],
  film: [r(3, 4, 18, 16, 2), p("M8 4v16M16 4v16M3 9h5M3 15h5M16 9h5M16 15h5")],
  filter: [p("M3 5h18l-7 8.5V20l-4-2v-4.5z")],
  flag: [p("M5 21V4h12l-2 4 2 4H5")],
  gamepad: [
    p(
      "M7.5 7h9a5 5 0 0 1 4.9 4l.9 4.4a2.7 2.7 0 0 1-4.8 2.1L15.8 15H8.2l-1.7 2.5a2.7 2.7 0 0 1-4.8-2.1L2.6 11a5 5 0 0 1 4.9-4zM8 9.5v3M6.5 11h3M15 10h.01M17 12h.01",
    ),
  ],
  gift: [p("M4 11h16v10H4zM3 7h18v4H3zM12 7v14M12 7S10.5 3 8 3a2 2 0 0 0 0 4zM12 7s1.5-4 4-4a2 2 0 0 1 0 4z")],
  globe: [c(12, 12, 9), p("M3 12h18M12 3a14 14 0 0 1 0 18M12 3a14 14 0 0 0 0 18")],
  grid: [r(3, 3, 7, 7, 1.5), r(14, 3, 7, 7, 1.5), r(3, 14, 7, 7, 1.5), r(14, 14, 7, 7, 1.5)],
  hash: [p("M10 4 8 20M16 4l-2 16M4.5 9h15M3.5 15h15")],
  headphones: [p("M4 14v-2a8 8 0 0 1 16 0v2M4 14h3v6H6a2 2 0 0 1-2-2zM20 14h-3v6h1a2 2 0 0 0 2-2z")],
  layers: [p("m12 3 9 5-9 5-9-5zM3 13l9 5 9-5M3 17.5l9 5 9-5")],
  left: [p("m15 5-7 7 7 7")],
  lock: [r(5, 11, 14, 10, 2), p("M8 11V8a4 4 0 0 1 8 0v3")],
  siren: [p("M6.5 18v-5.5a5.5 5.5 0 0 1 11 0V18M4 18h16v3H4zM12 2.5v2M3.5 6.5l1.6 1.1M20.5 6.5l-1.6 1.1M12 11v4")],
  history: [p("M3 12a9 9 0 1 0 3-6.7L3 8M3 3v5h5M12 7v5l3.5 2")],
  megaphone: [p("M4 10v4l3 .5L15 19V5L7 9.5zM7 14.5V19h3v-3M18.5 9a4 4 0 0 1 0 6")],
  mic: [r(9, 3, 6, 11, 3), p("M5 11a7 7 0 0 0 14 0M12 18v3")],
  micoff: [p("M9 9V6a3 3 0 0 1 6 0v5M5 11a7 7 0 0 0 11 5.7M12 18v3M3 3l18 18")],
  min: [p("M5 12h14")],
  monitor: [r(3, 4, 18, 12, 2), p("M8 20h8M12 16v4")],
  music: [p("M9 18V5l11-2v13"), c(6.5, 18, 2.5), c(17.5, 16, 2.5)],
  next: [p("M6 5v14l10-7zM18 5v14")],
  obs: [c(12, 12, 9), c(12, 8, 2.5), c(8.5, 14, 2.5), c(15.5, 14, 2.5)],
  pause: [p("M8 5v14M16 5v14")],
  pin: [p("M9 3h6l-1 6 4 4H6l4-4zM12 13v8")],
  play: [p("M7 5v14l12-7z")],
  plug: [p("M9 3v5M15 3v5M6 8h12v3a6 6 0 0 1-12 0zM12 17v4")],
  plus: [p("M12 5v14M5 12h14")],
  prev: [p("M18 5v14L8 12zM6 5v14")],
  refresh: [p("M20 11a8 8 0 0 0-14.5-4L4 9M4 4v5h5M4 13a8 8 0 0 0 14.5 4L20 15M20 20v-5h-5")],
  repeat: [p("M4 11V9a3 3 0 0 1 3-3h13M17 3l3 3-3 3M20 13v2a3 3 0 0 1-3 3H4M7 21l-3-3 3-3")],
  right: [p("m9 5 7 7-7 7")],
  shield: [p("M12 3 4.5 6v6c0 4.5 3.2 7.8 7.5 9 4.3-1.2 7.5-4.5 7.5-9V6z")],
  skip: [p("M5 5v14l9-7zM14 5v14l5-7")],
  sliders: [p("M4 6h10M18 6h2M4 12h4M12 12h8M4 18h12"), c(16, 6, 2), c(10, 12, 2), c(18, 18, 2)],
  smile: [c(12, 12, 9), p("M8.5 14.5a4.5 4.5 0 0 0 7 0M9 9.5v.2M15 9.5v.2")],
  sort: [p("M7 4v16M3.5 16.5 7 20l3.5-3.5M17 20V4M13.5 7.5 17 4l3.5 3.5")],
  sparkle: [p("M12 3l1.8 5.2L19 10l-5.2 1.8L12 17l-1.8-5.2L5 10l5.2-1.8zM19 16l.7 2.3L22 19l-2.3.7L19 22l-.7-2.3L16 19l2.3-.7z")],
  star: [p("m12 3 2.7 5.7 6.3.8-4.6 4.3 1.2 6.2L12 17l-5.6 3 1.2-6.2L3 9.5l6.3-.8z")],
  stop: [r(6, 6, 12, 12, 1.5)],
  users: [c(9, 8, 3.5), p("M2.5 20a6.5 6.5 0 0 1 13 0M16 4.6a3.5 3.5 0 0 1 0 6.8M18 14.5a6.5 6.5 0 0 1 3.5 5.5")],
  video: [r(3, 6, 13, 12, 2), p("m16 10 5-3v10l-5-3z")],
  volume: [p("M4 9v6h4l5 4V5L8 9zM16.5 8.5a5 5 0 0 1 0 7M19 6a8.5 8.5 0 0 1 0 12")],
  volumeoff: [p("M4 9v6h4l5 4V5L8 9zM16 9.5l5 5M21 9.5l-5 5")],
  zap: [p("M13 2 4 14h7l-1 8 9-12h-7z")],
} as const satisfies Record<string, readonly Shape[]>;

export type GlyphName = keyof typeof GLYPHS;

export const isGlyph = (name: string): name is GlyphName => Object.hasOwn(GLYPHS, name);

/** The icon's shapes as SVG elements on its 24 px grid, without a wrapper or styling. */
export function glyphShapes(name: string): string {
  const shapes: readonly Shape[] = isGlyph(name) ? GLYPHS[name] : GLYPHS.grid;
  return shapes
    .map((s) =>
      s[0] === "path"
        ? `<path d="${s[1]}"/>`
        : s[0] === "circle"
          ? `<circle cx="${s[1]}" cy="${s[2]}" r="${s[3]}"/>`
          : `<rect x="${s[1]}" y="${s[2]}" width="${s[3]}" height="${s[4]}" rx="${s[5]}"/>`,
    )
    .join("");
}

/**
 * The icon alone, white on nothing: what the Stream Deck app's action list and category want
 * ("monochromatic, #FFFFFF on a transparent background").
 */
export function listIconSvg(name: string): string {
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" width="40" height="40" fill="none" stroke="#FFFFFF" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">${glyphShapes(name)}</svg>`;
}
