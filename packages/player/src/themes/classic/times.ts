/** The countdown (O-07) and Next stream (O-24). */
import { css, html } from "../theme-html.js";
import type { ClassicHtml } from "./classic-html.js";
import { BOX, CARD, LABEL, ROOM } from "./parts.js";

export const COUNTDOWN: ClassicHtml = {
  html: html`<div class="card">
  <div class="label">{label}</div>
  <div class="time">{time}</div>
</div>`,
  css: css`${BOX}${CARD}${LABEL}
/* The same size whatever size the time is. */
.label {
  font-size: 16px;
}

.time {
  font-size: calc(64px * var(--ss-size));
  line-height: 1.05;
  white-space: nowrap;
  font-variant-numeric: tabular-nums;
}
`,
};

export const NEXT_STREAM: ClassicHtml = {
  html: html`<div class="card">
  <div class="label">{label}</div>
  <div class="when">{when}</div>
  <div class="what">{what}</div>
</div>`,
  css: css`${BOX}${CARD}${LABEL}
/* Everything on the card goes with the size of the time. A smaller one has a smaller glow too, and less room for it, so
   it fits a smaller box: the card is made smaller as a whole, and its edge and corners as much bigger again. */
html {
  --less: min(1, var(--ss-size));
}

body {
  padding: ${ROOM};
}

.card {
  zoom: var(--less);
  max-width: min(100%, 13em);
  padding: 0.13em 0.36em 0.17em;
  font-size: calc(88px * var(--ss-size) / var(--less));
  border-width: calc(var(--ss-border-width) / var(--less));
  border-radius: calc(var(--ss-corners) / var(--less));
}

.label {
  font-size: 0.326em;
}

.when {
  font-weight: 800;
  line-height: 1.1;
  font-variant-numeric: tabular-nums;
  text-wrap: balance;
}

.what {
  display: -webkit-box;
  -webkit-box-orient: vertical;
  -webkit-line-clamp: 2;
  margin-top: 0.1em;
  font-size: 0.4em;
  font-weight: 600;
  opacity: 0.92;
  overflow: hidden;
}

.what:empty {
  display: none;
}
`,
  clean: css`
.card {
  padding: 0.03em 0 0.05em 0.25em;
  text-align: left;
  border-left-width: calc(var(--ss-x-line) / 2 / var(--less));
}

.when {
  font-weight: 300;
}
`,
  neon: css`
.when {
  color: var(--ss-x-number);
  text-shadow: 0 0 16px var(--ss-x-number);
}
`,
};
