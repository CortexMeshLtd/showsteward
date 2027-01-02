/** What is mostly on a scene with nothing else: the countdown, the next stream, text, a picture and the end credits. */
import { css, html, type ThemeHtml, WHOLE_LINES } from "../theme-html.js";
import { carved, GROOVE, GROOVE_HTML, marksDown, MARKS_CSS, marksInRow, STONE } from "./parts.js";

export const COUNTDOWN: ThemeHtml = {
  html: html`<div class="all stone"><div class="lb">{label}</div><div class="time rune">{time}</div>${GROOVE_HTML}</div>`,
  css: css`${STONE}${GROOVE}
.all {
  min-width: 176px;
  padding: 7px 22px 13px 20px;
  text-align: center;
}

.time {
  font-size: 46px;
  line-height: 54px;
  font-variant-numeric: tabular-nums;
}

.cut {
  height: 14px;
  margin-top: 4px;
}

.fill {
  transition: width 1s linear;
}

/* What it says when the time is up is lit. */
.over .time {
  font-size: 34px;
  line-height: 44px;
  color: var(--ember);
}

.over .cut {
  display: none;
}
`,
};

export const NEXT_STREAM: ThemeHtml = {
  html: html`<div class="all stone">
  <div class="way">${carved("0 0 640 26", marksInRow(10, 0, 17, 38, 4), 4.5, 2.4)}</div>
  <div class="lb">{label}</div>
  <div class="when rune">{when}</div>
  <div class="what">{what}</div>
</div>`,
  css: css`${STONE}${MARKS_CSS}
.all {
  max-width: min(620px, 100%);
  padding: 14px 30px 18px 26px;
  text-align: var(--ss-align);
}

.way {
  position: relative;
  height: 20px;
  margin-bottom: 8px;
  overflow: hidden;
  mask: linear-gradient(90deg, transparent, #000 60px calc(100% - 60px), transparent);
}

.marks {
  position: absolute;
  top: 0;
  left: 0;
  height: 100%;
  width: 493px;
}

@container style(--ss-align: center) {
  .marks {
    left: calc(50% - 246px);
  }
}

@container style(--ss-align: right) {
  .marks {
    left: auto;
    right: 0;
  }
}

.when {
  font-size: 54px;
  line-height: 1.2;
  text-wrap: balance;
}

.what {
  margin-top: 4px;
  font-size: 24px;
  line-height: 30px;
  overflow-wrap: anywhere;
}

.what:empty {
  display: none;
}
`,
};

export const TEXT_LABEL: ThemeHtml = {
  html: html`<div class="all stone"><div class="lb">{label}</div><div class="text">{text}</div></div>`,
  css: css`${STONE}
.all {
  padding: 3px 22px 6px 17px;
  text-align: var(--ss-align);
  overflow-wrap: anywhere;
}

.lb {
  line-height: 20px;
}

.text {
  font-size: calc(23px * var(--text-fit, 1));
  line-height: 1.25;
  white-space: pre-wrap;
}

/* Words alone, from the top of the box, in a colour and size of their own. */
body:not(.on-card) {
  display: block;
}

body:not(.on-card) .all {
  padding: 0;
  clip-path: none;
  text-shadow: none;
}

body:not(.on-card) .all::before {
  content: none;
}

body:not(.on-card) .text {
  font-size: calc(48px * var(--text-fit, 1));
  line-height: 1.2;
}
${WHOLE_LINES(".text")}`,
};

export const IMAGE: ThemeHtml = {
  html: html`<div class="all stone">{picture}<div class="lb one">{label}</div></div>`,
  css: css`${STONE}
.all {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 5px;
  max-height: 100%;
  padding: 13px 14px 12px;
}

.ss-picture {
  display: block;
  min-height: 0;
  max-width: 100%;
  max-height: 100%;
  object-fit: contain;
}

.framed .ss-picture {
  clip-path: var(--chip-too);
}

/* The picture gives way, never the words. */
.lb {
  flex: none;
  max-width: 100%;
  font-size: 21px;
  color: inherit;
}

body:not(.framed) .all {
  padding: 0;
  clip-path: none;
}

body:not(.framed) .all::before {
  content: none;
}

body:not(.framed) .lb {
  text-shadow:
    0 0 3px #000,
    0 2px 5px #000;
}
`,
};

/** A pillar down the middle, with marks down both its edges. Sizes are shares of the box's width, so a smaller box rolls smaller credits. */
export const END_CREDITS: ThemeHtml = {
  html: html`<div class="pillar stone">
  <div class="side">${carved("-6 0 28 960", marksDown(0, 0, 25, 39, 1), 4.5, 2.4)}</div>
  <div class="side right">${carved("-6 0 28 960", marksDown(0, 0, 25, 39, 3), 4.5, 2.4)}</div>
</div>
<div class="roll">
  <p class="big rune">{first}</p>
  <div class="group" each="group">
    <h5>{label}</h5>
    <div class="names">{names}</div>
  </div>
</div>
<div class="end">
  <p class="big rune">{last}</p>
  <p class="small">{time}</p>
</div>`,
  css: css`${STONE}${MARKS_CSS}
body {
  display: block;
  font: 700 2.1cqw / 1.4 var(--ss-font);
  color: var(--ss-card-text);
  text-align: center;
  text-shadow: 0 -0.12cqw 0 var(--carve);
  overflow-wrap: anywhere;
}

.pillar {
  position: absolute;
  inset: 0 25%;
  clip-path: polygon(1.5% 0, 98% 0, 99.5% 9%, 98.2% 17%, 100% 31%, 98.8% 46%, 99.8% 58%, 98% 72%, 99.6% 86%, 98.5% 100%, 1% 100%, 0 88%, 1.8% 74%, 0.4% 61%, 1.4% 45%, 0 33%, 1.6% 20%, 0.3% 8%);
}

/* Round, and darker than the slabs, as so much is read on it. */
.pillar::after {
  content: "";
  position: absolute;
  inset: 0;
  z-index: -1;
  background: linear-gradient(90deg, #000000b3, #00000059 14% 86%, #000000b3);
}

.side {
  position: absolute;
  top: 1%;
  bottom: 1%;
  left: 2.5%;
  width: 2cqw;
}

.side.right {
  left: auto;
  right: 2.5%;
}

.marks {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
}

.lit {
  opacity: 0.7;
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
  animation: come 0.9s ease-out;
}

@keyframes come {
  from {
    opacity: 0;
  }
}

.big {
  font-size: 3.1cqw;
  line-height: 1.2;
  text-wrap: balance;
}

.small {
  margin-top: 1.2cqw;
  color: var(--ember);
}

:is(.big, .small):empty {
  display: none;
}

h5 {
  padding: 3.4cqw 0 0.7cqw;
  font-size: 1.7cqw;
  color: var(--moss);
}

.big:empty + .group h5 {
  padding-top: 0;
}

/* What ShowSteward writes after a name: "14 months". */
.ss-detail {
  font-size: 1.6cqw;
  color: var(--soft);
}
`,
};
