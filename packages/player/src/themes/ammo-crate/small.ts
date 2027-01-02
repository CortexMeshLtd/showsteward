/** The small signs: the latest follower and donation, a counter, the countdown, the next stream, text and a picture. */
import { icon, type ShooterIcon } from "../shooter-icons.js";
import { css, html, type ThemeHtml, WHOLE_LINES } from "../theme-html.js";
import { BELT, BELT_HTML, box, HIT, PLATE, STRIPES, WORDS } from "./parts.js";

const latest = (kind: ShooterIcon, more = ""): ThemeHtml => ({
  html: html`<div class="card">
  <div class="tab">${icon(kind)}<span class="label one">{label}</span></div>
  <div class="plate worn"><b class="one">{name}</b>${more}</div>
</div>`,
  css: css`${box()}${PLATE}${WORDS}${HIT}
/* With no room beside its tab, the plate goes under it. */
.card {
  display: flex;
  flex-wrap: wrap;
  justify-content: var(--ss-side);
  filter: drop-shadow(var(--ss-shadow));
}

.tab,
.plate {
  display: flex;
  align-items: center;
  min-width: 0;
  max-width: 100%;
  height: 34px;
}

.tab {
  gap: 8px;
  padding: 0 11px 0 9px;
  font-size: 18px;
  background: var(--tab);
}

.plate {
  gap: 12px;
  padding: 0 18px 0 16px;
}
`,
});
export const LATEST_FOLLOWER = latest("follow");
export const LATEST_DONATION = latest("donation", html`<span class="num st">{amount}</span>`);

export const COUNTER: ThemeHtml = {
  html: html`<div class="card"><span class="label one">{name}</span><b class="plate foot num st">{amount}</b></div>`,
  css: css`${box("center")}${PLATE}${WORDS}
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

.card {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
}

.label {
  padding: 0 11px;
  line-height: 44px;
  background: var(--tab);
}

.plate {
  padding: 0 12px;
  font-size: 34px;
  line-height: 44px;
}

/* The next number is stamped on. */
.new .plate {
  animation: stamp 0.45s cubic-bezier(0.2, 0.8, 0.2, 1);
}

@keyframes stamp {
  0% {
    transform: scale(1.35) rotate(-3deg);
  }

  45% {
    transform: scale(0.95);
  }
}
`,
};

export const COUNTDOWN: ThemeHtml = {
  html: html`<div class="card">
  <div class="label one">{label}</div>
  <div class="plate foot st">{time}</div>
  ${BELT_HTML}
</div>`,
  css: css`${box()}${PLATE}${WORDS}${BELT}
/* Its size is set in px by whoever placed it, so it is never wider than its box. */
.card {
  zoom: normal;
  min-width: min(100%, 11.2em);
  font-size: min(19px * var(--k), 7.2cqw);
  text-align: center;
}

.label {
  padding: 0 0.6em;
  line-height: 1.6;
  background: var(--tab);
}

.plate {
  padding: 0.07em 0.3em;
  font-size: 3.05em;
  line-height: 1.04;
  text-wrap: balance;
  font-variant-numeric: tabular-nums;
}

/* What is left of the time is what is left of the rounds. */
.fill {
  transition: clip-path 1s linear;
}

.over .belt {
  height: 12px;
  background: ${STRIPES};
}

.over .belt::before,
.over .fill {
  display: none;
}

.over .plate {
  animation: hit 0.5s ease-out;
}

@keyframes hit {
  from {
    opacity: 0.2;
  }
}
`,
};

export const NEXT_STREAM: ThemeHtml = {
  html: html`<div class="card">
  <div class="label"><span class="one">{label}</span></div>
  <div class="plate">
    <div class="when st">{when}</div>
    <div class="what">{what}</div>
  </div>
  <div class="stripes"></div>
</div>`,
  css: css`${box()}${PLATE}${WORDS}
html {
  --corner: min(var(--ss-corners) * 2, 40px);
}

.card {
  filter: drop-shadow(var(--ss-shadow));
  text-align: var(--ss-align);
}

.label {
  display: flex;
  width: fit-content;
  max-width: 100%;
  margin-inline: auto;
  padding: 0 20px;
  font-size: 24px;
  line-height: 40px;
  background: var(--tab);
}

@container style(--ss-align: left) {
  .label {
    margin-inline: 24px auto;
  }
}

@container style(--ss-align: right) {
  .label {
    margin-inline: auto 24px;
  }
}

.plate {
  min-width: min(100%, 420px);
  padding: 14px 44px 18px;
}

.when {
  font-size: 66px;
  line-height: 1.12;
  text-transform: uppercase;
  text-wrap: balance;
}

.what {
  display: -webkit-box;
  -webkit-box-orient: vertical;
  -webkit-line-clamp: 2;
  max-width: 760px;
  margin: 4px auto 0;
  overflow: hidden;
  font-size: 30px;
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

.what:empty,
.label:not(:has(:not(:empty))) {
  display: none;
}

.stripes {
  height: 12px;
  margin: -1px var(--corner) 0 0;
  background: ${STRIPES};
}
`,
};

export const TEXT_LABEL: ThemeHtml = {
  html: html`<div class="card"><div class="label one">{label}</div><div class="plate"><div class="said">{text}</div></div></div>`,
  css: css`${box()}${PLATE}${WORDS}
body {
  padding: min(24px, 5cqmin);
}

/* In a low box the words give way, so that the label above them is never cut off. */
.card {
  zoom: normal;
  font-size: calc(min(28px * var(--k), 38cqh) * var(--text-fit, 1));
}

.plate {
  padding: 0.18em 0.7em 0.26em;
  white-space: pre-wrap;
  overflow-wrap: anywhere;
}

.on-card .card {
  text-align: var(--ss-align);
  filter: drop-shadow(var(--ss-shadow));
}

.label {
  width: fit-content;
  max-width: 100%;
  padding: 0 0.7em;
  font-size: max(15px, 0.62em);
  line-height: 1.45;
  background: var(--tab);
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

/* Words alone, sprayed straight on the game, in the colour and size they were given. */
body:not(.on-card) {
  display: block;
  padding: 0;
}

body:not(.on-card) .plate {
  padding: 0;
  font: 800 calc(48px * var(--ss-size) * var(--text-fit, 1)) / 1.2 var(--ss-x-stencil);
  text-align: var(--ss-align);
  filter: drop-shadow(0 2px 3px rgb(0 0 0 / 65%));
}

body:not(.on-card) .plate::before {
  content: none;
}
${WHOLE_LINES(".said")}`,
};

export const IMAGE: ThemeHtml = {
  html: html`<div class="card">
  {picture}
  <div class="label one">{label}</div>
</div>`,
  css: css`${box("center")}${PLATE}${WORDS}
.card {
  zoom: normal;
  display: flex;
  flex-direction: column;
  align-items: center;
  max-height: 100%;
  font-size: calc(21px * var(--k));
}

.ss-picture {
  display: block;
  min-height: 0;
  max-width: 100%;
  max-height: 100%;
  object-fit: contain;
}

/* A black edge, the plate round it, and a rivet in each corner. */
.framed .card {
  --rivet: radial-gradient(circle, color-mix(in srgb, var(--ss-fill-bottom), var(--tab)) 0 3px, transparent 3.5px);
  padding: 20px;
  color: var(--ss-card-text);
  isolation: isolate;
  filter: drop-shadow(var(--ss-shadow));
}

.framed .card::before {
  content: "";
  position: absolute;
  inset: 0;
  z-index: -1;
  background:
    var(--rivet) 0 0 / 20px 20px no-repeat,
    var(--rivet) 100% 0 / 20px 20px no-repeat,
    var(--rivet) 0 100% / 20px 20px no-repeat,
    var(--rivet) 100% 100% / 20px 20px no-repeat,
    var(--ss-card);
  opacity: var(--ss-card-opacity);
}

.framed .ss-picture {
  border: 5px solid var(--ss-x-tab);
}

/* The picture gives way, never the words. */
.label {
  flex: none;
  max-width: 100%;
  padding-top: 10px;
}

body:not(.framed) .label {
  padding: 4px 12px;
  background: var(--tab);
}
`,
};
