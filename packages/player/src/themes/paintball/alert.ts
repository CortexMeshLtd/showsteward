/** The alerts: a pool of wet paint that hits the screen after two splashes. And the small one for a sound. */
import { icon, outlineOf, type ShooterIcon } from "../shooter-icons.js";
import { css, html, type ThemeHtml } from "../theme-html.js";
import { WISH, wish } from "../wish.js";
import { BLOTS } from "./blots.js";
import { box, inkOn, OUTLINED, PILL, splash, SPLASH, WORDS } from "./parts.js";

/** Where the drops land round the pool: x, y, half its width, and its paint. */
const DROPS = [
  [24, 40, 20, "p"],
  [926, 34, 26, "s"],
  [948, 328, 12, "p"],
  [40, 330, 22, "t"],
  [12, 284, 9, "s"],
  [480, 20, 16, "t"],
  [520, 344, 14, "s"],
  [350, 16, 9, "p"],
] as const;
/** The drops say what sort of alert it is: hearts for a follower, arrows for a raid, and so on. */
const drops = (kind: ShooterIcon): string =>
  html`<g class="drops ${kind}">${DROPS.map(([x, y, r, paint]) => {
    const size = Math.max(r, 13) / 9.5;
    return `<path class="${paint}" fill-rule="evenodd" transform="translate(${(x - 12 * size).toFixed(1)} ${(y - 12 * size).toFixed(1)}) scale(${size.toFixed(2)})" d="${outlineOf(kind)}"></path>`;
  }).join("")}</g>`;

export const ALERT: ThemeHtml = {
  html: html`<div class="card">
  <svg class="thrown" viewBox="0 0 960 360" width="960" height="360" aria-hidden="true">
    <g class="more"><path transform="translate(700 -36)" d="${BLOTS.left}"></path><path transform="translate(-690 16)" d="${BLOTS.right}"></path></g>
    <path class="hit-1" d="${BLOTS.left}"></path>
    <path class="hit-2" d="${BLOTS.right}"></path>
    <g class="hit-3">
      <path class="rim" transform="translate(19 12) scale(.96 .93)" d="${BLOTS.rim}"></path>
      <path class="pool" transform="translate(19 12) scale(.96 .93)" d="${BLOTS.pool}"></path>
      <path class="pool" d="M226 254h26v64a13 13 0 0 1-26 0zM318 266h18v36a9 9 0 0 1-18 0zM626 262h30v74a15 15 0 0 1-30 0zM690 250h16v34a8 8 0 0 1-16 0z"></path>
      <path class="shine" d="M180 130C204 114 234 116 262 116M744 124C770 122 794 126 808 138"></path>
    </g>
    <g class="drops plain">${DROPS.map(([x, y, r, paint]) => `<circle class="${paint}" cx="${x}" cy="${y}" r="${r}"></circle>`).join("")}</g>
    ${(["follow", "gift", "cheer", "raid", "donation", "sub"] as const).map(drops).join("\n    ")}
  </svg>
  <div class="main hd"><span data-fit dir="auto">{main}</span></div>
  <div class="missed"><div class="column" each="missed"><b class="amount hd outlined" data-fit>{amount}</b><span>{what}</span></div></div>
  ${wish(icon("gift"))}
  <div class="title hd outlined"><span data-fit dir="auto">{title}</span></div>
  <div class="second" data-fit dir="auto">{second}</div>
</div>`,
  css: css`${box("center")}${WORDS}${OUTLINED}${WISH}
html,
body {
  overflow: visible;
}

body {
  display: grid;
  padding: 0;
}

.at-top {
  align-content: start;
}

.at-right {
  justify-content: end;
}

/* Bigger words make all of it bigger, as far as there is room for it. */
.card {
  --most: calc(var(--room, 1400) / 960);
  --z: min(var(--ss-size), 1.4, max(1, var(--most)));
  --t: min(1.2, var(--ss-size) / var(--z));
  --pool: var(--paint);
  --one: var(--second);
  --two: var(--third);
  zoom: var(--z);
  width: 960px;
  max-width: none;
  height: 360px;
  text-align: center;
  text-shadow: none;
  color: ${inkOn("var(--pool)")};
}

/* Bits and money are in the third paint, gifts and rewards in the second, and a raid in two that ran into each other. */
:is(.cheer, .power-up, .badge, .donation, .membership, .commission, .jackpot) .card {
  --pool: var(--third);
  --one: var(--paint);
  --two: var(--second);
}

:is(.gift, .chat-gift, .wishlist-gift, .forward, .order, .reward, .twitch-reward) .card {
  --pool: var(--second);
  --one: var(--third);
  --two: var(--paint);
}

:is(.raid, .hype) .card {
  --pool: var(--mixed);
}

.counts-down {
  font-variant-numeric: tabular-nums;
}

.thrown {
  position: absolute;
  inset: 0;
  overflow: visible;
}

.hit-1 {
  fill: var(--one);
}

.hit-2 {
  fill: var(--two);
}

.rim {
  fill: var(--ss-fill-top);
}

.pool {
  fill: var(--pool);
}

.shine {
  fill: none;
  stroke: #fff;
  stroke-width: 11;
  stroke-linecap: round;
  opacity: calc(var(--ss-x-shine) * 0.0115);
}

.p {
  fill: var(--paint);
}

.s {
  fill: var(--second);
}

.t {
  fill: var(--third);
}

/* Which drops: round ones, unless its sort has its own. */
.drops,
.more {
  display: none;
}

body:not(.follow, .gift, .chat-gift, .wishlist-gift, .cheer, .power-up, .raid, .donation, .jackpot, .streak, .mod) .plain,
.follow .drops.follow,
:is(.gift, .chat-gift, .wishlist-gift) .drops.gift,
:is(.cheer, .power-up) .drops.cheer,
.raid .drops.raid,
:is(.donation, .jackpot) .drops.donation,
:is(.streak, .mod) .drops.sub {
  display: block;
}

/* A big one has two splashes more, and its drops jump about. */
.more {
  fill: color-mix(in oklch, var(--one), var(--two));
}

.big .more {
  display: block;
}

.big.on-show .drops {
  animation: jump 0.45s ease-in-out infinite alternate;
}

@keyframes jump {
  to {
    transform: scale(1.035);
  }
}

.card > div {
  position: absolute;
  right: 146px;
  left: 146px;
}

.card span[data-fit] {
  display: block;
  white-space: nowrap;
}

[data-cut] {
  overflow: hidden;
  text-overflow: ellipsis;
}

.main {
  top: 86px;
  font-size: calc(32px * var(--t));
  line-height: 40px;
}

.main span {
  max-width: 560px;
  margin: 0 auto;
  font-size: calc(1em * var(--fit, 1));
}

.title {
  --line: 4px;
  top: 118px;
  font-size: calc(96px * var(--t));
  line-height: 104px;
}

/* The cut must leave the line round the letters. */
.title span {
  margin: 0 -14px;
  padding: 0 14px;
  font-size: calc(1em * var(--fit, 1));
}

.card > .second {
  top: 221px;
  right: 128px;
  left: 128px;
  font: 800 calc(27px * var(--t)) / 36px var(--ss-font);
  white-space: nowrap;
  color: oklch(from var(--pool) clamp(0.2, (0.66 - l) * 1000, 1) 0.09 290);
}

/* With more than one line can hold, two smaller ones: --fit is only under 1 where it didn't fit. */
.card > .second[style*="--fit: 0"] {
  display: -webkit-box;
  -webkit-box-orient: vertical;
  -webkit-line-clamp: 2;
  overflow: hidden;
  font-size: 22px;
  line-height: 25px;
  white-space: normal;
  overflow-wrap: anywhere;
}

/* Nothing was written: the name is in the middle of the pool. */
.card:has(> .second:empty) :is(.main, .title) {
  margin-top: 14px;
}

/* A Wishlist gift: what it is, stuck in the wet paint. */
.wishlist-gift .card > .wish {
  top: 98px;
  right: auto;
  left: 138px;
  width: 158px;
  height: 158px;
  border: 7px solid var(--ss-fill-top);
  border-radius: 34px;
  color: ${inkOn("var(--third)")};
  background: var(--third);
  rotate: -3deg;
}

.wishlist-gift .card > :is(.main, .title, .second) {
  right: 128px;
  left: 322px;
  text-align: left;
}

.wishlist-gift .main span {
  margin: 0;
}

/* The Catch-up counts instead of a name. */
.missed {
  top: 126px;
  display: flex;
  justify-content: center;
}

.missed:empty,
.missed:not(:empty) + .title {
  display: none;
}

.column {
  flex: 1 1 0;
  min-width: 0;
  max-width: 170px;
}

.amount {
  --line: 3px;
  display: block;
  font-size: calc(62px * var(--t) * var(--fit, 1));
  line-height: 64px;
  white-space: nowrap;
}

.column > span {
  display: block;
  font-size: 22px;
  line-height: 28px;
  white-space: nowrap;
}

/* Three hits, one after another. */
:is(.hit-1, .hit-2, .hit-3, .more path) {
  transform-box: fill-box;
  transform-origin: center;
}

.coming-in .hit-1 {
  animation: splat var(--alert-in) cubic-bezier(0.2, 1.5, 0.4, 1) both;
}

.coming-in .hit-2 {
  animation: splat calc(var(--alert-in) * 0.85) cubic-bezier(0.2, 1.5, 0.4, 1) calc(var(--alert-in) * 0.15) both;
}

.coming-in .hit-3 {
  animation: splat calc(var(--alert-in) * 0.7) cubic-bezier(0.2, 1.5, 0.4, 1) calc(var(--alert-in) * 0.3) both;
}

.drops,
.more {
  transform-origin: 480px 180px;
}

.coming-in :is(.drops, .more) {
  animation: fly var(--alert-in) ease-out both;
}

.coming-in .card > div {
  animation: pop var(--alert-in) ease-out both;
}

.going-out .card {
  animation: run var(--alert-out) ease-in both;
}

@keyframes splat {
  from {
    transform: scale(0);
  }
}

@keyframes fly {
  0%,
  30% {
    transform: scale(0.1);
  }
}

@keyframes pop {
  0%,
  55% {
    opacity: 0;
    transform: scale(0.6);
  }
}

@keyframes run {
  to {
    opacity: 0;
    transform: translateY(120px) scaleY(1.4);
  }
}
`,
};

export const SOUND_ALERT: ThemeHtml = {
  html: html`<div class="card pill">${splash("heart", "volume")}<div class="line"><span class="piece" each="piece">{words}</span></div></div>`,
  css: css`${box()}${PILL}${WORDS}${SPLASH}
body {
  display: grid;
}

.card {
  --r: calc(var(--ss-corners) * 1.3);
  display: flex;
  margin-left: 20px;
  padding: 0 22px 0 42px;
  font-size: 25px;
  animation: come 0.35s cubic-bezier(0.2, 1.5, 0.4, 1);
}

@keyframes come {
  from {
    opacity: 0;
    transform: scale(0.4);
  }
}

.sp {
  --on: var(--second);
  position: absolute;
  top: calc(50% - 36px);
  left: -26px;
  width: 72px;
  height: 72px;
}

.sp .ic {
  width: 25px;
  height: 25px;
}

.line {
  display: flex;
  min-width: 0;
  line-height: 46px;
  white-space: pre;
}

.piece {
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
}

.piece.name {
  flex-shrink: 1000;
}

.piece.sound {
  flex: none;
  font-family: var(--ss-x-big);
  color: var(--number);
}
`,
};
