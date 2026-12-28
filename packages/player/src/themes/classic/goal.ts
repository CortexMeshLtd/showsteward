/** A goal's bar: the name and the amount in a row, a thin bar below. */
import { css, html } from "../theme-html.js";
import { BOX, CARD, LABEL, WIDE } from "./parts.js";
import type { ClassicHtml } from "./classic-html.js";

export const GOAL: ClassicHtml = {
  html: html`<div class="card">
  <div class="label">{reached}</div>
  <div class="row">
    <span class="name">{name}</span>
    <span class="amount">{amount}<span class="of"> of {target}</span><span class="raised"> raised</span></span>
  </div>
  <div class="bar"><div class="fill"></div></div>
</div>`,
  css: css`${BOX}${CARD}${LABEL}${WIDE("calc(570px * var(--ss-size))")}
.card {
  padding-bottom: 9px;
}

.row {
  display: flex;
  justify-content: space-between;
  gap: 14px;
}

.name {
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.amount {
  flex: none;
  font-variant-numeric: tabular-nums;
}

.bar {
  height: 8px;
  margin-top: 3px;
  border-radius: 8px;
  background: #80808059;
  overflow: hidden;
}

.fill {
  width: calc(var(--percent) * 1%);
  height: 100%;
  border-radius: 8px;
  background: var(--ss-main);
  transition: width 0.8s cubic-bezier(0.2, 0.8, 0.2, 1);
}

/* A charity campaign may have no goal: what it has raised, and no bar. */
.raised,
.no-goal :is(.of, .bar) {
  display: none;
}

.no-goal .raised {
  display: inline;
}
`,
  cosy: css`
.bar {
  background: var(--ss-x-track);
}
`,
};
