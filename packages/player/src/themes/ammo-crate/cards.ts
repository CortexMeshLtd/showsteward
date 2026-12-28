/** The cards that come and go: a poll, a prediction, the hype train, a giveaway and a heist. */
import { icon } from "../shooter-icons.js";
import { css, html, type ThemeHtml } from "../theme-html.js";
import { BELT, BELT_HTML, box, COMES, PLATE, STRIPES, WORDS } from "./parts.js";

/** A plate with what it is about, over dark rows. */
const CARD = (side = "var(--ss-side)"): string => css`${box(side)}${PLATE}${WORDS}${COMES}
body {
  align-items: flex-start;
}

.card {
  width: fit-content;
  min-width: min(100%, var(--least));
  max-width: min(100%, var(--most));
}

.head {
  display: flex;
  align-items: center;
  gap: 12px;
  padding: 3px 12px;
}

.head > :first-child {
  flex: 1;
  min-width: 0;
  overflow-wrap: anywhere;
}

.foot-line {
  display: flex;
  justify-content: space-between;
  gap: 0 12px;
  margin-top: 3px;
  padding: 0 12px;
  font-size: 17px;
  line-height: 24px;
  background: var(--dark);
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
  margin-top: 3px;
  padding: 3px 12px;
  color: color-mix(in srgb, var(--ss-fill-top) 18%, #fff);
  background: var(--dark);
}

.ch > * {
  position: relative;
}

.ch .bar {
  position: absolute;
  inset: 0;
  background: repeating-linear-gradient(115deg, var(--fill) 0 12px, color-mix(in srgb, var(--fill) 87%, #000) 12px 24px);
  clip-path: inset(0 calc(100% - var(--percent) * 1%) 0 0);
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

/* The one that won is a plate of its own, with a tick. */
.won {
  color: var(--ss-card-text);
  background: linear-gradient(var(--ss-fill-top), var(--ss-fill-bottom));
}

.won .bar {
  --fill: var(--brass) !important;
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
  html: html`<div class="card">
  <div class="plate head"><b>{question}</b><span class="test">{test}</span><i class="num st">{time}</i></div>
  <div class="ch" each="choice"><div class="bar"></div>${icon("check")}<b class="name">{name}</b><span class="num">{share}</span></div>
  <div class="foot-line"><span class="label">{label}</span><span class="final">{status}</span><span>{votes}</span></div>
</div>`,
  css: css`${CARD()}${CHOICES}
.bar {
  --fill: var(--paint);
}

body:not(.ended) .final,
.ended .foot-line .label {
  display: none;
}
`,
};

export const PREDICTION: ThemeHtml = {
  html: html`<div class="card">
  <div class="plate head"><b>{question}</b><span class="test">{test}</span>${icon("lock")}<i class="num st">{time}</i></div>
  <div class="ch" each="outcome">
    <div class="bar"></div>${icon("check")}<b class="name">{name}</b><span class="num">{share}</span>
    <div class="on"><span>{points}</span><span>{people}</span></div>
  </div>
  <div class="foot-line"><span class="label">{label}</span><span>{points}</span></div>
  <div class="foot-line now"><span>{status}</span></div>
</div>`,
  css: css`${CARD()}${CHOICES}
.bar {
  --fill: oklch(from var(--colour) min(l, 0.5) c h);
}

.on {
  display: flex;
  flex-basis: 100%;
  justify-content: space-between;
  gap: 12px;
  font-size: 17px;
  line-height: 22px;
}

.on:not(:has(:not(:empty))) {
  display: none;
}

/* The time is at the top while there is any. */
.open .now,
.head .ic {
  display: none;
}

.locked .head .ic {
  display: block;
}

.now {
  color: var(--brass-light);
}
`,
};

export const HYPE_TRAIN: ThemeHtml = {
  html: html`<div class="card">
  <div class="level"><small>Level</small><b class="st">{level}</b></div>
  <div class="rest">
    <div class="plate head">
      <b class="st">Hype Train</b><span class="tag with">Shared</span><span class="tag">{kind}</span><span class="test">{test}</span>
      <span class="time"><span class="num">{time}</span> left</span>
    </div>
    ${BELT_HTML}
  </div>
  <div class="foot-line"><span class="far one">{line}</span><span class="who"><span each="piece"><span class="piece">{words}</span> </span></span></div>
</div>`,
  css: css`${CARD()}${BELT}
.card {
  --least: 560px;
  --most: 640px;
  display: grid;
  grid-template-columns: auto minmax(0, 1fr);
}

.level {
  display: grid;
  align-content: center;
  min-width: 76px;
  padding: 0 12px;
  text-align: center;
  color: var(--brass-light);
  background: var(--tab);
}

.level small {
  font-size: 16px;
  line-height: 16px;
  color: var(--on-tab);
}

.level b {
  font-size: 42px;
  line-height: 40px;
}

.head {
  --corner: 0px;
  flex-wrap: wrap;
  row-gap: 0;
  min-height: 34px;
}

.head > :first-child {
  flex: none;
}

.belt {
  height: 32px;
  padding-block: 6px;
}

.fill {
  top: 6px;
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
  padding: 0 8px;
  font-size: 17px;
  line-height: 22px;
  color: var(--on-tab);
  background: var(--tab);
}

.tag:empty,
.with {
  display: none;
}

.shared .with {
  display: inline;
}

.foot-line {
  grid-column: 1 / -1;
  flex-wrap: wrap;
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

/* A new level: the number is stamped again and again, and the belt starts afresh. */
.level-up .fill {
  transition: none;
}

.level-up .level {
  color: var(--tab);
  background: var(--brass);
}

.level-up .level small {
  color: inherit;
}

.level-up .level b {
  animation: up 0.5s cubic-bezier(0.2, 0.8, 0.2, 1) infinite alternate;
}

@keyframes up {
  to {
    transform: scale(1.14);
  }
}

/* A golden train is brass all over. */
.golden .head::before {
  background: linear-gradient(100deg, var(--brass-light), var(--brass) 40%, color-mix(in srgb, var(--brass-light), #fff 40%) 52%, var(--brass) 64%, var(--brass-light));
}

.golden .head {
  color: var(--tab);
}

.golden .fill::after {
  background: repeating-linear-gradient(90deg, #fff3c4 0 11px, transparent 11px 16px);
}
`,
};

/** What a giveaway and a heist share: rows of names under a plate with the time. */
const NAMES = css`
.card {
  --least: 380px;
  --most: 440px;
}

/* A tab over the plate. */
.top {
  display: flex;
  align-items: center;
  gap: 12px;
  width: fit-content;
  max-width: 100%;
  padding: 0 12px;
  font-size: 18px;
  line-height: 28px;
  background: var(--tab);
}

.top:not(:has(:not(:empty))) {
  display: none;
}

.plate.head {
  --cut: polygon(0 0, calc(100% - var(--corner)) 0, 100% var(--corner), 100% 100%, 0 100%);
  min-height: 44px;
}

.heading {
  font-size: 26px;
  line-height: 1.15;
  text-transform: uppercase;
}

.head .num {
  font-size: 32px;
  line-height: 38px;
}

.last-call .head::before {
  background: var(--brass);
}

.last-call .head {
  color: var(--tab);
}

.last-call .head .num {
  animation: up 0.6s ease-in-out infinite alternate;
}

@keyframes up {
  to {
    transform: scale(1.1);
  }
}

.fill {
  transition: clip-path 1s linear;
}

.row {
  display: flex;
  align-items: center;
  gap: 9px;
  min-height: 32px;
  margin-top: 3px;
  padding: 0 12px 0 8px;
  background: var(--dark);
  border-left: 5px solid var(--ss-fill-top);
}

.row .num {
  margin-left: auto;
  color: var(--brass-light);
}

.newest {
  border-left-color: var(--brass);
}

.row.new {
  animation: arrive 0.35s cubic-bezier(0.2, 0.9, 0.3, 1);
}

@keyframes arrive {
  0% {
    opacity: 0;
    transform: translateX(-30px);
  }

  60% {
    opacity: 1;
    transform: translateX(4px);
  }
}

.foot-line {
  padding-block: 2px;
  font-size: 18px;
}
`;

export const HEIST_CARD: ThemeHtml = {
  html: html`<div class="card">
  <div class="top"><span class="label">{label}</span></div>
  <div class="plate head"><b class="heading st">{heading}</b><span class="num st">{time}</span><span class="num st">{amount}</span></div>
  ${BELT_HTML}
  <div class="row" each="person">${icon("check")}${icon("cross")}<b class="one">{name}</b><span class="num">{amount}</span></div>
  <div class="row more">{more}</div>
  <div class="foot-line"><span>{crew}</span><span>{join}</span></div>
</div>`,
  css: css`${CARD()}${BELT}${NAMES}
.ended :is(.belt, .foot-line),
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

.won .ic {
  color: var(--brass-light);
}

/* Those who were caught. */
.lost {
  color: color-mix(in srgb, var(--on-tab) 68%, var(--tab));
  border-left-color: var(--paint);
}

.lost .num {
  color: inherit;
}

.lost b {
  text-decoration: line-through;
}
`,
};

export const GIVEAWAY_CARD: ThemeHtml = {
  html: html`<div class="card">
  <div class="top"><span class="label">{label}</span><span class="test">{test}</span></div>
  <div class="plate head"><b class="heading st">{heading}</b><span class="num st clock">{time}</span><span class="num st in">{count} in</span></div>
  ${BELT_HTML}
  <div class="how"><span class="piece" each="piece">{words}</span></div>
  <div class="draw"><div class="near one">{before}</div><div class="pick one">{name}</div><div class="near one">{after}</div></div>
  <div class="crate plate"><div class="winner st">{name}</div><div class="wins">wins {prize}</div></div>
  <div class="stripes"></div>
  <div class="row" each="entry"><b class="one">{name}</b><span class="num">{ago}</span></div>
  <div class="foot-line">
    <span class="prize">{prize}</span>
    <span class="status">{status}</span>
    <span class="entered">{count} entered</span>
    <span class="who">{who}</span>
    <span class="claim">{time}</span>
  </div>
</div>`,
  css: css`${CARD()}${BELT}${NAMES}
/* What each stage has of it. */
.in,
.how:not(:has(.piece)),
.belt,
.draw,
.crate,
.stripes,
.won .head,
.won:not(.timed, .accepted) .foot-line,
.foot-line > *,
.foot-line:not(:has(.who:not(:empty))):not(:has(.entered)) {
  display: none;
}

.timed.open .belt,
:is(.closed, .drawing) .in,
.drawing .draw,
.won :is(.crate, .stripes) {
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
  font-size: 22px;
}

.longer .heading {
  font-size: 19px;
}

/* How to enter is what has to be read from across the room. */
.how {
  padding: 7px 12px 8px;
  font-size: 24px;
  background: var(--dark);
  overflow-wrap: anywhere;
}

.how .piece {
  white-space: pre-wrap;
}

.how :is(.code, .reward) {
  display: inline-block;
  max-width: 100%;
  padding: 0 8px;
  color: var(--tab);
  background: var(--brass);
}

/* The names go by in a slot, and the one in the middle is on the plate. */
.draw {
  padding: 6px 0;
  text-align: center;
  background: var(--dark);
}

.near {
  height: 32px;
  padding: 0 14px;
  font-size: 20px;
  line-height: 32px;
  color: color-mix(in srgb, var(--on-tab) 62%, var(--tab));
}

.pick {
  padding: 0 14px;
  font-size: 34px;
  line-height: 50px;
  color: var(--ss-card-text);
  background: linear-gradient(var(--ss-fill-top), var(--ss-fill-bottom));
}

.long .pick {
  font-size: 30px;
}

.longer .pick {
  font-size: 25px;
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
  color: var(--tab);
  background: var(--brass);
  animation: up 0.6s ease-in-out infinite alternate;
}

/* The winner, sprayed on a plate of their own. */
.crate {
  padding: 12px 20px 12px;
  text-align: center;
}

.winner {
  font-size: min(50px, 10.5cqw);
  line-height: 1.12;
  text-transform: uppercase;
  overflow-wrap: anywhere;
}

.long .winner {
  font-size: min(38px, 7.6cqw);
}

.longer .winner {
  font-size: min(26px, 5.4cqw);
}

.new .winner {
  animation: spray 0.6s ease-out backwards;
}

@keyframes spray {
  from {
    clip-path: inset(0 100% 0 0);
  }

  to {
    clip-path: inset(0 -5% 0 0);
  }
}

.wins {
  margin-top: 2px;
  font-size: 23px;
  color: var(--paint-words);
  overflow-wrap: anywhere;
}

.long-prize .wins {
  font-size: 21px;
}

.longer-prize .wins {
  font-size: 19px;
}

.stripes {
  height: 12px;
  background: ${STRIPES};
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
  color: var(--brass-light);
}
`,
};
