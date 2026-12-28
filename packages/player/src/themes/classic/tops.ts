/** The leaderboard (O-29) and Top of the stream (O-13): who leads, and by how much. */
import { STREAM_TOP_ICONS } from "../../widgets/stream-tops.js";
import { css, html } from "../theme-html.js";
import type { ClassicHtml, ClassicTheme } from "./classic-html.js";
import { BOX, CARD, LABEL, WIDE, ZOOM } from "./parts.js";
import { ICON_GLOW, ROW_TOUCHES, rowIcon, rowIconCss, ROWS } from "./rows.js";

/** Everything on these cards goes with the text's size, so the card itself is made bigger. */
const ZOOMED = css`${ZOOM}
.card {
  padding: 10px 19px 9px;
  overflow-wrap: normal;
}

.label {
  font-size: 23px;
}
`;
const GLOWING_NUMBER = css`
.amount {
  text-shadow: 0 0 12px var(--ss-x-number);
}
`;

const board: Record<ClassicTheme, string> = ROW_TOUCHES(".up");
export const LEADERBOARD: ClassicHtml = {
  html: html`<div class="card">
  <div class="label">{label}</div>
  <div class="row" each="viewer">
    <span class="place">{place}</span>
    <span class="name">{name}</span>
    <span class="amount">{amount}</span>
  </div>
  <div class="nobody">{nobody}</div>
</div>`,
  css: css`${BOX}${CARD}${LABEL}${ROWS(".up")}${ZOOMED}${WIDE("450px")}
.label {
  margin-bottom: 2px;
}

.row {
  display: grid;
  grid-template-columns: 24px minmax(0, 1fr) auto;
  column-gap: 11px;
  font-size: 31px;
  font-weight: 800;
}

.place {
  text-align: center;
  font-weight: 900;
  font-variant-numeric: tabular-nums;
  opacity: 0.8;
}

.first .place {
  color: var(--ss-main);
  opacity: 1;
}

.amount {
  font-style: inherit;
}

.up .amount {
  animation: pulse 0.6s ease-in-out infinite alternate;
}

.nobody {
  padding: 0;
  font-size: 29px;
  font-weight: 600;
  opacity: 0.75;
}

.nobody:empty {
  display: none;
}

@keyframes pulse {
  to {
    transform: scale(1.07);
  }
}
`,
  marquee: board.marquee,
  clean: css`${board.clean}
.amount {
  font-weight: 300;
}
`,
  neon: css`${board.neon}${GLOWING_NUMBER}
.first .place {
  text-shadow: 0 0 10px var(--ss-main);
}
`,
  cosy: css`${board.cosy}
.label {
  text-transform: none;
}
`,
};

const tops: Record<ClassicTheme, string> = ROW_TOUCHES(".lead");
export const STREAM_TOPS: ClassicHtml = {
  html: html`<div class="card">
  <div class="label">{label}</div>
  <div class="rows">
  <div class="row" each="row">
    ${rowIcon(STREAM_TOP_ICONS)}
    <div class="words">
      <div class="kind">{kind}</div>
      <div class="name">{name}</div>
    </div>
    <span class="amount">{amount}</span>
  </div>
  </div>
</div>`,
  css: css`${BOX}${CARD}${LABEL}${ROWS(".lead")}${ZOOMED}${WIDE("470px")}
.rows {
  margin-top: 1px;
}

.row {
  display: grid;
  grid-template-columns: 34px minmax(0, 1fr) auto;
  column-gap: 13px;
  padding: 3px 7px;
}
${rowIconCss(STREAM_TOP_ICONS, "34px")}
.words {
  min-width: 0;
}

.kind {
  font-size: 23px;
  font-weight: 700;
  line-height: 1.1;
  letter-spacing: 0.08em;
  text-transform: uppercase;
  opacity: 0.85;
}

.name {
  font-size: 31px;
  font-weight: 800;
  line-height: 1.15;
}

.empty .name {
  font-weight: 600;
  opacity: 0.62;
}

.amount {
  font-size: 31px;
  font-weight: 800;
}

:is(.lead, .ahead) .amount {
  animation: bump 0.6s ease-in-out 5 alternate;
}

@keyframes bump {
  to {
    transform: scale(1.12);
  }
}
`,
  marquee: css`${tops.marquee}
.kind {
  color: var(--ss-accent);
  opacity: 1;
}

.amount {
  color: inherit;
}
`,
  clean: css`${tops.clean}
.amount {
  font-size: 38px;
  font-weight: 300;
}
`,
  neon: css`${tops.neon}${ICON_GLOW}${GLOWING_NUMBER}
.kind {
  color: var(--ss-accent);
  opacity: 1;
}
`,
  cosy: css`${tops.cosy}
.kind {
  font-size: 24px;
  letter-spacing: 0.02em;
  text-transform: none;
  color: var(--ss-main);
  opacity: 1;
}
`,
};
