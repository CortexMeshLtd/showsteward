/** A giveaway and a heist: what it is and the time left on a slab, and the names under it. */
import { filled } from "../filled-icons.js";
import { css, html, type ThemeHtml } from "../theme-html.js";
import { carved, COMES, GROOVE, GROOVE_HTML, MARKS_CSS, marksInRow, STONE, TEST } from "./parts.js";

const NAMES = css`${STONE}${GROOVE}${COMES}${TEST}
body {
  align-items: flex-start;
}

.all {
  width: 400px;
}

.main {
  padding: 7px 22px 12px 18px;
}

.top {
  display: flex;
  align-items: center;
  gap: 10px;
  line-height: 24px;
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
  line-height: 32px;
  overflow-wrap: anywhere;
}

.time {
  flex: none;
  font-size: 30px;
  line-height: 34px;
  color: var(--ember);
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

.cut {
  margin-top: 8px;
}

.fill {
  transition: width 1s linear;
}

.row {
  display: flex;
  align-items: center;
  gap: 9px;
  height: 33px;
  margin-top: 4px;
  padding: 0 18px 0 16px;
}

.row:nth-child(even) {
  clip-path: var(--chip-too);
}

.row .num,
.row .ago {
  margin-left: auto;
}

.ago {
  flex: none;
  font-size: 18px;
  color: var(--soft);
  white-space: nowrap;
}

.newest {
  background: color-mix(in srgb, var(--ember) 24%, var(--under));
}

.row.new {
  animation: come 0.3s ease-out;
}

@keyframes come {
  from {
    opacity: 0;
    transform: translateY(24px);
  }
}

.foot {
  display: flex;
  flex-wrap: wrap;
  justify-content: space-between;
  gap: 0 16px;
  margin-top: 4px;
  padding: 3px 20px 5px 16px;
  font-size: 18px;
  line-height: 24px;
}

.foot > :empty,
.foot:not(:has(> :not(:empty))) {
  display: none;
}
`;

export const GIVEAWAY_CARD: ThemeHtml = {
  html: html`<div class="all">
  <div class="main stone">
    <div class="marks-row">${carved("0 0 356 24", marksInRow(8, -1, 10, 36, 2), 4.5, 2.4)}</div>
    <div class="top"><span class="lb">{label}</span><span class="test">{test}</span></div>
    <div class="head"><b class="heading">{heading}</b><i class="time">{time}</i><i class="time in">{count} in</i></div>
    <div class="how"><span class="piece" each="piece">{words}</span></div>
    ${GROOVE_HTML}
    <div class="draw"><div class="near one">{before}</div><div class="pick one">{name}</div><div class="near one">{after}</div></div>
    <div class="winner rune">{name}</div>
    <div class="wins">wins {prize}</div>
  </div>
  <div class="rows"><div class="row under" each="entry"><b class="one">{name}</b><span class="ago">{ago}</span></div></div>
  <div class="foot stone">
    <span class="prize">{prize}</span>
    <span class="status">{status}</span>
    <span class="entered">{count} entered</span>
    <span class="who">{who}</span>
    <span class="claim num">{time}</span>
  </div>
</div>`,
  css: css`${NAMES}${MARKS_CSS}
/* What each stage has of it. */
.marks-row,
.in,
.how:not(:has(.piece)),
.cut,
.draw,
.winner,
.wins,
.won .head,
.won:not(.timed, .accepted) .foot,
.foot > * {
  display: none;
}

.timed.open .cut,
:is(.closed, .drawing) .in,
.won :is(.winner, .wins, .marks-row),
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
  line-height: 28px;
}

.open.longer .heading {
  font-size: 21px;
  line-height: 25px;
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
  color: var(--ember);
  text-shadow: none;
  background: var(--groove);
  box-decoration-break: clone;
}

/* The names go by in a slot cut in the rock. */
.draw {
  margin-top: 8px;
  padding: 5px 14px 7px;
  text-align: center;
  background: var(--groove);
  clip-path: polygon(0 50%, 12px 0, calc(100% - 12px) 0, 100% 50%, calc(100% - 12px) 100%, 12px 100%);
  text-shadow: none;
}

.near {
  min-height: 24px;
  font-size: 19px;
  line-height: 24px;
  color: var(--soft);
  opacity: 0.75;
}

.pick {
  font-size: 32px;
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

.landed .pick {
  color: var(--ember);
  animation: beat 0.6s ease-in-out infinite alternate;
}

/* The winner's name is carved, and the marks over it take light. */
.won .main {
  padding: 12px 22px 16px;
  text-align: center;
}

.won .top {
  justify-content: center;
}

.marks-row {
  position: relative;
  height: 24px;
  margin-bottom: 5px;
}

.marks {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
}

.lit {
  animation: glow 1.6s ease-in-out infinite alternate;
}

@keyframes glow {
  to {
    opacity: 0.45;
  }
}

.winner {
  font-size: 42px;
  line-height: 1.2;
  color: var(--ember);
  overflow-wrap: anywhere;
}

.new .winner {
  animation: rise 0.4s ease-out backwards;
}

.long .winner {
  font-size: 33px;
}

.longer .winner {
  font-size: 24px;
}

.wins {
  overflow-wrap: anywhere;
}

.longer-prize .wins {
  font-size: 19px;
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
  html: html`<div class="all">
  <div class="main stone">
    <div class="top"><span class="lb">{label}</span></div>
    <div class="head"><b class="heading">{heading}</b><i class="time">{time}</i><i class="time">{amount}</i></div>
    ${GROOVE_HTML}
  </div>
  <div class="rows">
    <div class="row under" each="person">${filled("check")}${filled("cross")}<b class="one">{name}</b><span class="num">{amount}</span></div>
  </div>
  <div class="more stone">{more}</div>
  <div class="foot stone"><span>{crew}</span><span>{join}</span></div>
</div>`,
  css: css`${NAMES}
.ended :is(.cut, .foot),
.more:empty,
.row .ic {
  display: none;
}

.ended .time {
  font-size: 23px;
}

.won .check,
.lost .cross {
  display: block;
}

.won .ic {
  color: var(--ember);
}

/* Those who were caught stay in the shade. */
.lost .ic {
  width: 16px;
  height: 16px;
  margin: 0 2px;
  color: #d98873;
}

.lost :is(b, .num) {
  color: var(--soft);
  opacity: 0.8;
}

.lost b {
  text-decoration: line-through;
}

.more {
  width: fit-content;
  margin-top: 4px;
  padding: 2px 18px 4px 14px;
  font-size: 18px;
}
`,
};
