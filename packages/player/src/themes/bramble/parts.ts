/** What everything in the bramble is made of: thorny stems, berries, eyes in the dark, and the hollows the words are in. */
import { css, html } from "../theme-html.js";

type Point = readonly [number, number];
/** Where a stem starts, the two points that bend it, and its tip. */
type Curve = readonly [Point, Point, Point, Point];

/** Numbers that look thrown but come out the same every time. */
function dice(seed: number): (low: number, high: number) => number {
  let s = seed;
  return (low, high) => {
    s = (s * 16807) % 2147483647;
    return low + ((s - 1) / 2147483646) * (high - low);
  };
}
const r1 = (n: number): number => Math.round(n * 10) / 10;

/** A thorny stem along a curve, thinner towards its tip: what is drawn in a path's `d`. */
export function stem([a, b, c, e]: Curve, width: number, seed: number): string {
  const throwDice = dice(seed);
  const along = (t: number, k: 0 | 1): number => {
    const u = 1 - t;
    return u * u * u * a[k] + 3 * u * u * t * b[k] + 3 * u * t * t * c[k] + t * t * t * e[k];
  };
  const left: string[] = [];
  const right: string[] = [];
  let thorns = "";
  const steps = 22;
  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    const [x, y] = [along(t, 0), along(t, 1)];
    const [after, before] = [Math.min(1, t + 0.01), Math.max(0, t - 0.01)];
    const [dx, dy] = [along(after, 0) - along(before, 0), along(after, 1) - along(before, 1)];
    const long = Math.hypot(dx, dy) || 1;
    const [tx, ty] = [dx / long, dy / long];
    const half = (width / 2) * (1 - t * 0.85);
    left.push(`${r1(x - ty * half)} ${r1(y + tx * half)}`);
    right.unshift(`${r1(x + ty * half)} ${r1(y - tx * half)}`);
    if (i % 3 !== 1 || i >= steps - 1) continue;
    const side = i % 2 ? 1 : -1;
    const out = width * throwDice(0.9, 1.5);
    /** `off` from the middle of the stem, `on` along it. */
    const at = (off: number, on: number): string => `${r1(x - ty * side * off + tx * width * on)} ${r1(y + tx * side * off + ty * width * on)}`;
    thorns += `M${at(half, -0.35)}L${at(half + out, 0.5)} ${at(half, 0.4)}z`;
  }
  return `M${left.join("L")}L${right.join("L")}z${thorns}`;
}

/** Stems round a circle, each over the start of the next. */
export function wreath(centre: number, radius: number, stems: number, width: number): string {
  const turn = (Math.PI * 2) / stems;
  const reach = turn * 1.18;
  const pull = (4 / 3) * Math.tan(reach / 4);
  const point = (angle: number, r: number, side: number): Point => [
    centre + Math.cos(angle) * r - Math.sin(angle) * r * pull * side,
    centre + Math.sin(angle) * r + Math.cos(angle) * r * pull * side,
  ];
  const [near, far] = [radius - width * 0.35, radius + width * 0.45];
  return Array.from({ length: stems }, (_, i) => {
    const [from, to] = [i * turn, i * turn + reach];
    return stem([point(from, near, 0), point(from, near, 1), point(to, far, -1), point(to, far, 0)], width, i * 7 + 3);
  }).join("");
}

export const path = (d: string, name = "stem"): string => html`<path class="${name}" d="${d}"></path>`;
/** A berry, with the light on it. */
export const fruit = (x: number, y: number, r: number): string =>
  html`<circle class="fruit" cx="${x}" cy="${y}" r="${r}"></circle><circle class="shine" cx="${r1(x - r * 0.32)}" cy="${r1(y - r * 0.34)}" r="${r1(r * 0.29)}"></circle>`;
/** Two eyes that look out of the dark: the middle of the pair, and half an eye's width. */
export const eyes = (x: number, y: number, half: number): string =>
  html`<g class="eyes">${[x - half * 1.46, x + half * 1.46]
    .map(
      (cx) =>
        html`<path class="eye" d="M${r1(cx - half)} ${y}q${half}-${half} ${half * 2} 0-${half} ${r1(half * 0.85)}-${half * 2} 0z"></path><circle class="pupil" cx="${r1(cx)}" cy="${y}" r="${r1(half * 0.27)}"></circle>`,
    )
    .join("")}</g>`;
/** One drawing of stems and berries. `name` says where on the card it is. */
export const sprig = (name: string, width: number, height: number, drawn: string): string =>
  html`<svg class="sprig ${name}" viewBox="0 0 ${width} ${height}" width="${width}" height="${height}">${drawn}</svg>`;

/** The one that grows over the corner of a small card. */
export const TWIG = sprig(
  "twig",
  120,
  40,
  path(
    stem(
      [
        [2, 30],
        [30, 6],
        [66, 34],
        [118, 9],
      ],
      8,
      6,
    ),
  ) + fruit(16, 12, 6),
);
/** The one along the top of a larger card, with a berry at both ends. */
export const BOUGH = sprig(
  "bough",
  300,
  48,
  path(
    stem(
      [
        [60, 22],
        [90, 2],
        [120, 10],
        [150, 4],
      ],
      7,
      9,
    ),
  ) +
    path(
      stem(
        [
          [4, 44],
          [40, -4],
          [150, 52],
          [292, 14],
        ],
        12,
        13,
      ),
    ) +
    fruit(290, 15, 8) +
    fruit(154, 6, 6) +
    fruit(24, 20, 6),
);

export const WOOD = css`
*,
::before,
::after {
  box-sizing: border-box;
}

b,
i {
  font-weight: inherit;
  font-style: normal;
}

body {
  --stem: oklch(from var(--ss-accent) 0.363 calc(c * 0.52) calc(h - 12));
  --fruit: var(--ss-accent);
  /* The accent as words: as light as the words are, so it is read on whatever they are read on. */
  --pale: oklch(from color-mix(in oklab, var(--ss-accent) 42%, var(--ss-card-text)) l calc(c * 1.75) calc(h - 8));
  --quiet: color-mix(in srgb, var(--ss-card-text) 80%, var(--ss-x-glow));
  /* What a bar or a picture is on. */
  --bed: color-mix(in srgb, var(--ss-card-text) 11%, var(--ss-fill-bottom));
}

.stem {
  fill: var(--stem);
  stroke: #0a060a;
  stroke-width: 1.5;
}

.fruit {
  fill: var(--fruit);
}

.shine {
  fill: #fff;
  fill-opacity: 0.8;
}

.eye {
  fill: var(--ss-x-second);
}

.pupil {
  fill: #120c12;
}

.sprig {
  position: absolute;
  z-index: 1;
  overflow: visible;
  pointer-events: none;
}

/* A hollow: dark, and lit from inside. Two of its corners are round, as a leaf's are. */
.hole {
  position: relative;
  isolation: isolate;
  font: 700 21px/1.25 var(--ss-font);
  color: var(--ss-card-text);
  text-shadow: var(--ss-text-shadow);
}

.hole::before {
  content: "";
  position: absolute;
  inset: 0;
  z-index: -1;
  background:
    radial-gradient(ellipse at var(--glow-at, 50% 0%), color-mix(in srgb, var(--ss-x-glow) var(--glow-by, 73%), transparent), transparent var(--glow-to, 70%)),
    var(--ss-card);
  opacity: var(--ss-card-opacity);
  border: var(--ss-border);
  border-radius: min(4px, var(--ss-corners)) calc(var(--ss-corners) * var(--round, 1)) min(4px, var(--ss-corners)) calc(var(--ss-corners) * var(--round, 1));
  box-shadow: var(--ss-shadow);
}

/* Set to have nothing behind the words, there is no glow either. */
@container style(--ss-card: none) {
  .hole::before {
    background: none;
  }
}

.one {
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.num {
  flex: none;
  color: var(--pale);
  font-variant-numeric: tabular-nums;
  white-space: nowrap;
}

.lb {
  flex: none;
  font-family: var(--ss-x-label);
  font-size: 19px;
  color: var(--quiet);
  white-space: nowrap;
}

/* Names and big words. */
.jo {
  font-family: var(--ss-x-name);
  font-weight: 400;
  letter-spacing: 0.03em;
}

:is(.num, .lb, .one):empty {
  display: none;
}
`;

const CARD_AT = (up: string): string => css`
body {
  display: flex;
  align-items: ${up};
  justify-content: var(--ss-side);
  box-sizing: border-box;
  padding: 10px;
}

.card {
  max-width: 100%;
  zoom: var(--ss-size);
}
`;
/** One card, on the side of its box it is set to. It is as wide as it needs to be, and drawn larger with the text size. */
export const PLACED = CARD_AT("center");
/** The same at the top of its box, for lists and for what comes and goes. */
export const HELD = CARD_AT("flex-start");

/** A sprig grows along itself. */
export const GROW = css`
@keyframes grow {
  from {
    clip-path: inset(-20px 100% -20px -20px);
  }

  to {
    clip-path: inset(-20px);
  }
}
`;

/** Out of the dark and back into it, with the sprigs growing over it once it is there. */
export const COMES = css`${GROW}
.coming .card {
  animation: dark 0.5s ease-out backwards;
}

.coming .sprig {
  animation: grow 0.9s ease-out backwards;
}

.going .card {
  animation: dark 0.4s ease-in reverse forwards;
}

@keyframes dark {
  from {
    opacity: 0;
    transform: translateY(14px);
  }
}
`;

/** A berry drawn by CSS, where one is needed among words. */
export const BERRY = css`
.berry {
  flex: none;
  width: 16px;
  height: 16px;
  border-radius: 50%;
  background: radial-gradient(circle at 35% 30%, #fff 0 12%, oklch(from var(--fruit) calc(l + 0.14) c h) 19%, oklch(from var(--fruit) calc(l - 0.08) c h));
}
`;

const VINE_STEM = stem(
  [
    [0, 14],
    [100, 4],
    [210, 24],
    [318, 12],
  ],
  9,
  31,
);
const vineOf = (name: string): string => html`<svg class="${name}" viewBox="0 0 320 26" preserveAspectRatio="none"><path d="${VINE_STEM}"></path></svg>`;
/** A bar: a dry stem that reddens as far as `--percent`, with a berry there. */
export const VINE = html`<div class="vine">${vineOf("dry")}${vineOf("ripe")}<div class="tip"><i class="berry"></i></div></div>`;
export const VINE_CSS = css`${BERRY}
.vine {
  position: relative;
  height: 26px;
}

.vine svg {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
  overflow: visible;
}

.dry {
  fill: color-mix(in srgb, var(--ss-card-text) 26%, var(--ss-fill-bottom));
}

.ripe {
  fill: oklch(from var(--fruit) calc(l + 0.04) c h);
  clip-path: inset(-10px calc(100% - var(--percent) * 1%) -10px 0);
  transition: clip-path 0.8s;
}

.tip {
  position: absolute;
  inset: 0;
  transform: translateX(calc(var(--percent) * 1%));
  transition: transform 0.8s;
}

.tip .berry {
  position: absolute;
  top: 5px;
  left: -8px;
}
`;

/** Black or white, whichever is read on a colour. */
export const inkOn = (colour: string): string => `oklch(from ${colour} calc((0.62 - l) * 1000) 0 0)`;

/** The word "Test", on a sample. */
export const TEST = css`
.test {
  flex: none;
  padding: 0 9px 1px;
  border-radius: 3px 10px;
  font: 700 17px/20px var(--ss-x-label);
  letter-spacing: 0;
  color: ${inkOn("var(--ss-x-second)")};
  background: var(--ss-x-second);
}

.test:empty {
  display: none;
}
`;

/** The drawing for each kind of event. */
const EVENT_SIGNS = {
  follow: "M12 21C5 15.5 2.5 12 2.5 8.4 2.5 5.4 4.8 3.2 7.5 3.2c1.9 0 3.5 1 4.5 2.6 1-1.6 2.6-2.6 4.5-2.6 2.7 0 5 2.2 5 5.2C21.5 12 19 15.5 12 21z",
  sub: "m12 2 3 6.4 7 .9-5.2 4.8 1.4 6.9L12 17.6 5.8 21l1.4-6.9L2 9.3l7-.9z",
  gift: "M3 8h8v4H3zM13 8h8v4h-8zM4 13.5h7V21H4zM13 13.5h7V21h-7zM12 7C9 7 6.5 6 6.5 4.2 6.5 2 10.5 1.8 12 5.5 13.5 1.8 17.5 2 17.5 4.2 17.5 6 15 7 12 7z",
  cheer: "M13.5 2 4 14h6.5L9.5 22 20 9.5h-7z",
  raid: "M2 9h11V4l9 8-9 8v-5H2z",
  donation: "M12 2a10 10 0 1 0 0 20 10 10 0 0 0 0-20zm0 4.5a5.5 5.5 0 1 1 0 11 5.5 5.5 0 0 1 0-11z",
} as const;
export const EVENT_SIGN = html`<svg class="sign" viewBox="0 0 24 24">${Object.entries(EVENT_SIGNS)
  .map(([kind, d]) => `<path class="on-${kind}" fill-rule="evenodd" d="${d}"></path>`)
  .join("")}</svg>`;
export const EVENT_SIGN_CSS = css`
.sign {
  flex: none;
  width: 17px;
  height: 17px;
  fill: oklch(from var(--fruit) calc(l + 0.03) c h);
}

.sign path {
  display: none;
}

${Object.keys(EVENT_SIGNS)
  .map((kind) => `.${kind} .on-${kind}`)
  .join(",\n")} {
  display: inline;
}
`;
