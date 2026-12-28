/**
 * What everything in Heritage stripes is made of: cream paint with ink on it, three stripes and a small coupé. The first
 * stripe is the accent; the card's colour and the words' change places on the dark lists, so the two always go together.
 */
import { css, html } from "../theme-html.js";

export const COLOURS = css`
* {
  box-sizing: border-box;
  margin: 0;
}

b,
i {
  font-weight: inherit;
  font-style: inherit;
}

html {
  --ink: var(--ss-card-text);
  --cream: rgb(from var(--ss-fill-top) r g b / 1);
  --one: var(--ss-accent);
  --two: var(--ss-x-second);
  --three: var(--ss-x-third);
  --stripes: var(--one) 0 33.300%, var(--two) 33.300% 66.600%, var(--three) 66.600%;
  --edge: linear-gradient(90deg, var(--one) 0 4px, var(--two) 4px 8px, var(--three) 8px 12px, transparent 12px);
  --soft: color-mix(in srgb, var(--ink) 74%, var(--cream));
  --track: color-mix(in srgb, color-mix(in srgb, var(--cream) 91%, var(--three)) 90%, var(--ink));
  /* The accent as words: deep enough for cream paint. On dark paint the white mixed in, which is only there while the words are light, makes it pale. */
  --deep: rgb(
    from color-mix(in lab, lab(from var(--ss-accent) min(l, 38) a b), lab(from var(--ss-card-text) 100 0 0 / clamp(0, (l - 50) * 9, 1)))
      r g b / 1
  );
  /* The middle stripe as words on the dark lists. */
  --pale: color-mix(in srgb, var(--two) 26%, var(--cream));
  /* Black or white, whichever is read on the accent. */
  --on-one: lab(from var(--one) clamp(8, (52 - l) * 999, 97) 0 0);
}

.one {
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.num {
  flex: none;
  font-variant-numeric: tabular-nums;
  white-space: nowrap;
}

/* The big round lettering, which has one weight. Any other font in its place is bold. */
.fu {
  font-family: var(--ss-x-big);
  font-weight: 700;
  font-synthesis-weight: none;
  font-style: normal;
}

.lb {
  flex: 0 9 auto;
  min-width: 0;
  overflow: hidden;
  font-size: 18px;
  color: var(--soft);
  text-overflow: ellipsis;
  white-space: nowrap;
}

.test {
  flex: none;
  padding: 0 10px;
  border-radius: 10px 0 10px 0;
  font-size: 18px;
  line-height: 24px;
  color: var(--cream);
  background: var(--ink);
}

:is(.test, .lb, .num):empty {
  display: none;
}
`;

/** The box, with the card at the side it is set to, room round it for its shadow, and more while that is a bigger one. */
export const BOX = css`${COLOURS}
body {
  display: flex;
  align-items: center;
  justify-content: var(--ss-side);
  padding: 3px 4px 6px;
}

@container style(--ss-shadow: 0 0 16px color-mix(in srgb, var(--ss-main) 70%, transparent)) or style(--ss-shadow: 5px 5px 0 #0006) {
  body {
    padding: 18px;
  }
}

.at-left {
  justify-content: flex-start;
}

.at-right {
  justify-content: flex-end;
}

.at-top {
  align-items: flex-start;
}

.at-bottom {
  align-items: flex-end;
}
`;

/** The card. Every size in it is for the usual text size, and it is made larger or smaller as a whole. */
export const CARD = css`
.card {
  position: relative;
  min-width: 0;
  max-width: 100%;
  font: italic 600 21px/1.25 var(--ss-font);
  color: var(--ink);
  text-align: left;
  text-shadow: var(--ss-text-shadow);
  background: var(--ss-card);
  border: var(--ss-border);
  border-radius: var(--ss-corners) 0;
  box-shadow: var(--ss-shadow);
  zoom: var(--ss-size);
}

/* A picture you can see through is a layer of its own, so the words over it stay solid. */
@container not style(--ss-card-opacity: 1) {
  .card {
    isolation: isolate;
    background: none;
  }

  .card::before {
    content: "";
    position: absolute;
    inset: 0;
    z-index: -1;
    border-radius: inherit;
    background: var(--ss-card);
    opacity: var(--ss-card-opacity);
  }
}
`;

/** A card that comes and goes: wiped in from the left behind its stripes, and off to the right, as an alert is. */
export const COMES = css`
.coming .card {
  animation: wipe 0.55s cubic-bezier(0.3, 0.8, 0.4, 1) both;
}

.coming .follows {
  animation: rush 0.5s cubic-bezier(0.2, 0.8, 0.3, 1) calc(0.12s + var(--n, 0) * 0.06s) both;
}

.coming .follows:nth-child(3) {
  --n: 1;
}

.coming .follows:nth-child(4) {
  --n: 2;
}

.coming .follows:nth-child(n + 5) {
  --n: 3;
}

.going .card {
  animation: off 0.4s ease-in both;
}

/* Past the card's own edge, for its shadow. */
@keyframes wipe {
  from {
    clip-path: inset(-20px 100% -20px -20px);
  }

  to {
    clip-path: inset(-20px);
  }
}

@keyframes rush {
  from {
    opacity: 0;
    transform: translateX(-120px);
  }
}

@keyframes off {
  from {
    clip-path: inset(-20px);
  }

  to {
    clip-path: inset(-20px -20px -20px 100%);
  }
}
`;

/** The coupé, side on, 110 x 36. */
export const CAR = html`<path class="body" d="M4 25Q2 15 14 13L30 11Q38 1 52 1H62Q74 2 83 11L98 14Q106 16 105 25L100 27H8z"></path><path class="glass" d="M36 11Q42 4 52 4H57V11zM61 4Q70 5 77 11H61z"></path><path class="line" d="M10 17H98V20H10z"></path><circle class="tyre" cx="24" cy="26" r="7.500"></circle><circle class="tyre" cx="84" cy="26" r="7.500"></circle><circle class="hub" cx="24" cy="26" r="3.200"></circle><circle class="hub" cx="84" cy="26" r="3.200"></circle>`;
export const CAR_COLOURS = css`
.body {
  fill: var(--ss-x-car);
}

.glass {
  fill: #cfe6ee;
}

.line {
  fill: var(--cream);
}

.tyre {
  fill: #0d1114;
}

.hub {
  fill: #d9dee0;
}
`;
/** A road with the car on it, and the stripes it tows, as far as `--far` has got. */
export const ROAD_HTML = html`<div class="road"><div class="fill"></div><div class="car"><svg viewBox="0 0 110 36" width="64" height="21" aria-hidden="true">${CAR}</svg></div></div>`;
export const ROAD = css`${CAR_COLOURS}
.road {
  --far: calc(var(--percent) * 1%);
  position: relative;
  height: 24px;
  margin-right: 34px;
}

.road::before {
  content: "";
  position: absolute;
  left: 0;
  right: -34px;
  bottom: 1px;
  height: 2px;
  background: repeating-linear-gradient(90deg, var(--soft) 0 12px, transparent 12px 20px);
}

.fill {
  position: absolute;
  inset: auto 0 5px;
  height: 12px;
  background: linear-gradient(var(--stripes));
  clip-path: inset(0 calc(100% - var(--far)) 0 0);
  transition: clip-path 0.8s;
}

/* As wide as the road and moved along it, so nothing is laid out again. */
.car {
  position: absolute;
  left: 0;
  bottom: 0;
  width: 100%;
  height: 21px;
  transform: translateX(var(--far));
  transition: transform 0.8s;
}

.car svg {
  display: block;
  margin-left: -32px;
}
`;

const mark = (kind: string, path: string): string => html`<svg class="mark ${kind}" viewBox="0 0 24 24" aria-hidden="true"><path d="${path}"></path></svg>`;
export const CHECK = mark("check", "M9.500 19.500 2.500 12.500l3-3 4 4L18.500 4.500l3 3z");
export const CROSS = mark("cross", "M5.500 2.500 12 9l6.500-6.500 3 3L15 12l6.500 6.500-3 3L12 15l-6.500 6.500-3-3L9 12 2.500 5.500z");
export const LOCK = mark("lock", "M7 10V7.500a5 5 0 0 1 10 0V10h2v11H5V10zM10 10h4V7.500a2 2 0 0 0-4 0z");
export const NOTE = mark("note", "M9 18.500a3.200 2.700 0 1 1-2-2.500V4l13-2.500v13.800a3.200 2.700 0 1 1-2-2.500V6.500L9 8.300z");
export const MARK = css`
.mark {
  flex: none;
  width: 18px;
  height: 18px;
  fill: currentColor;
}
`;
