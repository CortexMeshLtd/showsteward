/** A giveaway and a heist: what it is for in big round letters, the car on its way while there is time, and who is in. */
import { css, html, type ThemeHtml } from "../theme-html.js";
import { BOX, CARD, CHECK, COMES, CROSS, MARK, ROAD, ROAD_HTML } from "./parts.js";

const NAMES = css`${BOX}${CARD}${COMES}${ROAD}${MARK}
body {
  align-items: flex-start;
}

.card {
  width: min(420px, 100%);
  padding: 5px 18px 9px;
  overflow: hidden;
}

.top {
  display: flex;
  align-items: center;
  gap: 9px;
  line-height: 31px;
}

.time {
  margin-left: auto;
  font-size: 27px;
  color: var(--deep);
}

/* The last seconds. */
.last-call .time {
  padding: 0 13px;
  border-radius: 12px 0;
  color: var(--on-one);
  background: var(--one);
  animation: hurry 0.6s ease-in-out infinite alternate;
}

@keyframes hurry {
  to {
    transform: scale(1.08);
  }
}

.heading {
  margin-bottom: 3px;
  padding: 1px 0 0;
  overflow: hidden;
  overflow-wrap: anywhere;
  font-size: 33px;
  line-height: 1.14;
}

/* The car is nearly home when the time is nearly up. */
.road {
  --far: calc(100% - var(--percent) * 1%);
  margin-top: 4px;
}

.fill {
  transition: clip-path 1s linear;
}

.car {
  transition: transform 1s linear;
}

.rows {
  margin-top: 5px;
}

.rows:not(:has(b)) {
  display: none;
}

.ev {
  position: relative;
  display: flex;
  align-items: center;
  gap: 9px;
  padding-left: 12px;
  line-height: 29px;
}

/* A dash of the road before each name. */
.ev::before {
  content: "";
  position: absolute;
  top: 5px;
  bottom: 5px;
  left: 0;
  width: 4px;
  background: var(--track);
  transform: skewX(-18deg);
}

.newest {
  padding-left: 23px;
}

.newest::before {
  width: 15px;
  background: linear-gradient(90deg, var(--stripes));
}

.name {
  font-size: 19px;
}

.amount {
  margin-left: auto;
  font-style: normal;
  font-weight: 500;
  color: var(--soft);
}

.ev.new {
  animation: rush 0.5s cubic-bezier(0.2, 0.8, 0.3, 1);
}

.foot {
  display: flex;
  flex-wrap: wrap;
  justify-content: space-between;
  gap: 0 16px;
  margin-top: 3px;
  font-size: 18px;
  font-style: normal;
  font-weight: 500;
  line-height: 24px;
  color: var(--soft);
}

.foot > :empty,
.foot:not(:has(> :not(:empty))) {
  display: none;
}
`;

export const GIVEAWAY_CARD: ThemeHtml = {
  html: html`<div class="card">
  <div class="top"><span class="lb">{label}</span><span class="test">{test}</span><span class="num in">{count} in</span><b class="fu num time">{time}</b></div>
  <div class="fu heading">{heading}</div>
  <div class="how"><span class="piece" each="piece">{words}</span></div>
  ${ROAD_HTML}
  <div class="draw"><div class="near one">{before}</div><div class="fu pick one">{name}</div><div class="near one">{after}</div></div>
  <div class="winner"><div class="fu who-won">{name}</div></div>
  <div class="wins">wins {prize}</div>
  <div class="rows"><div class="ev" each="entry"><b class="fu one name">{name}</b><span class="num amount">{ago}</span></div></div>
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
.road,
.draw,
.winner,
.wins,
.won .heading,
.foot > * {
  display: none;
}

.timed.open .road,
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
  color: var(--deep);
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
  font-size: 28px;
}

.open.longer .heading {
  font-size: 23px;
}

/* What is typed in chat stands out in ink. */
.how {
  padding: 2px 0 4px;
  font-size: 22px;
  line-height: 33px;
  overflow-wrap: anywhere;
}

.piece {
  white-space: pre-wrap;
}

.code {
  padding: 1px 13px 2px;
  border-radius: 12px 0;
  color: var(--cream);
  text-shadow: none;
  background: var(--ink);
  box-decoration-break: clone;
}

.reward {
  color: var(--deep);
}

/* The draw: names go by in the window of the door, and stop. */
.drawing .draw {
  display: block;
}

.draw {
  position: relative;
  margin: 5px 0 3px;
  overflow: hidden;
  text-align: center;
  background: var(--track);
  border-radius: 20px 0;
}

.near {
  min-height: 31px;
  padding: 0 12px;
  line-height: 31px;
  color: color-mix(in srgb, var(--ink) 80%, var(--cream));
}

.pick {
  padding: 0 14px;
  font-size: 39px;
  line-height: 56px;
  color: var(--cream);
  text-shadow: none;
  background: var(--ink);
}

.long .pick {
  font-size: 31px;
}

.longer .pick {
  font-size: 25px;
}

.new :is(.pick, .near) {
  animation: roll 0.18s ease-out;
}

@keyframes roll {
  from {
    transform: translateY(-40px);
  }
}

.landed .pick {
  animation: stop 0.4s ease-out;
}

@keyframes stop {
  30% {
    transform: scale(1.05);
  }
}

/* The winner: on dark paint, with the stripes over and under the name. */
.winner {
  position: relative;
  margin: 5px -18px;
  padding: 26px 18px 27px;
  overflow: hidden;
  color: var(--cream);
  text-shadow: none;
  background: linear-gradient(var(--stripes)) 0 0 / 100% 15px no-repeat, linear-gradient(var(--stripes)) 0 100% / 100% 15px no-repeat, var(--ink);
}

.who-won {
  overflow-wrap: anywhere;
  font-size: 52px;
  line-height: 1.1;
  text-align: center;
}

.long .who-won {
  font-size: 41px;
}

.longer .who-won {
  font-size: 29px;
}

.new .winner {
  animation: wipe-in 0.55s cubic-bezier(0.3, 0.8, 0.4, 1) both;
}

.new .who-won {
  animation: rush 0.5s cubic-bezier(0.2, 0.8, 0.3, 1) 0.15s both;
}

@keyframes wipe-in {
  from {
    clip-path: inset(0 100% 0 0);
  }

  to {
    clip-path: inset(0);
  }
}

.wins {
  padding: 1px 0 2px;
  overflow-wrap: anywhere;
  font-size: 25px;
  line-height: 1.2;
  text-align: center;
}

.long-prize .wins {
  font-size: 22px;
}

.longer-prize .wins {
  font-size: 20px;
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

/* The names spin on the Wheel, and the card steps aside. */
.on-wheel {
  justify-content: flex-end;
}

.on-wheel .card {
  width: min(320px, 100%);
}

.on-wheel .heading {
  font-size: 26px;
}
`,
};

export const HEIST_CARD: ThemeHtml = {
  html: html`<div class="card">
  <div class="top"><span class="lb">{label}</span><b class="fu num time">{time}</b></div>
  <div class="fu heading">{heading}</div>
  <div class="taken"><b class="fu num">{amount}</b></div>
  ${ROAD_HTML}
  <div class="rows">
    <div class="ev" each="person">${CHECK}${CROSS}<b class="fu one name">{name}</b><span class="num amount">{amount}</span></div>
    <div class="ev more">{more}</div>
  </div>
  <div class="foot"><span>{crew}</span><span>{join}</span></div>
</div>`,
  css: css`${NAMES}
.taken:not(:has(b:not(:empty))),
.ended :is(.road, .foot),
.more:empty,
.mark {
  display: none;
}

.taken b {
  display: inline-block;
  margin: 2px 0;
  padding: 0 14px 1px;
  border-radius: 13px 0;
  font-size: 26px;
  line-height: 35px;
  color: var(--cream);
  text-shadow: none;
  background: var(--ink);
}

.taken b:empty {
  display: none;
}

.more {
  font-style: normal;
  font-weight: 500;
  color: var(--soft);
}

.mark {
  width: 19px;
  height: 19px;
}

.won .check,
.lost .cross {
  display: block;
}

.won .check {
  color: var(--deep);
}

.won .amount {
  font-weight: 600;
  color: var(--deep);
}

.lost .name {
  color: var(--soft);
  text-decoration: line-through;
}
`,
};
