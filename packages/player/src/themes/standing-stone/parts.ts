/**
 * What everything in Standing stone is cut from: slabs with chipped corners, grooves with embers in them, moss, and rows of
 * marks. The marks are plain shapes of our own, not letters of any alphabet.
 */
import { css, html } from "../theme-html.js";

/** A slab's outline. A second one so that slabs in a row aren't all chipped alike. */
const bit = (n: number): string => `calc(${n} * var(--bit))`;
const far = (n: number): string => `calc(100% - ${n} * var(--bit))`;

/**
 * The page, the slabs and the shades of them. Everything is as large as the text size says, chips and all (`.all`).
 * `--dark` and the like are shades of the streamer's own stone and accent, so other colours are a theme too.
 */
export const STONE = css`
* {
  box-sizing: border-box;
  margin: 0;
}

b,
i,
h5 {
  font-weight: inherit;
  font-style: normal;
}

html {
  --bit: calc(min(var(--ss-corners), 44px) / 22);
  --chip: polygon(${bit(10)} 0, ${far(22)} ${bit(1)}, 100% ${bit(9)}, ${far(4)} ${far(9)}, ${far(16)} 100%, ${bit(14)} ${far(2)}, 0 ${far(12)}, ${bit(3)} ${bit(11)});
  --chip-too: polygon(${bit(3)} ${bit(6)}, ${bit(18)} 0, ${far(9)} ${bit(2)}, 100% ${bit(12)}, ${far(3)} ${far(4)}, ${far(28)} 100%, ${bit(8)} ${far(1)}, 0 ${far(14)});
  --moss: oklch(from var(--ss-x-second) max(l, 0.72) c h);
  /* Light enough to be read on rock, whatever the accent. */
  --ember: oklch(from var(--ss-accent) max(l, 0.8) c h);
  --ember-deep: hsl(from var(--ember) calc(h - 16) calc(s * 0.75) calc(l * 0.59));
  --ember-white: hsl(from var(--ember) calc(h + 13) s calc(l + (100 - l) * 0.64));
  --embers: linear-gradient(90deg, var(--ember-deep), var(--ember) 80%, var(--ember-white));
  --carve: color-mix(in srgb, var(--ss-fill-bottom) 40%, #000);
  --groove: color-mix(in srgb, var(--ss-fill-bottom) 37%, #000);
  --under: rgb(from color-mix(in srgb, var(--ss-fill-bottom) 54%, #000) r g b / 0.92);
  --soft: color-mix(in srgb, var(--ss-card-text) 80%, #8f9a99);
}

body {
  display: flex;
  align-items: center;
  justify-content: var(--ss-side);
}

.all {
  min-width: 0;
  max-width: 100%;
  font: 800 21px / 1.25 var(--ss-font);
  color: var(--ss-card-text);
  zoom: var(--ss-size);
}

/* The rock is a layer of its own, so words stay solid over a picture you can see through. */
.stone {
  position: relative;
  isolation: isolate;
  text-shadow:
    0 -2px 0 var(--carve),
    0 1px 0 #ffffff26;
  clip-path: var(--chip);
}

.stone::before {
  content: "";
  position: absolute;
  inset: 0;
  z-index: -1;
  background:
    linear-gradient(168deg, #ffffff38, transparent 26%),
    radial-gradient(circle, #0000004d 1.5px, transparent 2px) 5px 9px / 37px 23px,
    radial-gradient(circle, #ffffff2e 1px, transparent 1.5px) 16px 3px / 29px 31px,
    var(--ss-card);
  opacity: var(--ss-card-opacity);
}

/* With no background at all, only the letters are left, and they have to be read over the game. */
@container style(--ss-card: none) {
  .stone,
  .under {
    background: none;
    text-shadow:
      0 0 3px #000,
      0 2px 5px #000;
  }

  .stone::before {
    content: none;
  }
}

/* In the shade behind the slabs. */
.under {
  position: relative;
  background: var(--under);
  clip-path: var(--chip);
  text-shadow: 0 1px 2px #000;
}

.one {
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.num {
  flex: none;
  color: var(--ember);
  font-variant-numeric: tabular-nums;
  white-space: nowrap;
}

.ic {
  flex: none;
  width: 20px;
  height: 20px;
  fill: currentColor;
  color: var(--moss);
}

.lb {
  font-size: 18px;
  color: var(--soft);
}

.lb:empty,
.num:empty {
  display: none;
}

.rune {
  font-family: var(--ss-x-carved);
  font-weight: 400;
}
`;

/** A groove cut in the rock, with embers in it. */
export const GROOVE_HTML = html`<div class="cut"><div class="fill"></div></div>`;
export const CUT = css`
.cut {
  height: 16px;
  padding: 3px;
  background: var(--groove);
  box-shadow: 0 2px 0 #ffffff33;
  clip-path: polygon(0 50%, 8px 0, calc(100% - 8px) 0, 100% 50%, calc(100% - 8px) 100%, 8px 100%);
}
`;
export const GROOVE = css`${CUT}
.fill {
  width: calc(var(--percent) * 1%);
  height: 100%;
  background: var(--embers);
  transition: width 0.8s;
}
`;

/** Slabs come up out of the ground, and sink back into it. */
export const COMES = css`
.coming .all {
  animation: rise 0.4s ease-out backwards;
}

.going .all {
  animation: sink 0.4s ease-in forwards;
}

@keyframes rise {
  from {
    opacity: 0;
    transform: translateY(36px);
  }
}

@keyframes sink {
  30% {
    opacity: 1;
    transform: translate(3px, 6px);
  }

  to {
    opacity: 0;
    transform: translate(-2px, 40px);
  }
}
`;

/** The word "Test", on a sample. */
export const TEST = css`
span.test {
  flex: none;
  padding: 0 8px;
  font-size: 16px;
  line-height: 20px;
  color: #1b1208;
  text-shadow: none;
  white-space: nowrap;
  background: var(--ember);
}

span.test:empty {
  display: none;
}
`;

const MARKS = [
  "M8 3L18 13 8 23 -2 13z",
  "M8 5a8 8 0 1 0 .1 0M8 12a1 1 0 1 0 .1 0",
  "M-2 8L8 2 18 8M-2 16L8 10 18 16M-2 24L8 18 18 24",
  "M-2 22L8 4 18 22z",
  "M0 5V21M8 5V21M16 5V21",
  "M-2 9q5-7 10 0t10 0M-2 19q5-7 10 0t10 0",
  "M8 4V22M-2 13H18",
];
const mark = (i: number, at: string): string => `<path transform="${at}" d="${MARKS[i % MARKS.length]!}"></path>`;
/** A row of marks from (x, y), one every `gap`. */
export const marksInRow = (x: number, y: number, count: number, gap: number, from: number): string =>
  Array.from({ length: count }, (_, i) => mark(i * 3 + from, `translate(${x + i * gap} ${y})`)).join("");
/** The same, going down. */
export const marksDown = (x: number, y: number, count: number, gap: number, from: number): string =>
  Array.from({ length: count }, (_, i) => mark(i * 3 + from, `translate(${x} ${y + i * gap})`)).join("");
/** Marks in a ring about the middle of a drawing `size` across, `r` from it, each with its foot inwards. */
export const marksInRing = (size: number, r: number, count: number, scale: number): string =>
  Array.from({ length: count }, (_, i) =>
    mark(
      i * 3,
      `rotate(${Math.round((i * 3600) / count) / 10} ${size / 2} ${size / 2}) translate(${size / 2 - 8 * scale} ${size / 2 - r - 13 * scale}) scale(${scale})`,
    ),
  ).join("");
/** Marks cut in the rock, and the light in them over it, which is a drawing of its own so that it can fade by itself. */
export const carved = (
  box: string,
  marks: string,
  cut = 5,
  lit = 2.5,
): string => html`<svg class="marks" viewBox="${box}"><g fill="none" stroke="currentColor" stroke-width="${cut}" stroke-linecap="square">${marks}</g></svg>
  <svg class="marks lit" viewBox="${box}"><g fill="none" stroke="currentColor" stroke-width="${lit}" stroke-linecap="square">${marks}</g></svg>`;
export const MARKS_CSS = css`
.marks {
  color: var(--groove);
}

.lit {
  color: var(--ember);
}
`;
