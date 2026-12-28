/** A giveaway and a heist: what it is and the time left in the window's top pane, and the names in the dark ones under it. */
import { filled } from "../filled-icons.js";
import { css, html, type ThemeHtml } from "../theme-html.js";
import { BAR, BAR_HTML, COMES, GLASS, TEST } from "./parts.js";

const NAMES = css`${GLASS}${BAR}${COMES}${TEST}
body {
  align-items: flex-start;
}

.all {
  width: 380px;
}

.main {
  padding: 4px 14px 8px;
}

.top {
  display: flex;
  align-items: center;
  gap: 10px;
  font-size: 19px;
  line-height: 25px;
}

.head {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  gap: 14px;
}

.heading {
  min-width: 0;
  font-size: 27px;
  line-height: 30px;
  overflow-wrap: anywhere;
}

.time {
  flex: none;
  font-size: 30px;
  line-height: 32px;
  color: var(--ray);
  font-variant-numeric: tabular-nums;
  white-space: nowrap;
}

.time:empty {
  display: none;
}

.last-call .time {
  animation: beat 0.6s ease-in-out infinite alternate;
}

@keyframes beat {
  to {
    transform: scale(1.1);
  }
}

.bar {
  height: calc(20px + var(--w));
  border-top: var(--w) solid var(--lead);
}

.fill {
  transition: width 1s linear;
}

.row {
  display: flex;
  align-items: center;
  gap: 9px;
  height: calc(32px + var(--w));
  padding: 0 14px 2px;
  background: linear-gradient(120deg, #ffffff14, transparent 60%), var(--night);
  border-top: var(--w) solid var(--lead);
}

.row .num,
.row .ago {
  margin-left: auto;
}

.ago {
  flex: none;
  font-size: 18px;
  opacity: 0.8;
  white-space: nowrap;
}

/* The light is on whoever came last. */
.newest {
  background: var(--light), color-mix(in srgb, var(--green) 75%, #0b0716);
}

.row.new {
  animation: sun 0.9s ease-out;
}

@keyframes sun {
  from {
    opacity: 0.3;
  }
}

.foot {
  display: flex;
  flex-wrap: wrap;
  justify-content: space-between;
  gap: 0 16px;
  padding: 2px 14px 4px;
  font-size: 18px;
  line-height: 24px;
  border-top: var(--w) solid var(--lead);
}

.foot > :empty,
.foot:not(:has(> :not(:empty))) {
  display: none;
}
`;

export const GIVEAWAY_CARD: ThemeHtml = {
  html: html`<div class="all frame">
  <div class="along"></div>
  <div class="pane main glass">
    <div class="top"><span class="lb">{label}</span><span class="test">{test}</span></div>
    <div class="head"><b class="heading">{heading}</b><i class="time">{time}</i><i class="time in">{count} in</i></div>
    <div class="how"><span class="piece" each="piece">{words}</span></div>
    <div class="winner">{name}</div>
    <div class="wins">wins {prize}</div>
  </div>
  ${BAR_HTML}
  <div class="draw"><div class="near one">{before}</div><div class="pick one">{name}</div><div class="near one">{after}</div></div>
  <div class="rows"><div class="row" each="entry"><b class="one">{name}</b><span class="ago">{ago}</span></div></div>
  <div class="foot purple">
    <span class="prize">{prize}</span>
    <span class="status">{status}</span>
    <span class="entered">{count} entered</span>
    <span class="who">{who}</span>
    <span class="claim num">{time}</span>
  </div>
</div>`,
  css: css`${NAMES}
/* What each stage has of it. */
.along,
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
.won :is(.winner, .wins, .along),
:is(.open, .on-wheel) .entered,
.open:not(.last-call) .who:not(:empty),
:is(.closed, .drawing, .won) .status,
.won.timed .claim,
.drawing .draw {
  display: block;
}

:is(.last-call, .closed, .drawing) .prize {
  display: -webkit-box;
  -webkit-box-orient: vertical;
  -webkit-line-clamp: 2;
  overflow: hidden;
}

.open.long .heading {
  font-size: 24px;
  line-height: 27px;
}

.open.longer .heading {
  font-size: 21px;
  line-height: 24px;
}

.how {
  line-height: 27px;
  overflow-wrap: anywhere;
}

.piece {
  white-space: pre-wrap;
}

.code,
.reward {
  padding: 0 7px 1px;
  color: var(--ink);
  text-shadow: none;
  background: var(--ray);
  box-decoration-break: clone;
}

/* The names go by in one pane, with the light behind it when it stops. */
.draw {
  padding: 3px 14px 6px;
  text-align: center;
  background: linear-gradient(#00000059, transparent 30% 70%, #00000059), var(--red);
  border-top: var(--w) solid var(--lead);
}

.near {
  min-height: 24px;
  font-size: 19px;
  line-height: 24px;
  opacity: 0.7;
}

.pick {
  font-size: 34px;
  line-height: 40px;
}

.long .pick {
  font-size: 28px;
}

.longer .pick {
  font-size: 23px;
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

.landed .draw {
  color: var(--ink);
  background: linear-gradient(var(--ray), var(--sun) 50%, var(--dusk));
}

.landed .pick {
  animation: beat 0.6s ease-in-out infinite alternate;
}

/* The winner has all the colours over them. */
.along {
  height: calc(16px + var(--w));
  background: linear-gradient(#ffffff40, transparent 60%), var(--along);
  border-bottom: var(--w) solid var(--lead);
}

.won .main {
  padding: 8px 18px 12px;
  text-align: center;
}

.won .top {
  justify-content: center;
}

.winner {
  font-size: 44px;
  line-height: 1.15;
  color: var(--ray);
  overflow-wrap: anywhere;
}

.new .winner {
  animation: dawn 0.9s ease-out backwards;
}

.long .winner {
  font-size: 34px;
}

.longer .winner {
  font-size: 25px;
}

.wins {
  overflow-wrap: anywhere;
}

.longer-prize .wins {
  font-size: 19px;
  line-height: 23px;
}

/* The one at the right keeps its place. */
.who,
.claim,
.last-call .entered,
:is(.closed, .drawing) .status {
  flex: none;
  margin-left: auto;
}

.accepted .foot {
  justify-content: center;
}

.prize {
  min-width: 0;
}
`,
};

export const HEIST_CARD: ThemeHtml = {
  html: html`<div class="all frame">
  <div class="pane main glass">
    <div class="top"><span class="lb">{label}</span></div>
    <div class="head"><b class="heading">{heading}</b><i class="time">{time}</i><i class="time">{amount}</i></div>
  </div>
  ${BAR_HTML}
  <div class="rows">
    <div class="row" each="person">${filled("check")}${filled("cross")}<b class="one">{name}</b><span class="num">{amount}</span></div>
  </div>
  <div class="row more">{more}</div>
  <div class="foot purple"><span>{crew}</span><span>{join}</span></div>
</div>`,
  css: css`${NAMES}
.ended :is(.bar, .foot),
.more:empty,
.row .ic {
  display: none;
}

.ended .time {
  font-size: 24px;
}

.won .check,
.lost .cross {
  display: block;
}

/* Who got away is in green glass, and who was caught in the dark. */
.row.won {
  background: var(--light), color-mix(in srgb, var(--green) 75%, #0b0716);
}

.won .ic {
  color: var(--ray);
}

.lost .ic {
  width: 16px;
  height: 16px;
  margin: 0 2px;
  color: hsl(from var(--red) h s 75%);
}

.lost :is(b, .num) {
  opacity: 0.7;
}

.lost b {
  text-decoration: line-through;
}

.more {
  font-size: 18px;
}
`,
};
