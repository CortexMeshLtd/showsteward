/** Blueprint's plain sheets: Next stream, the countdown, text and a picture. */
import { css, html, type ThemeHtml, WHOLE_LINES } from "../theme-html.js";
import { BASE, DIM, icon } from "./parts.js";

export const NEXT_STREAM: ThemeHtml = {
  html: html`<div class="card sheet">
  <div class="cell">${icon("calendar")}</div>
  <div class="words">
    <div class="label one">{label}</div>
    <div class="when">{when}</div>
    <div class="what">{what}</div>
  </div>
</div>`,
  css: css`${BASE}
/* A small one keeps words that can be read. */
.card {
  zoom: max(0.8, var(--ss-size));
  display: flex;
  max-width: min(100%, 580px);
}

.cell {
  flex: none;
  display: grid;
  place-items: center;
  width: 86px;
  color: var(--warm);
  border-right: var(--rule);
}

.cell .ic {
  width: 56px;
  height: 56px;
  stroke-width: 1.1;
}

/* In a narrow box, what matters has the room. */
@container (max-width: 330px) {
  .card .cell {
    display: none;
  }
}

.words {
  min-width: 0;
}

.words > * {
  padding: 0 18px;
}

.label {
  line-height: 31px;
  border-bottom: var(--rule);
}

.when {
  padding-block: 3px 4px;
  font-size: 44px;
  line-height: 52px;
  text-wrap: balance;
}

.what {
  display: -webkit-box;
  -webkit-box-orient: vertical;
  -webkit-line-clamp: 2;
  overflow: hidden;
  margin-bottom: 6px;
  font-size: 24px;
  line-height: 28px;
  color: var(--warm);
  overflow-wrap: anywhere;
}

.what:empty {
  display: none;
}
`,
};

export const COUNTDOWN: ThemeHtml = {
  html: html`<div class="card sheet">
  <div class="top"><span class="label one">{label}</span><b class="num">{time}</b></div>
  <div class="dim"><div class="fill"></div></div>
</div>`,
  css: css`${BASE}${DIM}
/* With no room beside the time, its label goes over it. */
.top {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: center;
  overflow: hidden;
}

.label {
  flex: none;
  max-width: 100%;
  padding: 0 14px;
  font-size: 24px;
  line-height: 48px;
}

.num {
  flex: 1 0 auto;
  max-width: calc(100% + var(--w));
  padding: 0 16px;
  font-size: 42px;
  line-height: 52px;
  text-align: center;
}

.label:not(:empty) + .num {
  margin-left: calc(var(--w) * -1);
  border-left: var(--rule);
}

/* What is left of it. */
.dim {
  height: 12px;
  border-width: var(--w) 0 0;
}

.fill {
  transition: width 1s linear;
}

/* Your own words may be longer than any time. */
.over .num {
  font-size: 34px;
  line-height: 40px;
  padding-block: 5px;
  white-space: normal;
  overflow-wrap: anywhere;
  animation: draw 0.7s ease-out;
}

.over .dim {
  display: none;
}
`,
};

export const TEXT_LABEL: ThemeHtml = {
  html: html`<div class="card"><div class="label one">{label}</div><div class="text"><div class="said">{text}</div></div></div>`,
  css: css`${BASE}
/* Only its words are made bigger, so a label over them still has room. */
.card {
  zoom: 1;
}

.text {
  white-space: pre-wrap;
  overflow-wrap: anywhere;
}

.on-card .card {
  position: relative;
  isolation: isolate;
  padding: calc(3px + var(--w));
  border-radius: var(--ss-corners);
  outline: var(--rule);
  outline-offset: calc(-3px - var(--w));
  box-shadow: var(--ss-shadow);
}

.on-card .card::before {
  content: "";
  position: absolute;
  inset: 0;
  z-index: -1;
  border-radius: inherit;
  background: var(--paper);
  opacity: var(--ss-card-opacity);
}

.on-card .label {
  padding: 0 16px;
  line-height: 24px;
  border-bottom: var(--rule);
}

.on-card .text {
  padding: 2px 16px 4px;
  font-size: calc(30px * var(--ss-size) * var(--text-fit, 1));
  line-height: 1.14;
}

@container style(--ss-align: center) {
  .card {
    text-align: center;
  }
}

.on-card.new .card {
  animation: draw 0.7s ease-out;
}

/* Words alone, from the top of the box, in a colour and a size of their own. */
body:not(.on-card) {
  display: block;
  padding: 0;
  text-align: var(--ss-align);
  text-shadow: none;
}

body:not(.on-card) .text {
  font-size: calc(48px * var(--ss-size) * var(--text-fit, 1));
  line-height: 1.2;
}
${WHOLE_LINES(".said")}`,
};

export const IMAGE: ThemeHtml = {
  html: html`<div class="card sheet">
  <div class="mat">{picture}</div>
  <div class="name one">{label}</div>
</div>`,
  css: css`${BASE}
.card {
  display: flex;
  flex-direction: column;
  align-items: center;
  zoom: 1;
  max-height: 100%;
}

/* Held at its corners. */
.mat {
  --corner: linear-gradient(var(--warm), var(--warm)) no-repeat;
  display: flex;
  justify-content: center;
  min-height: 0;
  max-width: 100%;
  margin: 8px;
  padding: 9px;
  background:
    var(--corner) 0 0 / 26px 3px,
    var(--corner) 0 0 / 3px 26px,
    var(--corner) 100% 0 / 26px 3px,
    var(--corner) 100% 0 / 3px 26px,
    var(--corner) 0 100% / 26px 3px,
    var(--corner) 0 100% / 3px 26px,
    var(--corner) 100% 100% / 26px 3px,
    var(--corner) 100% 100% / 3px 26px;
}

.ss-picture {
  display: block;
  min-height: 0;
  max-width: 100%;
  max-height: 100%;
  object-fit: contain;
}

/* The picture gives way, never the words. */
.name {
  flex: none;
  width: 100%;
  padding: 0 14px;
  font-size: calc(24px * var(--ss-size));
  line-height: 1.5;
  text-align: center;
  border-top: var(--rule);
}

.name:empty {
  display: none;
}

body:not(.framed) {
  padding: 0;
}

body:not(.framed) :is(.card, .mat) {
  max-width: 100%;
  margin: 0;
  padding: 0;
  background: none;
  outline: 0;
  box-shadow: none;
}

body:not(.framed) .card::before {
  content: none;
}

body:not(.framed) .name {
  border: 0;
}
`,
};
