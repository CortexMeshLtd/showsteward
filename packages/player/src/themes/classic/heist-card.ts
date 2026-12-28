/** A heist: who is in and the time left to join, then who got away and with what. */
import { css, html } from "../theme-html.js";
import type { ClassicHtml } from "./classic-html.js";
import { CHECK, CROSS } from "./live-card.js";
import { NAMES_CARD, NAMES_OWN } from "./names-card.js";

export const HEIST_CARD: ClassicHtml = {
  html: html`<div class="card">
  <div class="label">{label}</div>
  <div class="head"><div class="heading">{heading}</div><div class="time">{time}</div><div class="time">{amount}</div></div>
  <div class="bar"><div class="fill"></div></div>
  <div class="rows">
    <div class="row" each="person">${CHECK}${CROSS}<span class="name">{name}</span><span class="amount">{amount}</span></div>
    <div class="row more">{more}</div>
  </div>
  <div class="foot"><span>{crew}</span><span>{join}</span></div>
</div>`,
  css: css`${NAMES_CARD}
.heading {
  text-overflow: ellipsis;
  white-space: nowrap;
}

.ended .time {
  font-size: 31px;
  font-weight: 800;
}

.ended :is(.bar, .foot),
.more:empty,
.mark {
  display: none;
}

.more {
  opacity: 0.75;
}

.mark {
  flex: none;
  width: 28px;
  height: 28px;
}

.won .check,
.lost .cross {
  display: block;
}

.won :is(.check, .amount) {
  color: var(--ss-main);
  font-weight: 800;
  opacity: 1;
}

.lost {
  opacity: 0.55;
}

.lost .name {
  font-weight: 600;
  text-decoration: line-through;
}

.foot {
  flex-wrap: wrap;
}
`,
  ...NAMES_OWN,
  neon: css`${NAMES_OWN.neon}
.won .check {
  filter: drop-shadow(0 0 5px var(--ss-main));
}
`,
};
