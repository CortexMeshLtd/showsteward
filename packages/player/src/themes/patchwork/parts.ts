/**
 * Patchwork's own materials: linen, eight fabrics made from its four colours, stitches and buttons. All of a card is drawn
 * bigger or smaller at once (zoom), so its stitches and checks stay the size of its words.
 */
import { css, html } from "../theme-html.js";
import { IC } from "./icons.js";

const gingham = (c: string): string =>
  `repeating-linear-gradient(0deg, color-mix(in srgb, ${c} 50%, transparent) 0 7px, transparent 7px 14px), repeating-linear-gradient(90deg, color-mix(in srgb, ${c} 50%, transparent) 0 7px, transparent 7px 14px), var(--cream)`;
export const dots = (cloth: string, dot: string): string => `radial-gradient(circle, ${dot} 2.5px, transparent 3px) 0 0 / 13px 13px, ${cloth}`;
const ticking = (c: string): string => `repeating-linear-gradient(90deg, color-mix(in srgb, ${c} 32%, var(--cream)) 0 6px, ${c} 6px 8px)`;
const thread = "rgb(0 0 0 / var(--ss-x-weave))";
/** The threads of the linen, over whatever the card is. */
export const WEAVE = `repeating-linear-gradient(0deg, ${thread} 0 1px, transparent 1px 3px), repeating-linear-gradient(90deg, ${thread} 0 1px, transparent 1px 3px)`;
/** Dark enough for white on it. */
export const deep = (c: string): string => `oklch(from ${c} min(l, 0.53) c h)`;
/** A colour as words: on pale linen it comes out dark, on a dark card pale. */
export const ink = (c: string): string => `oklch(from color-mix(in oklab, oklch(from ${c} 0.7 c h), oklch(from var(--ss-card-text) l 0 h)) l calc(c * 2) h)`;
/** For a button, whose drawing is bigger than words. */
export const felt = (c: string): string => `oklch(from ${c} min(l, 0.62) c h)`;

export const BASE = css`
*,
::before,
::after {
  box-sizing: border-box;
}

html {
  --rose: var(--ss-accent);
  --denim: var(--ss-x-second);
  --honey: var(--ss-x-third);
  --sage: var(--ss-x-fourth);
  --cream: color-mix(in srgb, var(--ss-fill-top), #fff);
  --rose-check: ${gingham("var(--rose)")};
  --rose-dots: ${dots("var(--rose)", "var(--cream)")};
  --denim-check: ${gingham("var(--denim)")};
  --denim-dots: ${dots("var(--denim)", "var(--cream)")};
  --honey-check: ${gingham("var(--honey)")};
  --honey-stripe: ${ticking("var(--honey)")};
  --sage-dots: ${dots("var(--sage)", "var(--cream)")};
  --sage-stripe: ${ticking("var(--sage)")};
  --strong: ${ink("var(--rose)")};
  --quiet: color-mix(in srgb, var(--ss-card-text) 70%, var(--ss-border-colour));
  /* A darker patch of the linen, for what is empty. */
  --dip: oklch(from var(--ss-fill-top) calc(l - 0.067) calc(c + 0.018) h);
  --linen: ${WEAVE}, var(--ss-card);
  --stitch: var(--ss-border-width) dashed var(--ss-border-colour);
}

body {
  display: flex;
  align-items: center;
  justify-content: var(--ss-side);
  padding: 6px;
  font: 600 21px / 1.25 var(--ss-font);
  color: var(--ss-card-text);
  text-shadow: var(--ss-text-shadow);
}

.card {
  zoom: max(0.6, var(--ss-size));
  max-width: 100%;
}

b {
  font-weight: inherit;
}

i {
  font-style: normal;
}

.one {
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.num {
  font-variant-numeric: tabular-nums;
  white-space: nowrap;
}

/* The card itself is a layer of its own, as a picture on it may be see-through. */
.linen {
  position: relative;
  isolation: isolate;
  border-radius: var(--ss-corners);
  box-shadow: var(--ss-shadow);
}

.linen::before {
  content: "";
  position: absolute;
  inset: 0;
  z-index: -1;
  border-radius: inherit;
  background: var(--linen);
  opacity: var(--ss-card-opacity);
}

/* Running stitches just inside the edge. */
.sewn {
  outline: var(--stitch);
  outline-offset: calc(-3px - var(--ss-border-width));
}

.label {
  color: var(--quiet);
  font-size: 18px;
}

.label:empty,
.num:empty {
  display: none;
}

/* A felt button with a drawing on it. */
.button {
  flex: none;
  display: grid;
  place-items: center;
  width: 26px;
  height: 26px;
  border-radius: 50%;
  color: #fff;
  background: ${felt("var(--rose)")};
  text-shadow: none;
}

.button .ic {
  width: 18px;
  height: 18px;
}
${IC}`;

/** "Test", on a swing tag. */
export const TEST = css`
.test {
  flex: none;
  padding: 0 8px;
  border-radius: 4px;
  font-size: 15px;
  font-weight: 700;
  line-height: 20px;
  color: #2f1f08;
  background: color-mix(in srgb, var(--honey) 70%, #fff);
  text-shadow: none;
}

.test:empty {
  display: none;
}
`;

/** Shaken out like a cloth, and folded away: how a card that comes and goes does it. */
export const COMES = css`
.card {
  transform-origin: 50% 0;
}

.coming .card {
  animation: shake 0.4s ease-out backwards;
}

.going .card {
  animation: fold 0.4s ease-in forwards;
}

@keyframes shake {
  0% {
    transform: scaleY(0);
  }

  50% {
    transform: skewX(-2deg);
  }

  75% {
    transform: skewX(1.2deg);
  }
}

@keyframes fold {
  45% {
    transform: scaleY(0.5);
  }

  100% {
    transform: scaleY(0) scaleX(0.6);
  }
}
`;

/** A ribbon, sewn on as far as it has got. */
export const RIBBON = css`
.bar {
  position: relative;
  height: 18px;
  overflow: hidden;
  border-radius: 4px;
  background: oklch(from var(--dip) calc(l - 0.05) c h);
}

.fill {
  position: relative;
  width: calc(var(--percent) * 1%);
  height: 100%;
  background: var(--rose-check);
  transition: width 0.8s;
}

.fill::after {
  content: "";
  position: absolute;
  top: 0;
  left: 100%;
  border: 9px solid var(--rose);
  border-right-color: transparent;
  border-left-width: 2px;
}
`;

const PATCHES = ["rose-check", "denim-dots", "honey-stripe", "sage-dots", "honey-check", "rose-dots", "sage-stripe", "denim-check"];
/** A quilt of `rows` x `columns` patches, no two the same beside each other. */
export const quilt = (columns: number, rows: number): string =>
  html`<div class="quilt">${Array.from({ length: columns * rows }, (_, i) => `<i class="q${(i * 3 + (columns > 1 ? Math.floor(i / columns) : 0)) % 8}"></i>`).join("")}</div>`;
export const quiltCss = (columns: number, rows: number, stitches = 8): string => css`
.quilt {
  display: grid;
  grid-template: repeat(${rows}, 1fr) / repeat(${columns}, 1fr);
  overflow: hidden;
}

.quilt i {
  border: 1px solid #5a3a3a40;
  outline: 2px dashed color-mix(in srgb, var(--cream) 70%, transparent);
  outline-offset: -${stitches}px;
}

${PATCHES.map((patch, i) => `.q${i} { background: var(--${patch}); }`).join("\n")}
`;
