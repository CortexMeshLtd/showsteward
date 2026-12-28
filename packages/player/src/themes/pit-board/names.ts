/** A giveaway and a heist: a heading with the time on a plate, the straight running out, and who is in. */
import { css, html, type ThemeHtml } from "../theme-html.js";
import { BOARD, BOX, CHECK, COMES, CROSS, DROP, MARK, STRAIGHT } from "./parts.js";

const NAMES = css`${BOX}${BOARD}${COMES}${DROP}${STRAIGHT}${MARK}
body {
  align-items: flex-start;
}

.card {
  width: min(430px, 100%);
}

.top {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 0 0 0 7px;
  line-height: 29px;
}

.time {
  margin-left: auto;
  padding: 0 11px;
  font-size: 30px;
  font-weight: 800;
  line-height: 34px;
}

/* The last seconds: its plate is the other colour. */
.last-call .time {
  color: var(--ink);
  background-color: var(--ss-x-second);
  animation: hurry 0.6s ease-in-out infinite alternate;
}

@keyframes hurry {
  to {
    transform: scale(1.06);
  }
}

.heading {
  margin-bottom: 3px;
  padding: 1px 7px 0;
  overflow: hidden;
  overflow-wrap: anywhere;
  font-size: 36px;
  font-weight: 800;
  line-height: 1.06;
}

.bar {
  height: 12px;
  margin: 5px 2px 3px;
  background:
    var(--flag) 100% 0 / 12px 12px no-repeat,
    var(--flag) calc(100% - 12px) 0 / 12px 12px no-repeat,
    var(--rail);
}

.fill {
  transition: clip-path 1s linear;
}

.rows {
  margin-top: 5px;
}

.rows:not(:has(b)) {
  display: none;
}

.ev {
  display: flex;
  align-items: center;
  gap: 9px;
  padding: 2px 6px 2px 3px;
  line-height: 29px;
}

.ev + .ev {
  border-top: 2px solid var(--rail);
}

.name {
  padding: 0 10px;
}

.newest .name {
  color: var(--on-accent);
  background-color: var(--ss-accent);
}

.amount {
  margin-left: auto;
  font-weight: 600;
  color: var(--lit);
}

.ev.new .name {
  animation: slide 0.45s ease-out;
}

.foot {
  display: flex;
  flex-wrap: wrap;
  justify-content: space-between;
  gap: 0 16px;
  padding: 4px 7px 1px;
  font-size: 21px;
  font-weight: 600;
  line-height: 25px;
  color: var(--soft);
}

.foot > :empty,
.foot:not(:has(> :not(:empty))) {
  display: none;
}
`;

export const GIVEAWAY_CARD: ThemeHtml = {
  html: html`<div class="card">
  <div class="top"><span class="lb">{label}</span><span class="pl ye test">{test}</span><span class="num in">{count} in</span><b class="pl ye num time">{time}</b></div>
  <div class="heading">{heading}</div>
  <div class="how"><span class="piece" each="piece">{words}</span></div>
  <div class="bar"><div class="fill"></div></div>
  <div class="draw"><div class="near one">{before}</div><div class="pl ye pick one">{name}</div><div class="near one">{after}</div></div>
  <div class="winner"><div class="pl ye who-won">{name}</div></div>
  <div class="wins">wins {prize}</div>
  <div class="rows"><div class="ev" each="entry"><b class="pl one name">{name}</b><span class="num amount">{ago}</span></div></div>
  <div class="foot">
    <span class="prize">{prize}</span>
    <span class="status">{status}</span>
    <span class="entered">{count} entered</span>
    <span class="who">{who}</span>
  </div>
</div>`,
  css: css`${NAMES}
/* What each stage has of it. */
.in,
.how:not(:has(.piece)),
.bar,
.draw,
.winner,
.wins,
.won .heading,
.foot > * {
  display: none;
}

.timed.open .bar,
:is(.closed, .drawing) .in,
.won :is(.winner, .wins),
:is(.open, .on-wheel) .entered,
.open:not(.last-call) .who:not(:empty),
:is(.closed, .drawing, .won) .status:not(:empty),
:is(.last-call, .closed, .drawing) .prize {
  display: block;
}

.in {
  margin-left: auto;
  padding-right: 7px;
  color: var(--lit);
}

/* A prize takes two lines at most, however long. */
.heading,
.prize {
  -webkit-box-orient: vertical;
  -webkit-line-clamp: 2;
}

.heading {
  display: -webkit-box;
}

.open.long .heading {
  font-size: 31px;
}

.open.longer .heading {
  font-size: 25px;
}

/* What is typed in chat is on a plate of its own. */
.how {
  padding: 2px 7px 4px;
  font-size: 26px;
  font-weight: 600;
  line-height: 34px;
  overflow-wrap: anywhere;
}

.piece {
  white-space: pre-wrap;
}

.code {
  padding: 0 10px 2px;
  font-weight: 700;
  color: var(--ink);
  background: var(--bevel), var(--plate);
  box-decoration-break: clone;
}

.reward {
  font-weight: 700;
  color: var(--lit);
}

/* The draw: names run through the slot, and stop. */
.drawing .draw {
  display: block;
}

.draw {
  position: relative;
  margin: 4px 0 2px;
  overflow: hidden;
  text-align: center;
  border-block: 2px solid var(--rail);
}

.near {
  min-height: 34px;
  padding: 0 12px;
  line-height: 34px;
  color: var(--worn);
  opacity: 0.75;
}

.pick {
  padding: 0 14px;
  font-size: 46px;
  font-weight: 800;
  line-height: 58px;
}

.long .pick {
  font-size: 38px;
}

.longer .pick {
  font-size: 31px;
}

.new :is(.pick, .near) {
  animation: roll 0.18s ease-out;
}

@keyframes roll {
  from {
    transform: translateY(-40px);
  }
}

.landed .draw {
  border-image: var(--flag) 2;
}

.landed .pick {
  animation: stop 0.4s ease-out;
}

@keyframes stop {
  30% {
    transform: scale(1.05);
  }
}

/* The winner: the flag over and under the biggest plate. */
.winner {
  margin: 5px 0;
  padding: 16px 0;
  overflow: hidden;
  background: var(--flag) 0 0 / 16px 16px;
}

.who-won {
  padding: 6px 14px 10px;
  overflow-wrap: anywhere;
  font-size: 64px;
  font-weight: 800;
  line-height: 0.98;
  text-align: center;
  background: linear-gradient(#ffffff59 0 3px, transparent 3px calc(100% - 4px), #0003 calc(100% - 4px)), var(--ss-accent);
}

.long .who-won {
  font-size: 50px;
}

.longer .who-won {
  font-size: 36px;
}

.new .winner {
  animation: wave 0.5s ease-out both;
}

.new .who-won {
  animation: across 0.45s cubic-bezier(0.2, 0.9, 0.3, 1) 0.15s both;
}

@keyframes wave {
  from {
    clip-path: inset(0 100% 0 0);
  }

  to {
    clip-path: inset(0);
  }
}

@keyframes across {
  from {
    transform: translateX(110%);
  }
}

.wins {
  padding: 0 7px 3px;
  overflow-wrap: anywhere;
  font-size: 28px;
  line-height: 1.15;
  text-align: center;
}

.long-prize .wins {
  font-size: 25px;
}

.longer-prize .wins {
  font-size: 22px;
}

.won .foot {
  justify-content: center;
}

:is(.last-call, .closed, .drawing) .prize {
  display: -webkit-box;
  flex: 1;
  min-width: 0;
  overflow: hidden;
  overflow-wrap: anywhere;
}

/* The one at the right keeps its place. */
.who,
.last-call .entered,
:is(.closed, .drawing) .status {
  margin-left: auto;
  text-align: right;
}

/* The names spin on the Wheel, and the board steps aside. */
.on-wheel {
  justify-content: flex-end;
}

.on-wheel .card {
  width: min(320px, 100%);
}

.on-wheel .heading {
  font-size: 28px;
}
`,
};

export const HEIST_CARD: ThemeHtml = {
  html: html`<div class="card">
  <div class="top"><span class="lb">{label}</span><b class="pl ye num time">{time}</b></div>
  <div class="heading">{heading}</div>
  <div class="taken"><b class="pl ye num">{amount}</b></div>
  <div class="bar"><div class="fill"></div></div>
  <div class="rows">
    <div class="ev" each="person">${CHECK}${CROSS}<b class="pl one name">{name}</b><span class="num amount">{amount}</span></div>
    <div class="ev more">{more}</div>
  </div>
  <div class="foot"><span>{crew}</span><span>{join}</span></div>
</div>`,
  css: css`${NAMES}
.taken:not(:has(b:not(:empty))),
.ended :is(.bar, .foot),
.more:empty,
.mark {
  display: none;
}

.taken {
  padding: 2px 5px 3px;
}

.taken b {
  display: inline-block;
  padding: 0 12px 1px;
  font-size: 30px;
  line-height: 36px;
}

.taken b:empty {
  display: none;
}

.more {
  padding-left: 13px;
  font-weight: 600;
  color: var(--soft);
}

.mark {
  width: 23px;
  height: 23px;
  margin-left: 4px;
}

.won .check,
.lost .cross {
  display: block;
}

.won .check {
  color: var(--ss-accent);
}

.lost .cross {
  color: var(--ss-x-second);
}

/* Caught: the plate is taken out of the board. */
.lost .name {
  color: var(--soft);
  background: var(--rail);
  text-decoration: line-through;
}

.lost .amount {
  color: var(--soft);
}
`,
};
