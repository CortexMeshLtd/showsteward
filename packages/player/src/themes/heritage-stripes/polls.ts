/** A poll and a prediction: a strip for each answer, painted as far along as its share with a slanted edge. */
import { css, html, type ThemeHtml } from "../theme-html.js";
import { BOX, CARD, CHECK, COMES, LOCK, MARK } from "./parts.js";

const CHOICES = css`${BOX}${CARD}${COMES}${MARK}
body {
  align-items: flex-start;
}

.card {
  min-width: min(338px, 100%);
  max-width: min(450px, 100%);
  padding: 2px 10px 10px;
}

.q {
  display: flex;
  justify-content: space-between;
  gap: 12px;
  padding: 4px 8px;
  line-height: 27px;
}

.question {
  flex: 1;
  min-width: 0;
  overflow-wrap: anywhere;
}

.time {
  font-size: 19px;
  color: var(--deep);
}

.ch {
  --paint: var(--two);
  --light: color-mix(in srgb, var(--paint) 50%, var(--cream));
  position: relative;
  display: flex;
  align-items: center;
  gap: 8px;
  margin-top: 4px;
  padding: 0 12px;
  overflow: hidden;
  line-height: 34px;
  background: var(--track);
  border-radius: calc(var(--ss-corners) * 0.5) 0;
}

.ch > * {
  position: relative;
}

.share {
  margin-left: auto;
}

.ch .fill {
  position: absolute;
  inset: 0 0 0 -13px;
  background: var(--light);
  border-right: 5px solid var(--paint);
  transform: translateX(calc((100% - 13px) * (var(--percent) / 100 - 1))) skewX(-18deg);
  transition: transform 0.5s ease-out;
}

.ch .mark {
  display: none;
}

/* The winner is on dark paint with the three stripes at its end; the others go back. */
.won .mark {
  display: block;
  color: var(--three);
}

.won.ch,
.won .ch {
  color: var(--cream);
  background: var(--ink);
}

.won .fill {
  display: none;
}

.won .share {
  padding-left: 48px;
}

.won .share::before {
  content: "";
  position: absolute;
  top: 0;
  bottom: 0;
  left: 6px;
  width: 30px;
  background: linear-gradient(90deg, var(--stripes));
  transform: skewX(-18deg);
}

.lost.ch,
.lost .ch {
  color: color-mix(in srgb, var(--ink) 82%, var(--cream));
}

.lost .fill {
  opacity: 0.35;
}

.under {
  display: flex;
  justify-content: space-between;
  gap: 14px;
  padding: 0 8px;
  font-size: 18px;
  font-weight: 500;
  font-style: normal;
  line-height: 25px;
  color: var(--soft);
  font-variant-numeric: tabular-nums;
}

.under:not(:has(> :not(:empty))),
.under > :empty {
  display: none;
}

.foot {
  margin: 6px 0 -5px;
}
`;

export const POLL: ThemeHtml = {
  html: html`<div class="card">
  <div class="q"><b class="question">{question}</b><span class="test">{test}</span><span class="num fu time">{time}</span></div>
  <div class="ch follows" each="choice"><div class="fill"></div>${CHECK}<b class="one">{name}</b><span class="num share">{share}</span></div>
  <div class="under foot"><span>{status}</span><span>{votes}</span></div>
</div>`,
  css: css`${CHOICES}
.ch:nth-child(3n) {
  --paint: var(--three);
}

.ch:nth-child(3n + 4) {
  --paint: var(--one);
  --light: color-mix(in srgb, var(--paint) 38%, var(--cream));
}

/* The time says it while it is open. */
body:not(.ended) .foot {
  display: none;
}
`,
};

export const PREDICTION: ThemeHtml = {
  html: html`<div class="card">
  <div class="q"><b class="question">{question}</b><span class="test">{test}</span><span class="num fu time">{time}</span></div>
  <div class="follows" each="outcome">
    <div class="ch"><div class="fill"></div>${CHECK}<b class="one">{name}</b><span class="num share">{share}</span></div>
    <div class="under"><span>{points}</span><span>{people}</span></div>
  </div>
  <div class="under foot"><span>{points}</span><span class="status">${LOCK}{status}</span></div>
</div>`,
  css: css`${CHOICES}
.ch {
  --paint: var(--colour);
  --light: color-mix(in srgb, var(--paint) 40%, var(--cream));
}

.foot {
  padding-top: 5px;
  border-top: 2px solid var(--track);
}

.status {
  text-align: right;
}

.status .mark {
  display: none;
  width: 16px;
  height: 16px;
  margin-right: 5px;
  vertical-align: -2px;
  color: var(--deep);
}

.locked .status .mark {
  display: inline;
}

/* While it is open the time is at the top. */
.open .status {
  display: none;
}

/* Twitch allows ten outcomes: more are closer together, so none is off the stream. */
.card:has(.follows:nth-child(7)) .ch {
  line-height: 27px;
}

.card:has(.follows:nth-child(7)) .follows .under {
  line-height: 21px;
}
`,
};
