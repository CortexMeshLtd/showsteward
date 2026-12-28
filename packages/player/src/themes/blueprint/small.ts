/** Blueprint's title blocks: a goal, a counter, the latest follower and donation. */
import { css, html, type ThemeHtml } from "../theme-html.js";
import { BASE, DIM } from "./parts.js";

export const GOAL: ThemeHtml = {
  html: html`<div class="card sheet">
  <div class="top"><b class="one">{name}</b><span class="num">{amount}<span class="of"> / {target}</span><span class="raised"> raised</span></span></div>
  <div class="dim"><div class="fill"></div></div>
  <b class="stamp one">{reached}</b>
</div>`,
  css: css`${BASE}${DIM}
.card {
  width: min(100%, 340px);
  padding: 5px 16px 11px;
}

.top {
  display: flex;
  flex-wrap: wrap;
  justify-content: space-between;
  gap: 0 12px;
  line-height: 32px;
}

/* Signed off, a little crooked. */
.stamp {
  position: absolute;
  left: 50%;
  bottom: 5px;
  max-width: 88%;
  padding: 0 12px;
  line-height: 25px;
  color: var(--warm);
  background: var(--ss-fill-top);
  border: 2px solid currentColor;
  outline: 1px solid currentColor;
  outline-offset: 2px;
  transform: translateX(-50%) rotate(-2.5deg);
}

.stamp:empty,
.raised,
.no-goal :is(.of, .dim) {
  display: none;
}

.reached .stamp {
  animation: stamp 0.35s ease-in;
}

@keyframes stamp {
  from {
    opacity: 0;
    transform: translateX(-50%) rotate(-2.5deg) scale(1.8);
  }
}

/* A campaign with no goal says what it has raised. */
.no-goal .raised {
  display: inline;
}

.no-goal .card {
  padding-bottom: 5px;
}
`,
};

/** The bubble that marks a section on a plan. It is as wide as its words need. */
export const COUNTER: ThemeHtml = {
  html: html`<div class="card"><b class="n num">{amount}</b><span class="name one">{name}</span></div>`,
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

.card {
  position: relative;
  isolation: isolate;
  display: flex;
  flex-direction: column;
  align-items: center;
  width: fit-content;
  min-width: 90px;
  height: 90px;
  padding: 13px 17px 0;
  border-radius: 45px;
  outline: calc(var(--w) + 0.5px) solid var(--line);
  outline-offset: -6px;
}

.card::before {
  content: "";
  position: absolute;
  inset: 2px;
  z-index: -1;
  border-radius: 45px;
  background: var(--ss-card);
  opacity: var(--ss-card-opacity);
  box-shadow: var(--ss-shadow);
}

.card::after {
  content: "";
  position: absolute;
  inset: 51px 5px auto;
  border-top: calc(var(--w) + 0.5px) solid var(--line);
}

.card:not(:has(.name:not(:empty)))::after {
  content: none;
}

.n {
  font-size: 34px;
  line-height: 36px;
}

.name {
  max-width: 100%;
  margin-top: 5px;
  font-size: 21px;
  line-height: 22px;
}

.name:empty {
  display: none;
}

/* With no name the number is in the middle. */
.n:has(+ .name:empty) {
  margin-top: 13px;
}

.new .n {
  animation: write 0.45s ease-out;
}

@keyframes write {
  from {
    clip-path: inset(0 100% 0 0);
  }

  to {
    clip-path: inset(0 -5% 0 0);
  }
}
`,
};

const latest = (amount: string): ThemeHtml => ({
  html: html`<div class="card sheet"><span class="label one">{label}</span><b class="one">{name}</b>${amount}</div>`,
  css: css`${BASE}
.card {
  display: flex;
  height: 38px;
  line-height: 27px;
}

.card > * {
  padding: 0 11px;
}

.card > * + * {
  border-left: var(--rule);
}

.label {
  flex: none;
  max-width: 55%;
}

.label:empty + * {
  border-left: 0;
}

/* In a narrow box, what matters has the room. */
@container (max-width: 330px) {
  .card .label {
    display: none;
  }
}

@container (max-width: 330px) {
  .card .label + * {
    border-left: 0;
  }
}

.new .card {
  animation: draw 0.7s ease-out;
}
`,
});
export const LATEST_FOLLOWER = latest("");
export const LATEST_DONATION = latest('<span class="num">{amount}</span>');
