/** Words of the streamer's own, the countdown and Next stream. */
import { css, html, type ThemeHtml, WHOLE_LINES } from "../theme-html.js";
import { BOUGH, eyes, fruit, path, PLACED, sprig, stem, VINE, VINE_CSS, WOOD } from "./parts.js";

const SIDES = css`
@container style(--ss-align: center) {
  .hole {
    text-align: center;
  }
}

@container style(--ss-align: right) {
  .hole {
    text-align: right;
  }
}

.title {
  overflow: hidden;
  text-overflow: ellipsis;
}
`;

export const TEXT_LABEL: ThemeHtml = {
  html: html`<div class="card hole"><div class="title lb">{label}</div><div class="text jo">{text}</div></div>`,
  css: css`${WOOD}${PLACED}${SIDES}
/* In a box that is too low for both lines, the first is whole. */
body {
  align-items: safe center;
  padding: 0 10px;
}

.card {
  padding: 2px 20px 5px;
}

.title {
  line-height: 20px;
}

.text {
  font-size: calc(41px * var(--text-fit, 1));
  line-height: 0.97;
  overflow-wrap: anywhere;
  white-space: pre-wrap;
}

/* Large words in a low box are drawn smaller sooner than cut. */
.title:not(:empty) + .text {
  font-size: calc(clamp(16px, (100cqh / var(--ss-size) - 27px) / 0.97, 41px) * var(--text-fit, 1));
}

/* Words alone, from the top of the box: no hollow, but a dark edge round them, so they are read on anything. */
body:not(.on-card) {
  display: block;
  padding: 0;
}

body:not(.on-card) .card {
  padding: 0 3px;
  text-align: var(--ss-align);
  text-shadow:
    0 0 3px #0a060a,
    0 0 5px #0a060a,
    0 2px 9px #0a060acc;
}

body:not(.on-card) .card::before {
  content: none;
}

body:not(.on-card) .title + .text {
  font-size: calc(54px * var(--text-fit, 1));
}
${WHOLE_LINES(".text")}`,
};

export const COUNTDOWN: ThemeHtml = {
  html: html`<div class="card">${BOUGH}<div class="hole"><div class="title lb">{label}</div><div class="time jo">{time}</div>${VINE}</div></div>`,
  css: css`${WOOD}${PLACED}${SIDES}${VINE_CSS}
.card {
  position: relative;
  padding: 16px 0 0 8px;
}

.bough {
  top: 0;
  left: 0;
  width: 220px;
  height: auto;
}

.hole {
  --round: 1.33;
  min-width: min(210px, 100cqw / var(--ss-size) - 28px);
  padding: 10px 24px 7px;
}

.title {
  font-size: 22px;
  line-height: 24px;
}

/* A wide font, a time with hours in it, or a low box: it is drawn smaller sooner than cut. */
.time {
  font-size: clamp(34px, min((100cqw / var(--ss-size) - 74px) / 2.9, (100cqh / var(--ss-size) - 90px) * 1.15), 80px);
  line-height: 0.9;
  letter-spacing: 0.02em;
  font-variant-numeric: tabular-nums;
  white-space: nowrap;
}

/* How much of its time is left. */
.ripe,
.tip {
  transition-duration: 1s;
  transition-timing-function: linear;
}

.over .vine {
  display: none;
}

.over .time {
  font-size: 56px;
  line-height: 58px;
  overflow-wrap: anywhere;
  white-space: normal;
  animation: out 0.9s ease-out;
}

@keyframes out {
  from {
    opacity: 0;
    transform: scale(0.8);
  }
}
`,
};

const CORNER = (name: string): string =>
  sprig(
    name,
    190,
    170,
    path(
      stem(
        [
          [4, 168],
          [40, 100],
          [-14, 60],
          [66, 4],
        ],
        17,
        3,
      ),
    ) +
      path(
        stem(
          [
            [20, 96],
            [60, 86],
            [60, 40],
            [176, 22],
          ],
          11,
          13,
        ),
      ) +
      path(
        stem(
          [
            [14, 130],
            [44, 126],
            [52, 150],
            [92, 156],
          ],
          9,
          9,
        ),
      ) +
      fruit(178, 22, 9) +
      fruit(94, 157, 7) +
      fruit(66, 6, 7),
  );

export const NEXT_STREAM: ThemeHtml = {
  html: html`<div class="card">${CORNER("one-corner")}${CORNER("two-corner")}<div class="hole">
  ${sprig("look", 70, 34, eyes(35, 17, 12))}
  <div class="title lb">{label}</div><div class="when jo">{when}</div><div class="what">{what}</div>
</div></div>`,
  css: css`${WOOD}${PLACED}${SIDES}
.card {
  position: relative;
  max-width: min(860px, 100%);
  padding: 14px;
}

.one-corner {
  top: 0;
  left: 0;
}

.two-corner {
  right: 0;
  bottom: 0;
  transform: rotate(180deg);
}

.hole {
  --glow-at: 50% 42%;
  --glow-by: 100%;
  --round: 2.4;
  padding: 34px 114px 38px;
}

.look {
  top: 22px;
  right: 116px;
  animation: blink 4s steps(1) infinite;
}

/* Never over the small words. */
@container style(--ss-align: right) {
  .look {
    right: auto;
    left: 116px;
  }
}

@keyframes blink {
  0%,
  90%,
  96% {
    opacity: 1;
  }

  93% {
    opacity: 0;
  }
}

.title {
  font-size: 27px;
  line-height: 32px;
  color: var(--pale);
}

.when {
  font-size: 96px;
  line-height: 92px;
  text-wrap: balance;
}

.what {
  display: -webkit-box;
  -webkit-box-orient: vertical;
  -webkit-line-clamp: 2;
  margin-top: 4px;
  overflow: hidden;
  font-size: 28px;
  line-height: 34px;
}

.what:empty {
  display: none;
}

/* A holiday: everything in it is asleep. */
.holiday .eye {
  clip-path: inset(50% 0 0);
}

.holiday .pupil {
  display: none;
}
`,
};
