/**
 * What everything in Paintball is made of: dark pills, splashes of paint behind small drawings, and tubes of wet paint that
 * drips for bars. A widget is drawn at the sizes it has at the usual text size, and `zoom` makes all of it bigger or smaller.
 */
import { icon, type ShooterIcon } from "../shooter-icons.js";
import { css, html } from "../theme-html.js";
import { BLOTS } from "./blots.js";

/** Dark words on light paint and light ones on dark paint. */
export const inkOn = (paint: string): string => `oklch(from ${paint} clamp(0.2, (0.58 - l) * 1000, 1) 0.09 290)`;
/** Paint as deep as it must be under white words. */
export const deep = (paint: string): string => `oklch(from ${paint} min(l, 0.55) c h)`;

/** The widget's box and what goes for all of it. `side`: where in its box it is, for a widget that has no setting for that. */
export const box = (side = "var(--ss-side)", down = "center"): string => css`
* {
  box-sizing: border-box;
  margin: 0;
}

b,
i {
  font-style: normal;
  font-weight: inherit;
}

/* Drops fly further than the drawing they are in. */
svg {
  overflow: visible;
}

html {
  /* Small words get smaller half as fast, so they can still be read. */
  --k: max(var(--ss-size), 0.5 + 0.5 * var(--ss-size));
  --r: var(--ss-corners);
  --paint: var(--ss-accent);
  --second: var(--ss-x-second);
  --third: var(--ss-x-third);
  /* Two paints run into each other. */
  --mixed: color-mix(in oklch, var(--ss-accent), var(--ss-x-second));
  /* What a tube is made of, and quiet words: the card's own colour, lighter. */
  --glass: oklch(from color-mix(in oklab, var(--ss-card-text) 18%, var(--ss-fill-top)) l calc(c * 1.5) h);
  --quiet: color-mix(in srgb, var(--ss-card-text) 72%, var(--glass));
  /* Numbers: paint that can be read on the card. */
  --number: oklch(from var(--ss-x-third) max(l, 0.72) c h);
  /* The big font has one weight, which is heavy as it is. */
  font-synthesis: style;
}

body {
  display: flex;
  align-items: ${down};
  justify-content: ${side};
  padding: min(46px, 12cqmin);
}

.card {
  zoom: var(--k);
  position: relative;
  max-width: 100%;
  font: 800 21px/1.25 var(--ss-font);
  color: var(--ss-card-text);
  text-shadow: var(--ss-text-shadow);
  filter: drop-shadow(var(--ss-shadow));
}
`;

export const PILL = css`
.pill {
  position: relative;
  isolation: isolate;
  border-radius: var(--r);
}

.pill::before {
  content: "";
  position: absolute;
  inset: 0;
  z-index: -1;
  background: var(--ss-card);
  border: var(--ss-border);
  border-radius: inherit;
  opacity: calc(var(--ss-card-opacity) * var(--thick, 1));
}
`;

export const WORDS = css`
.hd {
  font-family: var(--ss-x-big);
  font-weight: 800;
}

.num {
  flex: none;
  font-variant-numeric: tabular-nums;
  white-space: nowrap;
}

.one {
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.ic {
  flex: none;
  width: 20px;
  height: 20px;
  fill: currentColor;
}

.test {
  flex: none;
  padding: 0 8px;
  font-size: 16px;
  line-height: 20px;
  color: ${inkOn("var(--third)")};
  background: var(--third);
  border-radius: 10px;
}

:is(.test, .num, .label):empty {
  display: none;
}
`;

/** A small splash with a drawing on it. */
export const splash = (shape: "heart" | "coin", kind: ShooterIcon): string => splashOf(shape, icon(kind));
export const splashOf = (shape: "heart" | "coin", drawing: string): string =>
  html`<div class="sp"><svg viewBox="0 0 60 60" aria-hidden="true"><path d="${BLOTS[shape]}"></path></svg>${drawing}</div>`;
export const SPLASH = css`
.sp {
  --on: var(--paint);
  position: relative;
  flex: none;
  display: grid;
  place-items: center;
  width: 56px;
  height: 56px;
  color: oklch(from var(--on) clamp(0.2, (0.58 - l) * 1000, 1) 0.09 290);
}

.sp > svg:first-child {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
  fill: var(--on);
}

.sp .ic {
  position: relative;
}

.new .sp > svg:first-child {
  animation: thrown 0.5s ease-out;
}

@keyframes thrown {
  from {
    transform: scale(0.2) rotate(40deg);
  }

  60% {
    transform: scale(1.2);
  }
}
`;

/** The bar: a tube that fills with wet paint, which shines and drips. `--wet`: its colour. */
export const TUBE = css`
.tube {
  --wet: var(--paint);
  --fall: 26px;
  position: relative;
  height: 20px;
  background: var(--glass);
  border-radius: min(var(--r), 10px);
}

.fill,
.fill::after {
  position: absolute;
  inset: 0;
  transition: clip-path var(--flow, 0.8s);
}

.fill {
  background: var(--wet);
  clip-path: inset(0 calc(100% - var(--percent) * 1%) 0 0 round min(var(--r), 10px));
}

.fill::after {
  content: "";
  background: rgb(255 255 255 / calc(var(--ss-x-shine) * 1%));
  clip-path: inset(4px calc(100% - var(--percent) * 1% + 14px) 13px 10px round 2px);
}

/* They hang from the paint, each at its share of it, so never past the end. There are none while there is hardly any paint. */
.drips i {
  position: absolute;
  top: 14px;
  left: 0;
  width: 100%;
  opacity: calc((var(--percent) - 8) * 0.5);
  transform: translateX(calc(var(--percent) * var(--along) * 1%));
  transition: transform var(--flow, 0.8s);
}

.drips i::before {
  content: "";
  display: block;
  width: 9px;
  height: calc(var(--fall) * var(--far));
  background: var(--wet);
  border-radius: 5px;
}
`;
export const TUBE_HTML = html`<div class="tube"><div class="drips"><i style="--along: 0.18; --far: 1"></i><i style="--along: 0.37; --far: 0.65"></i><i style="--along: 0.66; --far: 0.88"></i></div><div class="fill"></div></div>`;

/** Words in white with a dark line round them, to go over any paint and any game. `--line`: how thick it is. */
export const OUTLINED = css`
.outlined {
  --round: oklch(from var(--ss-fill-top) min(l, 0.26) c h);
  color: #fff;
  text-shadow:
    0 calc(var(--line) * 1.5) 0 var(--round),
    var(--line) var(--line) 0 var(--round),
    calc(var(--line) * -1) var(--line) 0 var(--round),
    var(--line) calc(var(--line) * -0.75) 0 var(--round),
    calc(var(--line) * -1) calc(var(--line) * -0.75) 0 var(--round),
    0 calc(var(--line) * -1) 0 var(--round);
}
`;

/** A card that comes is thrown at the screen, and one that goes runs down it, as the alerts do. */
export const COMES = css`
.coming .card {
  animation: splat 0.4s cubic-bezier(0.2, 1.5, 0.4, 1) backwards;
}

.going .card {
  animation: run 0.4s ease-in forwards;
}

@keyframes splat {
  from {
    opacity: 0;
    transform: scale(0.4);
  }
}

@keyframes run {
  to {
    opacity: 0;
    transform: translateY(60px) scaleY(1.3);
  }
}
`;
