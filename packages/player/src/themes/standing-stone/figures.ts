/** A goal, a counter, and the latest follower and donation. */
import { filled } from "../filled-icons.js";
import { css, html, type ThemeHtml } from "../theme-html.js";
import { GROOVE, STONE } from "./parts.js";

export const GOAL: ThemeHtml = {
  html: html`<div class="all stone">
  <div class="row"><b class="one">{name}</b><span class="num">{amount}<span class="of"> / {target}</span><span class="raised"> raised</span></span></div>
  <div class="cut"><div class="fill"></div><div class="one reached-words">{reached}</div></div>
</div>`,
  css: css`${STONE}${GROOVE}
.all {
  width: 344px;
  min-height: 64px;
  padding: 3px 20px 10px;
}

.row {
  display: flex;
  justify-content: space-between;
  gap: 12px;
  line-height: 32px;
}

.num {
  color: inherit;
}

.reached-words {
  display: none;
}

/* The groove is full, and says so. */
.reached .cut {
  position: relative;
  height: 28px;
}

.reached .reached-words {
  display: block;
  position: absolute;
  inset: 0;
  padding: 0 14px;
  font-size: 18px;
  line-height: 27px;
  text-align: center;
  color: #1b1208;
  text-shadow: none;
}

/* A charity campaign may have no goal: what it has raised, and no groove. */
.raised,
.no-goal :is(.of, .cut) {
  display: none;
}

.no-goal .raised {
  display: inline;
}

.no-goal .all {
  min-height: 0;
  padding-bottom: 5px;
}
`,
};

/** A small standing stone. */
export const COUNTER: ThemeHtml = {
  html: html`<div class="all stone"><b class="n rune">{amount}</b><span class="one">{name}</span></div>`,
  css: css`${STONE}
body {
  justify-content: center;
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

.all {
  min-width: 86px;
  min-height: 90px;
  padding: 14px 8% 8px;
  text-align: center;
  clip-path: polygon(24% 6%, 46% 0, 74% 5%, 94% 26%, 100% 100%, 0 100%, 5% 30%);
}

.n {
  display: block;
  font-size: 34px;
  line-height: 38px;
  white-space: nowrap;
}

.one {
  display: block;
  font-size: 19px;
  line-height: 24px;
  color: var(--moss);
}

.one:empty {
  display: none;
}

.new .n {
  animation: light 0.9s ease-out;
}

@keyframes light {
  20% {
    color: var(--ember);
    transform: scale(1.12);
  }
}
`,
};

const latest = (icon: string, amount: string): ThemeHtml => ({
  html: html`<div class="all"><div class="card stone">${icon}<span class="lb">{label}</span><b class="one">{name}</b>${amount}</div></div>`,
  css: css`${STONE}
/* It comes up out of the ground, and nothing of it is seen under that. */
.all {
  overflow: hidden;
}

.card {
  display: flex;
  align-items: center;
  gap: 9px;
  width: fit-content;
  max-width: 100%;
  height: 38px;
  padding: 0 20px 0 15px;
}

/* It gives way before the name does. */
.lb {
  flex-shrink: 100;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.new .card {
  animation: rise 0.6s ease-out;
}

@keyframes rise {
  from {
    transform: translateY(100%);
  }
}
`,
});
export const LATEST_FOLLOWER = latest(filled("follow"), "");
export const LATEST_DONATION = latest(filled("donation"), '<span class="num">{amount}</span>');
