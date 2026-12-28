/** Blueprint's giveaway and heist: a sheet ruled into cells, signed off at the end. */
import { css, html, type ThemeHtml } from "../theme-html.js";
import { BASE, COMES, DIM, icon, TABLE, TEST } from "./parts.js";

const SHEET = css`${BASE}${TEST}${COMES}${DIM}${TABLE}
.card {
  width: min(100%, 400px);
}

.top {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 0 14px;
  line-height: 30px;
  border-bottom: var(--rule);
}

.in {
  padding: 5px 14px 9px;
}

.head {
  display: flex;
  align-items: baseline;
  gap: 14px;
}

.heading {
  min-width: 0;
  overflow: hidden;
  font-size: 30px;
  line-height: 35px;
}

.time {
  flex: none;
  margin-left: auto;
  font-size: 32px;
  line-height: 35px;
}

.last-call .time {
  color: var(--red);
  animation: beat 1s ease-in-out infinite;
}

@keyframes beat {
  50% {
    transform: scale(1.09);
  }
}

.dim {
  height: 16px;
  margin-top: 5px;
}

.fill {
  transition: width 1s linear;
}

.last-call .fill {
  background: repeating-linear-gradient(-45deg, var(--red) 0 3px, transparent 3px 7px);
  border-color: var(--red);
}

.rows {
  counter-reset: part;
}

.row {
  position: relative;
  counter-increment: part;
  border-top: var(--rule);
}

.no::before {
  content: counter(part);
}

/* The last to come is hatched in. */
.newest {
  background: var(--warm-hatch), var(--shade);
}

.row.new {
  animation: draw 0.5s ease-out;
}

.foot {
  display: flex;
  flex-wrap: wrap;
  justify-content: space-between;
  gap: 0 14px;
  padding: 3px 14px 2px;
  font-size: 19px;
  line-height: 25px;
  color: var(--quiet);
  border-top: var(--rule);
}

.foot > :empty {
  display: none;
}
`;

export const GIVEAWAY_CARD: ThemeHtml = {
  html: html`<div class="card sheet">
  <div class="top"><span class="label one">{label}</span><span class="test">{test}</span></div>
  <div class="in">
    <div class="head"><div class="heading">{heading}</div><div class="time num">{time}</div></div>
    <div class="how"><span class="piece" each="piece">{words}</span></div>
    <div class="dim"><div class="fill"></div></div>
  </div>
  <div class="draw"><div class="near one">{before}</div><div class="pick"><span class="one">{name}</span></div><div class="near one">{after}</div></div>
  <div class="winner"><span class="name">{name}</span><div class="wins">wins {prize}</div></div>
  <div class="rows"><div class="row" each="entry"><i class="no"></i><b class="one">{name}</b><span class="ago">{ago}</span></div></div>
  <div class="foot">
    <span class="prize">{prize}</span>
    <span class="status">{status}</span>
    <span class="entered">{count} entered</span>
    <span class="who">{who}</span>
    <span class="claim num">{time}</span>
  </div>
</div>`,
  css: css`${SHEET}
/* What each stage has of it. */
.how:not(:has(.piece)),
.dim,
.draw,
.winner,
.won .in,
.won:not(.timed, .accepted) .foot,
.foot > * {
  display: none;
}

.timed.open .dim,
.drawing .draw,
.won .winner,
:is(.open, .closed, .drawing, .on-wheel) .entered,
.open:not(.last-call) .who:not(:empty),
:is(.closed, .drawing, .won) .status,
:is(.last-call, .closed, .drawing) .prize,
.won.timed .claim {
  display: block;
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
  font-size: 26px;
  line-height: 30px;
}

.open.longer .heading {
  font-size: 23px;
  line-height: 27px;
}

:is(.last-call, .closed, .drawing) .prize {
  flex: 0 0 100%;
  color: var(--ss-card-text);
}

.how {
  margin-top: 2px;
  font-size: 23px;
  line-height: 31px;
  overflow-wrap: anywhere;
}

.piece {
  white-space: pre-wrap;
}

/* What is typed in chat is boxed. */
.code {
  display: inline-block;
  padding: 0 8px;
  line-height: 26px;
  color: var(--warm);
  border: 2px solid currentColor;
}

.reward {
  color: var(--warm);
  text-decoration: underline 2px;
  text-underline-offset: 4px;
}

/* The names go through the middle line, between two arrows. */
.draw {
  text-align: center;
  border-top: var(--rule);
}

.near {
  min-height: 29px;
  padding: 0 14px;
  font-size: 20px;
  line-height: 29px;
  color: var(--quiet);
}

.pick {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 12px;
  padding: 0 12px;
  font-size: 34px;
  line-height: 48px;
  background: var(--shade);
  border-block: var(--rule);
}

.pick::before,
.pick::after {
  content: "";
  flex: none;
  border: 9px solid transparent;
  border-left-color: var(--warm);
  border-right-width: 0;
}

.pick::after {
  scale: -1 1;
}

.long .pick {
  font-size: 29px;
}

.longer .pick {
  font-size: 25px;
}

.new .pick span {
  animation: step 0.18s ease-out;
}

@keyframes step {
  from {
    opacity: 0.4;
    transform: translateY(-9px);
  }
}

.landed .pick {
  color: var(--warm);
}

.won .card {
  text-align: center;
}

.won .top {
  justify-content: center;
}

.winner {
  padding: 10px 18px 12px;
}

/* Underlined twice, by hand. */
.name {
  display: inline-block;
  max-width: 100%;
  padding: 0 6px 3px;
  font-size: 56px;
  line-height: 60px;
  color: var(--warm);
  border-bottom: 6px double currentColor;
  overflow-wrap: anywhere;
}

.new .name {
  animation: draw 0.7s ease-out;
}

.long .name {
  font-size: 41px;
  line-height: 48px;
}

.longer .name {
  font-size: 29px;
  line-height: 36px;
}

.wins {
  margin-top: 8px;
  font-size: 25px;
  line-height: 30px;
  overflow-wrap: anywhere;
}

.long-prize .wins {
  font-size: 23px;
  line-height: 27px;
}

.longer-prize .wins {
  font-size: 21px;
  line-height: 25px;
}

.ago {
  color: var(--quiet);
  white-space: nowrap;
}

.foot > * {
  min-width: 0;
}

.won .foot {
  justify-content: center;
  font-size: 21px;
}

/* The names spin on the Wheel meanwhile, and this steps aside. */
.on-wheel .card {
  width: min(75%, 320px);
  margin-left: auto;
}

.on-wheel .heading {
  font-size: 25px;
  line-height: 29px;
}
`,
};

export const HEIST_CARD: ThemeHtml = {
  html: html`<div class="card sheet">
  <div class="top">${icon("mask")}<span class="label one">{label}</span></div>
  <div class="in">
    <div class="head"><div class="heading one">{heading}</div><div class="time num">{time}</div><div class="time num">{amount}</div></div>
    <div class="dim"><div class="fill"></div></div>
  </div>
  <div class="rows">
    <div class="row" each="person"><i class="no">${icon("check")}${icon("cross")}</i><b class="one">{name}</b><span class="num">{amount}</span></div>
    <div class="more">{more}</div>
  </div>
  <div class="foot"><span>{crew}</span><span>{join}</span></div>
</div>`,
  css: css`${SHEET}
.time {
  line-height: 38px;
}

.heading {
  line-height: 38px;
}

.ended .time {
  font-size: 25px;
}

.ended :is(.dim, .foot),
.more:empty,
.no .ic,
.ended .no::before {
  display: none;
}

.ended .in {
  padding-bottom: 5px;
}

.more {
  padding: 0 14px;
  line-height: 29px;
  color: var(--quiet);
  border-top: var(--rule);
}

.no .ic {
  width: 20px;
  height: 30px;
  stroke-width: 2.6;
}

.won .check,
.lost .cross {
  display: inline-block;
}

.won .check {
  color: var(--warm);
}

/* Struck off in red. */
.lost .cross {
  color: var(--red);
}

.lost b {
  color: var(--quiet);
  text-decoration: line-through 2px var(--red);
}

.lost .num {
  color: var(--red);
}
`,
};
