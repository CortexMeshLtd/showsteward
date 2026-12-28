/**
 * What everything in Ammo crate is made of: painted steel plates with cut corners, black tabs with light words, and belts of
 * rounds for bars. A widget is drawn at the sizes it has at the usual text size, and `zoom` makes all of it bigger or smaller.
 */
import { css, html } from "../theme-html.js";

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

html {
  /* Small words get smaller half as fast, so they can still be read. */
  --k: max(var(--ss-size), 0.5 + 0.5 * var(--ss-size));
  --corner: min(var(--ss-corners), 17px);
  --tab: var(--ss-x-tab);
  --on-tab: color-mix(in srgb, var(--ss-fill-top) 40%, #fff);
  --dark: color-mix(in srgb, var(--ss-x-tab) 90%, transparent);
  --brass: var(--ss-x-brass);
  --brass-light: oklch(from var(--ss-x-brass) calc(l + 0.07) c h);
  --brass-dark: color-mix(in srgb, var(--ss-x-brass) 60%, #000);
  /* The accent where light words go over it, and as words on a plate. */
  --paint: oklch(from var(--ss-accent) min(l, 0.5) c h);
  --paint-words: color-mix(in srgb, oklch(from var(--ss-accent) min(l, 0.47) c h) 86%, var(--ss-card-text));
  /* The stencil font has one weight, which is heavy as it is. */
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
  font: 700 21px/1.25 var(--ss-font);
  color: var(--on-tab);
}
`;

export const PLATE = css`
.plate {
  --cut: polygon(
    var(--corner) 0,
    100% 0,
    100% calc(100% - var(--corner)),
    calc(100% - var(--corner)) 100%,
    0 100%,
    0 var(--corner)
  );
  position: relative;
  isolation: isolate;
  color: var(--ss-card-text);
  text-shadow: var(--ss-text-shadow);
}

.plate::before {
  content: "";
  position: absolute;
  inset: 0;
  z-index: -1;
  background: var(--ss-card);
  box-shadow: inset 0 0 0 var(--ss-border-width) var(--ss-border-colour);
  opacity: var(--ss-card-opacity);
  clip-path: var(--cut);
}

/* On top of another, or beside a tab: cut at one corner only. */
.plate.head {
  --cut: polygon(var(--corner) 0, 100% 0, 100% 100%, 0 100%, 0 var(--corner));
}

.plate.foot {
  --cut: polygon(0 0, 100% 0, 100% calc(100% - var(--corner)), calc(100% - var(--corner)) 100%, 0 100%);
}

/* A glint across the paint, and the rivet that holds the plate. */
.plate.worn::before {
  background:
    radial-gradient(circle at 7px 50%, color-mix(in srgb, var(--ss-fill-bottom), var(--tab)) 0 2.5px, transparent 3px),
    linear-gradient(100deg, transparent 62%, rgb(255 255 255 / calc(var(--ss-x-wear) * 0.0036)) 63% 64%, transparent 65%),
    var(--ss-card);
}
`;

export const WORDS = css`
.st {
  font-family: var(--ss-x-stencil);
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
  padding: 0 6px;
  font-size: 16px;
  line-height: 20px;
  color: var(--tab);
  background: var(--brass);
}

:is(.test, .num, .label):empty {
  display: none;
}
`;

/** The bar: a belt of rounds, brass once they are counted. */
export const BELT = css`
.belt {
  position: relative;
  height: 28px;
  padding: 4px 8px;
  background: var(--tab);
}

.belt::before,
.fill {
  content: "";
  display: block;
  height: 20px;
  background: repeating-linear-gradient(90deg, color-mix(in srgb, var(--tab) 74%, var(--ss-fill-top)) 0 11px, transparent 11px 16px);
}

.fill {
  position: absolute;
  inset: 4px 8px auto;
  background: repeating-linear-gradient(
    90deg,
    var(--brass-dark) 0 2px,
    var(--brass-light) 2px 5px,
    var(--brass) 5px 9px,
    var(--brass-dark) 9px 11px,
    transparent 11px 16px
  );
  clip-path: inset(0 calc(100% - var(--percent) * 1%) 0 0);
  transition: clip-path 0.8s;
}

/* Their painted tips. */
.fill::after {
  content: "";
  position: absolute;
  inset: 0 0 13px;
  background: repeating-linear-gradient(90deg, var(--ss-accent) 0 11px, transparent 11px 16px);
}
`;
export const BELT_HTML = html`<div class="belt"><div class="fill"></div></div>`;

/** Black and brass stripes, as on what must be kept clear. */
export const STRIPES = "repeating-linear-gradient(-45deg, var(--tab) 0 14px, var(--brass) 14px 28px)";

/** A card that comes lands hard, and one that goes is shut from below, as the alerts do. */
export const COMES = css`
.coming .card {
  animation: land 0.4s cubic-bezier(0.2, 0.9, 0.3, 1) backwards;
}

.going .card {
  animation: lid 0.4s ease-in forwards;
}

@keyframes land {
  0% {
    opacity: 0;
    transform: translateY(-30px) rotate(-1deg);
  }

  50% {
    opacity: 1;
    transform: translateY(4px) rotate(0.4deg);
  }

  75% {
    transform: translateY(-2px);
  }
}

@keyframes lid {
  from {
    clip-path: inset(-10px -10px -10px -10px);
  }

  to {
    clip-path: inset(-10px -10px 100% -10px);
    transform: translateY(-20px);
  }
}
`;

/** A plate that has just been given new words. */
export const HIT = css`
.new .plate {
  animation: hit 0.5s ease-out;
}

@keyframes hit {
  from {
    opacity: 0.2;
  }
}
`;
