/**
 * The card of every alert: panes round a middle one, all leaded together, that the sun reaches one after another. Over a big
 * one, a raid, a cheer and what is won, a shaft of light goes by. The Catch-up has its numbers in panes of their own.
 */
import { filled } from "../filled-icons.js";
import { css, html, type ThemeHtml } from "../theme-html.js";
import { WISH, wish } from "../wish.js";
import { GLASS } from "./parts.js";

const WIDTH = 960;
const HEIGHT = 360;
const PANES = 28;
/** Two rings of panes round the middle, out to the window's edge, corners included. Seven colours (.p0 to .p6), never two alike side by side. */
const RINGS = (() => {
  const [cx, cy] = [WIDTH / 2, HEIGHT / 2];
  type Point = readonly [number, number];
  const round = (n: number): number => Math.round(n * 10) / 10;
  const put = ([x, y]: Point): string => `${round(x)} ${round(y)}`;
  const ring = (angle: number, rx: number, ry: number): Point => [cx + Math.cos(angle) * rx, cy + Math.sin(angle) * ry];
  const edge = (angle: number): Point => {
    const [w, h] = [cx - 6, cy - 6];
    const by = Math.min(w / Math.abs(Math.cos(angle)), h / Math.abs(Math.sin(angle)));
    return ring(angle, by, by);
  };
  return Array.from({ length: PANES }, (_, i) => {
    const [a, b] = [(i / PANES) * Math.PI * 2, ((i + 1) / PANES) * Math.PI * 2];
    const [from, to] = [edge(a), edge(b)];
    // One that goes round a corner of the window has it too.
    const corner =
      Math.abs(from[0] - to[0]) > 1 && Math.abs(from[1] - to[1]) > 1 ? ` ${from[0] > cx ? WIDTH - 6 : 6} ${(from[1] + to[1]) / 2 > cy ? HEIGHT - 6 : 6}` : "";
    const [start, end] = [`${put(ring(a, 448, 160))}`, `${put(ring(b, 448, 160))}`];
    return (
      `<path class="p${(i * 3) % 7}" d="M${start}L${put(from)}${corner} ${put(to)} ${end}z"></path>` +
      `<path class="p${(i * 3 + 2) % 7}" d="M${put(ring(a, 408, 128))}L${start} ${end} ${put(ring(b, 408, 128))}z"></path>`
    );
  }).join("");
})();

export const ALERT: ThemeHtml = {
  html: html`<div class="win">
  <svg viewBox="0 0 960 360" width="960" height="360">
    <path class="lead" fill-rule="evenodd" d="M0 0H960V360H0zM72 180a408 128 0 1 0 816 0a408 128 0 1 0-816 0z"></path>
    <g class="ps">${RINGS}</g>
  </svg>
  <div class="deep"></div>
  <svg viewBox="0 0 960 360" width="960" height="360">
    <defs><radialGradient id="sun" cx=".5" cy=".1" r=".9"><stop offset="0" stop-color="#fff" stop-opacity=".5"></stop><stop offset=".6" stop-color="#fff" stop-opacity="0"></stop></radialGradient></defs>
    <ellipse class="ring" cx="480" cy="180" rx="408" ry="128"></ellipse>
    <path class="point" d="M74 180L122 132V228zM886 180L838 132V228z"></path>
    <path d="M0 0H960V360H0z" fill="url(#sun)"></path>
  </svg>
  <div class="shaft"></div>
  <div class="edge"></div>
  ${wish(filled("gift"))}
  <div class="words">
    <div class="main"><span data-fit dir="auto">{main}</span></div>
    <div class="missed"><div class="pane" each="missed"><b data-fit>{amount}</b><span>{what}</span></div></div>
    <div class="title"><span data-fit dir="auto">{title}</span></div>
    <div class="second" dir="auto">{second}</div>
  </div>
</div>`,
  css: css`${GLASS}${WISH}
html,
body {
  overflow: visible;
}

body {
  display: grid;
  justify-content: center;
  padding: 0;
}

.at-top {
  align-content: start;
}

.at-right {
  justify-content: end;
}

/* As large as the text size says, up to where it would cover the game. */
.win {
  position: relative;
  width: 960px;
  height: 360px;
  overflow: hidden;
  text-align: center;
  font: 700 33px / 40px var(--ss-font);
  color: var(--ss-card-text);
  border-radius: var(--ss-corners);
  box-shadow: var(--ss-shadow);
  zoom: min(var(--ss-size), 1.5);
}

.win > * {
  position: absolute;
}

svg {
  top: 0;
  left: 0;
}

.lead {
  fill: var(--lead);
}

.ps path,
.point {
  stroke: var(--lead);
  stroke-width: var(--w);
  stroke-linejoin: round;
}

.p0 {
  fill: hsl(from var(--red) h s calc(l * 1.07));
}

.p1,
.point {
  fill: hsl(from var(--sun) calc(h - 2) calc(s * 0.93) calc(l * 0.935));
}

.p2 {
  fill: hsl(from var(--ss-fill-top) calc(h - 4) calc(s * 1.18) calc(l * 1.01));
}

.p3 {
  fill: var(--green);
}

.p4 {
  fill: var(--purple);
}

.p5 {
  fill: hsl(from var(--ss-fill-top) calc(h - 18) calc(s * 1.05) calc(l * 1.15));
}

.p6 {
  fill: hsl(from var(--red) calc(h + 22) calc(s * 0.98) calc(l * 1.22));
}

/* The middle pane is the theme's background. */
.deep {
  inset: 52px 72px;
  overflow: hidden;
  border-radius: 50%;
}

.deep::before {
  content: "";
  position: absolute;
  inset: 0;
  background: linear-gradient(to bottom right, transparent, #00000057 50%, color-mix(in srgb, var(--purple) 30%, #14104f)), var(--ss-card);
  opacity: var(--ss-card-opacity);
}

@container style(--ss-card: none) {
  .deep {
    display: none;
  }

  .words {
    text-shadow:
      0 0 5px #000,
      0 3px 8px #000;
  }
}

.ring {
  fill: none;
  stroke: var(--lead);
  stroke-width: calc(var(--w) * 1.28);
}

.edge {
  inset: 0;
  border: var(--w) solid var(--lead);
  border-radius: var(--ss-corners);
}

/* Light that goes across, on its side as it falls. */
.shaft {
  top: -40px;
  bottom: -40px;
  left: 0;
  width: 260px;
  display: none;
  background: linear-gradient(90deg, transparent, #ffffff66 45% 55%, transparent);
  transform: translateX(-420px) skewX(-24deg);
}

:is(.big, .raid, .cheer, .hype, .jackpot, .heist, .streak) .shaft {
  display: block;
}

.on-show .shaft {
  animation: by 2.4s ease-in-out infinite;
}

@keyframes by {
  70%,
  to {
    transform: translateX(1140px) skewX(-24deg);
  }
}

.words {
  inset: 68px 130px 86px;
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
  font-size: calc(1em * var(--fit, 1));
  white-space: nowrap;
}

[data-cut] {
  overflow: hidden;
  text-overflow: ellipsis;
}

/* The glass is narrower up there. */
.main {
  padding: 0 80px;
  color: var(--ray);
}

/* It gives way when what they wrote is long. */
.words > .title {
  display: grid;
  flex: 0 1 114px;
  align-content: center;
  min-height: 84px;
  margin-top: 2px;
  font-size: 92px;
  line-height: 114px;
  text-shadow: 0 4px 0 color-mix(in srgb, var(--ss-fill-bottom) 20%, #06040d);
}

.long-name .words > .title {
  padding: 0 14px;
  font-size: 50px;
}

.second {
  display: -webkit-box;
  -webkit-box-orient: vertical;
  -webkit-line-clamp: 2;
  margin-top: 4px;
  padding: 0 50px;
  overflow: hidden;
  font-size: 27px;
  line-height: 32px;
  overflow-wrap: anywhere;
  text-wrap: balance;
}

:is(.second, .main:has([data-fit]:empty)):empty {
  display: none;
}

.counts-down {
  font-variant-numeric: tabular-nums;
}

/* A Wishlist gift: what it is, in a round pane of its own. */
.wishlist-gift .wish {
  top: 98px;
  left: 132px;
  width: 164px;
  height: 164px;
  border: var(--w) solid var(--lead);
  border-radius: 50%;
  color: var(--ray);
  background: var(--light), var(--green);
}

.wishlist-gift .words {
  left: 322px;
  text-align: left;
}

.wishlist-gift .main {
  padding: 0 96px 0 0;
}

.wishlist-gift .words > .title {
  padding: 0;
  font-size: 92px;
}

.wishlist-gift .second {
  padding: 0 64px 0 0;
  text-wrap: wrap;
}

/* The Catch-up: one pane each, in a row. */
.missed {
  display: flex;
  justify-content: center;
  margin-top: 4px;
}

.missed:not(:has(.pane)),
.missed:has(.pane) + .title {
  display: none;
}

.missed .pane {
  flex: 0 1 136px;
  min-width: 0;
  height: 104px;
  padding: 2px 8px 0;
  background: var(--light), var(--red);
  border: var(--w) solid var(--lead);
}

.missed .pane + .pane {
  margin-left: calc(var(--w) * -1);
}

.missed .pane:nth-child(4n + 2) {
  background: var(--light), var(--green);
}

.missed .pane:nth-child(4n + 3) {
  background: var(--light), var(--purple);
}

.missed .pane:nth-child(4n) {
  background: var(--light), var(--sky);
}

.missed b {
  font-size: calc(54px * var(--fit, 1));
  line-height: 56px;
}

.missed span {
  display: block;
  font-size: 22px;
  line-height: 26px;
  white-space: nowrap;
}

.catch-up .second {
  margin-top: 6px;
  padding: 0 70px;
  font-size: 23px;
  line-height: 27px;
}

/* The sun comes round: the panes light one after another. */
.coming-in .ps path {
  animation: sun calc(var(--alert-in) * 0.6) ease-out calc(var(--alert-in) * 0.3) both;
}

.coming-in .ps path:nth-child(3n) {
  animation-delay: 0s;
}

.coming-in .ps path:nth-child(3n + 1) {
  animation-delay: calc(var(--alert-in) * 0.15);
}

.coming-in .win {
  animation: up calc(var(--alert-in) * 0.4) ease-out both;
}

.coming-in :is(.wish, .words) {
  animation: sun var(--alert-in) ease-out both;
}

.going-out .win {
  animation: down var(--alert-out) ease-in both;
}

@keyframes sun {
  from {
    opacity: 0;
  }
}

@keyframes up {
  from {
    opacity: 0;
    transform: scale(0.96);
  }
}

@keyframes down {
  to {
    opacity: 0;
    transform: scale(0.96);
  }
}
`,
};
