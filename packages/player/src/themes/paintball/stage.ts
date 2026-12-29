/** What takes the whole stage: the wheel, the emote everybody sends, and the end credits. */
import { EMOTES, EMOTES_CSS } from "../floating-emotes.js";
import { WHEEL_CSS, WHEEL_FACE } from "../turning-wheel.js";
import { css, html, type ThemeHtml } from "../theme-html.js";
import { BLOTS } from "./blots.js";
import { box, inkOn, OUTLINED, PILL, WORDS } from "./parts.js";

/** Everything is in em, of which its box's shorter side has 56.25. The wheel lies in a splash, and a falling drop points at what it lands on. */
export const WHEEL: ThemeHtml = {
  html: html`<div class="stage">
  <div class="disc">
    <svg class="behind" viewBox="0 0 400 400" aria-hidden="true"><path d="${BLOTS.stage}"></path></svg>
    <svg class="behind over" viewBox="0 0 400 400" aria-hidden="true"><path d="${BLOTS.stage}"></path></svg>
    <i class="rim"></i>
    ${WHEEL_FACE}
    <svg class="falling" viewBox="0 0 48 70" aria-hidden="true"><path class="edge" d="M24 70C16 54 0 42 0 24a24 24 0 0 1 48 0c0 18-16 30-24 46z"></path><path class="drop" d="M24 58C18 46 6 38 6 24a18 18 0 0 1 36 0c0 14-12 22-18 34z"></path><path class="shine" d="M13 22c1-6 5-9 10-9" fill="none" stroke="#fff" stroke-width="4" stroke-linecap="round"></path></svg>
    <i class="hub"></i>
  </div>
  <div class="card">
    <svg class="pool" viewBox="34 24 906 308" preserveAspectRatio="none" aria-hidden="true"><path class="round" d="${BLOTS.rim}"></path><path class="paint" d="${BLOTS.pool}"></path></svg>
    <div class="tab"><span class="one hd">{label}</span><span class="test">{test}</span></div>
    <div class="result hd outlined">{result}</div>
  </div>
</div>`,
  css: css`${WHEEL_CSS}${box("center")}${WORDS}${OUTLINED}
.stage {
  --round: oklch(from var(--ss-fill-top) min(l, 0.26) c h);
  --wheel-first: var(--paint);
  --wheel-second: var(--third);
  --wheel-third: var(--second);
  --wheel-between: var(--round);
  --wheel-on-first: oklch(from var(--paint) clamp(0.18, (0.66 - l) * 1000, 1) 0.09 290);
  --wheel-on-second: ${inkOn("var(--third)")};
  --wheel-on-third: ${inkOn("var(--second)")};
  --wheel-on-between: #fff;
  position: absolute;
  inset: 0;
  font: 800 calc(100cqmin / 56.25) / 1.25 var(--ss-font);
}

.coming .stage {
  animation: splat 0.45s cubic-bezier(0.2, 1.4, 0.4, 1) both;
}

.going .stage {
  animation: run 0.45s ease-in both;
}

@keyframes splat {
  from {
    opacity: 0;
    transform: scale(0.3) rotate(-12deg);
  }
}

@keyframes run {
  to {
    opacity: 0;
    transform: translateY(6em) scaleY(1.25);
  }
}

.disc {
  position: absolute;
  left: 50%;
  top: 50%;
  width: 40em;
  height: 40em;
  transform: translate(-50%, -50%);
}

.behind {
  position: absolute;
  inset: -7em;
  width: 54em;
  height: 54em;
  fill: var(--second);
}

.over {
  fill: var(--paint);
  transform: rotate(77deg) scale(0.94);
}

.rim {
  position: absolute;
  inset: -1.4em;
  background: var(--round);
  border-radius: 50%;
}

.wheel {
  border: 0.5em solid #fff;
}

.falling {
  position: absolute;
  left: 50%;
  top: -3.6em;
  z-index: 2;
  width: 4.4em;
  height: 6.4em;
  transform: translateX(-50%);
}

.edge {
  fill: var(--round);
}

.drop {
  fill: #fff;
}

.shine {
  stroke: var(--second);
}

.hub {
  position: absolute;
  left: 50%;
  top: 50%;
  z-index: 2;
  width: 6em;
  height: 6em;
  background: radial-gradient(circle at 36% 32%, #ffffffb3 0 0.55em, transparent 0.62em), var(--third);
  border: 0.9em solid var(--round);
  border-radius: 50%;
  transform: translate(-50%, -50%);
}

/* What it landed on lies in a pool of paint, as an alert's name does. */
.card {
  zoom: normal;
  position: absolute;
  left: 50%;
  bottom: 1%;
  z-index: 3;
  display: none;
  min-width: 13em;
  width: max-content;
  max-width: 78%;
  padding: 1.6em 3.2em 1.9em;
  font-size: calc(1.8em * var(--k));
  text-align: center;
  color: ${inkOn("var(--paint)")};
  transform: translateX(-50%);
}

.landed .card {
  display: block;
  animation: say 0.45s cubic-bezier(0.2, 1.5, 0.4, 1) both;
}

@keyframes say {
  from {
    opacity: 0;
    transform: translateX(-50%) scale(0.3);
  }

  to {
    transform: translateX(-50%);
  }
}

.pool {
  position: absolute;
  inset: 0;
  z-index: -1;
  width: 100%;
  height: 100%;
}

.round {
  fill: var(--round);
}

.paint {
  fill: var(--paint);
}

.tab {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 0.6em;
  font-size: 1.1em;
}

.test {
  font-size: 0.8em;
  line-height: 1.4;
}

.result {
  --line: 0.05em;
  font-size: 2.6em;
  line-height: 1.12;
  overflow-wrap: anywhere;
}
`,
};

const DROPS = [15, 49, 88, 121, 160, 198, 233, 270, 305, 338];
/** Several people send the same emote at once: it is thrown on in two paints, and drops of them fly off. */
export const EMOTE_WALL: ThemeHtml = {
  html: html`${EMOTES}<div class="combo" each="combo">
  <div class="burst">
    <div class="drops">${DROPS.map((turn, i) => `<i style="--turn: ${turn}deg; --far: ${290 + (i % 3) * 45}px; --big: ${16 + ((i * 7) % 4) * 7}px"></i>`).join("")}</div>
    <svg class="blot under" viewBox="0 0 400 400" aria-hidden="true"><path d="${BLOTS.stage}"></path></svg>
    <svg class="blot" viewBox="0 0 400 400" aria-hidden="true"><path d="${BLOTS.stage}"></path></svg>
    <div class="big">{emote}</div>
    <div class="card pill">
      <div class="tab"><span class="one">{name}</span><b class="times hd">{times}</b></div>
      <div class="people">{people}</div>
    </div>
  </div>
</div>`,
  css: css`${EMOTES_CSS}${box("center")}${PILL}${WORDS}
.burst {
  position: absolute;
  inset: 0;
}

.going .burst {
  opacity: 0;
  transform: translateY(110px) scaleY(1.3);
  transition:
    opacity 0.5s ease-in,
    transform 0.5s ease-in;
}

.blot,
.drops,
.big {
  position: absolute;
  left: 50%;
  top: 44%;
}

.blot {
  width: 490px;
  height: 490px;
  margin: -245px;
  fill: var(--paint);
  animation: splat 0.5s cubic-bezier(0.2, 1.5, 0.4, 1) 0.1s backwards;
}

.under {
  fill: var(--second);
  transform: rotate(118deg) scale(1.06);
  animation-delay: 0s;
}

@keyframes splat {
  from {
    transform: scale(0) rotate(40deg);
  }
}

/* Thrown out once, and they stay where they land. */
.drops i {
  position: absolute;
  width: var(--big);
  height: var(--big);
  margin: calc(var(--big) / -2);
  background: var(--third);
  border-radius: 50%;
  transform: rotate(var(--turn)) translateY(calc(var(--far) * -1));
  animation: fly 0.6s cubic-bezier(0.1, 0.7, 0.4, 1) 0.1s backwards;
}

.drops i:nth-child(3n) {
  background: var(--paint);
}

.drops i:nth-child(3n + 1) {
  background: var(--second);
}

@keyframes fly {
  from {
    transform: rotate(var(--turn)) translateY(-60px) scale(0.2);
  }
}

.big {
  --big: 230px;
  --tile: var(--third);
  font-family: var(--ss-font);
  transform: translate(-50%, -50%);
  animation: pop 0.4s cubic-bezier(0.2, 1.5, 0.4, 1) 0.2s backwards;
}

@keyframes pop {
  from {
    opacity: 0;
    scale: 0.3;
  }
}

.big .ss-picture {
  animation: beat 0.6s ease-in-out infinite alternate;
}

@keyframes beat {
  to {
    transform: scale(1.09);
  }
}

.card {
  --r: calc(var(--ss-corners) * 1.8);
  position: absolute;
  left: 50%;
  top: 60%;
  max-width: 80%;
  padding: 2px 30px 9px;
  font-size: 30px;
  text-align: center;
  transform: translateX(-50%);
  animation: pop 0.4s cubic-bezier(0.2, 1.5, 0.4, 1) 0.3s backwards;
}

.no-label .card {
  display: none;
}

.tab {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 12px;
}

.times {
  flex: none;
  font-size: 48px;
  line-height: 54px;
  color: var(--number);
}

.people {
  font-size: 24px;
  color: var(--quiet);
}
`,
};

/** The names go up a dark wall with paint running down from the top of it, then the last card. Sizes are shares of its box's width. */
export const END_CREDITS: ThemeHtml = {
  html: html`<div class="wall"></div>
<div class="roll">
  <p class="big outlined">{first}</p>
  <div class="group" each="group">
    <h5>{label}</h5>
    <div class="names">{names}</div>
  </div>
</div>
<svg class="wet" viewBox="0 0 520 70" preserveAspectRatio="none" aria-hidden="true"><path class="c" d="M0 0H520V18C505 18 503 22 503 32a8 8 0 0 1-16 0C487 20 470 17 440 17 420 17 418 24 418 44a9 9 0 0 1-18 0C400 20 380 16 340 16H0z"></path><path class="b" d="M0 0H350C340 12 322 12 318 22 316 30 316 34 316 38a7 7 0 0 1-14 0C302 18 285 14 250 14 226 14 224 24 224 52a10 10 0 0 1-20 0C204 22 190 15 150 15H0z"></path><path class="a" d="M0 0H200C190 11 172 11 160 13 142 16 140 24 140 36a8 8 0 0 1-16 0C124 20 112 16 92 16 70 16 68 26 68 58a9 9 0 0 1-18 0C50 24 44 17 24 17 16 17 0 18 0 18z"></path></svg>
<div class="end">
  <p class="big outlined">{last}</p>
  <p class="small">{time}</p>
</div>`,
  css: css`${box("center")}${OUTLINED}
body {
  display: block;
  padding: 0;
  font: 800 2.3cqw / 1.45 var(--ss-font);
  text-align: center;
  overflow-wrap: anywhere;
}

.wall {
  position: absolute;
  inset: 0 24%;
  background: var(--ss-fill-top);
  opacity: 0.92;
}

/* In front, so that the names go up behind the paint. */
.wet {
  position: absolute;
  top: 0;
  left: 24%;
  width: 52%;
  height: 7cqw;
}

.a {
  fill: var(--paint);
}

.b {
  fill: var(--third);
}

.c {
  fill: var(--second);
}

.roll,
.end {
  position: absolute;
  right: 26%;
  left: 26%;
  color: var(--ss-card-text);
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
  top: 14%;
  animation: none;
  transform: translateY(calc(-1 * round(down, round(up, 100%, 80cqh) * var(--share), 80cqh)));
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
  animation: slap 0.6s cubic-bezier(0.2, 1.5, 0.4, 1);
}

@keyframes slap {
  from {
    opacity: 0;
    transform: translateY(-50%) scale(0.4);
  }
}

.big {
  --line: 0.2cqw;
  --round: oklch(from var(--paint) min(l, 0.6) c h);
  font: 800 4.6cqw / 1.14 var(--ss-x-big);
  text-wrap: balance;
}

.small {
  margin-top: 1.4cqw;
  color: var(--number);
}

:is(.big, .small):empty {
  display: none;
}

/* The headings are pills of paint, turn about. */
h5 {
  width: fit-content;
  max-width: 100%;
  margin: 3cqw auto 0.8cqw;
  padding: 0 1.6cqw;
  font: 800 2cqw / 1.55 var(--ss-x-big);
  color: ${inkOn("var(--third)")};
  background: var(--third);
  border-radius: calc(var(--ss-corners) * 1.2);
}

.group:nth-child(3n) h5 {
  color: ${inkOn("var(--second)")};
  background: var(--second);
}

.group:nth-child(3n + 1) h5 {
  color: ${inkOn("var(--paint)")};
  background: var(--paint);
}

.big:empty + .group h5 {
  margin-top: 0;
}

/* What ShowSteward writes after a name: "14 months". */
.ss-detail {
  font-size: 1.8cqw;
  color: var(--quiet);
}
`,
};
