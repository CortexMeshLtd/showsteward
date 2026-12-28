/**
 * What everything in Pit board is made of: a black board with a lip along the top, and the plates slotted into it. The
 * words' colour is also the plates', and what is written on a plate is in the board's, so a white board turns out right too.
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
  --plate: var(--ss-card-text);
  --ink: rgb(from var(--ss-fill-top) r g b / 1);
  --soft: color-mix(in srgb, var(--plate) 84%, var(--ink));
  --rail: color-mix(in srgb, var(--plate) 18%, var(--ink));
  --worn: color-mix(in srgb, var(--plate) 80%, var(--ink));
  /* Black or white, whichever is read on the accent. */
  --on-accent: lab(from var(--ss-accent) clamp(6, (52 - l) * 999, 97) 0 0);
  /* The accent as words on the board: pale on a dark board. On a light one the black mixed in, which is only there while the words are dark, makes it deep. */
  --lit: rgb(
    from color-mix(
        in lab,
        lab(from color-mix(in srgb, var(--ss-accent) 60%, #fff) max(l, 72) a b),
        lab(from var(--ss-card-text) 0 0 0 / clamp(0, (50 - l) * 9, 1))
      )
      r g b / 1
  );
  --lip: linear-gradient(color-mix(in srgb, var(--plate) 14%, transparent) 0 2px, transparent 2px);
  --bevel: linear-gradient(#0003 0 2px, transparent 2px calc(100% - 2px), #0005 calc(100% - 2px));
  --flag: conic-gradient(var(--plate) 25%, var(--ink) 0 50%, var(--plate) 0 75%, var(--ink) 0);
}

@container style(--ss-card: none) {
  body {
    --lip: linear-gradient(transparent, transparent);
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
  font-variant-numeric: tabular-nums;
  white-space: nowrap;
}

/* A plate that slides into the rails: a lip above and below. */
.pl {
  color: var(--ink);
  text-shadow: none;
  background: var(--bevel), var(--plate);
  border-radius: calc(var(--ss-corners) * 0.6);
}

.ye {
  color: var(--on-accent);
  background-color: var(--ss-accent);
}

.lb {
  flex: 0 9 auto;
  min-width: 0;
  overflow: hidden;
  color: var(--soft);
  font-size: 21px;
  font-weight: 600;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.test {
  flex: none;
  padding: 0 7px;
  font-size: 18px;
  line-height: 24px;
}

:is(.pl, .lb, .num):empty {
  display: none;
}
`;

/** The box, with the card at the side it is set to, and more room round it only while it has a shadow. */
export const BOX = css`${COLOURS}
body {
  display: flex;
  align-items: center;
  justify-content: var(--ss-side);
  padding: 4px;
}

@container not style(--ss-shadow: none) {
  body {
    padding: 20px;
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

/** The board. Every size in it is for the usual text size, and it is made larger or smaller as a whole. */
export const BOARD = css`
.card {
  position: relative;
  min-width: 0;
  max-width: 100%;
  padding: 5px;
  font: 700 24px/1.15 var(--ss-font);
  color: var(--ss-card-text);
  text-align: left;
  text-shadow: var(--ss-text-shadow);
  background: var(--lip), var(--ss-card);
  border: var(--ss-border);
  border-radius: var(--ss-corners);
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

/** A board that comes and goes: held out from below, with its plates slid in one by one from the right. Give a row `--n`. */
export const COMES = css`
.card {
  overflow: hidden;
}

.coming .card {
  animation: out 0.32s ease-out both;
}

.coming .slides {
  animation: plate 0.4s cubic-bezier(0.2, 0.9, 0.3, 1) calc(0.16s + var(--n, 0) * 0.07s) both;
}

.coming .slides:nth-child(3) {
  --n: 1;
}

.coming .slides:nth-child(4) {
  --n: 2;
}

.coming .slides:nth-child(n + 5) {
  --n: 3;
}

.going .card {
  animation: away 0.4s ease-in both;
}

@keyframes out {
  from {
    opacity: 0;
    transform: translateY(60px);
  }
}

@keyframes plate {
  from {
    transform: translateX(110%);
  }
}

@keyframes away {
  to {
    opacity: 0;
    transform: translateY(60px);
  }
}
`;

/** A plate dropped into its slot. */
export const DROP = css`
@keyframes slide {
  from {
    transform: translateY(-38px);
  }
}
`;

/** The straight, with the flag waiting at the end. `--from` and `--to` are its two paints. */
export const STRAIGHT = css`
.bar {
  position: relative;
  height: 16px;
  background:
    var(--flag) 100% 0 / 16px 16px repeat-y,
    var(--flag) calc(100% - 16px) 0 / 16px 16px repeat-y,
    var(--rail);
}

.fill {
  --far: calc(var(--percent) * 1%);
  position: absolute;
  inset: 0;
  background: repeating-linear-gradient(115deg, var(--from, var(--ss-accent)) 0 16px, var(--to, color-mix(in srgb, var(--ss-accent) 90%, #000)) 16px 22px);
  clip-path: polygon(0 0, var(--far) 0, calc(var(--far) - 8px) 100%, 0 100%);
  transition: clip-path 0.8s;
}
`;

const mark = (kind: string, path: string): string => html`<svg class="mark ${kind}" viewBox="0 0 24 24" aria-hidden="true"><path d="${path}"></path></svg>`;
export const CHECK = mark("check", "M9.5 19.5 2.5 12.500l3-3 4 4L18.500 4.500l3 3z");
export const CROSS = mark("cross", "M5.500 2.500 12 9l6.500-6.500 3 3L15 12l6.500 6.500-3 3L12 15l-6.500 6.500-3-3L9 12 2.500 5.500z");
export const LOCK = mark("lock", "M7 10V7.500a5 5 0 0 1 10 0V10h2v11H5V10zM10 10h4V7.500a2 2 0 0 0-4 0z");
export const NOTE = mark("note", "M9 18.500a3.200 2.700 0 1 1-2-2.500V4l13-2.500v13.800a3.200 2.700 0 1 1-2-2.500V6.500L9 8.300z");
export const MARK = css`
.mark {
  flex: none;
  width: 20px;
  height: 20px;
  fill: currentColor;
}
`;
