/** Patchwork's giveaway and heist: a linen card hanging from a row of patches. */
import { css, html, type ThemeHtml } from "../theme-html.js";
import { icon } from "./icons.js";
import { BASE, COMES, deep, quilt, quiltCss, RIBBON, TEST } from "./parts.js";

const HUNG = css`${BASE}${TEST}${COMES}${RIBBON}${quiltCss(10, 1)}
.card {
  width: min(100%, 410px);
  overflow: hidden;
}

.quilt {
  height: 24px;
  border-bottom: var(--stitch);
}

.quilt i {
  outline: 0;
}

.in {
  padding: 8px 18px 12px;
}

.top {
  display: flex;
  align-items: center;
  gap: 8px;
  line-height: 24px;
}

.head {
  display: flex;
  align-items: baseline;
  gap: 14px;
}

.heading {
  min-width: 0;
  overflow: hidden;
  font-size: 27px;
  font-weight: 800;
  line-height: 32px;
}

.time {
  flex: none;
  margin-left: auto;
  font-size: 28px;
  font-weight: 800;
  line-height: 32px;
  color: var(--strong);
}

.last-call .time {
  animation: beat 1s ease-in-out infinite;
}

@keyframes beat {
  50% {
    transform: scale(1.09);
  }
}

.bar {
  height: 16px;
  margin-top: 6px;
}

.fill {
  transition: width 1s linear;
}

.fill::after {
  border-width: 8px;
  border-left-width: 2px;
}

.rows {
  margin-top: 6px;
}

.rows:not(:has(b)) {
  display: none;
}

.row {
  position: relative;
  display: flex;
  align-items: center;
  gap: 9px;
  line-height: 30px;
}

.row + .row {
  border-top: 2px dashed color-mix(in srgb, var(--ss-border-colour) 55%, transparent);
}

.row .num {
  margin-left: auto;
  color: var(--quiet);
}

.newest {
  z-index: 0;
}

/* The last to come is marked with tailor's chalk. */
.newest::before {
  content: "";
  position: absolute;
  inset: 2px -8px;
  z-index: -1;
  border-radius: 6px;
  background: color-mix(in srgb, var(--honey) 38%, transparent);
}

.row.new {
  animation: in 0.35s ease-out;
}

@keyframes in {
  from {
    opacity: 0;
    transform: scale(0.9);
  }
}

.foot {
  display: flex;
  flex-wrap: wrap;
  justify-content: space-between;
  gap: 0 14px;
  margin-top: 6px;
  font-size: 17px;
  line-height: 22px;
  color: var(--quiet);
}

.foot > :empty {
  display: none;
}
`;

export const GIVEAWAY_CARD: ThemeHtml = {
  html: html`<div class="card linen">
  ${quilt(10, 1)}
  <div class="in">
    <div class="top"><span class="label one">{label}</span><span class="test">{test}</span></div>
    <div class="head"><div class="heading">{heading}</div><div class="time num">{time}</div></div>
    <div class="how"><span class="piece" each="piece">{words}</span></div>
    <div class="bar"><div class="fill"></div></div>
    <div class="draw"><div class="near one">{before}</div><div class="pick one">{name}</div><div class="near one">{after}</div></div>
    <div class="winner">{name}</div>
    <div class="wins">wins {prize}</div>
    <div class="rows"><div class="row" each="entry"><b class="one">{name}</b><span class="num">{ago}</span></div></div>
    <div class="foot">
      <span class="prize">{prize}</span>
      <span class="status">{status}</span>
      <span class="entered">{count} entered</span>
      <span class="who">{who}</span>
      <span class="claim num">{time}</span>
    </div>
  </div>
</div>`,
  css: css`${HUNG}
/* What each stage has of it. */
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
.won :is(.winner, .wins),
:is(.open, .closed, .drawing, .on-wheel) .entered,
.open:not(.last-call) .who:not(:empty),
:is(.drawing, .won) .status,
.closed .status,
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
  font-size: 24px;
  line-height: 29px;
}

.open.longer .heading {
  font-size: 21px;
  line-height: 25px;
}

:is(.last-call, .closed, .drawing) .prize {
  flex: 0 0 100%;
  color: var(--ss-card-text);
}

.how {
  margin-top: 2px;
  font-size: 22px;
  line-height: 30px;
  overflow-wrap: anywhere;
}

.piece {
  white-space: pre-wrap;
}

/* What is typed in chat is on a label of its own. */
.code {
  display: inline-block;
  padding: 0 8px;
  line-height: 27px;
  border-radius: 5px;
  font-weight: 800;
  color: #fff;
  background: ${deep("var(--rose)")};
  text-shadow: none;
}

.reward {
  font-weight: 800;
  color: var(--strong);
}

/* The names go through the middle line, which hops at each. */
.draw {
  margin: 6px 0 4px;
  padding: 4px 12px;
  text-align: center;
  background: var(--dip);
  border-radius: 6px;
}

.drawing .draw {
  display: block;
}

.near {
  min-height: 24px;
  font-size: 18px;
  line-height: 24px;
  color: var(--quiet);
}

.pick {
  margin: 0 -4px;
  padding: 0 8px;
  font-size: 31px;
  font-weight: 800;
  line-height: 42px;
  border-block: 2px dashed var(--ss-border-colour);
}

.long .pick {
  font-size: 27px;
}

.longer .pick {
  font-size: 23px;
}

.new .pick {
  animation: step 0.18s ease-out;
}

@keyframes step {
  from {
    opacity: 0.4;
    transform: translateY(-9px);
  }
}

.landed .pick {
  color: var(--strong);
}

.won .in {
  padding-bottom: 16px;
  text-align: center;
}

.won .top {
  justify-content: center;
}

.winner {
  margin: 4px 0 2px;
  font: 800 50px / 58px var(--ss-x-name);
  color: var(--strong);
  overflow-wrap: anywhere;
}

.long .winner {
  font-size: 37px;
  line-height: 46px;
}

.longer .winner {
  font-size: 24px;
  line-height: 34px;
}

.new .winner {
  animation: beat 0.7s ease-out;
}

.wins {
  font-size: 23px;
  line-height: 29px;
  overflow-wrap: anywhere;
}

.long-prize .wins {
  font-size: 21px;
  line-height: 26px;
}

.longer-prize .wins {
  font-size: 19px;
  line-height: 24px;
}

.foot > * {
  min-width: 0;
}

.claim {
  font-weight: 800;
  color: var(--strong);
}

.won .foot {
  justify-content: center;
  margin-top: 4px;
  font-size: 19px;
}

/* The names spin on the Wheel meanwhile, and this steps aside. */
.on-wheel .card {
  width: min(75%, 330px);
  margin-left: auto;
}

.on-wheel .heading {
  font-size: 23px;
  line-height: 28px;
}
`,
};

export const HEIST_CARD: ThemeHtml = {
  html: html`<div class="card linen">
  ${quilt(10, 1)}
  <div class="in">
    <div class="top"><span class="button">${icon("mask")}</span><span class="label one">{label}</span></div>
    <div class="head"><div class="heading one">{heading}</div><div class="time num">{time}</div><div class="time num">{amount}</div></div>
    <div class="bar"><div class="fill"></div></div>
    <div class="rows">
      <div class="row" each="person"><span class="button mark">${icon("check")}${icon("cross")}</span><b class="one">{name}</b><span class="num">{amount}</span></div>
      <div class="row more">{more}</div>
    </div>
    <div class="foot"><span>{crew}</span><span>{join}</span></div>
  </div>
</div>`,
  css: css`${HUNG}
.top {
  margin-bottom: 2px;
}

.heading {
  line-height: 36px;
}

.time {
  line-height: 36px;
}

.ended .time {
  font-size: 23px;
}

.ended :is(.bar, .foot),
.more:empty,
.mark,
.won .cross,
.lost .check {
  display: none;
}

.more {
  color: var(--quiet);
}

.mark {
  width: 22px;
  height: 22px;
}

.mark .ic {
  width: 13px;
  height: 13px;
}

:is(.won, .lost) .mark {
  display: grid;
}

.won .mark {
  background: ${deep("var(--sage)")};
}

.won b {
  font-weight: 800;
}

.won .num {
  font-weight: 800;
  color: var(--strong);
}

.lost .mark {
  background: ${deep("var(--ss-border-colour)")};
}

.lost b {
  color: var(--quiet);
  text-decoration: line-through 2px;
}
`,
};
