/** The wheel, drawn with a protractor and marked with a pencil, and the burst of an emote that several people send at once. */
import { EMOTES, EMOTES_CSS } from "../floating-emotes.js";
import { WHEEL_CSS, WHEEL_FACE } from "../turning-wheel.js";
import { css, html, type ThemeHtml } from "../theme-html.js";
import { BASE, GRID, TEST } from "./parts.js";

/** Everything is in em, of which the box's shorter side has 56.25, so it grows and shrinks with the box. */
export const WHEEL: ThemeHtml = {
  html: html`<div class="stage">
  <div class="disc">
    <i class="rim"></i>
    ${WHEEL_FACE}
    <i class="ring"></i>
    <i class="hub"></i>
    <svg class="pointer" viewBox="0 0 60 104"><path class="wood" d="M12 58 30 100 48 58z"></path><path class="lead" d="M24.5 87 30 100l5.5-13z"></path><path class="body" d="M12 14h36v44q-6 7-12 0-6 7-12 0-6 7-12 0z"></path><path class="end" d="M12 4h36v12H12z"></path><path class="edge" d="M24 16v42M36 16v42"></path></svg>
  </div>
  <div class="card sheet">
    <div class="top"><span class="label one">{label}</span><span class="test">{test}</span></div>
    <div class="result">{result}</div>
  </div>
</div>`,
  css: css`${BASE}${TEST}${WHEEL_CSS}
body {
  display: block;
  padding: 0;
}

.stage {
  --paper-solid: rgb(from var(--ss-fill-top) r g b / 1);
  --wheel-first: var(--warm);
  --wheel-second: rgb(from var(--shade) r g b / 1);
  --wheel-third: color-mix(in oklab, var(--line) 82%, var(--paper-solid));
  --wheel-between: var(--paper-solid);
  --wheel-on-first: oklch(from var(--paper-solid) calc(l - 0.12) c h);
  --wheel-on-second: var(--ss-card-text);
  --wheel-on-third: oklch(from var(--paper-solid) calc(l - 0.12) c h);
  --wheel-on-between: var(--ss-card-text);
  position: absolute;
  inset: 0;
  font-size: calc(100cqmin / 56.25);
}

.coming .stage {
  animation: come 0.4s ease-out both;
}

.going .stage {
  animation: go 0.4s ease-in both;
}

/* Drawn with a compass, from the middle out. */
@keyframes come {
  from {
    clip-path: circle(0);
  }

  to {
    clip-path: circle(75%);
  }
}

@keyframes go {
  from {
    clip-path: circle(75%);
  }

  to {
    clip-path: circle(0);
  }
}

.disc {
  position: absolute;
  left: 50%;
  top: 50%;
  width: 42em;
  height: 42em;
  transform: translate(-50%, -50%);
}

.rim,
.ring,
.rim::before {
  position: absolute;
  border-radius: 50%;
}

.rim {
  inset: -2.4em;
  background: var(--paper-solid);
  border: 0.22em solid var(--line);
  box-shadow: 0 0 0 0.3em var(--paper-solid);
}

/* The protractor's marks. */
.rim::before {
  content: "";
  inset: 0.35em;
  background: repeating-conic-gradient(from -0.3deg, var(--line) 0 0.6deg, transparent 0.6deg 5deg);
  mask: radial-gradient(closest-side, transparent calc(100% - 1.1em), #000 calc(100% - 1em));
}

.ring {
  inset: 0;
  border: 0.22em solid var(--line);
}

/* Where the compass stood. */
.hub {
  position: absolute;
  left: 50%;
  top: 50%;
  width: 5em;
  height: 5em;
  border: 0.22em solid var(--line);
  border-radius: 50%;
  background:
    linear-gradient(var(--warm), var(--warm)) 50% 50% / 0.2em 3em no-repeat,
    linear-gradient(var(--warm), var(--warm)) 50% 50% / 3em 0.2em no-repeat,
    radial-gradient(circle, transparent 0.85em, var(--warm) 0.9em 1.08em, transparent 1.13em),
    var(--paper-solid);
  transform: translate(-50%, -50%);
}

.pointer {
  position: absolute;
  left: 50%;
  top: -6.2em;
  width: 4.6em;
  height: 8em;
  overflow: visible;
  stroke: var(--paper-solid);
  stroke-width: 2.5;
  stroke-linejoin: round;
  transform: translateX(-50%);
}

.wood {
  fill: #f3dcb6;
}

.lead {
  fill: var(--paper-solid);
}

.body {
  fill: var(--warm);
}

.end {
  fill: var(--red);
}

.edge {
  fill: none;
  stroke-opacity: 0.5;
}

.card {
  position: absolute;
  left: 50%;
  bottom: 4%;
  display: none;
  width: max-content;
  zoom: 1;
  max-width: 76%;
  font-size: calc(1.9em * var(--ss-size));
  text-align: center;
  transform: translateX(-50%);
}

.landed .card {
  display: block;
  animation: say 0.4s ease-out both;
}

@keyframes say {
  from {
    clip-path: inset(0 100% 0 0);
  }

  to {
    clip-path: inset(0);
  }
}

.top {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 0.5em;
  padding: 0.15em 1.2em;
  border-bottom: var(--rule);
}

.label,
.test {
  font-size: 0.9em;
}

.test {
  line-height: 1.25;
}

.result {
  padding: 0.05em 0.7em 0.15em;
  font-size: 2.2em;
  line-height: 1.2;
  color: var(--warm);
  overflow-wrap: anywhere;
}
`,
};

export const EMOTE_WALL: ThemeHtml = {
  html: html`${EMOTES}<div class="combo" each="combo">
  <div class="burst">
    <div class="plan"><svg viewBox="0 0 400 400"><path d="M200 6V394M6 200H394" stroke-dasharray="16 6 4 6"></path><circle cx="200" cy="200" r="158"></circle><path class="size" d="M42 372H358M42 362V382M358 362V382M54 366 42 372 54 378M346 366 358 372 346 378"></path></svg></div>
    <div class="big">{emote}</div>
    <div class="card sheet"><div class="words"><b class="one">{name}</b><span class="people">{people}</span></div><b class="num">{times}</b></div>
  </div>
</div>`,
  css: css`${BASE}${EMOTES_CSS}
body {
  display: block;
  padding: 0;
}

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

/* The plan of an emote: a sheet with its middle marked and its size below. */
.plan {
  position: absolute;
  left: 50%;
  top: 44%;
  width: 400px;
  height: 400px;
  margin: -200px;
  background: ${GRID}, var(--ss-fill-top);
  outline: var(--rule);
  outline-offset: -7px;
}

.plan svg {
  display: block;
  fill: none;
  stroke: color-mix(in srgb, var(--line) 75%, transparent);
  stroke-width: 2.5;
}

.plan .size {
  stroke: var(--warm);
}

.big {
  --big: 230px;
  --tile: var(--shade);
  position: absolute;
  left: 50%;
  top: 44%;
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
  left: 50%;
  top: calc(44% + 193px);
  display: flex;
  zoom: 1;
  max-width: 80%;
  font-size: calc(32px * var(--ss-size));
  transform: translateX(-50%);
}

.no-label .card {
  display: none;
}

.words {
  min-width: 0;
  padding: 0.15em 0.7em 0.2em;
}

.words b {
  display: block;
}

.people {
  font-size: 0.75em;
  color: var(--quiet);
  white-space: nowrap;
}

.num {
  flex: none;
  display: grid;
  place-items: center;
  padding: 0 0.35em;
  font-size: 1.8em;
  border-left: var(--rule);
}
`,
};
