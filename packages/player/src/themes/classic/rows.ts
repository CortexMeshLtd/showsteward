/** What the lists have in common: the event list, the leaderboard and Top of the stream. */
import type { TextIcon } from "@showsteward/protocol";
import { ICON_PATHS, ICON_STROKE, ICON_VIEWBOX } from "../../animation/icons.js";
import { css, html } from "../theme-html.js";
import type { ClassicTheme } from "./classic-html.js";

/** A card at the top of its box, with a row for each. `lit`: a row that something has just happened to. */
export const ROWS = (lit: string): string => css`
body {
  align-items: flex-start;
}

.card {
  padding: 7px 14px 7px;
}

.row {
  align-items: center;
  margin: 0 -7px;
  padding: 2px 7px;
  border-radius: 5px;
}

.row + .row {
  border-top: 1px solid #80808059;
}

${lit} {
  background: color-mix(in srgb, var(--ss-main) 26%, transparent);
}

.name {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.amount {
  font-style: normal;
  font-variant-numeric: tabular-nums;
  white-space: nowrap;
}

.amount:empty {
  display: none;
}
`;

/** The line between two rows, and a row that is lit, in each theme. */
export const ROW_TOUCHES = (lit: string): Record<ClassicTheme, string> => ({
  marquee: css`
.row + .row {
  border-top: 1px dotted color-mix(in srgb, var(--ss-x-bulbs) 40%, transparent);
}

.amount {
  color: var(--ss-accent);
}
`,
  clean: css`
.row + .row {
  border-top: 0;
}

${lit} {
  background: none;
  border-radius: 0;
  box-shadow: inset 3px 0 0 var(--ss-main);
}
`,
  neon: css`
.row + .row {
  border-top-color: color-mix(in srgb, var(--ss-main) 35%, transparent);
}

.amount {
  color: var(--ss-x-number);
}
`,
  cosy: css`
.row + .row {
  border-top: 1px dashed var(--ss-border-colour);
}

${lit} {
  background: color-mix(in srgb, var(--ss-border-colour) 38%, var(--ss-fill-top));
}
`,
});

/** The picture before a row: each kind of row has its class, and shows the drawing of the same name. */
export const rowIcon = (icons: Readonly<Record<string, TextIcon>>): string => html`<svg class="icon" viewBox="${ICON_VIEWBOX}">
${Object.entries(icons)
  .map(([kind, icon]) => `      <path class="on-${kind}" d="${ICON_PATHS[icon]}" />`)
  .join("\n")}
    </svg>`;
export const rowIconCss = (icons: Readonly<Record<string, TextIcon>>, size: string): string => css`
.icon {
  flex: none;
  width: ${size};
  height: ${size};
  fill: none;
  stroke: var(--ss-main);
  stroke-width: ${ICON_STROKE};
  stroke-linecap: round;
  stroke-linejoin: round;
}

/* One drawing for each kind of row. */
.icon path {
  display: none;
}

${Object.keys(icons)
  .map((kind) => `.${kind} .on-${kind}`)
  .join(",\n")} {
  display: inline;
}
`;
export const ICON_GLOW = css`
.icon {
  filter: drop-shadow(0 0 4px var(--ss-main));
}
`;
