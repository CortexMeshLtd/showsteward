/** What has the screen to itself: the wheel, the emote everybody sends at once, the end credits and a picture. */
import { EMOTES, EMOTES_CSS } from "../floating-emotes.js";
import { WHEEL_CSS, WHEEL_FACE } from "../turning-wheel.js";
import { css, html, type ThemeHtml } from "../theme-html.js";
import { HEDGE, HEDGE_CSS, TWINE } from "./hedge.js";
import { eyes, fruit, inkOn, path, PLACED, sprig, TEST, WOOD, wreath } from "./parts.js";

/** Points round a circle, for berries among the stems. */
const round = (centre: number, radius: number, r: number, turns: readonly number[]): string =>
  turns.map((t) => fruit(Math.round(centre + Math.cos(t * Math.PI * 2) * radius), Math.round(centre + Math.sin(t * Math.PI * 2) * radius), r)).join("");

/** The wheel, in a wreath of thorns. In em, of which its box's shorter side has 56.25. */
export const WHEEL: ThemeHtml = {
  html: html`<div class="stage">
  <div class="disc">
    ${WHEEL_FACE}
    <svg class="ring" viewBox="0 0 440 440">${path(wreath(220, 210, 7, 15))}${path(wreath(220, 204, 5, 9), "stem thin")}${round(220, 214, 9, [0.06, 0.2, 0.36, 0.5, 0.63, 0.8, 0.93])}</svg>
    <svg class="hub" viewBox="0 0 80 80"><circle class="dark" cx="40" cy="40" r="39"></circle>${fruit(40, 40, 30)}</svg>
    <svg class="pointer" viewBox="0 0 50 80"><path class="stem" d="M5 14Q25 24 45 14Q32 40 25 78Q18 40 5 14z"></path>${fruit(25, 13, 11)}</svg>
  </div>
  <div class="card hole">
    <div class="says"><span class="lb">{label}</span><span class="test">{test}</span></div>
    <div class="result jo">{result}</div>
  </div>
</div>`,
  css: css`${WOOD}${TEST}${HEDGE_CSS}${WHEEL_CSS}
.stage {
  --wheel-first: oklch(from var(--ss-accent) 0.44 calc(c * 0.87) h);
  --wheel-second: color-mix(in srgb, var(--ss-card-text) 92%, var(--ss-x-glow));
  --wheel-third: color-mix(in srgb, var(--ss-x-glow), #5a4a70 45%);
  --wheel-between: color-mix(in srgb, var(--ss-x-glow) 45%, rgb(from var(--ss-fill-bottom) r g b / 1));
  --wheel-on-first: #fff;
  --wheel-on-second: ${inkOn("var(--ss-card-text)")};
  --wheel-on-third: #fff;
  --wheel-on-between: var(--ss-card-text);
  position: absolute;
  inset: 0;
  font-family: var(--ss-font);
  font-size: calc(100cqmin / 56.25);
}

/* It comes out of the dark, and the thorns close round it. */
.coming .stage {
  animation: out 0.6s ease-out both;
}

.coming .ring {
  animation: close 1s cubic-bezier(0.2, 0.8, 0.3, 1) both;
}

.going .stage {
  animation: out 0.4s ease-in reverse both;
}

@keyframes out {
  from {
    opacity: 0;
    transform: scale(0.86);
  }
}

@keyframes close {
  from {
    transform: scale(1.3) rotate(-50deg);
  }
}

.disc {
  position: absolute;
  top: 50%;
  left: 50%;
  width: 41em;
  height: 41em;
  transform: translate(-50%, -50%);
}

.wheel {
  border: 0.9em solid #0a060a;
  font-size: 1.25em;
}

.ring {
  position: absolute;
  inset: -2.4em;
  overflow: visible;
}

/* A thorn, with a berry on it. */
.pointer {
  position: absolute;
  top: -4.6em;
  left: 50%;
  width: 5em;
  height: 8em;
  transform: translateX(-50%);
}

.pointer .stem {
  fill: var(--ss-card-text);
  stroke-width: 3;
}

.hub {
  position: absolute;
  top: 50%;
  left: 50%;
  width: 7em;
  height: 7em;
  transform: translate(-50%, -50%);
}

.dark {
  fill: #0a060a;
}

.card {
  --round: 1.6;
  --glow-by: 100%;
  position: absolute;
  bottom: 6%;
  left: 50%;
  display: none;
  width: max-content;
  max-width: 74%;
  padding: 0.4em 1.6em 0.5em;
  font-size: calc(1.9em * var(--ss-size));
  text-align: center;
  transform: translateX(-50%);
}

.landed .card {
  display: block;
  animation: up 0.5s ease-out both;
}

@keyframes up {
  from {
    opacity: 0;
    transform: translate(-50%, 0.8em);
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
  font-size: 0.95em;
  text-overflow: ellipsis;
}

.says .test {
  font-size: 0.8em;
}

.result {
  font-size: 2.6em;
  line-height: 1;
  overflow-wrap: anywhere;
}
`,
};

/** The thorns make a wreath round it, and how many sent it is written under it. */
export const EMOTE_WALL: ThemeHtml = {
  html: html`${EMOTES}<div class="combo" each="combo">
  <div class="burst">
    <div class="den">
      <div class="deep"></div>
      <svg class="ring back" viewBox="0 0 440 440">${path(wreath(220, 186, 5, 22))}</svg>
      <svg class="ring front" viewBox="0 0 440 440">${path(wreath(220, 178, 7, 15), "stem thin")}${round(220, 190, 11, [0.03, 0.17, 0.32, 0.47, 0.61, 0.76, 0.89])}</svg>
      <div class="big">{emote}</div>
    </div>
    <div class="card hole"><div class="what"><span class="name one jo">{name}</span><b class="times jo">{times}</b></div><div class="people">{people}</div></div>
  </div>
</div>`,
  css: css`${WOOD}${HEDGE_CSS}${EMOTES_CSS}
.burst {
  position: absolute;
  inset: 0;
}

.den {
  position: absolute;
  top: 42%;
  left: 50%;
  width: 440px;
  height: 440px;
  margin: -220px;
}

.deep {
  position: absolute;
  inset: 34px;
  border-radius: 50%;
  background: radial-gradient(circle, var(--ss-x-glow), color-mix(in srgb, var(--ss-x-glow) 30%, var(--ss-fill-bottom)) 70%);
  animation: out 0.4s ease-out backwards;
}

.ring {
  position: absolute;
  inset: 0;
  overflow: visible;
}

.back {
  animation: close 0.8s cubic-bezier(0.2, 0.9, 0.3, 1) backwards;
}

.front {
  animation: close-back 0.9s cubic-bezier(0.2, 0.9, 0.3, 1) backwards;
}

@keyframes close {
  from {
    opacity: 0;
    transform: scale(1.7) rotate(-90deg);
  }
}

@keyframes close-back {
  from {
    opacity: 0;
    transform: scale(1.9) rotate(110deg);
  }
}

@keyframes out {
  from {
    opacity: 0;
    transform: scale(0.5);
  }
}

.big {
  --big: 220px;
  --tile: var(--stem);
  position: absolute;
  top: 50%;
  left: 50%;
  font-family: var(--ss-font);
  transform: translate(-50%, -50%);
}

.big .ss-picture {
  animation: pop 0.7s cubic-bezier(0.3, 1.6, 0.5, 1) 0.15s backwards;
}

@keyframes pop {
  from {
    transform: scale(0.2);
  }
}

.card {
  --round: 1.4;
  --glow-by: 100%;
  position: absolute;
  top: calc(42% + 196px / var(--ss-size));
  left: 50%;
  max-width: 80%;
  padding: 4px 30px 10px;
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
}

.name {
  font-size: 38px;
}

.times {
  font-size: 66px;
  line-height: 62px;
  color: var(--pale);
}

.people {
  font-size: 23px;
  line-height: 26px;
}

.going .burst {
  opacity: 0;
  transition: opacity 0.45s ease-in;
}

.going .den {
  transform: scale(0.6);
  transition: transform 0.45s ease-in;
}
`,
};

/** The names go up between two hedges, as at the end of any film, then the last card. Sizes are shares of the box's width. */
export const END_CREDITS: ThemeHtml = {
  html: html`<div class="band"></div>
<div class="roll">
  <p class="big jo">{first}</p>
  <div class="group" each="group">
    <h5>{label}</h5>
    <div class="names">{names}</div>
  </div>
</div>
<div class="end">
  ${sprig("look", 70, 34, eyes(35, 17, 12))}
  <p class="big jo">{last}</p>
  <p class="small">{time}</p>
</div>
${HEDGE("left")}${HEDGE("right")}`,
  css: css`${WOOD}${HEDGE_CSS}
body {
  font-family: var(--ss-font);
  font-weight: 700;
  color: var(--ss-card-text);
  text-align: center;
  text-shadow: var(--ss-text-shadow);
  overflow-wrap: anywhere;
}

.band {
  position: absolute;
  inset: 0 23%;
  background: radial-gradient(ellipse at 50% 45%, color-mix(in srgb, var(--ss-x-glow) 85%, transparent), transparent 75%), var(--ss-card);
  opacity: var(--ss-card-opacity);
}

.left {
  left: 24%;
  transform: translateX(-50%);
}

.right {
  right: 24%;
  transform: translateX(50%) scaleX(-1);
}

.roll,
.end {
  position: absolute;
  right: 29%;
  left: 29%;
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

.end {
  top: 50%;
  transform: translateY(-50%);
  visibility: hidden;
}

.over .end {
  visibility: visible;
  animation: seen 1s ease-out;
}

@keyframes seen {
  from {
    opacity: 0;
  }
}

.look {
  top: -5cqw;
  left: 50%;
  width: 5cqw;
  height: auto;
  translate: -50%;
}

p,
h5 {
  margin: 0;
}

.big {
  font-size: 6.4cqw;
  line-height: 0.98;
  text-wrap: balance;
}

.small {
  margin-top: 0.8cqw;
  font-size: 2.1cqw;
  color: var(--pale);
}

:is(.big, .small):empty {
  display: none;
}

h5 {
  padding: 3.2cqw 0 0.4cqw;
  font: 700 1.7cqw/1.2 var(--ss-x-label);
  color: var(--pale);
}

.big:empty + .group h5 {
  padding-top: 0;
}

.names {
  font-size: 2.05cqw;
  line-height: 1.36;
}

/* What ShowSteward writes after a name: "14 months". */
.ss-detail {
  font-size: 1.55cqw;
  color: var(--quiet);
}
`,
};

/** A picture in the hedge, with thorns at two of its corners. */
export const IMAGE: ThemeHtml = {
  html: html`<div class="card hole">
  <div class="view">{picture}</div>
  <div class="words jo">{label}</div>
  ${TWINE("one-corner")}${TWINE("two-corner")}
</div>`,
  css: css`${WOOD}${PLACED}
.framed {
  padding: 14px;
}

.card {
  --round: 1.2;
  display: flex;
  flex-direction: column;
  max-height: 100%;
  padding: 12px;
  zoom: 1;
}

.view {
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
.words {
  position: relative;
  z-index: 2;
  flex: none;
  overflow: hidden;
  padding: 7px 26px 0;
  font-size: calc(33px * var(--ss-size));
  line-height: 1.1;
  text-align: center;
  text-overflow: ellipsis;
}

.words:empty {
  display: none;
}

.one-corner {
  top: -12px;
  left: -12px;
}

.two-corner {
  right: -12px;
  bottom: -12px;
  transform: rotate(180deg);
}

body:not(.framed) {
  padding: 0;
}

body:not(.framed) .card {
  padding: 0;
}

body:not(.framed) :is(.card::before, .sprig) {
  display: none;
}
`,
};
