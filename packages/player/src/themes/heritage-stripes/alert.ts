/**
 * The alert: a door of cream paint of 960 x 360. A small coupé tows the three stripes across it, and drives off with the lot.
 * The number is on the round door plate, and each kind of alert has a badge or something behind the car to tell it by.
 */
import { css, html, type ThemeHtml } from "../theme-html.js";
import { WISH, wish } from "../wish.js";
import { ICONS, iconCss } from "./icons.js";
import { CAR, CAR_COLOURS, COLOURS } from "./parts.js";

const car = (kind: string, x: number, y: number, size: number): string =>
  html`<g class="${kind}"><g transform="translate(${x} ${y}) scale(${size})">${CAR}</g></g>`;

export const ALERT: ThemeHtml = {
  html: html`<div class="way">
<div class="liv">
  <svg viewBox="0 0 960 360" width="960" height="360" aria-hidden="true">
    <g class="str"><path class="s1" d="M-20 263H560Q700 263 760 180T960 30"></path><path class="s2" d="M-20 285H568Q714 285 777 194T980 48"></path><path class="s3" d="M-20 307H576Q728 307 794 208T1000 66"></path></g>
    <g class="door"><circle class="rim" cx="826" cy="136" r="96"></circle><g class="turn"><circle class="r1" cx="826" cy="136" r="92"></circle><circle class="r2" cx="826" cy="136" r="92"></circle><circle class="r3" cx="826" cy="136" r="92"></circle></g><circle class="plate" cx="826" cy="136" r="88"></circle></g>
    ${car("cp more m3", 264, 292, 1.2)}${car("cp more m2", 395, 288, 1.3)}${car("cp more m1", 540, 282, 1.5)}
    <g class="cp">
      <g class="box"><path class="b1" d="M790 238h58v30h-58z"></path><path class="b2" d="M813 238h12v30h-12zM819 238c-6-14-22-12-20-4 1 4 12 4 20 4 8 0 19 0 20-4 2-8-14-10-20 4z"></path></g>
      <g transform="translate(700 262) scale(2.1)">${CAR}</g>
    </g>
    <path class="dashes" d="M0 346H960"></path>
  </svg>
  <div class="no fu"><span class="count" data-fit>{number}</span></div>
  <div class="sign">${ICONS}</div>
  ${wish(ICONS)}
  <div class="main"><span data-fit dir="auto">{main}</span></div>
  <div class="missed"><div class="column" each="missed"><b class="fu amount" data-fit>{amount}</b><span class="what">{what}</span></div></div>
  <div class="title fu"><span data-fit dir="auto">{title}</span></div>
  <div class="second"><span dir="auto">{second}</span></div>
</div>
</div>`,
  css: css`${COLOURS}${CAR_COLOURS}${iconCss("100%")}${WISH}
html,
body {
  overflow: visible;
}

.at-top {
  align-content: start;
}

.at-right {
  justify-content: end;
}

/* Everything on it is for a door of this size: the text size makes the whole of it larger, as far as there is room. */
.way {
  width: 960px;
  height: 360px;
  border-radius: var(--ss-corners) 0;
  box-shadow: var(--ss-shadow);
  zoom: min(var(--ss-size), max(1, var(--room, 960) / 960));
}

.liv {
  position: relative;
  width: 960px;
  height: 360px;
  overflow: hidden;
  border: var(--ss-border);
  border-radius: var(--ss-corners) 0;
  font: italic 600 36px/48px var(--ss-font);
  color: var(--ink);
  text-shadow: var(--ss-text-shadow);
}

.liv::before {
  content: "";
  position: absolute;
  inset: 0;
  background: var(--ss-card);
  opacity: var(--ss-card-opacity);
}

.liv > * {
  position: absolute;
  left: 44px;
}

.liv > svg {
  top: 0;
  left: 0;
}

.str path {
  fill: none;
  stroke: var(--one);
  stroke-width: 22;
}

.str .s2 {
  stroke: var(--two);
}

.str .s3 {
  stroke: var(--three);
}

.dashes {
  fill: none;
  opacity: 0.5;
  stroke: var(--ink);
  stroke-width: 3;
  stroke-dasharray: 34 18;
}

.rim {
  fill: var(--ink);
}

.plate {
  fill: var(--cream);
}

.turn,
.more,
.box {
  display: none;
}

/* Words that are made smaller until they fit (data-fit). */
[data-fit] {
  display: block;
  min-width: 0;
  white-space: nowrap;
}

[data-cut] {
  overflow: hidden;
  text-overflow: ellipsis;
}

.no {
  top: 66px;
  left: 748px;
  width: 156px;
  line-height: 140px;
  text-align: center;
}

.count {
  font-size: calc(104px * var(--fit, 1));
}

/* What sort of alert it is: on the door while there is no number to be on it, and on a small badge at its edge otherwise. */
.sign {
  top: 80px;
  left: 770px;
  width: 112px;
  height: 112px;
  color: var(--one);
}

.no:not(:has(:empty)) + .sign {
  top: 26px;
  left: 876px;
  display: grid;
  place-items: center;
  width: 62px;
  height: 62px;
  padding: 14px;
  border-radius: 50%;
  color: var(--cream);
  background: var(--ink);
}

/* With no number to show, the round one stays off the door. A resub is told by its months, and a raid by its cars. */
.follow :is(.door, .sign),
:is(.sub, .resub, .raid, .hype) .no:not(:has(:empty)) + .sign {
  display: none;
}

.main {
  top: 30px;
  width: 680px;
  color: var(--deep);
}

.main span {
  font-size: calc(36px * var(--fit, 1));
}

.counts-down {
  font-variant-numeric: tabular-nums;
}

.title {
  top: 80px;
  width: 668px;
  line-height: 110px;
  letter-spacing: -0.02em;
}

.title span {
  font-size: calc(88px * var(--fit, 1));
}

/* Nothing under it: the name comes down a little, and stands in the middle. */
body:not(.has-message) .main {
  top: 48px;
}

body:not(.has-message) .title {
  top: 104px;
}

.second {
  top: 182px;
  display: flex;
  align-items: center;
  width: 660px;
  height: 62px;
  font-size: 27px;
  font-style: normal;
  font-weight: 500;
  line-height: 31px;
}

.second span {
  display: -webkit-box;
  -webkit-box-orient: vertical;
  -webkit-line-clamp: 2;
  max-height: 62px;
  overflow: hidden;
  overflow-wrap: anywhere;
}

/* A smaller name leaves more room for what is under it. */
.long-name .second {
  top: 172px;
}

/* A box on the roof. */
:is(.gift, .forward, .chat-gift, .wishlist-gift) .box {
  display: block;
}

.b1 {
  fill: var(--two);
}

.b2 {
  fill: var(--cream);
  stroke: var(--ink);
  stroke-width: 1.5;
}

/* A Wishlist gift: what it is, on the round door plate. */
.wishlist-gift .sign {
  display: none;
}

.wishlist-gift .wish {
  top: 54px;
  left: 744px;
  width: 164px;
  height: 164px;
  border-radius: 50%;
  color: var(--one);
}

/* A raid and a hype train: the rest of the rally is behind. */
:is(.raid, .hype) .more {
  display: block;
}

.more .body {
  stroke: var(--cream);
  stroke-width: 1.5;
}

/* A big one: the stripes go round the number. */
.big .turn {
  display: block;
  transform-origin: 826px 136px;
  animation: turn 2.4s linear infinite;
}

.big .rim {
  r: 102px;
}

.turn circle {
  fill: none;
  stroke: var(--one);
  stroke-width: 11;
  stroke-dasharray: 64.200 513.900;
}

.turn .r1 {
  stroke-dasharray: 64.200 128.500;
}

.turn .r2 {
  stroke: var(--two);
  stroke-dasharray: 64.200 128.500;
  stroke-dashoffset: -64.200;
}

.turn .r3 {
  stroke: var(--three);
  stroke-dasharray: 64.200 128.500;
  stroke-dashoffset: -128.500;
}

.big .plate {
  r: 84px;
}

@keyframes turn {
  to {
    transform: rotate(1turn);
  }
}

/* The Catch-up: a number for each kind of thing that was missed, with the paint's slant between them. */
.missed {
  top: 77px;
  display: flex;
  width: 668px;
}

.missed:empty,
.missed:not(:empty) + .title {
  display: none;
}

.column {
  position: relative;
  flex: 1;
  min-width: 0;
  padding: 0 12px;
  text-align: center;
}

.column + .column::before {
  content: "";
  position: absolute;
  top: 14px;
  bottom: 8px;
  left: -2px;
  width: 5px;
  background: linear-gradient(var(--stripes));
  transform: skewX(-14deg);
}

.amount {
  font-size: calc(64px * var(--fit, 1));
  line-height: 66px;
}

.what {
  display: block;
  overflow: hidden;
  font-size: 23px;
  font-style: normal;
  font-weight: 500;
  line-height: 28px;
  text-overflow: ellipsis;
  white-space: nowrap;
}

/* The car tows the stripes in, and drives off with the lot. */
.coming-in .way {
  animation: wipe calc(var(--alert-in) * 0.6) cubic-bezier(0.3, 0.8, 0.4, 1) both;
}

.coming-in .cp {
  animation: drive var(--alert-in) cubic-bezier(0.2, 0.8, 0.3, 1) both;
}

.coming-in .str {
  animation: tow var(--alert-in) cubic-bezier(0.2, 0.8, 0.3, 1) both;
}

.coming-in :is(.door, .no, .sign, .wish, .main, .missed, .title, .second) {
  animation: seen var(--alert-in) ease-out both;
}

.going-out .cp {
  animation: go calc(var(--alert-out) * 0.8) ease-in both;
}

.going-out .way {
  animation: off var(--alert-out) ease-in both;
}

@keyframes wipe {
  from {
    clip-path: inset(-40px 100% -40px -40px);
  }

  to {
    clip-path: inset(-40px);
  }
}

@keyframes drive {
  from {
    transform: translateX(-900px);
  }
}

@keyframes tow {
  from {
    clip-path: inset(0 100% 0 0);
  }

  to {
    clip-path: inset(0);
  }
}

@keyframes seen {
  0%,
  45% {
    opacity: 0;
  }
}

@keyframes go {
  to {
    transform: translateX(960px);
  }
}

@keyframes off {
  0%,
  35% {
    clip-path: inset(-40px);
  }

  100% {
    clip-path: inset(-40px -40px -40px 100%);
  }
}
`,
};
