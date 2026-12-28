/** The giveaway and the heist: large words with a time, a bar that runs down, and a line for everybody in it. */
import { css, html, type ThemeHtml } from "../theme-html.js";
import { CUT_OUT, inkOn, NOISE, slipped, TAPE, TEST, TRACK, TUBE } from "./parts.js";
import { HELD } from "./polls.js";

const NAMES = css`${TAPE}${HELD}${TRACK}${TUBE}${NOISE}
.card {
  width: 440px;
  padding: 4px 14px 9px;
}

.lb {
  display: block;
  overflow: hidden;
  line-height: 26px;
  text-overflow: ellipsis;
  text-transform: uppercase;
}

.head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 14px;
}

.heading {
  min-width: 0;
  font-size: 38px;
  line-height: 36px;
}

.time {
  flex: none;
  font-size: 46px;
  line-height: 44px;
  font-variant-numeric: tabular-nums;
  white-space: nowrap;
  color: var(--ss-accent);
}

.time:empty {
  display: none;
}

.last-call .time {
  animation: blink 1s steps(2) infinite;
}

@keyframes blink {
  50% {
    opacity: 0.35;
  }
}

.track {
  margin: 5px 0 3px;
}

.last-call .track {
  --fill: var(--ss-x-second);
}

.rows {
  margin-top: 5px;
}

.rows:not(:has(.one)) {
  display: none;
}

.row {
  display: flex;
  gap: 10px;
  margin: 0 -14px;
  padding: 0 14px;
  line-height: 29px;
}

.sign {
  flex: none;
  width: 11px;
  color: var(--ss-x-second);
}

.sign::before {
  content: "+";
}

.amount {
  flex: none;
  margin-left: auto;
  font-variant-numeric: tabular-nums;
  white-space: nowrap;
}

.newest {
  background: color-mix(in srgb, var(--ss-card-text) 14%, transparent);
}

.row.new {
  animation: type 0.4s steps(14) backwards;
}

@keyframes type {
  from {
    clip-path: inset(0 100% 0 0);
  }

  to {
    clip-path: inset(0);
  }
}

.foot {
  display: flex;
  flex-wrap: wrap;
  justify-content: space-between;
  gap: 0 14px;
  margin-top: 4px;
  font-size: 22px;
  line-height: 25px;
  color: color-mix(in srgb, var(--ss-card-text) 84%, #000);
}

.foot > :empty {
  display: none;
}
`;

export const GIVEAWAY_CARD: ThemeHtml = {
  html: html`<div class="card bk">
  <div class="noise"></div>
  <div class="top"><div class="lb">{label}</div><span class="test">{test}</span></div>
  <div class="head"><div class="heading">{heading}</div><div class="time">{time}</div><div class="time in">{count} in</div></div>
  <div class="how"><span class="piece" each="piece">{words}</span></div>
  <div class="track"><div class="fill"></div></div>
  <div class="draw"><div class="near">{before}</div><div class="pick">{name}</div><div class="near">{after}</div></div>
  <div class="winner">{name}</div>
  <div class="wins">wins {prize}</div>
  <div class="rows"><div class="row" each="entry"><i class="sign"></i><b class="one">{name}</b><span class="amount">{ago}</span></div></div>
  <div class="foot">
    <span class="prize">{prize}</span>
    <span class="status">{status}</span>
    <span class="entered">{count} entered</span>
    <span class="who">{who}</span>
    <span class="claim">{time}</span>
  </div>
</div>`,
  css: css`${NAMES}${TEST}
/* What each stage has of it. */
.in,
.how:not(:has(.piece)),
.card > .noise,
.track,
.draw,
.winner,
.wins,
.won .head,
.won:not(.timed, .accepted) .foot,
.foot > * {
  display: none;
}

.timed.open .track,
:is(.closed, .drawing) .in,
.drawing .draw,
.won :is(.winner, .wins, .noise) {
  display: block;
}

:is(.open, .on-wheel) .entered,
.open:not(.last-call) .who:not(:empty),
:is(.closed, .drawing, .won) .status,
:is(.last-call, .closed, .drawing) .prize,
.won.timed .claim {
  display: block;
}

.top {
  display: flex;
  align-items: center;
  gap: 10px;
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
  font-size: 32px;
  line-height: 31px;
}

.open.longer .heading {
  font-size: 26px;
  line-height: 26px;
}

.in {
  font-size: 32px;
}

.how {
  margin-top: 4px;
  font-size: 30px;
  line-height: 32px;
  overflow-wrap: anywhere;
}

.piece {
  white-space: pre-wrap;
}

/* What is typed in chat is cut out of a bright bar. */
.code {
  padding: 0 7px;
  background: var(--ss-accent);
${CUT_OUT}
}

.reward {
  color: var(--ss-accent);
}

/* The tape is wound through the names, and stops on one. */
.draw {
  margin: 6px -14px 2px;
  text-align: center;
}

.near,
.pick {
  overflow: hidden;
  padding: 0 14px;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.near {
  min-height: 32px;
  line-height: 32px;
  opacity: 0.6;
}

.pick {
  font-size: 50px;
  line-height: 52px;
  background: color-mix(in srgb, var(--ss-card-text) 14%, transparent);
  text-shadow: ${slipped(2)};
}

.long .pick {
  font-size: 42px;
}

.longer .pick {
  font-size: 34px;
}

.new .pick {
  animation: step 0.18s steps(3);
}

@keyframes step {
  from {
    transform: translateY(-0.4em);
  }
}

.landed .pick {
  background: var(--ss-accent);
${CUT_OUT}
}

/* The winner is on the blue screen, between two torn lines. */
/* A name in a wide font makes the card wider, before it goes over two lines. */
.won .card {
  width: fit-content;
  min-width: min(440px, 100%);
  padding: 34px 16px 32px;
}

.won .bk::before {
  background: repeating-linear-gradient(0deg, #00000038 0 2px, transparent 2px 5px), var(--ss-x-screen);
}

.won .card,
.won .card * {
  color: ${inkOn("var(--ss-x-screen)")};
}

.noise {
  position: absolute;
  top: 4px;
  right: 0;
  left: 0;
}

.winner {
  font-size: 74px;
  line-height: 74px;
  text-shadow: ${slipped(2.5, 70)};
  overflow-wrap: anywhere;
}

.long .winner {
  font-size: 58px;
  line-height: 60px;
}

.longer .winner {
  font-size: 38px;
  line-height: 44px;
}

.new .winner {
  animation: slip 0.6s steps(6) 2;
}

@keyframes slip {
  20% {
    transform: translateX(-9px);
  }

  40% {
    transform: translateX(7px);
  }

  60% {
    transform: translateX(-4px);
  }
}

.wins {
  font-size: 30px;
  line-height: 32px;
  overflow-wrap: anywhere;
}

.longer-prize .wins {
  font-size: 26px;
  line-height: 27px;
}

.won .foot {
  margin-top: 8px;
  font-size: 26px;
}

.foot > * {
  min-width: 0;
}

.who,
.last-call .entered,
:is(.closed, .drawing) .status,
.claim {
  margin-left: auto;
}

/* The names spin on the Wheel, and the card steps aside: a small one at the side of its box. */
.on-wheel {
  justify-content: flex-end;
}

.on-wheel .card {
  width: 360px;
}
`,
};

export const HEIST_CARD: ThemeHtml = {
  html: html`<div class="card bk">
  <div class="lb">{label}</div>
  <div class="head"><div class="heading">{heading}</div><div class="time">{time}</div><div class="time took">{amount}</div></div>
  <div class="track"><div class="fill"></div></div>
  <div class="rows">
    <div class="row" each="person"><i class="sign"></i><b class="one">{name}</b><span class="amount">{amount}</span></div>
    <div class="row more">{more}</div>
  </div>
  <div class="foot"><span>{crew}</span><span>{join}</span></div>
</div>`,
  css: css`${NAMES}
.took {
  font-size: 32px;
}

.ended .head {
  flex-wrap: wrap;
}

.ended :is(.track, .foot),
.more:empty {
  display: none;
}

.more {
  color: color-mix(in srgb, var(--ss-card-text) 84%, #000);
}

/* Those who got away, and those who were caught, crossed out. */
.won :is(.sign, .amount) {
  color: var(--ss-accent);
}

.lost > * {
  opacity: 0.7;
}

.lost .one {
  text-decoration: line-through;
}

.lost .sign::before {
  content: "x";
}
`,
};
