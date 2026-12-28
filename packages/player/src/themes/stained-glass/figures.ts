/** A goal, a counter, and the latest follower and donation. */
import { filled } from "../filled-icons.js";
import { css, html, type ThemeHtml } from "../theme-html.js";
import { BAR, GLASS, ROSE, ROSE_CSS } from "./parts.js";

export const GOAL: ThemeHtml = {
  html: html`<div class="all frame">
  <div class="row glass"><b class="one">{name}</b><span class="num">{amount}<span class="of"> / {target}</span><span class="raised"> raised</span></span></div>
  <div class="bar"><div class="fill"></div><div class="leads"></div><div class="one reached-words">{reached}</div></div>
</div>`,
  css: css`${GLASS}${BAR}
.all {
  width: 340px;
}

.row {
  display: flex;
  justify-content: space-between;
  gap: 12px;
  padding: 0 12px;
  line-height: 32px;
}

.bar {
  height: calc(22px + var(--w));
  border-top: var(--w) solid var(--lead);
}

.reached-words {
  display: none;
}

/* The sun is in all ten, which are one pane now, and it says so. */
.reached .bar {
  height: calc(28px + var(--w));
}

.reached .leads {
  display: none;
}

.reached .reached-words {
  display: block;
  position: absolute;
  inset: 0;
  padding: 0 12px;
  font-size: 19px;
  line-height: 26px;
  text-align: center;
  color: var(--ink);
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
};

/** A small round window. It is wider for a long number or name, and always round. */
export const COUNTER: ThemeHtml = {
  html: html`<div class="all">${ROSE}<b class="n">{amount}</b><span class="name">{name}</span></div>`,
  css: css`${GLASS}${ROSE_CSS}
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
  position: relative;
  display: grid;
  /* It is as wide as the words in its middle pane need, which has less room for the lower ones. */
  grid-template-columns: 17fr 6fr 54fr 6fr 17fr;
  align-content: center;
  justify-items: center;
  min-width: 88px;
  aspect-ratio: 1;
  padding-bottom: 4px;
  text-align: center;
  color: var(--ink);
}

.n {
  position: relative;
  grid-column: 2 / 5;
  font-size: 34px;
  line-height: 34px;
  white-space: nowrap;
}

.name {
  position: relative;
  grid-column: 3;
  max-width: 90px;
  margin-top: -4px;
  font-size: 19px;
  line-height: 20px;
  overflow-wrap: anywhere;
}

.new .n {
  animation: beat 0.6s ease-out;
}

.new .r-sun {
  animation: sun 0.9s ease-out;
}

@keyframes beat {
  30% {
    transform: scale(1.18);
  }
}

@keyframes sun {
  20% {
    fill: var(--ray);
  }
}
`,
};

const latest = (icon: string, label: string, name: string, amount: string): ThemeHtml => ({
  html: html`<div class="all"><div class="pane sun d">${icon}</div><div class="pane one lb ${label}">{label}</div><div class="pane one nm ${name}">{name}</div>${amount}</div>`,
  css: css`${GLASS}
.all {
  display: flex;
  height: 40px;
  padding-right: var(--w);
  overflow: hidden;
  border-radius: var(--ss-corners);
  box-shadow: var(--ss-shadow);
}

.pane {
  margin-right: calc(var(--w) * -1);
  padding: 0 12px;
  line-height: 31px;
  border: var(--w) solid var(--lead);
}

.d {
  flex: none;
  display: grid;
  place-items: center;
  width: 40px;
  padding: 0;
}

/* It gives way before the name does. */
.lb {
  flex-shrink: 100;
  font-size: 19px;
}

.lb:empty,
.am:empty {
  display: none;
}

.new .pane {
  animation: sun 0.9s ease-out;
}

@keyframes sun {
  from {
    opacity: 0.3;
  }
}
`,
});
export const LATEST_FOLLOWER = latest(filled("follow"), "red", "glass", "");
export const LATEST_DONATION = latest(filled("donation"), "purple", "green", '<div class="pane sun am num">{amount}</div>');
