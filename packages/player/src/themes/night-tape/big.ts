/** What has the screen to itself: the wheel, the emote everybody sends at once, the end credits and a picture. */
import { EMOTES, EMOTES_CSS } from "../floating-emotes.js";
import { WHEEL_CSS, WHEEL_FACE } from "../turning-wheel.js";
import { css, html, type ThemeHtml } from "../theme-html.js";
import { CORNERS, inkOn, NOISE, PLACED, slipped, TAPE, TEST, VIEWFINDER } from "./parts.js";

const LINES = "repeating-linear-gradient(0deg, #00000038 0 2px, transparent 2px 5px)";

/** A reel of tape: its spokes in the middle, ticks round the rim. In em, of which its box's shorter side has 56.25. */
export const WHEEL: ThemeHtml = {
  html: html`<div class="stage">
  <div class="disc">
    ${WHEEL_FACE}
    <svg class="rim" viewBox="0 0 420 420"><circle cx="210" cy="210" r="205" pathLength="180"></circle></svg>
    <svg class="hub" viewBox="0 0 80 80">
      <circle class="reel" cx="40" cy="40" r="38"></circle>
      <path class="holes" d="M40 8a32 32 0 0 1 24 11L51 32a14 14 0 0 0-11-6zM71 32a32 32 0 0 1-9 31L50 50a14 14 0 0 0 4-14zM54 69a32 32 0 0 1-33-3l12-14a14 14 0 0 0 14 1zM14 59A32 32 0 0 1 9 32l17 4a14 14 0 0 0 2 13zM14 21A32 32 0 0 1 32 9l2 18a14 14 0 0 0-7 5z"></path>
      <circle class="pin" cx="40" cy="40" r="7"></circle>
    </svg>
    <i class="pointer"></i>
  </div>
  <div class="card bk">
    <div class="says"><span class="lb">{label}</span><span class="test">{test}</span></div>
    <div class="result">{result}</div>
  </div>
</div>`,
  css: css`${TAPE}${TEST}${WHEEL_CSS}
.stage {
  --wheel-first: var(--ss-x-screen);
  --wheel-second: color-mix(in srgb, var(--ss-card-text) 86%, #000);
  --wheel-third: var(--ss-accent);
  --wheel-between: rgb(from var(--ss-fill-bottom) r g b / 1);
  --wheel-on-first: ${inkOn("var(--ss-x-screen)")};
  --wheel-on-second: ${inkOn("var(--ss-card-text)")};
  --wheel-on-third: ${inkOn("var(--ss-accent)")};
  --wheel-on-between: var(--ss-card-text);
  position: absolute;
  inset: 0;
  font-family: var(--ss-font);
  font-size: calc(100cqmin / 56.25);
}

/* Switched on and off as a tube is. */
.coming .stage {
  animation: on 0.4s ease-out both;
}

.going .stage {
  animation: off 0.4s ease-in both;
}

@keyframes on {
  0% {
    transform: scale(0, 0.012);
  }

  40% {
    transform: scale(1, 0.012);
  }

  80% {
    transform: scale(1, 1.03);
  }
}

@keyframes off {
  50% {
    transform: scale(1, 0.012);
  }

  100% {
    transform: scale(0, 0.012);
  }
}

.disc {
  position: absolute;
  top: 50%;
  left: 50%;
  width: 44em;
  height: 44em;
  transform: translate(-50%, -50%);
}

.wheel {
  border: 2em solid var(--wheel-between);
  font-size: 1.15em;
  text-transform: uppercase;
}

.rim {
  position: absolute;
  inset: 0;
}

.rim circle {
  fill: none;
  stroke: var(--ss-card-text);
  stroke-width: 9;
  stroke-dasharray: 1 1;
}

/* Pointed at from above, as a tape counter is. */
.pointer {
  position: absolute;
  top: -1.6em;
  left: 50%;
  width: 3.6em;
  height: 5em;
  background: var(--ss-x-second);
  clip-path: polygon(0 0, 100% 0, 100% 42%, 50% 100%, 0 42%);
  transform: translateX(-50%);
}

.hub {
  position: absolute;
  top: 50%;
  left: 50%;
  width: 8.4em;
  height: 8.4em;
  transform: translate(-50%, -50%);
}

.reel {
  fill: var(--ss-card-text);
  stroke: var(--wheel-between);
  stroke-width: 3;
}

.holes,
.pin {
  fill: var(--wheel-between);
}

.card {
  position: absolute;
  bottom: 7%;
  left: 50%;
  display: none;
  width: max-content;
  max-width: 74%;
  padding: 0.25em 0.9em 0.4em;
  font-size: calc(2.2em * var(--ss-size));
  text-align: center;
  transform: translateX(-50%);
}

.landed .card {
  display: block;
  animation: type 0.4s steps(14) both;
}

@keyframes type {
  from {
    clip-path: inset(0 100% 0 0);
  }

  to {
    clip-path: inset(0);
  }
}

.says {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 0.5em;
}

.lb {
  flex: initial;
  overflow: hidden;
  font-size: 0.85em;
  text-overflow: ellipsis;
  text-transform: uppercase;
}

.says .test {
  font-size: 0.75em;
}

.result {
  font-size: 2em;
  line-height: 0.95;
  color: var(--ss-accent);
  overflow-wrap: anywhere;
}
`,
};

/** The tape tears round it, and how many sent it is written under it. */
export const EMOTE_WALL: ThemeHtml = {
  html: html`${EMOTES}<div class="combo" each="combo">
  <div class="burst">
    <div class="noise n1"></div>
    <div class="noise n2"></div>
    <div class="noise n3"></div>
    <div class="noise n4"></div>
    <div class="big">{emote}</div>
    <div class="card bk"><div class="what"><span class="name one">{name}</span><b class="times">{times}</b></div><div class="people">{people}</div></div>
  </div>
</div>`,
  css: css`${TAPE}${NOISE}${EMOTES_CSS}
.burst {
  position: absolute;
  inset: 0;
  animation: jump 0.45s steps(7);
}

.going .burst {
  clip-path: inset(50% 0);
  transition: clip-path 0.45s steps(8);
}

@keyframes jump {
  0% {
    opacity: 0;
    transform: translateX(-60px) scale(1.3, 0.2);
  }

  40% {
    transform: translateX(34px) scale(1.1);
  }

  70% {
    transform: translateX(-16px);
  }
}

.noise {
  position: absolute;
  left: 50%;
  width: 720px;
  margin-left: -360px;
  mask: linear-gradient(90deg, transparent, #000 25% 75%, transparent);
  animation: shake 0.9s steps(1) infinite;
}

.n1 {
  top: calc(44% - 170px);
}

.n2 {
  top: calc(44% - 90px);
  animation-delay: -0.3s;
}

.n3 {
  top: calc(44% + 40px);
  animation-delay: -0.6s;
}

.n4 {
  top: calc(44% + 120px);
  animation-delay: -0.15s;
}

@keyframes shake {
  0% {
    transform: scaleX(-1);
  }

  33% {
    transform: translateX(28px);
  }

  66% {
    transform: translateX(-37px) scaleX(-1);
  }
}

.big {
  --big: 250px;
  --tile: var(--ss-x-screen);
  position: absolute;
  top: 44%;
  left: 50%;
  font-family: var(--ss-font);
  transform: translate(-50%, -50%);
  /* The colours have slipped here too. */
  filter: drop-shadow(7px 0 0 color-mix(in srgb, var(--ss-x-right) 70%, transparent)) drop-shadow(-7px 0 0 color-mix(in srgb, var(--ss-x-left) 70%, transparent));
}

.big .ss-picture {
}

.card {
  position: absolute;
  top: calc(44% + 160px / var(--ss-size));
  left: 50%;
  max-width: 80%;
  padding: 2px 18px 8px;
  text-align: center;
  white-space: nowrap;
  transform: translateX(-50%);
  zoom: var(--ss-size);
}

.no-label .card {
  display: none;
}

.what {
  display: flex;
  align-items: baseline;
  justify-content: center;
  gap: 14px;
  font-size: 40px;
}

.times {
  font-size: 66px;
  line-height: 62px;
  color: var(--ss-accent);
  text-shadow: ${slipped(2)};
}

.people {
  font-size: 28px;
  line-height: 28px;
}
`,
};

/** The names go up the middle of the box, as at the end of any film, then the last card. Sizes are shares of the box's width. */
export const END_CREDITS: ThemeHtml = {
  html: html`<div class="band"></div>
<div class="roll">
  <p class="big">{first}</p>
  <div class="group" each="group">
    <h5>{label}</h5>
    <div class="names">{names}</div>
  </div>
</div>
<div class="end">
  <p class="big">{last}</p>
  <p class="small">{time}</p>
</div>`,
  css: css`
body {
  font-family: var(--ss-font);
  color: var(--ss-card-text);
  text-align: center;
  text-shadow: ${slipped()};
  overflow-wrap: anywhere;
}

.band {
  position: absolute;
  inset: 0 24%;
  background: repeating-linear-gradient(0deg, #ffffff12 0 1px, transparent 1px 3px), var(--ss-card);
  opacity: var(--ss-card-opacity);
}

.roll,
.end {
  position: absolute;
  right: 26%;
  left: 26%;
}

/* From just under the box until the last of it has left the top, in exactly the time that was chosen. */
.roll {
  top: 100%;
}

.rolling .roll {
  animation: roll calc(var(--length) * 1s) linear calc(var(--passed) * -1s) forwards;
}

@keyframes roll {
  to {
    transform: translateY(calc(-100% - 100cqh));
  }
}

/* With less movement: a boxful at a time, each for as long as the others. */
.still .roll {
  top: 8%;
  animation: none;
  transform: translateY(calc(-1 * round(down, round(up, 100%, 85cqh) * var(--share), 85cqh)));
}

.over .roll {
  visibility: hidden;
}

/* The tape has run out: the last card is on the blue screen. */
.end {
  top: 50%;
  right: 24%;
  left: 24%;
  padding: 3cqw 2cqw;
  color: ${inkOn("var(--ss-x-screen)")};
  background: ${LINES}, var(--ss-x-screen);
  transform: translateY(-50%);
  visibility: hidden;
}

.over .end {
  visibility: visible;
  animation: on 0.6s ease-out;
}

@keyframes on {
  0% {
    transform: translateY(-50%) scale(0, 0.012);
  }

  40% {
    transform: translateY(-50%) scale(1, 0.012);
  }

  75% {
    transform: translateY(-50%) scale(1, 1.03);
  }
}

p,
h5 {
  margin: 0;
}

.big {
  font-size: 5.6cqw;
  font-weight: 400;
  line-height: 0.95;
  text-shadow: ${slipped(3)};
  text-wrap: balance;
}

.small {
  margin-top: 0.8cqw;
  font-size: 2.9cqw;
}

:is(.big, .small):empty {
  display: none;
}

h5 {
  padding: 3.4cqw 0 0.5cqw;
  font-size: 2.1cqw;
  font-weight: 400;
  text-transform: uppercase;
  color: var(--ss-accent);
}

.big:empty + .group h5 {
  padding-top: 0;
}

.names {
  font-size: 2.8cqw;
  line-height: 1.2;
}

/* What ShowSteward writes after a name: "14 months". */
.ss-detail {
  font-size: 2.1cqw;
  color: color-mix(in srgb, var(--ss-card-text) 80%, #000);
}
`,
};

/** A picture as it is seen through the camera. */
export const IMAGE: ThemeHtml = {
  html: html`<div class="card bk">
  <div class="view">{picture}${CORNERS}</div>
  <div class="lb">{label}</div>
</div>`,
  css: css`${TAPE}${PLACED}${VIEWFINDER}
.card {
  display: flex;
  flex-direction: column;
  max-height: 100%;
  padding: 7px;
  zoom: 1;
}

.view {
  position: relative;
  display: flex;
  justify-content: center;
  min-height: 0;
}

.ss-picture {
  display: block;
  max-width: 100%;
  min-height: 0;
  max-height: 100%;
  object-fit: contain;
}

/* The picture gives way, never the words. */
.lb {
  overflow: hidden;
  padding: 3px 6px 0;
  font-size: calc(26px * var(--ss-size));
  line-height: 1.1;
  text-align: center;
  text-overflow: ellipsis;
}

body:not(.framed) {
  padding: 0;
}

body:not(.framed) .card {
  padding: 0;
}

body:not(.framed) :is(.card::before, .corner) {
  display: none;
}
`,
};
