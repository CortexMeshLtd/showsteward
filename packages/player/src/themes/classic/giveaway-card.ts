/** A giveaway: the prize, how to enter and who has, then the names going round in the draw, and the winner. */
import { css, html } from "../theme-html.js";
import type { ClassicHtml } from "./classic-html.js";
import { TEST_TAG } from "./live-card.js";
import { NAMES_CARD, NAMES_OWN } from "./names-card.js";

export const GIVEAWAY_CARD: ClassicHtml = {
  html: html`<div class="card">
  <div class="top"><div class="label">{label}</div><span class="test">{test}</span></div>
  <div class="head"><div class="heading">{heading}</div><div class="time">{time}</div><div class="time in">{count} in</div></div>
  <div class="how"><span class="piece" each="piece">{words}</span></div>
  <div class="bar"><div class="fill"></div></div>
  <div class="draw"><div class="near">{before}</div><div class="pick">{name}</div><div class="near">{after}</div></div>
  <div class="winner">{name}</div>
  <div class="wins">wins {prize}</div>
  <div class="rows"><div class="row" each="entry"><span class="name">{name}</span><span class="amount">{ago}</span></div></div>
  <div class="foot">
    <span class="prize">{prize}</span>
    <span class="status">{status}</span>
    <span class="entered">{count} entered</span>
    <span class="who">{who}</span>
    <span class="claim">{time}</span>
  </div>
</div>`,
  css: css`${NAMES_CARD}${TEST_TAG}
/* What each stage has of it. */
.in,
.how:not(:has(.piece)),
.bar,
.draw,
.winner,
.wins,
.won .head,
.won:not(.timed, .accepted) .foot,
.foot > * {
  display: none;
}

.timed.open .bar,
:is(.closed, .drawing) .in,
.won :is(.winner, .wins) {
  display: block;
}

.drawing .draw {
  display: flex;
}

:is(.open, .on-wheel) .entered,
.open:not(.last-call) .who:not(:empty),
:is(.closed, .drawing, .won) .status,
.won.timed .claim {
  display: block;
}

.top {
  display: flex;
  align-items: center;
  gap: 12px;
}

.test {
  font-size: 23px;
}

/* A prize takes two lines at most, however long. */
.heading,
:is(.last-call, .closed, .drawing) .prize {
  display: -webkit-box;
  -webkit-box-orient: vertical;
  -webkit-line-clamp: 2;
  overflow: hidden;
  overflow-wrap: anywhere;
}

.open.long .heading {
  font-size: 31px;
}

.open.longer .heading {
  font-size: 26px;
}

.card .in {
  font-size: 35px;
  font-weight: 800;
}

.how {
  margin-top: 3px;
  font-size: 29px;
  font-weight: 700;
  line-height: 1.25;
  overflow-wrap: anywhere;
}

.piece {
  white-space: pre-wrap;
}

.code {
  color: var(--ss-main);
  font: 800 1em ui-monospace, "Cascadia Mono", Consolas, monospace;
}

.reward {
  color: var(--ss-main);
}

/* The names step through the middle line, and the one there pops at each step. */
.draw {
  flex-direction: column;
  align-items: center;
  margin: 2px 0 0;
}

.near,
.pick {
  max-width: 100%;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.near {
  min-height: 1.3em;
  font-size: 25px;
  line-height: 1.3;
  opacity: 0.45;
}

.pick {
  font-size: 43px;
  font-weight: 800;
  line-height: 1.2;
}

.long .pick {
  font-size: 37px;
}

.longer .pick {
  font-size: 31px;
}

.new .pick {
  animation: step 180ms ease-out;
}

@keyframes step {
  from {
    transform: translateY(-0.35em);
    opacity: 0.4;
  }
}

.landed .pick {
  color: var(--ss-main);
  animation: pulse 600ms ease-in-out infinite alternate;
}

/* The winner, with nothing drawn over the name. */
.won .card {
  padding: 9px 23px 12px;
  text-align: center;
}

.won .top {
  justify-content: center;
}

.winner {
  font-size: 63px;
  font-weight: 900;
  line-height: 1.1;
  overflow-wrap: anywhere;
  animation: pulse 600ms 400ms ease-in-out infinite alternate;
}

.new .winner {
  animation:
    come 400ms ease-out backwards,
    pulse 600ms 400ms ease-in-out infinite alternate;
}

.long .winner {
  font-size: 48px;
}

.longer .winner {
  font-size: 33px;
}

.wins {
  font-weight: 700;
  line-height: 1.25;
  overflow-wrap: anywhere;
}

.long-prize .wins {
  font-size: 29px;
}

.longer-prize .wins {
  font-size: 27px;
}

.foot {
  align-items: flex-end;
}

.foot > * {
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
}

.prize {
  white-space: normal;
}

/* The one at the right keeps its place. */
.who,
.last-call .entered,
:is(.closed, .drawing) .status,
.claim {
  flex: none;
  max-width: 60%;
  margin-left: auto;
  text-align: right;
}

.won .foot {
  margin-top: 4px;
  font-size: 24px;
}

.accepted .foot {
  justify-content: center;
}

.claim {
  color: var(--ss-main);
  font-weight: 800;
}

/* The names spin on the Wheel, and the card steps aside: a small one at the side of its box. */
.on-wheel .card {
  width: min(75%, 480px);
  margin-left: auto;
}

.on-wheel .heading {
  font-size: 32px;
}

.on-wheel .foot {
  font-size: 24px;
}
`,
  marquee: css`${NAMES_OWN.marquee}
/* Capitals run wider, so they are a step smaller. */
.winner {
  color: #ffe6b0;
  font-size: 52px;
  letter-spacing: 0.04em;
  text-transform: uppercase;
}

.long .winner {
  font-size: 40px;
}

.longer .winner {
  font-size: 27px;
}
`,
  clean: css`${NAMES_OWN.clean}
.won .card {
  padding: 2px 0 3px 16px;
}

.winner {
  font-weight: 300;
}
`,
  neon: css`${NAMES_OWN.neon}
.winner {
  color: var(--ss-x-number);
  text-shadow: 0 0 16px var(--ss-x-number);
}
`,
  cosy: css`${NAMES_OWN.cosy}
.winner {
  color: var(--ss-accent);
}
`,
};
