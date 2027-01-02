/**
 * The alert: a pit board of 960 x 360 in a metal frame, whose plates are slid in one by one from the right. What is on the
 * flag's plate, and what is in the bottom slot when there is nothing to read there, goes by the kind of alert.
 */
import { css, html, type ThemeHtml } from "../theme-html.js";
import { WISH, wish } from "../wish.js";
import { ICONS, iconCss } from "./icons.js";
import { COLOURS } from "./parts.js";

export const ALERT: ThemeHtml = {
  html: html`<div class="wall">
<div class="pit">
  <svg class="frame" viewBox="0 0 960 360" width="960" height="360" aria-hidden="true">
    <path class="metal" d="M8 0H952Q960 0 960 8V352Q960 360 952 360H8Q0 360 0 352V8Q0 0 8 0z"></path>
    <path class="shine" d="M8 3H952Q957 3 957 8V20H3V8Q3 3 8 3z"></path>
    <path class="board" d="M14 14H946V346H14z"></path>
    <path class="rail" d="M14 90H946V102H14zM14 256H946V268H14zM14 14H946V24H14zM14 336H946V346H14z"></path>
    <path class="edge" d="M14 90H946V93H14zM14 256H946V259H14zM14 14H946V17H14z"></path>
    <g class="bolts"><circle cx="7" cy="60" r="4"></circle><circle cx="7" cy="300" r="4"></circle><circle cx="953" cy="60" r="4"></circle><circle cx="953" cy="300" r="4"></circle></g>
  </svg>
  <div class="r1"><div class="main"><span data-fit dir="auto">{main}</span></div><i class="flag">${ICONS}</i></div>
  <div class="missed"><div class="column" each="missed"><b class="count" data-fit>{amount}</b><span class="what">{what}</span></div></div>
  ${wish(ICONS)}
  <div class="title"><span data-fit dir="auto">{title}</span></div>
  <div class="second"><span class="brief" dir="auto">{second}</span><div class="room"><span class="whole" dir="auto">{second}</span></div></div>
</div>
</div>`,
  css: css`${COLOURS}${iconCss("46px")}${WISH}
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

/* Everything on it is for a board of this size: the text size makes the whole board larger, as far as there is room. */
.wall {
  width: 960px;
  height: 360px;
  overflow: hidden;
  border: var(--ss-border);
  border-radius: max(8px, var(--ss-corners));
  box-shadow: var(--ss-shadow);
  zoom: min(var(--ss-size), max(1, var(--room, 960) / 960));
}

.pit {
  position: relative;
  width: 960px;
  height: 360px;
  margin: calc(var(--ss-border-width) * -1);
  overflow: hidden;
  font-family: var(--ss-font);
}

.pit > * {
  position: absolute;
  left: 22px;
  right: 22px;
}

.frame {
  left: 0;
  top: 0;
}

.metal {
  fill: var(--ss-x-metal);
}

.shine {
  fill: color-mix(in srgb, var(--ss-x-metal) 34%, #fff);
}

.board {
  fill: var(--ink);
}

.rail {
  fill: var(--rail);
}

.edge {
  fill: color-mix(in srgb, var(--plate) 40%, var(--ink));
}

.bolts {
  fill: color-mix(in srgb, var(--ss-x-metal) 50%, #000);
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

.r1 {
  top: 24px;
  display: flex;
  gap: 8px;
  height: 66px;
}

.main {
  flex: 1;
  min-width: 0;
  padding: 0 26px;
  font-size: 46px;
  font-weight: 800;
  line-height: 66px;
  text-transform: uppercase;
  color: var(--ink);
  background: linear-gradient(transparent 0 60px, #0003 60px), var(--plate);
}

.main span {
  font-size: calc(46px * var(--fit, 1));
}

.counts-down {
  font-variant-numeric: tabular-nums;
}

.flag {
  flex: none;
  display: grid;
  place-items: center;
  width: 132px;
  background: var(--flag) 0 0 / 44px 44px;
}

.flag .icon {
  display: none;
}

.title {
  top: 102px;
  height: 154px;
  padding: 0 26px;
  font-size: 122px;
  font-weight: 800;
  line-height: 144px;
  text-transform: uppercase;
  color: var(--on-accent);
  background: linear-gradient(#ffffff59 0 6px, transparent 6px calc(50% - 1px), #0002 calc(50% - 1px) calc(50% + 2px), transparent calc(50% + 2px) 146px, #0003 146px), var(--ss-accent);
}

.title span {
  font-size: calc(122px * var(--fit, 1));
}

.second {
  top: 268px;
  display: flex;
  flex-wrap: wrap-reverse;
  align-content: flex-end;
  height: 68px;
  padding: 0 26px;
  overflow: hidden;
  font-weight: 700;
  color: var(--plate);
}

/* The bottom slot's words are said twice: large on one line, and smaller on two. When the large ones don't fit, what
   stands after them goes on a line of its own, which pushes them out of the slot: it is then as wide as that, and shows the others. */
.brief {
  font-size: 38px;
  line-height: 66px;
  white-space: nowrap;
}

.room {
  display: grid;
  flex: 1 0 1px;
  align-items: center;
  height: 68px;
  container-type: inline-size;
}

.whole {
  display: none;
}

@container (min-width: 850px) {
  .whole {
    display: -webkit-box;
    -webkit-box-orient: vertical;
    -webkit-line-clamp: 2;
    overflow: hidden;
    overflow-wrap: anywhere;
    font-size: 29px;
    line-height: 32px;
  }
}

/* Nothing to read there: the flag, right across. */
body:not(.has-message) .second {
  background: var(--flag) 0 0 / 34px 34px;
}

/* A plate of its own for each sort of alert, so they can be told apart at once. */
:is(.cheer, .badge, .power-up, .reward, .twitch-reward, .donation, .membership, .order, .commission, .chat-gift, .jackpot, .heist, .streak, .mod) .flag {
  color: var(--on-accent);
  background: var(--ss-accent);
}

:is(.cheer, .badge, .power-up, .reward, .twitch-reward, .donation, .membership, .order, .commission, .chat-gift, .jackpot, .heist, .streak, .mod, .catch-up) .flag .icon {
  display: block;
}

.catch-up .flag {
  color: var(--ink);
  background: var(--plate);
}

:is(.gift, .forward, .upgrade) .flag {
  background: conic-gradient(var(--ss-accent) 25%, var(--ink) 0 50%, var(--ss-accent) 0 75%, var(--ink) 0) 0 0 / 44px 44px;
}

/* A raid and a hype train come past at speed. */
:is(.raid, .hype) .flag,
:is(.raid, .hype):not(.has-message) .second {
  background: var(--ss-x-second);
}

:is(.raid, .hype) .flag {
  position: relative;
  overflow: hidden;
}

:is(.raid, .hype):not(.has-message) .second {
  overflow: hidden;
}

:is(.raid, .hype) .flag::before,
:is(.raid, .hype):not(.has-message) .second::before {
  content: "";
  position: absolute;
  top: 0;
  bottom: 0;
  left: -48px;
  width: calc(100% + 48px);
  background: repeating-linear-gradient(90deg, var(--ink) 0 20px, transparent 20px 48px);
  transform: skewX(-24deg);
  animation: past 0.5s linear infinite;
}

@keyframes past {
  to {
    transform: translateX(48px) skewX(-24deg);
  }
}

/* A big one: the flag is waved, and a drawing's plate is turned over and back. */
.big .flag {
  position: relative;
  animation: 0.8s steps(1) infinite;
}

.big:not(:is(.raid, .hype, .cheer, .badge, .power-up, .reward, .twitch-reward, .donation, .membership, .order, .commission, .chat-gift, .jackpot, .heist, .streak, .mod)) .flag::after {
  content: "";
  position: absolute;
  inset: 0;
  background: inherit;
  background-position: 22px 0;
  opacity: 0;
  animation: wave 0.8s steps(1) infinite;
}

@keyframes wave {
  50% {
    opacity: 1;
  }
}

.big:is(.cheer, .badge, .power-up, .reward, .twitch-reward, .donation, .membership, .order, .commission, .chat-gift, .jackpot, .heist, .streak, .mod) .flag {
  animation-name: turn-over;
}

@keyframes turn-over {
  50% {
    color: var(--ink);
    background: var(--plate);
  }
}

/* A Wishlist gift: what it is on a plate of its own, in front of the name's. */
.wishlist-gift .wish {
  top: 102px;
  right: auto;
  width: 154px;
  height: 154px;
  border-radius: 12px;
  color: var(--ink);
  background: linear-gradient(#ffffff59 0 6px, transparent 6px 146px, #0003 146px), var(--plate);
}

.wishlist-gift .title {
  left: 184px;
}

/* The Catch-up: a plate for each kind of thing that was missed. */
.missed {
  top: 102px;
  display: flex;
  gap: 8px;
  height: 154px;
}

.missed:empty,
.missed:not(:empty) + .title {
  display: none;
}

.column {
  flex: 1;
  min-width: 0;
  padding: 0 14px;
  text-align: center;
  color: var(--ink);
  background: linear-gradient(#ffffff59 0 4px, transparent 4px 146px, #0003 146px), var(--plate);
}

.column:first-child {
  color: var(--on-accent);
  background: linear-gradient(#ffffff59 0 4px, transparent 4px 146px, #0003 146px), var(--ss-accent);
}

.count {
  font-size: calc(92px * var(--fit, 1));
  font-weight: 800;
  line-height: 100px;
}

.what {
  display: block;
  overflow: hidden;
  font-size: 32px;
  font-weight: 700;
  line-height: 36px;
  text-overflow: ellipsis;
  white-space: nowrap;
}

/* The board is held out, and the plates are slid in one by one, from the right. */
.coming-in .pit {
  animation: out calc(var(--alert-in) * 0.35) ease-out both;
}

.coming-in .r1 {
  animation: plate calc(var(--alert-in) * 0.4) cubic-bezier(0.2, 0.9, 0.3, 1) calc(var(--alert-in) * 0.25) both;
}

.coming-in :is(.title, .missed, .wish) {
  animation: plate calc(var(--alert-in) * 0.4) cubic-bezier(0.2, 0.9, 0.3, 1) calc(var(--alert-in) * 0.42) both;
}

.coming-in .second {
  animation: plate calc(var(--alert-in) * 0.4) cubic-bezier(0.2, 0.9, 0.3, 1) calc(var(--alert-in) * 0.6) both;
}

.going-out .pit {
  animation: away var(--alert-out) ease-in both;
}

@keyframes out {
  from {
    transform: translateY(360px);
  }
}

@keyframes plate {
  from {
    transform: translateX(100%);
  }
}

@keyframes away {
  to {
    transform: translateY(360px);
  }
}
`,
};
