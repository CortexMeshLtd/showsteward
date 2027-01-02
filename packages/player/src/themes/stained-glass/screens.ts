/** What is mostly on a scene with nothing else: the countdown, the next stream, text, a picture and the end credits. */
import { css, html, type ThemeHtml, WHOLE_LINES } from "../theme-html.js";
import { BAR, BAR_HTML, GLASS, row } from "./parts.js";

/** All seven colours, over a window's top. */
const ALONG = css`
.along {
  height: calc(16px + var(--w));
  background: linear-gradient(#ffffff40, transparent 60%), var(--along);
  border-bottom: var(--w) solid var(--lead);
}
`;

export const COUNTDOWN: ThemeHtml = {
  html: html`<div class="all frame"><div class="lb purple">{label}</div><div class="time glass">{time}</div>${BAR_HTML}</div>`,
  css: css`${GLASS}${BAR}
.all {
  min-width: 200px;
  text-align: center;
}

.lb {
  padding: 0 16px 1px;
  line-height: 26px;
  border-bottom: var(--w) solid var(--lead);
}

.lb:empty {
  display: none;
}

.time {
  padding: 0 20px 4px;
  font-size: 54px;
  line-height: 52px;
  font-variant-numeric: tabular-nums;
}

.bar {
  height: calc(16px + var(--w));
  border-top: var(--w) solid var(--lead);
}

.fill {
  transition: width 1s linear;
}

/* What it says when the time is up has the sun behind it. */
.over .time {
  padding: 5px 20px 9px;
  font-size: 34px;
  line-height: 38px;
  color: var(--ink);
  text-shadow: none;
}

.over .time::before {
  content: "";
  background: linear-gradient(var(--ray), var(--sun) 50%, var(--dusk));
  opacity: 1;
}

.over .bar {
  display: none;
}
`,
};

export const NEXT_STREAM: ThemeHtml = {
  html: html`<div class="all frame">
  <div class="along"></div>
  <div class="words glass">
    <div class="lb ray">{label}</div>
    <div class="when">{when}</div>
    <div class="what">{what}</div>
  </div>
</div>`,
  css: css`${GLASS}${ALONG}
.all {
  max-width: min(600px, 100%);
}

.words {
  padding: 9px 26px 16px;
  text-align: var(--ss-align);
}

.lb {
  font-size: 23px;
  line-height: 28px;
}

.when {
  font-size: 58px;
  line-height: 1.12;
  text-wrap: balance;
}

.what {
  margin-top: 6px;
  font-size: 25px;
  line-height: 30px;
  overflow-wrap: anywhere;
}

:is(.lb, .what):empty {
  display: none;
}
`,
};

export const TEXT_LABEL: ThemeHtml = {
  html: html`<div class="all"><div class="lb pane red">{label}</div><div class="text pane glass"><div class="said">{text}</div></div></div>`,
  css: css`${GLASS}
/* The label is beside the text where there is room for both, and over it otherwise. */
.all {
  display: flex;
  flex-wrap: wrap;
  padding: 0 var(--w) var(--w) 0;
  overflow: hidden;
  text-align: var(--ss-align);
  overflow-wrap: anywhere;
  border-radius: var(--ss-corners);
  box-shadow: var(--ss-shadow);
}

.pane {
  flex: 1 1 auto;
  min-width: 0;
  margin: 0 calc(var(--w) * -1) calc(var(--w) * -1) 0;
  border: var(--w) solid var(--lead);
}

.lb {
  align-content: center;
  padding: 0 12px 1px;
  font-size: 19px;
  line-height: 25px;
}

.lb:empty {
  display: none;
}

.text {
  padding: 2px 14px 5px;
  font-size: calc(24px * var(--text-fit, 1));
  line-height: 1.2;
  white-space: pre-wrap;
}

/* Words alone, from the top of the box, in a colour and size of their own. */
body:not(.on-card) {
  display: block;
  padding: 0;
}

body:not(.on-card) .all {
  padding: 0;
  border-radius: 0;
  box-shadow: none;
  overflow: visible;
}

body:not(.on-card) .text {
  margin: 0;
  padding: 0;
  border: 0;
  font-size: calc(48px * var(--text-fit, 1));
  line-height: 1.2;
}

body:not(.on-card) .text::before {
  content: none;
}

body:not(.on-card) .lb {
  display: none;
}
${WHOLE_LINES(".said")}`,
};

export const IMAGE: ThemeHtml = {
  html: html`<div class="all frame">{picture}<div class="lb one purple">{label}</div></div>`,
  css: css`${GLASS}
.all {
  display: flex;
  flex-direction: column;
  align-items: stretch;
  max-height: 100%;
}

.ss-picture {
  display: block;
  min-height: 0;
  max-width: 100%;
  max-height: 100%;
  object-fit: contain;
}

/* The picture gives way, never the words. */
.lb {
  flex: none;
  padding: 1px 14px 4px;
  text-align: center;
  border-top: var(--w) solid var(--lead);
}

.lb:empty {
  display: none;
}

body:not(.framed) .all {
  align-items: center;
  border: 0;
  border-radius: 0;
  box-shadow: none;
}

body:not(.framed) .lb {
  padding: 5px 0 0;
  background: none;
  border: 0;
  text-shadow:
    0 0 3px #000,
    0 2px 5px #000;
}
`,
};

/** A tall window with small panes down both its sides. Sizes are shares of the box's width, so a smaller box rolls smaller credits. */
export const END_CREDITS: ThemeHtml = {
  html: html`<div class="tall glass"><div class="side"></div><div class="side right"></div></div>
<div class="roll">
  <p class="big">{first}</p>
  <div class="group" each="group">
    <h5>{label}</h5>
    <div class="names">{names}</div>
  </div>
</div>
<div class="end">
  <p class="big">{last}</p>
  <p class="small">{time}</p>
</div>`,
  css: css`${GLASS}
body {
  display: block;
  padding: 0;
  font: 700 2.1cqw / 1.4 var(--ss-font);
  color: var(--ss-card-text);
  text-align: center;
  overflow-wrap: anywhere;
}

.tall {
  position: absolute;
  inset: 0 25%;
  border: solid var(--lead);
  border-width: 0 0.42cqw;
}

/* Darker than the other glass, as so much is read on it. */
.tall::before {
  background: linear-gradient(90deg, #00000080, #00000040 30% 70%, #00000080), var(--ss-card);
}

.side {
  position: absolute;
  inset: 0 auto 0 0;
  width: 2.6cqw;
  background: linear-gradient(90deg, #ffffff40, transparent 60%), repeating-linear-gradient(180deg, ${row(6.2, 0.42, "cqw")});
  border-right: 0.42cqw solid var(--lead);
}

.side.right {
  inset: 0 0 0 auto;
  border-right: 0;
  border-left: 0.42cqw solid var(--lead);
}

.roll,
.end {
  position: absolute;
  left: 31%;
  right: 31%;
}

/* From just under the box until the last of it has left the top, in exactly the time that was chosen. */
.roll {
  top: 100%;
}

.rolling .roll {
  animation: roll calc(var(--length) * 1s) linear calc(var(--passed) * -1s) forwards;
}

@keyframes roll {
  to {
    transform: translateY(calc(-100% - 100cqh));
  }
}

/* With less movement: a boxful at a time, each for as long as the others. */
.still .roll {
  top: 8%;
  animation: none;
  transform: translateY(calc(-1 * round(down, round(up, 100%, 85cqh) * var(--share), 85cqh)));
}

.over .roll {
  visibility: hidden;
}

.end {
  top: 50%;
  transform: translateY(-50%);
  visibility: hidden;
}

.over .end {
  visibility: visible;
  animation: dawn 0.9s ease-out;
}

@keyframes dawn {
  from {
    opacity: 0;
  }
}

.big {
  font-size: 3.6cqw;
  line-height: 1.15;
  text-wrap: balance;
}

.small {
  margin-top: 1.2cqw;
  color: var(--ray);
}

:is(.big, .small):empty {
  display: none;
}

h5 {
  padding: 3.4cqw 0 0.7cqw;
  font-size: 1.8cqw;
  color: var(--ray);
}

.big:empty + .group h5 {
  padding-top: 0;
}

/* What ShowSteward writes after a name: "14 months". */
.ss-detail {
  font-size: 1.6cqw;
  opacity: 0.85;
}
`,
};
