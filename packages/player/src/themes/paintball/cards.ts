/** The cards that come and go: a poll, a prediction, the hype train, a giveaway and a heist. */
import { icon } from "../shooter-icons.js";
import { css, html, type ThemeHtml } from "../theme-html.js";
import { BLOTS } from "./blots.js";
import { box, COMES, deep, inkOn, OUTLINED, PILL, TUBE, TUBE_HTML, WORDS } from "./parts.js";

/** One dark card, with everything on it in pills of its own. */
const CARD = (side = "var(--ss-side)"): string => css`${box(side)}${PILL}${WORDS}${COMES}
body {
  align-items: flex-start;
}

.card {
  --r: calc(var(--ss-corners) * 1.1);
  width: fit-content;
  min-width: min(100%, var(--least));
  max-width: min(100%, var(--most));
  padding: 5px 8px 8px;
}

.head {
  display: flex;
  align-items: center;
  gap: 12px;
  min-height: 32px;
  padding: 0 8px;
}

.head > :first-child {
  flex: 1;
  min-width: 0;
  overflow-wrap: anywhere;
}

.head .num {
  color: var(--number);
}

.foot-line {
  display: flex;
  justify-content: space-between;
  gap: 0 12px;
  margin-top: 5px;
  padding: 0 8px;
  font-size: 17px;
  line-height: 22px;
  color: var(--quiet);
}

.foot-line:not(:has(:not(:empty))),
.foot-line > :empty {
  display: none;
}
`;

const CHOICES = css`
.card {
  --least: 320px;
  --most: 400px;
}

.ch {
  position: relative;
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  column-gap: 8px;
  margin-top: 4px;
  padding: 2px 12px;
  overflow: hidden;
  background: var(--glass);
  border-radius: min(var(--r), 15px);
}

.ch > * {
  position: relative;
}

.ch .bar {
  position: absolute;
  inset: 0;
  background: oklch(from var(--fill) min(l, 0.55) c h);
  clip-path: inset(0 calc(100% - var(--percent) * 1%) 0 0 round min(var(--r), 15px));
  transition: clip-path 0.4s;
}

.name {
  flex: 1;
  min-width: 0;
  overflow-wrap: anywhere;
}

.ch .ic {
  display: none;
}

/* The one that won is all paint, with a tick. */
.won {
  color: ${inkOn("var(--third)")};
  background: color-mix(in srgb, var(--third) 55%, #fff);
}

.won .bar {
  background: var(--third);
}

.won .ic {
  display: block;
}

.lost > :not(.bar) {
  opacity: 0.8;
}

.lost .bar {
  opacity: 0.45;
}

.ended .head .num {
  display: none;
}
`;

export const POLL: ThemeHtml = {
  html: html`<div class="card pill">
  <div class="head"><b>{question}</b><span class="test">{test}</span><i class="num hd">{time}</i></div>
  <div class="ch" each="choice"><div class="bar"></div>${icon("check")}<b class="name">{name}</b><span class="num">{share}</span></div>
  <div class="foot-line"><span class="label">{label}</span><span class="final">{status}</span><span>{votes}</span></div>
</div>`,
  css: css`${CARD()}${CHOICES}
.bar {
  --fill: var(--paint);
}

.ch:nth-child(5n + 3) .bar {
  --fill: var(--second);
}

.ch:nth-child(5n + 4) .bar {
  --fill: var(--mixed);
}

.ch:nth-child(5n) .bar {
  --fill: color-mix(in oklch, var(--second), var(--third));
}

.ch:nth-child(5n + 1) .bar {
  --fill: color-mix(in oklch, var(--paint), var(--third));
}

body:not(.ended) .final,
.ended .foot-line .label {
  display: none;
}
`,
};

export const PREDICTION: ThemeHtml = {
  html: html`<div class="card pill">
  <div class="head"><b>{question}</b><span class="test">{test}</span>${icon("lock")}<i class="num hd">{time}</i></div>
  <div class="ch" each="outcome">
    <div class="bar"></div>${icon("check")}<b class="name">{name}</b><span class="num">{share}</span>
    <div class="points"><span>{points}</span><span>{people}</span></div>
  </div>
  <div class="foot-line"><span class="label">{label}</span><span>{points}</span></div>
  <div class="foot-line now"><span>{status}</span></div>
</div>`,
  css: css`${CARD()}${CHOICES}
.ch {
  padding-block: 3px 4px;
}

.bar {
  --fill: var(--colour);
}

.points {
  display: flex;
  flex-basis: 100%;
  justify-content: space-between;
  gap: 12px;
  font-size: 17px;
  line-height: 21px;
}

.points:not(:has(:not(:empty))) {
  display: none;
}

/* The time is at the top while there is any. */
.open .now,
.head .ic {
  display: none;
}

.locked .head .ic {
  display: block;
  color: var(--number);
}

.now {
  margin-top: 0;
  color: var(--number);
}
`,
};

export const HYPE_TRAIN: ThemeHtml = {
  html: html`<div class="card pill">
  <div class="level"><svg viewBox="0 0 112 92" preserveAspectRatio="none" aria-hidden="true"><path d="${BLOTS.counter}"></path></svg><small>Level</small><b class="hd">{level}</b></div>
  <div class="rest">
    <div class="head">
      <b class="hd">Hype Train</b><span class="tag with">Shared</span><span class="tag">{kind}</span><span class="test">{test}</span>
      <span class="time"><span class="num">{time}</span> left</span>
    </div>
    ${TUBE_HTML}
    <div class="foot-line"><span class="far one">{line}</span><span class="who"><span each="piece"><span class="piece">{words}</span> </span></span></div>
  </div>
</div>`,
  css: css`${CARD()}${TUBE}
.card {
  --least: 560px;
  --most: 640px;
  display: grid;
  grid-template-columns: auto minmax(0, 1fr);
  padding: 6px 12px 8px 0;
}

/* The level is a splash that is bigger than the card. */
.level {
  position: relative;
  display: grid;
  align-content: center;
  width: 114px;
  padding-right: 6px;
  text-align: center;
  color: ${inkOn("var(--third)")};
  text-shadow: none;
}

.level svg {
  position: absolute;
  top: calc(50% - 64px);
  left: -20px;
  width: 144px;
  height: 128px;
  fill: var(--third);
}

.level small {
  position: relative;
  font-size: 16px;
  font-weight: 900;
  line-height: 15px;
}

.level b {
  position: relative;
  font-size: 40px;
  line-height: 36px;
}

/* Over the drops of it. */
.rest {
  position: relative;
}

.head {
  flex-wrap: wrap;
  gap: 0 8px;
}

.head > :first-child {
  flex: none;
  font-size: 23px;
}

.time {
  margin-left: auto;
  font-size: 19px;
  white-space: nowrap;
}

.time:has(> .num:empty) {
  display: none;
}

.tag {
  flex: none;
  padding: 0 10px;
  font-size: 17px;
  line-height: 24px;
  color: ${inkOn("var(--second)")};
  background: var(--second);
  border-radius: 12px;
}

.tag:empty,
.with {
  display: none;
}

.shared .with {
  display: inline;
}

/* Clear of the drips. */
.tube {
  --fall: 14px;
}

.foot-line {
  flex-wrap: wrap;
  margin-top: 9px;
  font-size: 18px;
}

.foot-line:has(> .far:empty):not(:has(.piece)),
.who:not(:has(.piece)) {
  display: none;
}

.piece {
  display: inline-block;
  white-space: nowrap;
}

/* A new level is thrown on again and again, and the tube starts afresh. */
.level-up .fill,
.level-up .fill::after,
.level-up .drips i {
  transition: none;
}

.level-up .level svg {
  animation: up 0.5s cubic-bezier(0.2, 0.8, 0.2, 1) infinite alternate;
}

@keyframes up {
  to {
    transform: scale(1.18) rotate(8deg);
  }
}

/* A golden train: gold in the tube, and stars in the gold. */
.golden .tube {
  --wet: var(--third);
}

.golden .card::before {
  box-shadow: inset 0 0 0 4px var(--third);
}

.golden .tag:not(.with) {
  color: ${inkOn("var(--third)")};
  background: var(--third);
}
`,
};

/** What a giveaway and a heist share: rows of names under a tube with the time. */
const NAMES = css`
.card {
  --flow: 1s linear;
  --r: calc(var(--ss-corners) * 1.25);
  --least: 380px;
  --most: 440px;
  padding: 7px 10px 10px;
}

.top {
  display: flex;
  align-items: center;
  gap: 12px;
  padding: 0 8px;
  font-size: 18px;
  line-height: 24px;
  color: var(--quiet);
}

.top:not(:has(:not(:empty))) {
  display: none;
}

.heading {
  font-size: 27px;
  line-height: 1.15;
}

.head {
  min-height: 40px;
}

.head .num {
  font-size: 32px;
  line-height: 38px;
}

.last-call .head .num {
  animation: up 0.6s ease-in-out infinite alternate;
}

@keyframes up {
  to {
    transform: scale(1.12);
  }
}

.tube {
  --fall: 14px;
  margin: 2px 0 11px;
}

.last-call .tube {
  --wet: var(--third);
}

.row {
  display: flex;
  align-items: center;
  gap: 9px;
  min-height: 32px;
  position: relative;
  margin-top: 4px;
  padding: 0 14px 0 12px;
  background: var(--glass);
  border-radius: 16px;
}

.row .num {
  margin-left: auto;
}

/* A drop beside the one who has just come. */
.newest::before {
  content: "";
  flex: none;
  width: 14px;
  height: 14px;
  background: var(--third);
  border-radius: 50% 50% 50% 8%;
}

.row.new {
  animation: arrive 0.35s cubic-bezier(0.2, 1.5, 0.4, 1);
}

@keyframes arrive {
  from {
    opacity: 0;
    transform: scale(0.5);
  }
}

.foot-line {
  font-size: 18px;
}
`;

export const HEIST_CARD: ThemeHtml = {
  html: html`<div class="card pill">
  <div class="top"><span class="label">{label}</span></div>
  <div class="head"><b class="heading hd">{heading}</b><span class="num hd">{time}</span><span class="num hd">{amount}</span></div>
  ${TUBE_HTML}
  <div class="row" each="person">${icon("check")}${icon("cross")}<b class="one">{name}</b><span class="num">{amount}</span></div>
  <div class="row more">{more}</div>
  <div class="foot-line"><span>{crew}</span><span>{join}</span></div>
</div>`,
  css: css`${CARD()}${TUBE}${NAMES}
.ended :is(.tube, .foot-line),
.more:empty,
.row .ic {
  display: none;
}

.head .num {
  font-size: 27px;
}

.foot-line {
  flex-wrap: wrap;
  column-gap: 20px;
}

.won .check,
.lost .cross {
  display: block;
}

.won {
  color: #fff;
  background: ${deep("color-mix(in oklch, var(--second), var(--third))")};
}

/* Those who were caught. */
.lost {
  color: var(--quiet);
}

.lost .ic {
  color: oklch(from var(--paint) max(l, 0.7) c h);
}

.lost b {
  text-decoration: line-through;
}
`,
};

export const GIVEAWAY_CARD: ThemeHtml = {
  html: html`<div class="card pill">
  <div class="top"><span class="label">{label}</span><span class="test">{test}</span></div>
  <div class="head"><b class="heading hd">{heading}</b><span class="num hd clock">{time}</span><span class="num hd in">{count} in</span></div>
  ${TUBE_HTML}
  <div class="how"><span class="piece" each="piece">{words}</span></div>
  <div class="draw"><div class="near one">{before}</div><div class="pick one hd">{name}</div><div class="near one">{after}</div></div>
  <div class="won-by">
    <svg viewBox="80 60 830 260" preserveAspectRatio="none" aria-hidden="true"><path class="pool" d="${BLOTS.pool}"></path><path class="pool" d="M226 254h26v44a13 13 0 0 1-26 0zM626 262h30v54a15 15 0 0 1-30 0zM690 250h16v34a8 8 0 0 1-16 0z"></path></svg>
    <div class="winner hd outlined">{name}</div>
    <div class="wins">wins {prize}</div>
  </div>
  <div class="row" each="entry"><b class="one">{name}</b><span class="num">{ago}</span></div>
  <div class="foot-line">
    <span class="prize">{prize}</span>
    <span class="status">{status}</span>
    <span class="entered">{count} entered</span>
    <span class="who">{who}</span>
    <span class="claim">{time}</span>
  </div>
</div>`,
  css: css`${CARD()}${TUBE}${NAMES}${OUTLINED}
/* What each stage has of it. */
.in,
.how:not(:has(.piece)),
.tube,
.draw,
.won-by,
.won .head,
.won:not(.timed, .accepted) .foot-line,
.foot-line > *,
.foot-line:not(:has(.who:not(:empty))):not(:has(.entered)) {
  display: none;
}

.timed.open .tube,
:is(.closed, .drawing) .in,
.drawing .draw,
.won .won-by {
  display: block;
}

:is(.open, .on-wheel) .entered,
.open:not(.last-call) .who:not(:empty),
:is(.closed, .drawing, .won) .status:not(:empty),
.won.timed .claim {
  display: block;
}

.heading,
:is(.last-call, .closed, .drawing) .prize {
  display: -webkit-box;
  -webkit-box-orient: vertical;
  -webkit-line-clamp: 2;
  overflow: hidden;
  overflow-wrap: anywhere;
}

.long .heading {
  font-size: 23px;
}

.longer .heading {
  font-size: 20px;
}

/* How to enter is what has to be read from across the room. */
.how {
  padding: 1px 8px 5px;
  font-size: 24px;
  line-height: 34px;
  overflow-wrap: anywhere;
}

.how .piece {
  white-space: pre-wrap;
}

.how :is(.code, .reward) {
  display: inline-block;
  max-width: 100%;
  padding: 0 12px;
  line-height: 32px;
  color: ${inkOn("var(--second)")};
  background: var(--second);
  border-radius: 16px;
}

/* The names go by, and the one in the middle is on wet paint. */
.draw {
  text-align: center;
}

.near {
  height: 32px;
  padding: 0 14px;
  font-size: 20px;
  line-height: 32px;
  color: var(--quiet);
}

.pick {
  padding: 0 14px;
  font-size: 36px;
  line-height: 54px;
  color: #fff;
  background: ${deep("var(--paint)")};
  border-radius: 27px;
}

.long .pick {
  font-size: 31px;
}

.longer .pick {
  font-size: 26px;
}

.new .pick {
  animation: step 180ms ease-out;
}

@keyframes step {
  from {
    transform: translateY(-14px);
    opacity: 0.4;
  }
}

.landed .pick {
  color: ${inkOn("var(--third)")};
  background: var(--third);
  animation: up 0.6s ease-in-out infinite alternate;
}

/* The winner lies in a pool of paint. */
.won-by {
  position: relative;
  margin: 2px 0 4px;
  padding: 26px 44px 38px;
  text-align: center;
  color: oklch(from var(--paint) clamp(0.18, (0.66 - l) * 1000, 1) 0.09 290);
}

.won-by svg {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
  fill: var(--paint);
}

.won-by > div {
  position: relative;
}

.winner {
  --line: 3px;
  font-size: min(52px, 8.4cqw);
  line-height: 1.12;
  overflow-wrap: anywhere;
}

.long .winner {
  font-size: min(38px, 6.2cqw);
}

.longer .winner {
  font-size: min(27px, 4.6cqw);
}

.new .won-by svg {
  animation: thrown 0.6s cubic-bezier(0.2, 1.5, 0.4, 1) backwards;
}

.new .won-by > div {
  animation: thrown 0.4s cubic-bezier(0.2, 1.5, 0.4, 1) 0.25s backwards;
}

@keyframes thrown {
  from {
    opacity: 0;
    transform: scale(0.3);
  }
}

.wins {
  margin-top: 2px;
  font-size: 22px;
  overflow-wrap: anywhere;
}

.long-prize .wins {
  font-size: 20px;
}

.longer-prize .wins {
  font-size: 18px;
}

.foot-line > * {
  min-width: 0;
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

.accepted .foot-line {
  justify-content: center;
}

.claim {
  color: var(--number);
}
`,
};
