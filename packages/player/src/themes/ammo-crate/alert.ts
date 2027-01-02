/** The alerts, on the lid of a crate, and the small one for a sound. */
import { icon } from "../shooter-icons.js";
import { css, html, type ThemeHtml } from "../theme-html.js";
import { WISH, wish } from "../wish.js";
import { box, PLATE, WORDS } from "./parts.js";

/** The strip under the words says what sort of alert it is: rounds for bits, arrows for a raid, and so on. */
const strip = (name: string, width: number, drawing: string): string =>
  html`<pattern id="${name}" x="130" y="318" width="${width}" height="20" patternUnits="userSpaceOnUse">${drawing}</pattern>`;
const STRIPS = [
  strip("stripes", 44, '<path class="brass" d="M10 20l20-20h22l-20 20zM-34 20l20-20H8l-20 20z"/>'),
  strip("rounds", 20, '<path class="brass" d="M4 20V8h12v12z"/><path class="tip" d="M4 7c0-4 3-6 6-6s6 2 6 6z"/><path class="shine" d="M6 8h3v12H6z"/>'),
  strip("arrows", 36, '<path class="brass" d="M4 2h12l10 8-10 8H4l10-8z"/>'),
  strip("stars", 40, '<path class="brass" d="m20 1 2.8 6 6.6.7-5 4.4 1.5 6.5L20 15.3l-5.9 3.3 1.5-6.5-5-4.4 6.6-.7z"/>'),
  strip("coins", 36, '<circle class="brass" cx="18" cy="10" r="8.5"/><path class="hole" d="M15.5 5h5v10h-5z"/>'),
  strip("crates", 36, '<path class="brass" d="M5 2h26v16H5z"/><path class="hole" d="M8 5h20v2H8zM8 13h20v2H8zM17 5h2v10h-2z"/>'),
].join("\n      ");

export const ALERT: ThemeHtml = {
  html: html`<div class="card">
  <div class="crate">
    <div class="lid"></div>
    <svg class="steel" viewBox="0 0 960 360" width="960" height="360" aria-hidden="true">
      <defs>
      <linearGradient id="corner" x1="0" y1="0" x2="0" y2="1"><stop class="from" offset="0"/><stop class="to" offset="1"/></linearGradient>
      ${STRIPS}
      </defs>
      <path class="seam" d="M10 118H950M10 246H950" stroke-width="5"/>
      <path class="light" d="M10 122H950M10 250H950" stroke-width="2"/>
      <path class="light scratch" d="M150 30l46-20M700 344l90 6M300 240l70-9M820 130l44 40M64 200l30 38" stroke-width="3"/>
      <path fill="url(#corner)" d="M0 0H120L0 120zM960 0H840L960 120zM0 360H120L0 240zM960 360H840L960 240z"/>
      <g class="bolts"><circle cx="30" cy="30" r="8"/><circle cx="72" cy="22" r="5"/><circle cx="22" cy="72" r="5"/><circle cx="930" cy="30" r="8"/><circle cx="888" cy="22" r="5"/><circle cx="938" cy="72" r="5"/><circle cx="30" cy="330" r="8"/><circle cx="72" cy="338" r="5"/><circle cx="22" cy="288" r="5"/><circle cx="930" cy="330" r="8"/><circle cx="888" cy="338" r="5"/><circle cx="938" cy="288" r="5"/></g>
      <path class="tab" d="M130 318H830V338H130z"/>
      <path class="strip" d="M130 318H830V338H130z"/>
      <g class="lamps"><circle cx="42" cy="42" r="17"/><circle cx="918" cy="42" r="17"/></g>
    </svg>
    <div class="main"><span data-fit dir="auto">{main}</span></div>
    <div class="missed"><div class="column" each="missed"><b class="amount" data-fit>{amount}</b><span>{what}</span></div></div>
    ${wish(icon("gift"))}
    <div class="title"><span data-fit dir="auto">{title}</span></div>
    <div class="second" data-fit dir="auto">{second}</div>
  </div>
</div>`,
  css: css`${box("center")}${WISH}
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

/* Bigger words make the whole crate bigger, as far as there is room for it. */
.card {
  --most: calc(var(--room, 1400) / 960);
  --z: min(var(--ss-size), 1.4, max(1, var(--most)));
  --t: min(1.25, var(--ss-size) / var(--z));
  zoom: var(--z);
  max-width: none;
  filter: drop-shadow(var(--ss-shadow));
}

.counts-down {
  font-variant-numeric: tabular-nums;
}

.crate {
  --c: var(--ss-corners);
  position: relative;
  width: 960px;
  height: 360px;
  overflow: hidden;
  text-align: center;
  color: var(--ss-card-text);
  text-shadow: var(--ss-text-shadow);
  background: var(--tab);
  clip-path: polygon(
    var(--c) 0,
    calc(100% - var(--c)) 0,
    100% var(--c),
    100% calc(100% - var(--c)),
    calc(100% - var(--c)) 100%,
    var(--c) 100%,
    0 calc(100% - var(--c)),
    0 var(--c)
  );
}

.lid {
  --c: max(0px, var(--ss-corners) - 6px);
  position: absolute;
  inset: 10px;
  background: var(--ss-card);
  opacity: var(--ss-card-opacity);
  clip-path: polygon(
    var(--c) 0,
    calc(100% - var(--c)) 0,
    100% var(--c),
    100% calc(100% - var(--c)),
    calc(100% - var(--c)) 100%,
    var(--c) 100%,
    0 calc(100% - var(--c)),
    0 var(--c)
  );
}

.steel {
  position: absolute;
  inset: 0;
}

.seam {
  stroke: color-mix(in srgb, var(--ss-fill-bottom) 72%, var(--tab));
}

.light {
  stroke: color-mix(in srgb, var(--ss-fill-top) 45%, #fff);
}

.scratch {
  opacity: calc(var(--ss-x-wear) * 0.014);
}

.from {
  stop-color: color-mix(in srgb, var(--tab) 79%, #fff);
}

.to {
  stop-color: color-mix(in srgb, var(--tab) 95%, #fff);
}

.bolts {
  fill: color-mix(in srgb, var(--tab) 52%, #fff);
}

.tab {
  fill: var(--tab);
}

.brass {
  fill: var(--brass);
}

.tip {
  fill: var(--ss-accent);
}

.shine {
  fill: #fff;
  opacity: 0.45;
}

.hole {
  fill: var(--tab);
}

.strip {
  fill: url("#stripes");
}

:is(.cheer, .power-up, .badge, .hype) .strip {
  fill: url("#rounds");
}

.raid .strip {
  fill: url("#arrows");
}

:is(.streak, .mod, .reward, .twitch-reward, .upgrade) .strip {
  fill: url("#stars");
}

:is(.donation, .membership, .commission, .jackpot, .heist) .strip {
  fill: url("#coins");
}

:is(.gift, .forward, .chat-gift, .wishlist-gift, .order) .strip {
  fill: url("#crates");
}

/* Nothing was written: the strip has the bottom of the lid to itself. */
.crate:has(> .second:empty) :is(.tab, .strip) {
  transform: translateY(-37px);
}

/* A big one has two lamps that flash. */
.lamps {
  display: none;
  fill: oklch(from var(--ss-accent) max(l, 0.66) c h);
  stroke: var(--tab);
  stroke-width: 5px;
  animation: flash 0.5s step-end infinite;
}

.big .lamps {
  display: block;
}

@keyframes flash {
  50% {
    opacity: 0.35;
  }
}

.crate > div:not(.lid) {
  position: absolute;
  right: 60px;
  left: 60px;
}

.crate span[data-fit] {
  display: block;
  white-space: nowrap;
}

[data-cut] {
  overflow: hidden;
  text-overflow: ellipsis;
}

.main {
  top: 44px;
  font: 800 calc(40px * var(--t)) / 56px var(--ss-x-stencil);
  text-transform: uppercase;
  color: var(--paint-words);
}

.main span {
  max-width: 740px;
  margin: 0 auto;
  font-size: calc(1em * var(--fit, 1));
  letter-spacing: 0.06em;
}

.title {
  top: 122px;
  font: 800 calc(90px * var(--t)) / 126px var(--ss-x-stencil);
  text-transform: uppercase;
}

.title span {
  font-size: calc(1em * var(--fit, 1));
}

.crate > .second {
  top: 262px;
  right: 104px;
  left: 104px;
  height: 52px;
  font: 700 calc(30px * var(--t)) / 44px var(--ss-font);
  white-space: nowrap;
}

/* With more than one line can hold, two smaller ones: --fit is only under 1 where it didn't fit. */
.crate > .second[style*="--fit: 0"] {
  display: -webkit-box;
  -webkit-box-orient: vertical;
  -webkit-line-clamp: 2;
  overflow: hidden;
  font-size: 23px;
  line-height: 26px;
  white-space: normal;
  overflow-wrap: anywhere;
}

/* A Wishlist gift: what it is, on a plate bolted to the lid. */
.wishlist-gift .crate > .wish {
  top: 124px;
  right: auto;
  left: 70px;
  width: 170px;
  height: 170px;
  border: 7px solid var(--tab);
  border-radius: 16px;
  color: var(--brass-light);
  background: var(--tab);
  box-shadow: 0 0 0 2px color-mix(in srgb, var(--ss-fill-top) 45%, #fff);
}

.wishlist-gift .crate > :is(.main, .title, .second) {
  right: 70px;
  left: 264px;
  text-align: left;
}

.wishlist-gift .main span {
  margin: 0;
}

/* The Catch-up counts instead of a name. */
.missed {
  top: 122px;
  display: flex;
  justify-content: center;
  height: 126px;
}

.missed:empty,
.missed:not(:empty) + .title {
  display: none;
}

.column {
  flex: 1 1 0;
  min-width: 0;
  max-width: 190px;
  padding: 10px 8px 0;
}

.column + .column {
  border-left: 3px solid color-mix(in srgb, var(--ss-fill-bottom) 72%, var(--tab));
}

.amount {
  display: block;
  font: 800 calc(66px * var(--t) * var(--fit, 1)) / 72px var(--ss-x-stencil);
  white-space: nowrap;
}

.column span {
  font-size: 23px;
  line-height: 30px;
  white-space: nowrap;
}

/* It lands hard, then the paint goes on. */
.coming-in .card {
  animation: land var(--alert-in) cubic-bezier(0.2, 0.9, 0.3, 1) both;
}

.coming-in :is(.title, .missed) {
  animation: spray var(--alert-in) ease-out both;
}

.going-out .card {
  animation: lid var(--alert-out) ease-in both;
}

@keyframes land {
  0% {
    opacity: 0;
    transform: scale(1.25) rotate(-2deg);
  }

  45% {
    opacity: 1;
    transform: scale(0.97) rotate(0.6deg);
  }

  60% {
    transform: translateY(5px);
  }

  75% {
    transform: translateY(-3px);
  }
}

@keyframes spray {
  0%,
  45% {
    clip-path: inset(0 100% 0 0);
  }

  100% {
    clip-path: inset(0 -5% 0 0);
  }
}

@keyframes lid {
  from {
    clip-path: inset(0);
  }

  to {
    clip-path: inset(0 0 100%);
    transform: translateY(-40px);
  }
}
`,
};

export const SOUND_ALERT: ThemeHtml = {
  html: html`<div class="card"><div class="tab">${icon("volume")}</div><div class="plate foot line"><span class="piece" each="piece">{words}</span></div></div>`,
  css: css`${box()}${PLATE}${WORDS}
body {
  display: grid;
}

.card {
  display: flex;
  font-size: 25px;
  filter: drop-shadow(var(--ss-shadow));
  animation: come 0.3s cubic-bezier(0.2, 0.9, 0.3, 1);
}

@keyframes come {
  0% {
    opacity: 0;
    transform: translateY(24px);
  }

  60% {
    opacity: 1;
    transform: translateY(-3px);
  }
}

.tab {
  flex: none;
  display: grid;
  place-items: center;
  width: 46px;
  color: var(--brass-light);
  background: var(--tab);
}

.ic {
  width: 27px;
  height: 27px;
}

.line {
  display: flex;
  min-width: 0;
  padding: 0 18px 0 14px;
  line-height: 44px;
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
  color: var(--paint-words);
}
`,
};
