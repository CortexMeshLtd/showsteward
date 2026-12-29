/** The wheel in a round window's rim, and an emote that several people send at once in the middle of one that turns. */
import { EMOTES, EMOTES_CSS } from "../floating-emotes.js";
import { WHEEL_CSS, WHEEL_FACE } from "../turning-wheel.js";
import { css, html, type ThemeHtml } from "../theme-html.js";
import { GLASS, ROSE, ROSE_CSS, TEST } from "./parts.js";

/** All in em, of which the box's shorter side has 56.25, so it grows and shrinks with the box. */
export const WHEEL: ThemeHtml = {
  html: html`<div class="stage">
  <div class="disc">
    <div class="rim"></div>
    <div class="face">${WHEEL_FACE}</div>
    <div class="light"></div>
    <i class="hub">${ROSE}</i>
    <i class="pointer"></i>
  </div>
  <div class="say all frame"><div class="top purple"><span class="one">{label}</span><span class="test">{test}</span></div><div class="result glass">{result}</div></div>
</div>`,
  css: css`${GLASS}${TEST}${ROSE_CSS}${WHEEL_CSS}
body {
  display: block;
  padding: 0;
}

.stage {
  --wheel-first: var(--red);
  --wheel-second: var(--green);
  --wheel-third: var(--purple);
  --wheel-between: var(--blue);
  --wheel-on-first: #fff;
  --wheel-on-second: #fff;
  --wheel-on-third: #fff;
  --wheel-on-between: #fff;
  position: absolute;
  inset: 0;
  font: 700 calc(100cqmin / 56.25) / 1.25 var(--ss-font);
  color: var(--ss-card-text);
}

.coming .stage {
  animation: up 0.4s ease-out both;
}

.going .stage {
  animation: down 0.4s ease-in both;
}

@keyframes up {
  from {
    opacity: 0;
    transform: scale(0.94);
  }
}

@keyframes down {
  to {
    opacity: 0;
    transform: scale(0.94);
  }
}

.disc {
  position: absolute;
  top: 50%;
  left: 50%;
  width: 47em;
  height: 47em;
  border-radius: 50%;
  transform: translate(-50%, -50%);
}

/* 28 panes round it, which stand still while it turns. */
.rim {
  position: absolute;
  inset: 0;
  border-radius: 50%;
  background: radial-gradient(circle at 50% 0%, #ffffff66, transparent 55%), var(--round);
  box-shadow:
    inset 0 0 0 0.45em var(--lead),
    0 0.3em 0.9em #00000080;
}

.face {
  position: absolute;
  inset: 3.1em;
  border: 0.55em solid var(--lead);
  border-radius: 50%;
}

.light {
  position: absolute;
  inset: 3.6em;
  border-radius: 50%;
  background: radial-gradient(ellipse at 36% 12%, #ffffff47, transparent 55%);
}

.pointer {
  position: absolute;
  top: -1.4em;
  left: 50%;
  z-index: 2;
  width: 5em;
  height: 7em;
  background: var(--lead);
  clip-path: polygon(50% 0, 100% 40%, 50% 100%, 0 40%);
  transform: translateX(-50%);
}

.pointer::before {
  content: "";
  position: absolute;
  inset: 0.75em 0.6em 0.95em;
  background: linear-gradient(100deg, var(--ray), var(--sun) 49%, var(--dusk) 51%);
  clip-path: inherit;
}

.hub {
  position: absolute;
  top: 50%;
  left: 50%;
  z-index: 2;
  width: 7.4em;
  height: 7.4em;
  transform: translate(-50%, -50%);
}

/* The sun comes through all of them. */
.rim::after {
  content: "";
  position: absolute;
  inset: 0.45em;
  border-radius: 50%;
  background: var(--ray);
  opacity: 0;
}

.landed .rim::after {
  animation: glow 0.8s ease-in-out infinite alternate;
}

@keyframes glow {
  to {
    opacity: 0.5;
  }
}

.say {
  position: absolute;
  bottom: 9%;
  left: 50%;
  z-index: 3;
  display: none;
  width: max-content;
  min-width: 13em;
  max-width: 78%;
  font-size: calc(1.75em * var(--ss-size));
  text-align: center;
  border-width: 0.24em;
  transform: translateX(-50%);
  zoom: 1;
}

.landed .say {
  display: block;
  animation: say 0.4s ease-out both;
}

@keyframes say {
  from {
    opacity: 0;
    transform: translate(-50%, 0) scale(0.94);
  }
}

.top {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 0.5em;
  padding: 0.05em 1em 0.2em;
  border-bottom: 0.24em solid var(--lead);
}

.say .test {
  font-size: 0.7em;
  line-height: 1.4;
}

.result {
  padding: 0.1em 0.7em 0.3em;
  font-size: 1.8em;
  line-height: 1.12;
  color: var(--ray);
  overflow-wrap: anywhere;
}
`,
};

export const EMOTE_WALL: ThemeHtml = {
  html: html`${EMOTES}<div class="combo" each="combo">
  <div class="burst">
    <div class="rose-window"><div class="outer"></div><div class="inner"></div></div>
    <div class="big">{emote}</div>
    <div class="card"><div class="all"><b class="pane one glass">{name}</b><span class="pane sun times">{times}</span><div class="pane purple people">{people}</div></div></div>
  </div>
</div>`,
  css: css`${GLASS}${EMOTES_CSS}
body {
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

/* The sun behind a deep middle, in two rings of panes that turn against each other. */
.rose-window {
  position: absolute;
  top: 44%;
  left: 50%;
  width: 460px;
  height: 460px;
  transform: translate(-50%, -50%);
}

.rose-window > * {
  position: absolute;
  inset: 0;
  border: 7px solid var(--lead);
  border-radius: 50%;
}

.outer {
  background: radial-gradient(circle, transparent 60%, #ffffff40), var(--round);
  animation: turn 70s linear infinite;
}

.rose-window > .inner {
  inset: 44px;
  background: radial-gradient(circle, var(--lead) 0 63%, transparent 63.5%), var(--round);
  animation: turn 50s linear infinite reverse;
}

.inner::before {
  content: "";
  position: absolute;
  inset: 40px;
  border-radius: 50%;
  background: radial-gradient(circle, var(--sun), color-mix(in srgb, var(--sun) 40%, var(--ss-fill-top)) 45%, var(--ss-fill-top) 70%, var(--ss-fill-bottom));
}

@keyframes turn {
  to {
    transform: rotate(1turn);
  }
}

.big {
  --big: 215px;
  --tile: var(--red);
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
  top: calc(44% + 196px);
  left: 0;
  right: 0;
  display: flex;
  justify-content: center;
}

.no-label .card {
  display: none;
}

.all {
  display: grid;
  grid-template-columns: minmax(0, 1fr) auto;
  max-width: 80%;
  font-size: 32px;
  line-height: 46px;
  text-align: center;
  white-space: nowrap;
}

.pane {
  padding: 0 20px 4px;
  border: 5px solid var(--lead);
}

.times {
  margin-left: -5px;
  font-size: 40px;
}

.people {
  grid-column: 1 / -1;
  margin-top: -5px;
  font-size: 22px;
  line-height: 30px;
}
`,
};
