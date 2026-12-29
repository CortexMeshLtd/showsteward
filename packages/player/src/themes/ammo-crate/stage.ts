/** What takes the whole stage: the wheel, the emote everybody sends, and the end credits. */
import { EMOTES, EMOTES_CSS } from "../floating-emotes.js";
import { WHEEL_CSS, WHEEL_FACE } from "../turning-wheel.js";
import { css, html, type ThemeHtml } from "../theme-html.js";
import { box, PLATE, WORDS } from "./parts.js";

const RIVETS = [
  [97, 30.5],
  [97, 69.5],
  [69.5, 97],
  [30.5, 97],
  [3, 69.5],
  [3, 30.5],
  [30.5, 3],
  [69.5, 3],
]
  .map(([x, y]) => `radial-gradient(circle at ${x}% ${y}%, color-mix(in srgb, var(--ss-fill-bottom), var(--tab)) 0 0.5em, transparent 0.55em)`)
  .join(",\n    ");

/** Everything is in em, of which its box's shorter side has 56.25. The wheel is set in an eight-sided plate, and a round points at what it lands on. */
export const WHEEL: ThemeHtml = {
  html: html`<div class="stage">
  <div class="disc">
    <i class="edge"></i>
    <i class="steel"></i>
    ${WHEEL_FACE}
    <svg class="round" viewBox="0 0 36 72" aria-hidden="true">
      <path class="rim" d="M4 0H32V34C32 50 26 62 18 72 10 62 4 50 4 34z"/>
      <path class="case" d="M8 0H28V30H8z"/>
      <path class="tip" d="M8 34H28C28 46 24 56 18 64 12 56 8 46 8 34z"/>
      <path class="shine" d="M12 0h4v30h-4zM12 34h4v17c-3-5-4-10-4-17z"/>
    </svg>
    <i class="hub"></i>
  </div>
  <div class="card">
    <div class="tab"><span class="who one">{label}</span><span class="test">{test}</span></div>
    <div class="plate foot result st">{result}</div>
  </div>
</div>`,
  css: css`${WHEEL_CSS}${box("center")}${PLATE}${WORDS}
.stage {
  --wheel-first: var(--ss-accent);
  --wheel-second: var(--brass);
  --wheel-third: var(--ss-fill-top);
  --wheel-between: var(--tab);
  --wheel-on-first: oklch(from var(--ss-accent) clamp(0.2, (0.6 - l) * 1000, 1) 0.02 h);
  --wheel-on-second: var(--tab);
  --wheel-on-third: var(--tab);
  --wheel-on-between: var(--on-tab);
  position: absolute;
  inset: 0;
  font: 700 calc(100cqmin / 56.25) / 1.25 var(--ss-font);
}

.coming .stage {
  animation: land 0.4s cubic-bezier(0.2, 0.9, 0.3, 1) both;
}

.going .stage {
  animation: go 0.4s ease-in both;
}

@keyframes land {
  0% {
    opacity: 0;
    transform: scale(1.25) rotate(-3deg);
  }

  55% {
    opacity: 1;
    transform: scale(0.97) rotate(0.6deg);
  }
}

@keyframes go {
  to {
    opacity: 0;
    transform: translateY(-3em) scale(0.9);
  }
}

.disc {
  position: absolute;
  left: 50%;
  top: 50%;
  width: 41em;
  height: 41em;
  transform: translate(-50%, -50%);
}

.edge,
.steel {
  --eight: polygon(29.3% 0, 70.7% 0, 100% 29.3%, 100% 70.7%, 70.7% 100%, 29.3% 100%, 0 70.7%, 0 29.3%);
  position: absolute;
  inset: -2.6em;
  background: var(--tab);
  clip-path: var(--eight);
}

.steel {
  inset: -2em;
  background:
    ${RIVETS},
    linear-gradient(var(--ss-fill-top), var(--ss-fill-bottom));
}

.wheel {
  border: 0.8em solid var(--tab);
}

.round {
  position: absolute;
  left: 50%;
  top: -3em;
  z-index: 2;
  width: 2.9em;
  height: 5.8em;
  transform: translateX(-50%);
}

.rim {
  fill: var(--tab);
}

.case {
  fill: var(--brass);
}

.tip {
  fill: var(--ss-accent);
}

.shine {
  fill: #fff;
  opacity: 0.5;
}

.hub {
  position: absolute;
  left: 50%;
  top: 50%;
  z-index: 2;
  width: 6em;
  height: 6em;
  border-radius: 50%;
  background: var(--tab);
  transform: translate(-50%, -50%);
}

.hub::before {
  content: "";
  position: absolute;
  inset: 1.1em;
  background: linear-gradient(135deg, var(--brass-light), var(--brass-dark));
  clip-path: polygon(25% 5%, 75% 5%, 100% 50%, 75% 95%, 25% 95%, 0 50%);
}

.card {
  zoom: normal;
  position: absolute;
  left: 50%;
  bottom: 6%;
  z-index: 3;
  display: none;
  width: max-content;
  max-width: 76%;
  font-size: calc(1.9em * var(--k));
  text-align: center;
  transform: translateX(-50%);
}

.landed .card {
  display: block;
  animation: say 0.45s cubic-bezier(0.2, 0.9, 0.3, 1) both;
}

@keyframes say {
  0% {
    opacity: 0;
    transform: translateX(-50%) scale(1.4) rotate(-2deg);
  }

  60% {
    opacity: 1;
    transform: translateX(-50%) scale(0.97);
  }

  100% {
    transform: translateX(-50%);
  }
}

.tab {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 0.6em;
  padding: 0.15em 1em;
  background: var(--tab);
}

.test {
  font-size: 0.8em;
  line-height: 1.3;
}

.result {
  --corner: 0.4em;
  padding: 0.1em 0.7em 0.15em;
  font-size: 2.3em;
  line-height: 1.2;
  text-transform: uppercase;
  overflow-wrap: anywhere;
}
`,
};

const CASES = [18, 52, 97, 128, 163, 205, 241, 283, 316, 345];
/** Several people send the same emote at once: it is slammed on a plate, and empty cases fly from it. */
export const EMOTE_WALL: ThemeHtml = {
  html: html`${EMOTES}<div class="combo" each="combo">
  <div class="burst">
    <div class="cases">${CASES.map((turn, i) => `<i style="--turn: ${turn}deg; --far: ${i % 3 === 0 ? 400 : i % 3 === 1 ? 330 : 370}px"></i>`).join("")}</div>
    <div class="steel"></div>
    <div class="big">{emote}</div>
    <div class="card">
      <div class="tab"><span class="one">{name}</span><b class="times st">{times}</b></div>
      <div class="plate foot people">{people}</div>
    </div>
  </div>
</div>`,
  css: css`${EMOTES_CSS}${box("center")}${PLATE}${WORDS}
.burst {
  position: absolute;
  inset: 0;
  animation: slam 0.5s cubic-bezier(0.2, 0.9, 0.3, 1);
}

.going .burst {
  opacity: 0;
  transform: translateY(-60px) scale(0.8);
  transition:
    opacity 0.5s ease-in,
    transform 0.5s ease-in;
}

@keyframes slam {
  0% {
    opacity: 0;
    transform: scale(1.5) rotate(-4deg);
  }

  50% {
    opacity: 1;
    transform: scale(0.95) rotate(1deg);
  }

  75% {
    transform: scale(1.02);
  }
}

.steel,
.cases,
.big {
  position: absolute;
  left: 50%;
  top: 44%;
}

.steel {
  width: 400px;
  height: 400px;
  background: repeating-conic-gradient(from 5deg, var(--tab) 0 10deg, var(--brass) 10deg 20deg);
  clip-path: polygon(29.3% 0, 70.7% 0, 100% 29.3%, 100% 70.7%, 70.7% 100%, 29.3% 100%, 0 70.7%, 0 29.3%);
  transform: translate(-50%, -50%);
}

.steel::before {
  content: "";
  position: absolute;
  inset: 20px;
  background: linear-gradient(var(--ss-fill-top), var(--ss-fill-bottom));
  clip-path: inherit;
}

/* Thrown out once, and gone. */
.cases i {
  position: absolute;
  width: 14px;
  height: 44px;
  margin: -22px -7px;
  background: linear-gradient(90deg, var(--brass-dark) 0 20%, var(--brass-light) 20% 45%, var(--brass) 45% 80%, var(--brass-dark) 80%);
  animation: thrown 0.9s cubic-bezier(0.1, 0.7, 0.4, 1) both;
}

@keyframes thrown {
  from {
    transform: rotate(var(--turn)) translateY(-120px);
  }

  70% {
    opacity: 1;
  }

  to {
    opacity: 0;
    transform: rotate(var(--turn)) translateY(calc(var(--far) * -1)) rotate(260deg);
  }
}

.big {
  --big: 230px;
  --tile: var(--ss-accent);
  font-family: var(--ss-font);
  transform: translate(-50%, -50%);
}

.big .ss-picture {
  animation: beat 0.6s ease-in-out infinite alternate;
}

@keyframes beat {
  to {
    transform: scale(1.07);
  }
}

.card {
  position: absolute;
  left: 50%;
  top: 60%;
  max-width: 80%;
  font-size: 30px;
  text-align: center;
  transform: translateX(-50%);
}

.no-label .card {
  display: none;
}

.tab {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 12px;
  padding: 0 18px;
  background: var(--tab);
}

.times {
  flex: none;
  font-size: 44px;
  line-height: 54px;
  color: var(--brass-light);
}

.people {
  padding: 3px 18px;
  font-size: 24px;
}
`,
};

/** The names go up between two steel rails, then the last card. Sizes are shares of its box's width. */
export const END_CREDITS: ThemeHtml = {
  html: html`<div class="wall"></div>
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
  css: css`${box("center")}
body {
  display: block;
  padding: 0;
  font: 600 2.4cqw / 1.45 var(--ss-font);
  text-align: center;
  overflow-wrap: anywhere;
}

.wall {
  position: absolute;
  inset: 0 24%;
  background:
    linear-gradient(90deg, var(--ss-fill-bottom), var(--ss-fill-top) 60%, var(--ss-fill-bottom)) 0 0 / 0.7cqw 100% no-repeat,
    linear-gradient(90deg, var(--ss-fill-bottom), var(--ss-fill-top) 60%, var(--ss-fill-bottom)) 100% 0 / 0.7cqw 100% no-repeat,
    color-mix(in srgb, var(--tab) 88%, transparent);
}

.roll,
.end {
  position: absolute;
  right: 26%;
  left: 26%;
  color: var(--on-tab);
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
  animation: spray 0.9s ease-out;
}

@keyframes spray {
  from {
    clip-path: inset(0 100% 0 0);
  }

  to {
    clip-path: inset(0 -2% 0 0);
  }
}

.big {
  font: 800 4.2cqw / 1.12 var(--ss-x-stencil);
  text-transform: uppercase;
  text-wrap: balance;
  color: var(--ss-fill-top);
}

.small {
  margin-top: 1.4cqw;
  color: var(--brass-light);
}

:is(.big, .small):empty {
  display: none;
}

/* The headings are plates. */
h5 {
  width: fit-content;
  max-width: 100%;
  margin: 3cqw auto 0.8cqw;
  padding: 0.15cqw 1.6cqw;
  font: 800 1.9cqw / 1.5 var(--ss-x-stencil);
  color: var(--ss-card-text);
  background: linear-gradient(var(--ss-fill-top), var(--ss-fill-bottom));
  clip-path: polygon(0.55cqw 0, 100% 0, 100% calc(100% - 0.55cqw), calc(100% - 0.55cqw) 100%, 0 100%, 0 0.55cqw);
}

.big:empty + .group h5 {
  margin-top: 0;
}

/* What ShowSteward writes after a name: "14 months". */
.ss-detail {
  font-size: 1.8cqw;
  color: var(--brass-light);
}
`,
};
