/** A counter: its name over its number. */
import { css, html } from "../theme-html.js";
import { BOX, CARD, LABEL, ROOM } from "./parts.js";
import type { ClassicHtml } from "./classic-html.js";

export const COUNTER: ClassicHtml = {
  html: html`<div class="card">
  <div class="label">{name}</div>
  <div class="number">{amount}</div>
</div>`,
  css: css`${BOX}${CARD}${LABEL}
/* The card is on the side of its box the counter was put on; the words line up inside it. */
body {
  justify-content: center;
  padding: ${ROOM};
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

.card {
  padding: 5px 18px 6px;
  text-align: var(--ss-align);
}

.label {
  font-size: 17px;
  opacity: 1;
}

.number {
  font-size: calc(96px * var(--ss-size));
  font-weight: 800;
  line-height: 1;
  font-variant-numeric: tabular-nums;
  white-space: nowrap;
}

.new .number {
  animation: bump 0.45s cubic-bezier(0.2, 0.8, 0.2, 1);
}

@keyframes bump {
  35% {
    transform: scale(1.18);
    color: var(--ss-main);
  }
}
`,
  clean: css`
.card {
  padding: 2px 8px 4px;
  border-left: 0;
}

.number {
  margin-top: 2px;
  padding-top: 2px;
  font-weight: 300;
  border-top: 3px solid var(--ss-main);
}
`,
  neon: css`
.card {
  transform: skewX(-7deg);
}

.number {
  font-weight: 900;
  color: var(--ss-x-number);
  text-shadow: 0 0 14px var(--ss-x-number);
}
`,
  cosy: css`
.card {
  font-family: ui-rounded, var(--ss-font);
}
`,
};
