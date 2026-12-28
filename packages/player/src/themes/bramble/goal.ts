/** A goal: a stem that reddens as it grows, and is full of berries once it is reached. */
import { css, html, type ThemeHtml } from "../theme-html.js";
import { fruit, PLACED, VINE, VINE_CSS, WOOD } from "./parts.js";

const BERRIES = [
  [44, 6, 7],
  [98, 20, 6],
  [150, 6, 8],
  [206, 24, 6],
  [262, 9, 7],
] as const;

export const GOAL: ThemeHtml = {
  html: html`<div class="card hole">
  <div class="row"><b class="one">{name}</b><span class="num">{amount}<span class="of"> / {target}</span><span class="raised"> raised</span></span></div>
  <div class="bar">${VINE}<svg class="full" viewBox="0 0 320 26">${BERRIES.map(([x, y, r]) => html`<g>${fruit(x, y, r)}</g>`).join("")}</svg></div>
  <div class="done jo">{reached}</div>
</div>`,
  css: css`${WOOD}${PLACED}${VINE_CSS}
.card {
  --round: 1.22;
  width: 352px;
  padding: 0 16px 6px;
  font-family: var(--ss-x-label);
}

.row {
  display: flex;
  justify-content: space-between;
  gap: 12px;
  line-height: 34px;
}

.bar {
  position: relative;
}

.full,
.done {
  display: none;
}

.reached .full {
  position: absolute;
  inset: 0;
  display: block;
  width: 100%;
  height: 100%;
  overflow: visible;
}

.reached .full g {
  transform-box: fill-box;
  transform-origin: center;
  animation: ripen 0.6s cubic-bezier(0.3, 1.7, 0.5, 1) backwards;
}

.full g:nth-child(2) {
  animation-delay: 0.12s;
}

.full g:nth-child(3) {
  animation-delay: 0.24s;
}

.full g:nth-child(4) {
  animation-delay: 0.36s;
}

.full g:nth-child(5) {
  animation-delay: 0.48s;
}

@keyframes ripen {
  from {
    transform: scale(0);
  }
}

.reached .done:not(:empty) {
  display: block;
  overflow: hidden;
  padding-top: 2px;
  font-size: 30px;
  line-height: 34px;
  text-align: center;
  text-overflow: ellipsis;
  white-space: nowrap;
  color: var(--pale);
}

/* A charity campaign may have no goal: what it has raised, and no bar. */
.raised,
.no-goal :is(.of, .bar) {
  display: none;
}

.no-goal .raised {
  display: inline;
}

.no-goal .card {
  width: fit-content;
  padding-bottom: 1px;
}
`,
};
