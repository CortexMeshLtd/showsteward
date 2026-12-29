/** The wheel, on a racing tyre held by its nut, and the burst of an emote several people sent at once. */
import { EMOTES, EMOTES_CSS } from "../floating-emotes.js";
import { WHEEL_CSS, WHEEL_FACE } from "../turning-wheel.js";
import { css, html, type ThemeHtml } from "../theme-html.js";
import { BOARD, COLOURS } from "./parts.js";

export const WHEEL: ThemeHtml = {
  html: html`<div class="stage">
  <div class="tyre">
    <div class="face">${WHEEL_FACE}</div>
    <i class="pointer"></i>
    <i class="nut"><i></i></i>
  </div>
  <div class="card">
    <div class="top"><span class="lb">{label}</span><span class="pl ye test">{test}</span></div>
    <div class="pl ye result">{result}</div>
  </div>
</div>`,
  css: css`${COLOURS}${BOARD}${WHEEL_CSS}
/* In em, of which the box's shorter side has 56.25. */
.stage {
  --wheel-first: var(--ss-accent);
  --wheel-second: var(--plate);
  --wheel-third: var(--ss-x-second);
  --wheel-between: color-mix(in srgb, var(--plate) 10%, var(--ink));
  --wheel-on-first: var(--on-accent);
  --wheel-on-second: var(--ink);
  --wheel-on-third: lab(from var(--ss-x-second) clamp(6, (52 - l) * 999, 97) 0 0);
  --wheel-on-between: var(--plate);
  position: absolute;
  inset: 0;
  font-family: var(--ss-font);
  font-size: calc(100cqmin / 56.25);
}

.coming .stage {
  animation: come 0.4s cubic-bezier(0.2, 0.8, 0.2, 1) both;
}

.going .stage {
  animation: go 0.4s ease-in both;
}

/* It rolls in from the pit wall, and off. */
@keyframes come {
  from {
    opacity: 0;
    transform: translateX(-30em) rotate(-70deg);
  }
}

@keyframes go {
  to {
    opacity: 0;
    transform: translateX(30em) rotate(70deg);
  }
}

/* The tread round the outside, and the coloured ring on its wall. */
.tyre {
  position: absolute;
  left: 50%;
  top: 50%;
  width: 49em;
  height: 49em;
  transform: translate(-50%, -50%);
  border-radius: 50%;
  background: repeating-conic-gradient(#08090a 0 3deg, #303437 3deg 4.500deg);
  filter: drop-shadow(0 0.6em 1em #00000080);
}

.tyre::before {
  content: "";
  position: absolute;
  inset: 0.8em;
  border-radius: 50%;
  background: radial-gradient(closest-side, transparent 92.600%, var(--ss-accent) 93% 95.200%, transparent 95.600%), radial-gradient(closest-side, #0d0e0f 88%, #1f2224 97%, #0d0e0f);
}

.face {
  position: absolute;
  inset: 4em;
  border-radius: 50%;
}

.wheel {
  --rim: var(--ss-x-metal);
  border: 0.7em solid var(--rim);
  font-weight: 700;
}

.pointer {
  position: absolute;
  left: 50%;
  top: -1.2em;
  z-index: 2;
  width: 5em;
  height: 6.6em;
  transform: translateX(-50%);
  background: var(--ink);
  clip-path: polygon(0 0, 100% 0, 100% 55%, 50% 100%, 0 55%);
}

.pointer::before {
  content: "";
  position: absolute;
  inset: 0.5em 0.5em 0.9em;
  background: var(--flag) 0 0 / 2em 2em;
  clip-path: polygon(0 0, 100% 0, 100% 52%, 50% 100%, 0 52%);
}

/* The wheel nut. */
.nut {
  position: absolute;
  left: 50%;
  top: 50%;
  z-index: 2;
  display: grid;
  place-items: center;
  width: 7.4em;
  height: 6.4em;
  background: linear-gradient(color-mix(in srgb, var(--ss-x-metal) 50%, #fff), var(--ss-x-metal) 45%, color-mix(in srgb, var(--ss-x-metal) 65%, #000));
  clip-path: polygon(25% 0, 75% 0, 100% 50%, 75% 100%, 25% 100%, 0 50%);
  transform: translate(-50%, -50%);
}

.nut i {
  width: 3.6em;
  height: 3.6em;
  border: 0.4em solid var(--ink);
  border-radius: 50%;
  background: var(--ss-accent);
}

.card {
  position: absolute;
  left: 50%;
  bottom: 6%;
  z-index: 3;
  display: none;
  width: max-content;
  max-width: 78%;
  padding: 0.2em;
  font-size: calc(2.1em * var(--ss-size));
  zoom: 1;
  transform: translateX(-50%);
}

.landed .card {
  display: block;
  animation: say 0.4s cubic-bezier(0.2, 0.9, 0.3, 1) both;
}

.landed .result {
  animation: across 0.4s cubic-bezier(0.2, 0.9, 0.3, 1) 0.1s both;
}

@keyframes say {
  from {
    opacity: 0;
    transform: translateX(-50%) translateY(2em);
  }
}

@keyframes across {
  from {
    clip-path: inset(0 0 0 100%);
  }

  to {
    clip-path: inset(0);
  }
}

.top {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 0.4em;
}

.lb,
.test {
  font-size: 0.9em;
  line-height: 1.5;
}

.result {
  padding: 0 0.5em 0.08em;
  overflow-wrap: anywhere;
  font-size: 2.1em;
  font-weight: 800;
  line-height: 1.12;
  text-align: center;
}
`,
};

export const EMOTE_WALL: ThemeHtml = {
  html: html`${EMOTES}<div class="combo" each="combo">
  <div class="burst">
    <div class="rings"></div>
    <div class="big">{emote}</div>
    <div class="card">
      <div class="row"><b class="pl one name">{name}</b><b class="pl ye num times">{times}</b></div>
      <div class="lb">{people}</div>
    </div>
  </div>
</div>`,
  css: css`${COLOURS}${BOARD}${EMOTES_CSS}
.burst {
  position: absolute;
  inset: 0;
  animation: burst 0.45s cubic-bezier(0.2, 1.4, 0.4, 1);
}

.going .burst {
  opacity: 0;
  transform: scale(0.3);
  transition:
    opacity 0.5s ease-in,
    transform 0.5s ease-in;
}

@keyframes burst {
  from {
    opacity: 0;
    transform: scale(0.3);
  }
}

/* A chequered ring that turns slowly round the emote, two rows of it. */
.rings {
  position: absolute;
  left: 50%;
  top: 44%;
  width: 520px;
  aspect-ratio: 1;
  transform: translate(-50%, -50%);
  animation: turn 30s linear infinite;
}

.rings::before,
.rings::after {
  content: "";
  position: absolute;
  inset: 0;
  border-radius: 50%;
  background: repeating-conic-gradient(var(--plate) 0 7.500deg, var(--ink) 7.500deg 15deg);
  mask: radial-gradient(closest-side, transparent 88%, #000 88.400% 99.600%, transparent);
}

.rings::after {
  background: repeating-conic-gradient(from 7.500deg, var(--plate) 0 7.500deg, var(--ink) 7.500deg 15deg);
  mask: radial-gradient(closest-side, var(--ink) 0 0, transparent 0 76%, #000 76.400% 88%, transparent 88.400%);
}

@keyframes turn {
  to {
    transform: translate(-50%, -50%) rotate(1turn);
  }
}

.big {
  --big: 250px;
  --tile: var(--ss-accent);
  position: absolute;
  left: 50%;
  top: 44%;
  transform: translate(-50%, -50%);
  font-family: var(--ss-font);
}

/* The accent shines behind it. */
.big::before {
  content: "";
  position: absolute;
  inset: -70px;
  border-radius: 50%;
  background: radial-gradient(closest-side, color-mix(in srgb, var(--ss-accent) 75%, transparent) 30%, transparent);
}

.big .ss-picture {
  position: relative;
  animation: breathe 1.2s ease-in-out infinite alternate;
}

@keyframes breathe {
  to {
    transform: scale(1.08);
  }
}

.card {
  position: absolute;
  left: 50%;
  top: min(44% + 268px / var(--ss-size), 100% - 104px);
  max-width: 80%;
  transform: translateX(-50%);
}

.no-label .card {
  display: none;
}

.row {
  display: flex;
  justify-content: center;
  gap: 5px;
  font-size: 44px;
  font-weight: 800;
  line-height: 54px;
}

.row .pl {
  padding: 0 14px;
}

.lb {
  padding-top: 3px;
  font-size: 24px;
  text-align: center;
}
`,
};
