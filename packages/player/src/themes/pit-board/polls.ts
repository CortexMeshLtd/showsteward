/** A poll and a prediction: a plate for each answer, painted as far across as its share. */
import { css, html, type ThemeHtml } from "../theme-html.js";
import { BOARD, BOX, CHECK, COMES, LOCK, MARK } from "./parts.js";

const CHOICES = css`${BOX}${BOARD}${COMES}${MARK}
body {
  align-items: flex-start;
}

.card {
  min-width: min(320px, 100%);
  max-width: min(430px, 100%);
  padding: 4px 5px 5px;
}

.q {
  display: flex;
  justify-content: space-between;
  gap: 12px;
  padding: 3px 7px;
  line-height: 27px;
}

.question {
  flex: 1;
  min-width: 0;
  overflow-wrap: anywhere;
}

.time {
  color: var(--lit);
}

.ch {
  position: relative;
  display: flex;
  align-items: center;
  gap: 8px;
  margin-top: 4px;
  padding: 0 10px;
  overflow: hidden;
  line-height: 33px;
  color: var(--ink);
  text-shadow: none;
  background: var(--bevel), var(--worn);
  border-radius: calc(var(--ss-corners) * 0.6);
}

.ch > * {
  position: relative;
}

.share {
  margin-left: auto;
}

.ch .fill {
  position: absolute;
  inset: 2px 0 2px 0;
  background: var(--plate);
  clip-path: inset(0 calc(100% - var(--percent) * 1%) 0 0);
  transition: clip-path 0.5s ease-out;
}

.ch .mark {
  display: none;
}

/* The winner's whole plate is painted, with the flag at its end. The others go back. */
.won .mark {
  display: block;
}

.won .ch,
.won.ch {
  color: var(--on-accent);
  background: var(--bevel), var(--ss-accent);
}

.won .share {
  padding: 0 0 0 40px;
}

.won .share::before {
  content: "";
  position: absolute;
  top: 0;
  bottom: 0;
  left: 0;
  width: 33px;
  background: var(--flag) 0 0 / 22px 22px;
}

.won .fill {
  display: none;
}

.lost.ch,
.lost .ch {
  opacity: 0.6;
}

.lost .fill {
  opacity: 0.4;
}

.under {
  display: flex;
  justify-content: space-between;
  gap: 14px;
  padding: 0 7px;
  font-size: 20px;
  font-weight: 600;
  line-height: 25px;
  color: var(--soft);
  font-variant-numeric: tabular-nums;
}

.under:not(:has(> :not(:empty))),
.under > :empty {
  display: none;
}

.foot {
  margin: 5px 0 -1px;
}
`;

export const POLL: ThemeHtml = {
  html: html`<div class="card">
  <div class="q"><b class="question">{question}</b><span class="pl ye test">{test}</span><span class="num time">{time}</span></div>
  <div class="ch slides" each="choice"><div class="fill"></div>${CHECK}<b class="one">{name}</b><span class="num share">{share}</span></div>
  <div class="under foot"><span>{status}</span><span>{votes}</span></div>
</div>`,
  css: css`${CHOICES}
.ch:nth-child(2) .fill {
  background: var(--ss-accent);
}

/* The time says it while it is open. */
body:not(.ended) .foot {
  display: none;
}
`,
};

export const PREDICTION: ThemeHtml = {
  html: html`<div class="card">
  <div class="q"><b class="question">{question}</b><span class="pl ye test">{test}</span><span class="num time">{time}</span></div>
  <div class="slides" each="outcome">
    <div class="ch"><div class="fill"></div>${CHECK}<b class="one">{name}</b><span class="num share">{share}</span></div>
    <div class="under"><span>{points}</span><span>{people}</span></div>
  </div>
  <div class="under foot"><span>{points}</span><span class="status">${LOCK}{status}</span></div>
</div>`,
  css: css`${CHOICES}
/* Never so dark that the words over its edge can't be read. */
.ch .fill {
  background: lab(from var(--colour) max(l, 56) a b);
}

.won .ch {
  color: var(--ink);
  background: var(--bevel), lab(from var(--colour) max(l, 56) a b);
}

.foot {
  padding-top: 4px;
  border-top: 2px solid var(--rail);
}

.status {
  text-align: right;
}

.status .mark {
  display: none;
  width: 17px;
  height: 17px;
  margin-right: 5px;
  vertical-align: -2px;
  color: var(--lit);
}

.locked .status .mark {
  display: inline;
}

/* While it is open the time is at the top. */
.open .status {
  display: none;
}

/* Twitch allows ten outcomes: more are closer together, so none is off the stream. */
.card:has(.slides:nth-child(7)) .ch {
  line-height: 27px;
}

.card:has(.slides:nth-child(7)) .slides .under {
  font-size: 18px;
  line-height: 20px;
}
`,
};
