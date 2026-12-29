/** The wheel, set in a ring of marked stone, and an emote that several people send at once, in a ring of lit marks. */
import { EMOTES, EMOTES_CSS } from "../floating-emotes.js";
import { WHEEL_CSS, WHEEL_FACE } from "../turning-wheel.js";
import { css, html, type ThemeHtml } from "../theme-html.js";
import { carved, MARKS_CSS, marksInRing, STONE, TEST } from "./parts.js";

/** All in em, of which the box's shorter side has 56.25, so it grows and shrinks with the box. */
export const WHEEL: ThemeHtml = {
  html: html`<div class="stage">
  <div class="disc">
    ${WHEEL_FACE}
    <div class="ring">${carved("0 0 460 460", marksInRing(460, 213, 32, 0.68), 4.5, 2.4)}</div>
    <i class="hub"><svg viewBox="-3 1 22 24"><path d="M8 3L18 13 8 23 -2 13zM8 9v8" fill="none" stroke="currentColor" stroke-width="2.2"></path></svg></i>
    <i class="pointer"></i>
  </div>
  <div class="say all stone"><div class="top"><span class="lb one">{label}</span><span class="test">{test}</span></div><div class="result">{result}</div></div>
</div>`,
  css: css`${STONE}${TEST}${MARKS_CSS}${WHEEL_CSS}
body {
  display: block;
}

.stage {
  --wheel-first: hsl(from var(--ember) calc(h - 14) calc(s * 0.68) calc(l * 0.5));
  --wheel-second: hsl(from var(--moss) h calc(s * 0.95) calc(l * 0.55));
  --wheel-third: hsl(from var(--ember) calc(h + 175) calc(s * 0.3) calc(l * 0.53));
  --wheel-between: color-mix(in srgb, var(--ss-fill-bottom) 74%, #000);
  --wheel-on-first: #fff6e6;
  --wheel-on-second: #fff6e6;
  --wheel-on-third: #fff6e6;
  --wheel-on-between: var(--ss-card-text);
  position: absolute;
  inset: 0;
  font: 800 calc(100cqmin / 56.25) / 1.25 var(--ss-font);
  color: var(--ss-card-text);
}

.coming .stage {
  animation: come 0.4s cubic-bezier(0.2, 0.8, 0.2, 1) both;
}

.going .stage {
  animation: go 0.4s ease-in both;
}

@keyframes come {
  from {
    opacity: 0;
    transform: translateY(8em);
  }
}

@keyframes go {
  to {
    opacity: 0;
    transform: translateY(9em);
  }
}

.disc {
  position: absolute;
  top: 50%;
  left: 50%;
  width: 46em;
  height: 46em;
  border-radius: 50%;
  transform: translate(-50%, -50%);
}

.wheel {
  border: 3.4em solid color-mix(in srgb, var(--ss-fill-top), var(--ss-fill-bottom));
}

/* The rock's own light and shade, and the marks, which stand still while it turns. */
.ring {
  position: absolute;
  inset: 0;
  border-radius: 50%;
  box-shadow:
    inset 0 0.4em 0.3em #ffffff40,
    inset 0 -0.5em 0.4em #00000080,
    0 0.3em 0.8em #00000080;
}

.ring::before {
  content: "";
  position: absolute;
  inset: 3.3em;
  border: 0.45em solid var(--groove);
  border-radius: 50%;
}

.marks {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
}

.lit {
  opacity: 0.35;
  transition: opacity 0.6s;
}

.landed .lit {
  opacity: 1;
}

/* A flint, with its point in the wheel. */
.pointer {
  position: absolute;
  top: -1.3em;
  left: 50%;
  z-index: 2;
  width: 4.4em;
  height: 6.6em;
  transform: translateX(-50%);
  background: linear-gradient(100deg, var(--ember-white), var(--ember) 46%, var(--ember-deep) 50%);
  clip-path: polygon(22% 0, 70% 3%, 100% 26%, 82% 52%, 52% 100%, 40% 88%, 14% 50%, 0 20%);
}

.hub {
  position: absolute;
  top: 50%;
  left: 50%;
  z-index: 2;
  display: grid;
  place-items: center;
  width: 7em;
  height: 7em;
  color: var(--ember);
  background: linear-gradient(150deg, var(--ss-fill-top), var(--ss-fill-bottom));
  clip-path: polygon(30% 3%, 68% 0, 96% 27%, 100% 66%, 74% 97%, 34% 100%, 3% 74%, 0 32%);
  transform: translate(-50%, -50%);
}

.hub svg {
  width: 3.6em;
  height: 3.6em;
}

.say {
  position: absolute;
  bottom: 9%;
  left: 50%;
  z-index: 3;
  display: none;
  width: max-content;
  max-width: 78%;
  padding: 0.35em 1.7em 0.6em 1.4em;
  font-size: calc(1.75em * var(--ss-size));
  text-align: center;
  transform: translateX(-50%);
  zoom: 1;
}

.landed .say {
  display: block;
  animation: say 0.4s cubic-bezier(0.2, 0.8, 0.2, 1) both;
}

@keyframes say {
  from {
    opacity: 0;
    transform: translate(-50%, 1.4em);
  }
}

.top {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 0.5em;
}

.say .lb {
  font-size: 0.85em;
}

.say .test {
  font-size: 0.7em;
  line-height: 1.4;
}

.result {
  font-size: 1.7em;
  line-height: 1.15;
  color: var(--ember);
  overflow-wrap: anywhere;
}
`,
};

export const EMOTE_WALL: ThemeHtml = {
  html: html`${EMOTES}<div class="combo" each="combo">
  <div class="burst">
    <div class="ring"><div class="turn">${carved("0 0 460 460", marksInRing(460, 192, 24, 0.9), 5.5, 2.6)}</div></div>
    <div class="big">{emote}</div>
    <div class="card"><div class="all stone"><b class="one">{name}</b><span class="times rune">{times}</span><div class="lb">{people}</div></div></div>
  </div>
</div>`,
  css: css`${STONE}${MARKS_CSS}${EMOTES_CSS}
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

/* A round of rock with the emote on it. */
.ring {
  position: absolute;
  top: 44%;
  left: 50%;
  width: 460px;
  height: 460px;
  border-radius: 50%;
  background: radial-gradient(circle, color-mix(in srgb, var(--ember) 45%, transparent), transparent 50%), radial-gradient(circle, var(--under) 66%, color-mix(in srgb, var(--ss-fill-top), var(--ss-fill-bottom)) 66.5%);
  box-shadow:
    inset 0 5px 3px #ffffff40,
    inset 0 -6px 4px #00000080;
  transform: translate(-50%, -50%);
}

.turn {
  position: absolute;
  inset: 0;
  animation: turn 60s linear infinite;
}

@keyframes turn {
  to {
    transform: rotate(1turn);
  }
}

.marks {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
}

.big {
  --big: 215px;
  --tile: var(--ember-deep);
  position: absolute;
  top: 44%;
  left: 50%;
  font-family: var(--ss-font);
  transform: translate(-50%, -50%);
}

.big .ss-picture {
  animation: breathe 1.2s ease-in-out infinite alternate;
}

@keyframes breathe {
  to {
    transform: scale(1.08);
  }
}

.card {
  position: absolute;
  top: calc(44% + 200px);
  left: 0;
  right: 0;
  display: flex;
  justify-content: center;
}

.no-label .card {
  display: none;
}

.all {
  max-width: 80%;
  padding: 5px 30px 9px 26px;
  font-size: 32px;
  line-height: 40px;
  text-align: center;
  white-space: nowrap;
}

.times {
  margin-left: 12px;
  font-size: 44px;
  color: var(--ember);
}

.all .lb {
  font-size: 22px;
  line-height: 26px;
}
`,
};
