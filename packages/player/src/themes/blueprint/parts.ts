/**
 * Blueprint's own parts: squared paper with a pencil line just inside its edge, cells ruled off from each other, dimension
 * lines and hatching. A card is drawn bigger or smaller as a whole (zoom), its lines and squares with it.
 */
import { ICON_PATHS, ICON_VIEWBOX } from "../../animation/icons.js";
import { css, html } from "../theme-html.js";

/** A pencil of this colour: pale on dark paper, dark on pale paper. */
export const pencil = (c: string): string =>
  `oklch(from color-mix(in oklab, oklch(from ${c} 0.82 c h), oklch(from var(--ss-card-text) l 0 h)) l calc(c * 2) h)`;
/** Hatched in as far as something has got. */
export const hatched = (c: string, wide = 7): string => `repeating-linear-gradient(-45deg, ${c} 0 3px, transparent 3px ${wide}px)`;

const square = "color-mix(in srgb, var(--line) var(--ss-x-grid), transparent)";
export const GRID = `repeating-linear-gradient(0deg, ${square} 0 1px, transparent 1px var(--ss-x-squares)), repeating-linear-gradient(90deg, ${square} 0 1px, transparent 1px var(--ss-x-squares))`;

const DRAWN = {
  ...ICON_PATHS,
  note: "M9 18V5l11-2v13M4 18a2.5 2.5 0 1 0 5 0 2.5 2.5 0 1 0-5 0M15 16a2.5 2.5 0 1 0 5 0 2.5 2.5 0 1 0-5 0",
  check: "m4 13 5.5 5.5L20.5 5",
  cross: "M5.5 5.5l13 13M18.5 5.5l-13 13",
  lock: "M5 11h14v10H5zM8 11V8a4 4 0 0 1 8 0v3M12 15v3",
  bubble: "M3 4h18v12h-9l-5 5v-5H3zM7.5 8.5h9M7.5 11.5h6",
  calendar: "M4 6h16v15H4zM4 11h16M8.5 3v5M15.5 3v5M8 15h2M14 15h2",
  mask: "M2 8q10-4 20 0 0 9-6 9-3 0-4-3-1 3-4 3-6 0-6-9zM6 11q2-1.5 4 1M18 11q-2-1.5-4 1",
  command: "M5 8l4 4-4 4M12 17h7",
  volume: "M4 9v6h4l5 4V5L8 9zM16.5 8.5a5 5 0 0 1 0 7M19 6a8.5 8.5 0 0 1 0 12",
  film: "M3 4h18v16H3zM8 4v16M16 4v16M3 9.3h5M3 14.7h5M16 9.3h5M16 14.7h5",
} as const;
type Drawing = keyof typeof DRAWN;
export const icon = (name: Drawing, className = ""): string =>
  html`<svg class="ic ${className || name}" viewBox="${ICON_VIEWBOX}"><path d="${DRAWN[name]}"></path></svg>`;

export const BASE = css`
*,
::before,
::after {
  box-sizing: border-box;
}

html {
  --w: var(--ss-border-width);
  --line: var(--ss-border-colour);
  --rule: var(--w) solid var(--line);
  --paper: ${GRID}, var(--ss-card);
  --warm: ${pencil("var(--ss-accent)")};
  --red: ${pencil("var(--ss-x-red)")};
  --quiet: color-mix(in srgb, var(--ss-card-text) 80%, var(--ss-fill-top));
  /* Paper shaded in with the side of the pencil. */
  --shade: oklch(from var(--ss-fill-top) calc(l + 0.12) calc(c + 0.01) h);
  --hatch: repeating-linear-gradient(-45deg, color-mix(in srgb, var(--line) 30%, transparent) 0 2px, transparent 2px 9px);
  --warm-hatch: repeating-linear-gradient(-45deg, color-mix(in srgb, var(--warm) 40%, transparent) 0 2px, transparent 2px 9px);
}

body {
  display: flex;
  align-items: center;
  justify-content: var(--ss-side);
  padding: 4px;
  font: 400 22px / 1.2 var(--ss-font);
  -webkit-text-stroke: 0.4px;
  color: var(--ss-card-text);
  text-shadow: var(--ss-text-shadow);
}

.card {
  zoom: max(0.65, var(--ss-size));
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
  color: var(--warm);
}

/* The paper is a layer of its own, as a picture on it may be see-through. */
.sheet {
  position: relative;
  isolation: isolate;
  padding: calc(3px + var(--w));
  border-radius: var(--ss-corners);
  outline: var(--rule);
  outline-offset: calc(-3px - var(--w));
  box-shadow: var(--ss-shadow);
}

.sheet::before {
  content: "";
  position: absolute;
  inset: 0;
  z-index: -1;
  border-radius: inherit;
  background: var(--paper);
  opacity: var(--ss-card-opacity);
}

.label {
  font-size: 20px;
  color: var(--quiet);
}

.label:empty,
.num:empty {
  display: none;
}

.ic {
  flex: none;
  width: 22px;
  height: 22px;
  fill: none;
  stroke: currentColor;
  stroke-width: 1.8;
  stroke-linecap: round;
  stroke-linejoin: round;
}

/* Drawn in from the left. */
@keyframes draw {
  from {
    clip-path: inset(0 100% 0 0);
  }

  to {
    clip-path: inset(0);
  }
}

@keyframes roll {
  from {
    clip-path: inset(0);
  }

  to {
    clip-path: inset(0 0 0 100%);
  }
}
`;

export const TEST = css`
.test {
  flex: none;
  padding: 0 7px;
  font-size: 17px;
  line-height: 20px;
  color: var(--red);
  border: 1.5px dashed currentColor;
}

.test:empty {
  display: none;
}
`;

/** The sheet is laid out from one side, and rolled up to the other. */
export const COMES = css`
.coming .card {
  animation: draw 0.4s ease-out backwards;
}

.going .card {
  animation: roll 0.4s ease-in forwards;
}
`;

/** A dimension line, with the part that is built hatched in. */
export const DIM = css`
.dim {
  position: relative;
  height: 18px;
  border: var(--rule);
}

.fill {
  width: calc(var(--percent) * 1%);
  height: 100%;
  background: ${hatched("var(--warm)")};
  border-right: 3px solid var(--warm);
  transition: width 0.8s;
}
`;

/** Rows ruled off from each other, each in cells. */
export const TABLE = css`
.row {
  display: flex;
  align-items: stretch;
  line-height: 30px;
}

.row > * {
  padding: 0 11px;
}

.row > * + * {
  border-left: var(--rule);
}

.row > b {
  flex: 1;
}

.row .no {
  flex: none;
  width: 32px;
  padding: 0;
  text-align: center;
  color: var(--quiet);
}

.under {
  border-top: var(--rule);
}
`;
