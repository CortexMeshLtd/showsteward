/**
 * Line icons on a 24 px grid, 1.8 px round strokes, drawn in currentColor.
 *
 * Source and licence: drawn for this project. The shapes are the ones in the approved
 * mock-ups (docs/v2/mockups/assets/ds.js), which were drawn for ShowSteward, not copied from
 * an icon set; they belong to the project like the rest of its code. Every icon in that file is
 * here; draw new ones on the same grid.
 */
import type { ReactElement } from "react";

type Shape = readonly ["path", string] | readonly ["circle", number, number, number] | readonly ["rect", number, number, number, number, number];

const p = (d: string): Shape => ["path", d];
const c = (cx: number, cy: number, r: number): Shape => ["circle", cx, cy, r];
const r = (x: number, y: number, w: number, h: number, rx = 0): Shape => ["rect", x, y, w, h, rx];

const ICONS = {
  alert: [p("M12 3 2.5 20h19zM12 10v4.5M12 17.5v.2")],
  award: [c(12, 9, 6), p("m8.5 14-1.5 7 5-3 5 3-1.5-7")],
  bell: [p("M6 16V11a6 6 0 0 1 12 0v5l2 2H4zM10 21h4")],
  // Decision record 63: Philips Hue lights (S-53, S-17-lights).
  bulb: [p("M9 18h6M10 21h4M12 3a6 6 0 0 0-3.5 10.9c.6.5 1 1.2 1 2.1h5c0-.9.4-1.6 1-2.1A6 6 0 0 0 12 3z")],
  check: [p("m5 12.5 4.5 4.5L19 7.5")],
  clock: [c(12, 12, 9), p("M12 7v5l3.5 2")],
  // Decision record 60: viewer points (S-50).
  command: [p("M5 8l4 4-4 4M12 17h7")],
  copy: [r(8, 8, 12, 12, 2), p("M16 8V6a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v8a2 2 0 0 0 2 2h2")],
  cpu: [r(6, 6, 12, 12, 2), p("M9 2v4M15 2v4M9 18v4M15 18v4M2 9h4M2 15h4M18 9h4M18 15h4")],
  // Decision record 60: games (S-51). The pips are dots, drawn as tiny circles at the stroke width.
  down: [p("m5 9 7 7 7-7")],
  download: [p("M12 4v11M7 11l5 5 5-5M4 20h16")],
  edit: [p("M4 20h4L19 9l-4-4L4 16zM13.5 6.5l4 4")],
  external: [p("M14 4h6v6M20 4 11 13M18 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h5")],
  film: [r(3, 4, 18, 16, 2), p("M8 4v16M16 4v16M3 9h5M3 15h5M16 9h5M16 15h5")],
  grid: [r(3, 3, 7, 7, 1.5), r(14, 3, 7, 7, 1.5), r(3, 14, 7, 7, 1.5), r(14, 14, 7, 7, 1.5)],
  hash: [p("M10 4 8 20M16 4l-2 16M4.5 9h15M3.5 15h15")],
  heart: [p("M12 20S4 14.5 4 9a4.2 4.2 0 0 1 8-2 4.2 4.2 0 0 1 8 2c0 5.5-8 11-8 11z")],
  help: [c(12, 12, 9), p("M9.5 9.5a2.6 2.6 0 1 1 3.7 2.4c-.8.4-1.2 1-1.2 2M12 17.5v.2")],
  home: [p("m3 11 9-7 9 7v9h-6v-6H9v6H3z")],
  info: [c(12, 12, 9), p("M12 11v6M12 7.5v.2")],
  keyboard: [r(2, 6, 20, 12, 2), p("M6 10h.1M10 10h.1M14 10h.1M18 10h.1M7 14h10")],
  layers: [p("m12 3 9 5-9 5-9-5zM3 13l9 5 9-5M3 17.5l9 5 9-5")],
  left: [p("m15 5-7 7 7 7")],
  list: [p("M8 6h13M8 12h13M8 18h13M3.5 6h.1M3.5 12h.1M3.5 18h.1")],
  more: [c(5, 12, 1.2), c(12, 12, 1.2), c(19, 12, 1.2)],
  moon: [p("M20 14.5A8.5 8.5 0 0 1 9.5 4 8.5 8.5 0 1 0 20 14.5z")],
  music: [p("M9 18V5l11-2v13"), c(6.5, 18, 2.5), c(17.5, 16, 2.5)],
  obs: [c(12, 12, 9), c(12, 8, 2.5), c(8.5, 14, 2.5), c(15.5, 14, 2.5)],
  package: [p("m12 3 8.5 4.5v9L12 21l-8.5-4.5v-9zM3.5 7.5 12 12l8.5-4.5M12 12v9")],
  palette: [p("M12 3a9 9 0 1 0 0 18c1.5 0 2-1 2-2s-.5-1.5-.5-2.5S14.5 15 16 15h2a3 3 0 0 0 3-3c0-5-4-9-9-9z"), c(7.5, 11, 1), c(11, 7.5, 1), c(15.5, 8.5, 1)],
  plug: [p("M9 3v5M15 3v5M6 8h12v3a6 6 0 0 1-12 0zM12 17v4")],
  plus: [p("M12 5v14M5 12h14")],
  power: [p("M12 3v9M6.5 7a8 8 0 1 0 11 0")],
  refresh: [p("M20 11a8 8 0 0 0-14.5-4L4 9M4 4v5h5M4 13a8 8 0 0 0 14.5 4L20 15M20 20v-5h-5")],
  right: [p("m9 5 7 7-7 7")],
  search: [c(11, 11, 6.5), p("m16 16 4.5 4.5")],
  settings: [c(12, 12, 3), p("M12 2v3M12 19v3M2 12h3M19 12h3M4.9 4.9 7 7M17 17l2.1 2.1M19.1 4.9 17 7M7 17l-2.1 2.1")],
  sliders: [p("M4 6h10M18 6h2M4 12h4M12 12h8M4 18h12"), c(16, 6, 2), c(10, 12, 2), c(18, 18, 2)],
  sparkle: [p("M12 3l1.8 5.2L19 10l-5.2 1.8L12 17l-1.8-5.2L5 10l5.2-1.8zM19 16l.7 2.3L22 19l-2.3.7L19 22l-.7-2.3L16 19l2.3-.7z")],
  sun: [c(12, 12, 4), p("M12 2v2M12 20v2M2 12h2M20 12h2M5 5l1.5 1.5M17.5 17.5 19 19M19 5l-1.5 1.5M6.5 17.5 5 19")],
  trash: [p("M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13M10 11v6M14 11v6")],
  tag: [p("M3.5 12.2V4.5a1 1 0 0 1 1-1h7.7l8.3 8.3a1.4 1.4 0 0 1 0 2l-6.7 6.7a1.4 1.4 0 0 1-2 0z"), c(8, 8, 1.5)],
  tv: [r(2.5, 6, 19, 13, 2), p("m8 2.5 4 3.5 4-3.5")],
  wifi: [p("M3 9a13 13 0 0 1 18 0M6 12.5a8.5 8.5 0 0 1 12 0M9 16a4.2 4.2 0 0 1 6 0"), c(12, 19, 0.8)],
  x: [p("M6 6l12 12M18 6 6 18")],
  zap: [p("M13 2 4 14h7l-1 8 9-12h-7z")],
  // The rest of the mock-ups' icons (ds.js), so every screen built from them has its icons.
  ban: [c(12, 12, 9), p("m5.7 5.7 12.6 12.6")],
  bolt: [p("M13 2 4 14h7l-1 8 9-12h-7z")],
  calendar: [r(3, 5, 18, 16, 2), p("M3 10h18M8 3v4M16 3v4")],
  chat: [p("M4 5h16v11H9l-5 4z")],
  // Viewer points and games (decision record 60): ds.js's coin and dice. The dice's spots are small dots.
  coin: [c(12, 12, 9), c(12, 12, 5.5), p("M12 9.5v5")],
  dice: [r(4, 4, 16, 16, 3), c(8.5, 8.5, 0.9), c(15.5, 8.5, 0.9), c(12, 12, 0.9), c(8.5, 15.5, 0.9), c(15.5, 15.5, 0.9)],
  // The quote book (decision record 63, S-52): ds.js's quote, two quotation marks.
  quote: [p("M4 18v-5.5C4 8.5 6 6 9.5 5.5M4 12.5h5V18H4M13 18v-5.5C13 8.5 15 6 18.5 5.5M13 12.5h5V18h-5")],
  disc: [c(12, 12, 9), c(12, 12, 2.5)],
  dollar: [p("M12 3v18M16.5 7.5C16 6 14.5 5 12 5 9.5 5 8 6.2 8 8s1.5 2.7 4 3.3 4.5 1.5 4.5 3.7-2 3.5-4.5 3.5-4.2-1-4.7-3")],
  expand: [p("M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5")],
  eye: [p("M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12z"), c(12, 12, 3)],
  eyeoff: [p("M3 3l18 18M10 5.3A10 10 0 0 1 12 5c6.5 0 10 7 10 7a17 17 0 0 1-3 3.8M6.5 6.7C3.7 8.5 2 12 2 12s3.5 7 10 7a10 10 0 0 0 4-.8")],
  filter: [p("M3 5h18l-7 8.5V20l-4-2v-4.5z")],
  flag: [p("M5 21V4h12l-2 4 2 4H5")],
  folder: [p("M3 6h6l2 2.5h10V19H3z")],
  // Decision 77: Game layouts (S-O80) and the Dashboard's drop-down (D-58).
  gamepad: [p("M7.5 7h9a5 5 0 0 1 5 4l.7 4a2.7 2.7 0 0 1-5 2l-1.4-2H8.2l-1.4 2a2.7 2.7 0 0 1-5-2l.7-4a5 5 0 0 1 5-4zM8 9.5v3M6.5 11h3M15 10h.01M17 12h.01")],
  gift: [p("M4 11h16v10H4zM3 7h18v4H3zM12 7v14M12 7S10.5 3 8 3a2 2 0 0 0 0 4zM12 7s1.5-4 4-4a2 2 0 0 1 0 4z")],
  grip: [c(9, 6, 1), c(15, 6, 1), c(9, 12, 1), c(15, 12, 1), c(9, 18, 1), c(15, 18, 1)],
  // Decision record 63 (S-17-web, S-17-run): Web request and Run a program, from ds.js.
  globe: [c(12, 12, 9), p("M3 12h18M12 3a14 14 0 0 1 0 18M12 3a14 14 0 0 0 0 18")],
  terminal: [r(3, 4, 18, 16, 2), p("m7 9 3 3-3 3M13 15h4")],
  headphones: [p("M4 14v-2a8 8 0 0 1 16 0v2M4 14h3v6H6a2 2 0 0 1-2-2zM20 14h-3v6h1a2 2 0 0 0 2-2z")],
  siren: [p("M6.5 18v-5.5a5.5 5.5 0 0 1 11 0V18M4 18h16v3H4zM12 2.5v2M3.5 6.5l1.6 1.1M20.5 6.5l-1.6 1.1M12 11v4")],
  history: [p("M3 12a9 9 0 1 0 3-6.7L3 8M3 3v5h5M12 7v5l3.5 2")],
  image: [r(3, 4, 18, 16, 2), c(9, 10, 2), p("m4 19 6-6 4 4 3-3 4 4")],
  link: [p("M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1")],
  lock: [r(5, 11, 14, 10, 2), p("M8 11V8a4 4 0 0 1 8 0v3")],
  max: [r(5, 5, 14, 14, 1)],
  megaphone: [p("M4 10v4l3 .5L15 19V5L7 9.5zM7 14.5V19h3v-3M18.5 9a4 4 0 0 1 0 6")],
  mic: [r(9, 3, 6, 11, 3), p("M5 11a7 7 0 0 0 14 0M12 18v3")],
  micoff: [p("M9 9V6a3 3 0 0 1 6 0v5M5 11a7 7 0 0 0 11 5.7M12 18v3M3 3l18 18")],
  min: [p("M5 12h14")],
  // The mock-ups call it minus where a number goes down (D-09 Remove).
  minus: [p("M5 12h14")],
  monitor: [r(3, 4, 18, 12, 2), p("M8 20h8M12 16v4")],
  move: [p("M12 3v18M3 12h18M12 3 9.5 5.5M12 3l2.5 2.5M12 21l-2.5-2.5M12 21l2.5-2.5M3 12l2.5-2.5M3 12l2.5 2.5M21 12l-2.5-2.5M21 12l-2.5 2.5")],
  next: [p("M6 5v14l10-7zM18 5v14")],
  pause: [p("M8 5v14M16 5v14")],
  phone: [r(7, 2, 10, 20, 2.5), p("M11 18.5h2")],
  pin: [p("M9 3h6l-1 6 4 4H6l4-4zM12 13v8")],
  play: [p("M7 5v14l12-7z")],
  prev: [p("M18 5v14L8 12zM6 5v14")],
  qr: [r(3, 3, 7, 7), r(14, 3, 7, 7), r(3, 14, 7, 7), p("M14 14h3v3M21 14v.1M14 21h.1M18 21h3v-3")],
  repeat: [p("M4 11V9a3 3 0 0 1 3-3h13M17 3l3 3-3 3M20 13v2a3 3 0 0 1-3 3H4M7 21l-3-3 3-3")],
  reply: [p("M9 7 4 12l5 5M4 12h10a6 6 0 0 1 6 6v1")],
  save: [p("M5 4h11l4 4v12H5zM8 4v5h7M8 20v-6h8v6")],
  send: [p("M21 3 3 10.5l7 3 3 7zM10 13.5 21 3")],
  shield: [p("M12 3 4.5 6v6c0 4.5 3.2 7.8 7.5 9 4.3-1.2 7.5-4.5 7.5-9V6z")],
  shuffle: [p("M3 7h4l9 10h5M3 17h4l3-3.3M14 7.3 16 7h5M18 4l3 3-3 3M18 14l3 3-3 3")],
  skip: [p("M5 5v14l9-7zM14 5v14l5-7")],
  smile: [c(12, 12, 9), p("M8.5 14.5a4.5 4.5 0 0 0 7 0M9 9.5v.2M15 9.5v.2")],
  sort: [p("M7 4v16M3.5 16.5 7 20l3.5-3.5M17 20V4M13.5 7.5 17 4l3.5 3.5")],
  star: [p("m12 3 2.7 5.7 6.3.8-4.6 4.3 1.2 6.2L12 17l-5.6 3 1.2-6.2L3 9.5l6.3-.8z")],
  stop: [r(6, 6, 12, 12, 1.5)],
  type: [p("M5 6V4h14v2M12 4v16M9 20h6")],
  up: [p("m5 15 7-7 7 7")],
  upload: [p("M12 16V5M7 9l5-5 5 5M4 20h16")],
  user: [c(12, 8, 4), p("M4 21a8 8 0 0 1 16 0")],
  users: [c(9, 8, 3.5), p("M2.5 20a6.5 6.5 0 0 1 13 0M16 4.6a3.5 3.5 0 0 1 0 6.8M18 14.5a6.5 6.5 0 0 1 3.5 5.5")],
  video: [r(3, 6, 13, 12, 2), p("m16 10 5-3v10l-5-3z")],
  volume: [p("M4 9v6h4l5 4V5L8 9zM16.5 8.5a5 5 0 0 1 0 7M19 6a8.5 8.5 0 0 1 0 12")],
  volumeoff: [p("M4 9v6h4l5 4V5L8 9zM16 9.5l5 5M21 9.5l-5 5")],
  wand: [p("m4 20 11-11M14 4v3M18 8h3M17 5l1.5-1.5M8 4.5v.1M20 13v.1")],
} as const satisfies Record<string, readonly Shape[]>;

export type IconName = keyof typeof ICONS;
export const ICON_NAMES = Object.keys(ICONS) as IconName[];

export type IconSize = "sm" | "md" | "lg" | "xl";

export interface IconProps {
  name: IconName;
  /** sm 14 px, md 18 px (default), lg 24 px, xl 40 px. */
  size?: IconSize;
  /** Spoken name. Leave out for decorative icons next to text (the usual case). */
  label?: string;
  className?: string;
}

/** An inline SVG icon. Decorative (hidden from screen readers) unless it has a label. */
export function Icon({ name, size, label, className }: IconProps): ReactElement {
  return (
    <svg
      viewBox="0 0 24 24"
      className={["i", size && size !== "md" ? size : "", className ?? ""].filter(Boolean).join(" ")}
      data-icon={name}
      role={label ? "img" : undefined}
      aria-label={label || undefined}
      aria-hidden={label ? undefined : "true"}
      focusable="false"
    >
      {(ICONS[name] as readonly Shape[]).map((shape, i) =>
        shape[0] === "path" ? (
          <path key={i} d={shape[1]} />
        ) : shape[0] === "circle" ? (
          <circle key={i} cx={shape[1]} cy={shape[2]} r={shape[3]} />
        ) : (
          <rect key={i} x={shape[1]} y={shape[2]} width={shape[3]} height={shape[4]} rx={shape[5]} />
        ),
      )}
    </svg>
  );
}
