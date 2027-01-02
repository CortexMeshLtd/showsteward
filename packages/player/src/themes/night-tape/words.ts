/** Words of the streamer's own, the countdown and Next stream. */
import { css, html, type ThemeHtml, WHOLE_LINES } from "../theme-html.js";
import { CORNERS, CUT_OUT, PLACED, slipped, TAPE, TRACK, VIEWFINDER } from "./parts.js";

const SIDES = css`
@container style(--ss-align: center) {
  .card {
    text-align: center;
  }
}

@container style(--ss-align: right) {
  .card {
    text-align: right;
  }
}
`;

export const TEXT_LABEL: ThemeHtml = {
  html: html`<div class="card bk"><div class="lb">{label}</div><div class="text">{text}</div></div>`,
  css: css`${TAPE}${PLACED}${SIDES}
/* In a box that is too low for both lines, the first is whole. */
body {
  align-items: safe center;
  padding: 0 10px;
}

.card {
  padding: 2px 14px 5px;
}

.lb {
  overflow: hidden;
  line-height: 24px;
  text-overflow: ellipsis;
  text-transform: uppercase;
}

.text {
  font-size: calc(35px * var(--text-fit, 1));
  line-height: 1.05;
  overflow-wrap: anywhere;
  white-space: pre-wrap;
}

/* Large words in a low box are drawn smaller sooner than cut. */
.lb:not(:empty) + .text {
  font-size: calc(clamp(16px, (100cqh / var(--ss-size) - 31px) / 1.05, 35px) * var(--text-fit, 1));
}

/* Words alone, from the top of the box: no bar, but a dark edge round them, so they are read on anything. */
body:not(.on-card) {
  display: block;
  padding: 0;
}

body:not(.on-card) .card {
  padding: 0;
  text-align: var(--ss-align);
  text-shadow:
    ${slipped()},
    0 0 4px #000000e6,
    0 2px 8px #000000b3;
}

body:not(.on-card) .card::before {
  content: none;
}

body:not(.on-card) .lb + .text {
  font-size: calc(48px * var(--text-fit, 1));
}
${WHOLE_LINES(".text")}`,
};

export const COUNTDOWN: ThemeHtml = {
  html: html`<div class="card bk"><div class="lb">{label}</div><div class="time">{time}</div><div class="track"><div class="fill"></div></div></div>`,
  css: css`${TAPE}${PLACED}${SIDES}${TRACK}
.card {
  --tick: 10px;
  padding: 5px 16px 11px;
}

.lb {
  overflow: hidden;
  line-height: 25px;
  text-overflow: ellipsis;
  text-transform: uppercase;
}

/* A wide font, or a time with hours in it, is drawn smaller sooner than cut. */
.time {
  font-size: clamp(34px, (100cqw / var(--ss-size) - 54px) / 2.9, 76px);
  line-height: 0.87;
  font-variant-numeric: tabular-nums;
  white-space: nowrap;
  text-shadow: ${slipped(2)};
}

/* How much of its time is left. */
.track {
  height: 9px;
}

.fill {
  transition: clip-path 1s linear;
}

.over .track {
  display: none;
}

.over .time {
  font-size: 52px;
  line-height: 52px;
  overflow-wrap: anywhere;
  white-space: normal;
  animation: blink 0.5s steps(2) 5;
}

@keyframes blink {
  50% {
    opacity: 0;
  }
}
`,
};

export const NEXT_STREAM: ThemeHtml = {
  html: html`<div class="card bk">${CORNERS}<div class="lb">{label}</div><div class="when">{when}</div><div class="what">{what}</div></div>`,
  css: css`${TAPE}${PLACED}${SIDES}${VIEWFINDER}
.card {
  max-width: min(820px, 100%);
  padding: 24px 46px 28px;
}

.lb {
  overflow: hidden;
  font-size: 28px;
  line-height: 30px;
  text-overflow: ellipsis;
  text-transform: uppercase;
}

.when {
  font-size: 88px;
  line-height: 78px;
  text-shadow: ${slipped(2.5)};
  text-wrap: balance;
}

.what {
  display: -webkit-box;
  -webkit-box-orient: vertical;
  -webkit-line-clamp: 2;
  margin-top: 4px;
  overflow: hidden;
  font-size: 36px;
  line-height: 36px;
  color: var(--ss-accent);
}

.what:empty {
  display: none;
}

.holiday .lb {
  width: fit-content;
  padding: 0 9px;
  background: var(--ss-accent);
${CUT_OUT}
}

@container style(--ss-align: center) {
  .holiday .lb {
    margin: 0 auto;
  }
}
`,
};
