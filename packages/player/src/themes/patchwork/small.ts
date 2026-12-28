/** Patchwork's labels: a goal, a counter, the latest follower and donation. */
import { css, html, type ThemeHtml } from "../theme-html.js";
import { icon, type Icon } from "./icons.js";
import { BASE, deep, dots, RIBBON } from "./parts.js";

export const GOAL: ThemeHtml = {
  html: html`<div class="card linen sewn">
  <div class="row"><b class="one">{name}</b><span class="num">{amount}<span class="of"> / {target}</span><span class="raised"> raised</span></span></div>
  <div class="bar"><div class="fill"></div><b class="done one">{reached}</b></div>
</div>`,
  css: css`${BASE}${RIBBON}
.card {
  width: min(100%, 344px);
  padding: 5px 13px 10px;
}

.row {
  display: flex;
  flex-wrap: wrap;
  justify-content: space-between;
  gap: 0 12px;
  padding: 0 3px;
  line-height: 30px;
}

.row b {
  font-weight: 800;
}

.row .num {
  color: var(--strong);
}

/* The whole ribbon is on, with the words sewn over it. */
.done {
  display: none;
  position: absolute;
  inset: 0;
  padding: 0 10px;
  font-size: 17px;
  font-weight: 800;
  line-height: 25px;
  text-align: center;
  color: #fff;
  text-shadow: none;
}

.reached .done:not(:empty) {
  display: block;
}

.reached .bar:has(.done:not(:empty)) {
  height: 24px;
}

.reached .fill {
  background: ${dots(deep("var(--rose)"), "#ffffff30")};
}

/* A campaign with no goal says what it has raised. */
.raised,
.no-goal :is(.of, .bar) {
  display: none;
}

.no-goal .raised {
  display: inline;
}
`,
};

export const COUNTER: ThemeHtml = {
  html: html`<div class="card"><span class="one linen">{name}</span><b class="n num">{amount}</b></div>`,
  css: css`${BASE}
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

/* With no room beside the number, its label goes over it. */
.card {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: var(--ss-side);
}

.linen {
  padding: 0 17px 0 13px;
  line-height: 38px;
}

.linen:empty {
  display: none;
}

/* A patch with the number on it. */
.n {
  position: relative;
  z-index: 1;
  flex: none;
  margin-left: -4px;
  padding: 0 13px;
  font-size: 32px;
  font-weight: 800;
  line-height: 48px;
  color: #fff;
  background: ${dots(deep("var(--rose)"), "#ffffff30")};
  border-radius: var(--ss-corners);
  outline: var(--ss-border-width) dashed color-mix(in srgb, var(--rose) 20%, #fff);
  outline-offset: calc(-3px - var(--ss-border-width));
  box-shadow: var(--ss-shadow);
  text-shadow: none;
}

.new .n {
  animation: hop 0.5s ease-out;
}

@keyframes hop {
  40% {
    transform: translateY(-6px) rotate(-3deg);
  }
}
`,
};

const latest = (name: Icon, fabric: string, button: string, amount: string): ThemeHtml => ({
  html: html`<div class="card">
  <div class="fab"><span class="button">${icon(name)}</span></div>
  <div class="linen sewn"><span class="label">{label}</span><b class="one">{name}</b>${amount}</div>
</div>`,
  css: css`${BASE}
.card {
  display: flex;
  height: 40px;
}

.fab {
  flex: none;
  display: grid;
  place-items: center;
  width: 44px;
  margin-right: -4px;
  border-radius: var(--ss-corners) 0 0 var(--ss-corners);
  background: var(${fabric});
  box-shadow: var(--ss-shadow);
}

.button {
  background: ${button};
}

.linen {
  display: flex;
  align-items: center;
  gap: 9px;
  min-width: 0;
  padding: 0 17px 0 14px;
  border-radius: min(3px, var(--ss-corners)) var(--ss-corners) var(--ss-corners) min(3px, var(--ss-corners));
}

.label {
  flex: none;
  max-width: 60%;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.num {
  color: var(--strong);
}

/* In a narrow box, what matters has the room. */
@container (max-width: 330px) {
  .label {
    display: none;
  }
}

.new .card {
  animation: hop 0.5s ease-out;
}

@keyframes hop {
  40% {
    transform: translateY(-6px);
  }
}
`,
});
export const LATEST_FOLLOWER = latest("heart", "--rose-check", "var(--rose)", "");
export const LATEST_DONATION = latest("coin", "--honey-stripe", deep("var(--honey)"), '<span class="num">{amount}</span>');
