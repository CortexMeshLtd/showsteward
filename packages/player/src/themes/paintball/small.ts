/** The small signs: the latest follower and donation, a counter, the countdown, the next stream, text and a picture. */
import type { ShooterIcon } from "../shooter-icons.js";
import { css, html, type ThemeHtml, WHOLE_LINES } from "../theme-html.js";
import { BLOTS } from "./blots.js";
import { box, inkOn, PILL, splash, SPLASH, TUBE, TUBE_HTML, WORDS } from "./parts.js";

const latest = (kind: ShooterIcon, shape: "heart" | "coin", more = ""): ThemeHtml => ({
  html: html`<div class="card pill">${splash(shape, kind)}<span class="label one">{label}</span><b class="one">{name}</b>${more}</div>`,
  css: css`${box()}${PILL}${WORDS}${SPLASH}
/* With no room beside its label, the name goes under it. */
.card {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  column-gap: 10px;
  margin-left: 14px;
  padding: 5px 16px 5px 34px;
}

.sp {
  position: absolute;
  top: calc(50% - 28px);
  left: -16px;
}

.label {
  font-size: 18px;
  color: var(--quiet);
}

.num {
  font-size: 22px;
  line-height: 26px;
  color: var(--number);
}
`,
});
export const LATEST_FOLLOWER = latest("follow", "heart");
const DONATION = latest("donation", "coin", html`<span class="num hd">{amount}</span>`);
export const LATEST_DONATION: ThemeHtml = {
  html: DONATION.html,
  css: css`${DONATION.css}
.sp {
  --on: var(--third);
}
`,
};

/** The words have a line of the paint round them, so that long ones never leave it. */
export const COUNTER: ThemeHtml = {
  html: html`<div class="card">
  <svg class="blot" viewBox="0 0 112 92" preserveAspectRatio="none" aria-hidden="true"><path d="${BLOTS.counter}"></path></svg>
  <b class="num hd">{amount}</b>
  <span class="label one">{name}</span>
</div>`,
  css: css`${box("center")}${WORDS}
body {
  padding: min(24px, 12cqmin);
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

/* The paint is wider than the words by as much as its arms are long. */
.card {
  display: grid;
  justify-items: center;
  align-content: start;
  min-width: 112px;
  max-width: 100%;
  height: 92px;
  padding: 18px 26px 0;
  color: ${inkOn("var(--second)")};
  text-align: center;
  text-shadow: none;
  -webkit-text-stroke: 7px var(--second);
  paint-order: stroke fill;
  stroke-linejoin: round;
}

.blot {
  position: absolute;
  inset: 0;
  z-index: -1;
  width: 100%;
  height: 100%;
  fill: var(--second);
}

.num {
  font-size: 38px;
  line-height: 36px;
}

.label {
  max-width: 100%;
  margin: -6px 0;
  padding: 2px 6px;
  font-size: 19px;
  font-weight: 900;
  line-height: 20px;
}

/* The next number is thrown on. */
.new .blot {
  animation: thrown 0.45s ease-out;
}

.new .num {
  animation: jump 0.45s ease-out;
}

@keyframes thrown {
  from {
    transform: scale(0.4) rotate(25deg);
  }

  60% {
    transform: scale(1.12);
  }
}

@keyframes jump {
  40% {
    transform: scale(1.3);
  }
}
`,
};

export const COUNTDOWN: ThemeHtml = {
  html: html`<div class="card pill">
  <div class="label one">{label}</div>
  <div class="time hd">{time}</div>
  ${TUBE_HTML}
</div>`,
  css: css`${box()}${PILL}${WORDS}${TUBE}
/* Its size is set in px by whoever placed it, so it is never wider than its box. */
.card {
  --flow: 1s linear;
  zoom: normal;
  min-width: min(100%, 11.4em);
  padding: 0.35em 0.6em 0.7em;
  font-size: min(20px * var(--k), 7.2cqw);
  text-align: center;
}

.label {
  color: var(--quiet);
}

.time {
  padding: 0 0.15em;
  font-size: 3.2em;
  font-variant-numeric: tabular-nums;
  line-height: 1.12;
  text-wrap: balance;
}

.over .tube {
  display: none;
}

/* The words at the end are a splash of their own. */
.over .card::before {
  background: var(--paint);
}

.over .card {
  color: ${inkOn("var(--paint)")};
  animation: thrown 0.5s cubic-bezier(0.2, 1.5, 0.4, 1);
}

@keyframes thrown {
  from {
    opacity: 0;
    transform: scale(0.4);
  }
}
`,
};

export const NEXT_STREAM: ThemeHtml = {
  html: html`<div class="card">
  <svg class="left" viewBox="0 0 400 400" aria-hidden="true"><path d="${BLOTS.stage}"></path></svg>
  <svg class="right" viewBox="0 0 60 60" aria-hidden="true"><path d="${BLOTS.coin}"></path></svg>
  <div class="label hd"><span class="one">{label}</span></div>
  <div class="plate pill">
    <div class="when hd">{when}</div>
    <div class="what">{what}</div>
  </div>
</div>`,
  css: css`${box()}${PILL}${WORDS}
.card {
  text-align: var(--ss-align);
}

.card > svg {
  position: absolute;
  width: 190px;
  height: 190px;
}

.left {
  top: -34px;
  left: -58px;
  fill: var(--second);
}

.right {
  right: -52px;
  bottom: -62px;
  fill: var(--third);
}

.plate {
  --r: calc(var(--ss-corners) * 1.8);
  min-width: min(100%, 440px);
  padding: 26px 48px 24px;
}

/* A pill of paint over the edge. */
.label {
  position: relative;
  z-index: 1;
  display: flex;
  width: fit-content;
  max-width: calc(100% - 60px);
  margin: 0 auto -20px;
  padding: 0 22px;
  font-size: 25px;
  line-height: 42px;
  color: ${inkOn("var(--paint)")};
  background: var(--paint);
  border-radius: calc(var(--r) * 1.2);
}

@container style(--ss-align: left) {
  .label {
    margin-left: 34px;
  }
}

@container style(--ss-align: right) {
  .label {
    margin-right: 34px;
  }
}

.label:not(:has(:not(:empty))) {
  display: none;
}

.when {
  font-size: 68px;
  line-height: 1.1;
  text-wrap: balance;
}

.what {
  display: -webkit-box;
  -webkit-box-orient: vertical;
  -webkit-line-clamp: 2;
  max-width: 760px;
  margin: 4px auto 0;
  overflow: hidden;
  font-size: 29px;
  color: var(--quiet);
}

@container style(--ss-align: left) {
  .what {
    margin-left: 0;
  }
}

@container style(--ss-align: right) {
  .what {
    margin-right: 0;
  }
}

.what:empty {
  display: none;
}
`,
};

export const TEXT_LABEL: ThemeHtml = {
  html: html`<div class="card"><div class="label one">{label}</div><div class="pill words"><i class="dot"></i><div class="said">{text}</div></div></div>`,
  css: css`${box()}${PILL}${WORDS}
body {
  padding: min(24px, 5cqmin);
}

/* In a low box the words give way, so that the label above them is never cut off. */
.card {
  zoom: normal;
  font-size: calc(min(28px * var(--k), 38cqh) * var(--text-fit, 1));
}

.words {
  padding: 0.24em 0.9em 0.28em;
  overflow-wrap: anywhere;
  white-space: pre-wrap;
}

.on-card .card {
  text-align: var(--ss-align);
}

/* A drop of paint at the corner, as beside a line of the chat. */
.dot {
  position: absolute;
  top: 0.3em;
  left: -0.35em;
  width: 0.85em;
  height: 0.85em;
  background: var(--paint);
  border-radius: 50% 50% 50% 8%;
}

.label {
  position: relative;
  z-index: 1;
  width: fit-content;
  max-width: calc(100% - 2em);
  margin: 0 1em -0.3em;
  padding: 0 0.8em;
  font-size: max(15px, 0.62em);
  line-height: 1.5;
  color: ${inkOn("var(--third)")};
  background: var(--third);
  border-radius: 1em;
}

@container style(--ss-align: center) {
  .label {
    margin-inline: auto;
  }
}

@container style(--ss-align: right) {
  .label {
    margin-left: auto;
  }
}

/* Words alone, in the colour and size they were given, with a dark line round them. */
body:not(.on-card) {
  display: block;
  padding: 0;
}

body:not(.on-card) .words {
  --round: oklch(from var(--ss-card-text) clamp(0.2, (0.45 - l) * 1000, 1) 0.09 290);
  isolation: auto;
  padding: 0.04em 0.08em;
  font: 800 calc(48px * var(--ss-size) * var(--text-fit, 1)) / 1.2 var(--ss-x-big);
  text-align: var(--ss-align);
  -webkit-text-stroke: 0.14em var(--round);
  paint-order: stroke fill;
  stroke-linejoin: round;
}

body:not(.on-card) .dot,
body:not(.on-card) .words::before {
  display: none;
}
${WHOLE_LINES(".said")}`,
};

export const IMAGE: ThemeHtml = {
  html: html`<div class="card">
  <svg class="blot one-blot" viewBox="0 0 60 60" aria-hidden="true"><path d="${BLOTS.heart}"></path></svg>
  <svg class="blot two-blot" viewBox="0 0 60 60" aria-hidden="true"><path d="${BLOTS.coin}"></path></svg>
  {picture}
  <div class="label one hd">{label}</div>
</div>`,
  css: css`${box("center")}${WORDS}
.card {
  zoom: normal;
  display: flex;
  flex-direction: column;
  align-items: center;
  max-height: 100%;
  font-size: calc(23px * var(--k));
  isolation: isolate;
}

.ss-picture {
  display: block;
  min-height: 0;
  max-width: 100%;
  max-height: 100%;
  object-fit: contain;
  border-radius: min(var(--ss-corners), 40px);
}

.blot {
  display: none;
  position: absolute;
  z-index: -2;
  width: 130px;
  height: 130px;
}

/* A dark frame thrown on with two splashes behind it. */
.framed .blot {
  display: block;
}

.one-blot {
  top: -44px;
  left: -46px;
  fill: var(--paint);
}

.two-blot {
  right: -46px;
  bottom: -40px;
  fill: var(--second);
}

.framed .card {
  padding: 12px;
}

.framed .card::before {
  content: "";
  position: absolute;
  inset: 0;
  z-index: -1;
  background: var(--ss-card);
  border: var(--ss-border);
  border-radius: calc(min(var(--ss-corners), 40px) + 10px);
  opacity: var(--ss-card-opacity);
}

/* The picture gives way, never the words. */
.label {
  flex: none;
  max-width: 100%;
  padding: 8px 10px 0;
}

body:not(.framed) .label {
  margin-top: 6px;
  padding: 4px 16px;
  background: var(--ss-card);
  border-radius: var(--r);
}
`,
};
