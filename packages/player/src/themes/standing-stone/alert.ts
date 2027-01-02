/**
 * The card of every alert: two halves of a slab that grind together, and the marks along it take light. A big one, a raid, a
 * cheer and what is won have embers going up from them; the Catch-up has its numbers on small stones.
 */
import { filled } from "../filled-icons.js";
import { css, html, type ThemeHtml } from "../theme-html.js";
import { WISH, wish } from "../wish.js";
import { MARKS_CSS, marksInRow, STONE } from "./parts.js";

const MARKS = marksInRow(172, 26, 17, 38, 2) + marksInRow(172, 308, 17, 38, 5);

export const ALERT: ThemeHtml = {
  html: html`<div class="ground"><div class="slab">
  <div class="half a"></div><div class="half b"></div>
  <svg class="cut" viewBox="0 0 960 360" width="960" height="360" fill="none">
    <g class="marks" stroke="currentColor" stroke-width="5" stroke-linecap="square">${MARKS}</g>
    <path class="line" d="M124 66H836M124 294H836"></path><path d="M124 69H836M124 297H836" stroke="#fff" stroke-opacity=".18" stroke-width="2"></path>
    <g class="deep"><path d="M26 250q26-14 44 4t42 14 30 34-10 44H60L22 326z"></path><path d="M880 14q-30 6-26 26t30 18 26 28 32-6V40L916 18z"></path></g>
    <g class="moss"><path d="M34 268q18-10 32 4t30 14 18 26-20 26H66L34 318z"></path><path d="M892 22q-16 6-14 18t22 12 18 20 18-6V46L914 24z"></path></g>
  </svg>
  <svg class="cut lit" viewBox="0 0 960 360" width="960" height="360" fill="none"><g stroke="currentColor" stroke-width="2.5" stroke-linecap="square">${MARKS}</g></svg>
  <div class="sparks"><i></i><i></i><i></i><i></i><i></i><i></i><i></i><i></i><i></i></div>
  ${wish(filled("gift"))}
  <div class="words">
    <div class="main"><span data-fit dir="auto">{main}</span></div>
    <div class="missed"><div class="stoned" each="missed"><b class="rune" data-fit>{amount}</b><span>{what}</span></div></div>
    <div class="title rune"><span data-fit dir="auto">{title}</span></div>
    <div class="second" dir="auto">{second}</div>
  </div>
</div></div>`,
  css: css`${STONE}${MARKS_CSS}${WISH}
html,
body {
  overflow: visible;
}

body {
  display: grid;
  justify-content: center;
}

.at-top {
  align-content: start;
}

.at-right {
  justify-content: end;
}

/* As large as the text size says, up to where it would cover the game. It sinks into this, and is gone. */
.ground {
  width: 960px;
  height: 360px;
  overflow: hidden;
  zoom: min(var(--ss-size), 1.5);
}

.slab {
  position: relative;
  height: 100%;
  overflow: hidden;
  text-align: center;
  font: 800 33px / 42px var(--ss-font);
  color: var(--ss-card-text);
}

.slab > * {
  position: absolute;
}

.cut {
  top: 0;
  left: 0;
}

.line {
  stroke: var(--groove);
  stroke-width: 4px;
}

.deep {
  fill: hsl(from var(--moss) calc(h + 2) calc(s * 0.92) calc(l * 0.76));
}

.moss {
  fill: var(--moss);
}

/* Two halves that meet along a crack. */
.half {
  inset: 0;
}

.half::before {
  content: "";
  position: absolute;
  inset: 0;
  background:
    radial-gradient(circle, #0000004d 2.5px, transparent 3px) 20px 33px / 97px 61px,
    radial-gradient(circle, #0000003d 1.5px, transparent 2px) 41px 12px / 53px 43px,
    radial-gradient(circle, #ffffff2e 1.5px, transparent 2px) 7px 50px / 71px 59px,
    linear-gradient(170deg, #ffffff40, transparent 14%),
    var(--ss-card);
  opacity: var(--ss-card-opacity);
}

@container style(--ss-card: none) {
  .half::before {
    content: none;
  }

  .words {
    text-shadow:
      0 0 5px #000,
      0 3px 8px #000;
  }
}

.a {
  clip-path: polygon(3% 5%, 18% 0, 47% 2%, 49.5% 22%, 46.5% 41%, 51% 63%, 48% 82%, 50% 98%, 22% 100%, 2% 95%, 0 60%, 1.5% 30%);
}

.b {
  clip-path: polygon(47.3% 2%, 80% 0, 97% 4%, 100% 40%, 98.5% 74%, 97% 96%, 74% 100%, 50.3% 98%, 48.3% 82%, 51.3% 63%, 46.8% 41%, 49.8% 22%);
}

.words {
  inset: 68px 60px;
  display: flex;
  flex-direction: column;
  justify-content: center;
}

.words > * {
  flex: none;
  min-width: 0;
}

[data-fit] {
  display: block;
  min-width: 0;
  overflow: hidden;
  font-size: calc(1em * var(--fit, 1));
  text-overflow: ellipsis;
  white-space: nowrap;
}

.main {
  color: var(--ember);
  text-shadow: 0 2px 0 var(--carve);
}

.title {
  font-size: 88px;
  line-height: 112px;
  text-shadow:
    0 -4px 0 var(--carve),
    0 3px 0 #ffffff2e;
}

.long-name .title {
  font-size: 50px;
  line-height: 78px;
}

.second {
  display: -webkit-box;
  -webkit-box-orient: vertical;
  -webkit-line-clamp: 2;
  margin-top: 4px;
  padding: 4px 70px;
  overflow: hidden;
  font-size: 29px;
  font-weight: 700;
  line-height: 34px;
  overflow-wrap: anywhere;
  text-shadow: 0 2px 0 var(--carve);
}

:is(.second, .main:has([data-fit]:empty)):empty {
  display: none;
}

.counts-down {
  font-variant-numeric: tabular-nums;
}

/* A Wishlist gift: what it is, let into the stone beside the words. */
.wishlist-gift .wish {
  top: 88px;
  left: 76px;
  width: 184px;
  height: 184px;
  border: 6px solid var(--groove);
  border-radius: 26px 18px 30px 16px;
  color: var(--ember);
  background: var(--groove);
  box-shadow: 0 3px 0 #ffffff2e;
}

.wishlist-gift .words {
  left: 288px;
  text-align: left;
}

.wishlist-gift .title {
  font-size: 88px;
}

.wishlist-gift .second {
  padding: 4px 0;
}

/* The Catch-up: each number on a stone of its own, from the middle outwards. */
.missed {
  display: flex;
  justify-content: center;
  align-items: flex-end;
  gap: 10px;
  margin-top: 4px;
}

.missed:not(:has(.stoned)),
.missed:has(.stoned) + .title {
  display: none;
}

.stoned {
  width: 150px;
  height: 128px;
  padding: 22px 10px 0;
  background: linear-gradient(168deg, #ffffff2e, transparent 34%), var(--groove);
  clip-path: polygon(24% 6%, 46% 0, 74% 5%, 94% 26%, 100% 100%, 0 100%, 5% 30%);
}

.stoned b {
  font-size: calc(52px * var(--fit, 1));
  line-height: 60px;
}

.stoned span {
  display: block;
  font-size: 24px;
  line-height: 28px;
  color: var(--moss);
  white-space: nowrap;
}

.catch-up .second {
  margin-top: 8px;
  font-size: 26px;
  line-height: 32px;
  -webkit-line-clamp: 1;
}

/* Embers going up from the ground. */
.sparks {
  inset: 0;
  display: none;
}

:is(.big, .raid, .cheer, .hype, .jackpot, .heist, .streak) .sparks {
  display: block;
}

.sparks i {
  position: absolute;
  bottom: -12px;
  left: calc(var(--at) * 1%);
  width: 7px;
  height: 7px;
  background: var(--ember-white);
  opacity: 0;
  rotate: 45deg;
  animation: spark 2.2s ease-out calc(var(--at) * -61ms) infinite;
}

.sparks i:nth-child(1) { --at: 6; }
.sparks i:nth-child(2) { --at: 89; }
.sparks i:nth-child(3) { --at: 31; }
.sparks i:nth-child(4) { --at: 68; }
.sparks i:nth-child(5) { --at: 16; }
.sparks i:nth-child(6) { --at: 79; }
.sparks i:nth-child(7) { --at: 47; }
.sparks i:nth-child(8) { --at: 95; }
.sparks i:nth-child(9) { --at: 23; }

.sparks i:nth-child(3n) {
  width: 11px;
  height: 11px;
  background: var(--ember);
}

@keyframes spark {
  15% {
    opacity: 1;
  }

  60% {
    opacity: 0.8;
  }

  to {
    opacity: 0;
    transform: translate(18px, -250px) scale(0.4);
  }
}

/* The halves grind together, then the marks take light. */
.on-show .lit {
  animation: glow 1.6s ease-in-out infinite alternate;
}

.coming-in .a {
  animation: left var(--alert-in) cubic-bezier(0.6, 0, 0.3, 1.15) both;
}

.coming-in .b {
  animation: right var(--alert-in) cubic-bezier(0.6, 0, 0.3, 1.15) both;
}

.coming-in :is(.cut, .wish, .words, .sparks) {
  animation: lit var(--alert-in) ease-out both;
}

.going-out .slab {
  animation: sink var(--alert-out) ease-in both;
}

@keyframes glow {
  to {
    opacity: 0.45;
  }
}

@keyframes left {
  from {
    transform: translateX(-52%);
  }
}

@keyframes right {
  from {
    transform: translateX(52%);
  }
}

@keyframes lit {
  0%,
  65% {
    opacity: 0;
  }
}

@keyframes sink {
  20% {
    transform: translate(4px, 20px);
  }

  40% {
    transform: translate(-4px, 80px);
  }

  to {
    transform: translateY(365px);
  }
}
`,
};
