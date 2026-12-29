/** The wheel, in a hoop with a big button in the middle, and the burst of an emote that several people send at once. */
import { EMOTES, EMOTES_CSS } from "../floating-emotes.js";
import { WHEEL_CSS, WHEEL_FACE } from "../turning-wheel.js";
import { css, html, type ThemeHtml } from "../theme-html.js";
import { BASE, deep, dots, TEST } from "./parts.js";

/** Everything is in em, of which the box's shorter side has 56.25, so it grows and shrinks with the box. */
export const WHEEL: ThemeHtml = {
  html: html`<div class="stage">
  <div class="disc">
    ${WHEEL_FACE}
    <i class="ring"></i>
    <i class="hub"></i>
    <svg class="pointer" viewBox="0 0 60 66"><path d="M30 62C10 42 5 32 5 21a25 17 0 0 1 50 0c0 11-5 21-25 41z"></path><path class="thread" d="M30 53C16 38 11.5 30 11.5 22a18.5 11.5 0 0 1 37 0c0 8-4.5 16-18.5 31z"></path></svg>
  </div>
  <div class="card linen sewn">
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
  --wheel-first: ${deep("var(--rose)")};
  --wheel-second: var(--denim);
  --wheel-third: var(--honey);
  --wheel-between: rgb(from var(--ss-fill-top) r g b / 1);
  --wheel-on-first: #fff;
  --wheel-on-second: oklch(from var(--denim) clamp(0, (0.6 - l) * 1000, 1) 0.01 h);
  --wheel-on-third: oklch(from var(--honey) clamp(0, (0.6 - l) * 1000, 1) 0.01 h);
  --wheel-on-between: var(--ss-card-text);
  position: absolute;
  inset: 0;
  font-size: calc(100cqmin / 56.25);
  text-shadow: none;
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
    transform: scale(0.85) rotate(-6deg);
  }
}

@keyframes go {
  to {
    opacity: 0;
    transform: scale(0.85);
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

/* The hoop: linen, with a row of stitches. */
.ring {
  position: absolute;
  inset: -1.5em;
  border: 2em solid rgb(from var(--ss-fill-top) r g b / 1);
  border-radius: 50%;
  box-shadow:
    0 0.3em 0.8em #00000066,
    inset 0 0.1em 0.5em #0000004d;
}

.ring::after {
  content: "";
  position: absolute;
  inset: -1.15em;
  border: 0.3em dashed var(--ss-border-colour);
  border-radius: 50%;
}

.pointer {
  position: absolute;
  left: 50%;
  top: -3.6em;
  width: 5em;
  height: 5.5em;
  fill: ${deep("var(--sage)")};
  transform: translateX(-50%);
  filter: drop-shadow(0 0.2em 0.2em #00000066);
}

.pointer .thread {
  fill: none;
  stroke: #ffffffb3;
  stroke-width: 2;
  stroke-dasharray: 6 4;
}

/* A button with four holes. */
.hub {
  --hole: radial-gradient(circle, oklch(from var(--rose) calc(l - 0.35) c h) 0.42em, transparent 0.5em);
  position: absolute;
  left: 50%;
  top: 50%;
  width: 6.4em;
  height: 6.4em;
  border: 0.7em solid ${deep("var(--rose)")};
  border-radius: 50%;
  background:
    var(--hole) -0.75em -0.75em / 100% 100% no-repeat,
    var(--hole) 0.75em -0.75em / 100% 100% no-repeat,
    var(--hole) -0.75em 0.75em / 100% 100% no-repeat,
    var(--hole) 0.75em 0.75em / 100% 100% no-repeat,
    var(--rose);
  box-shadow: 0 0.2em 0.5em #00000080;
  transform: translate(-50%, -50%);
}

.card {
  position: absolute;
  left: 50%;
  bottom: 6%;
  display: none;
  width: max-content;
  zoom: 1;
  max-width: 76%;
  padding: 0.6em 1.9em 0.7em;
  font-size: calc(1.8em * var(--ss-size));
  text-align: center;
  transform: translateX(-50%);
}

.landed .card {
  display: block;
  animation: say 0.4s cubic-bezier(0.2, 0.8, 0.2, 1) both;
}

@keyframes say {
  from {
    opacity: 0;
    transform: translateX(-50%) translateY(0.8em) scale(0.9);
  }
}

.top {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 0.5em;
}

.label,
.test {
  font-size: 0.85em;
}

.test {
  line-height: 1.4;
}

.result {
  font: 800 2em / 1.2 var(--ss-x-name);
  color: var(--strong);
  overflow-wrap: anywhere;
}
`,
};

export const EMOTE_WALL: ThemeHtml = {
  html: html`${EMOTES}<div class="combo" each="combo">
  <div class="burst">
    <div class="patch"></div>
    <div class="big">{emote}</div>
    <div class="card">
      <div class="linen sewn"><b class="one">{name}</b><span class="people">{people}</span></div><b class="n">{times}</b>
    </div>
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

/* A round patch with scalloped edges, which rocks a little. */
.patch {
  position: absolute;
  left: 50%;
  top: 44%;
  width: 380px;
  height: 380px;
  margin: -190px;
  border-radius: 50%;
  background: var(--rose-check);
  outline: 4px dashed var(--cream);
  outline-offset: -16px;
  box-shadow:
    0 0 0 10px ${deep("var(--rose)")},
    0 8px 18px 6px #00000066;
}

.big {
  --big: 220px;
  --tile: var(--rose);
  position: absolute;
  left: 50%;
  top: 44%;
  transform: translate(-50%, -50%);
  filter: drop-shadow(0 6px 6px #00000059);
}

.big .ss-picture {
  animation: breathe 1.2s ease-in-out infinite alternate;
}

@keyframes breathe {
  to {
    transform: scale(1.08) rotate(3deg);
  }
}

.card {
  position: absolute;
  left: 50%;
  top: calc(44% + 150px);
  display: flex;
  align-items: center;
  zoom: 1;
  max-width: 80%;
  font-size: calc(30px * var(--ss-size));
  transform: translateX(-50%);
}

.no-label .card {
  display: none;
}

.linen {
  min-width: 0;
  padding: 0.35em 1.1em 0.35em 0.9em;
  line-height: 1.2;
}

.linen b {
  display: block;
  font-weight: 800;
}

.people {
  font-size: 0.72em;
  color: var(--quiet);
  white-space: nowrap;
}

.n {
  position: relative;
  z-index: 1;
  flex: none;
  margin-left: -0.3em;
  padding: 0 0.4em;
  font: 800 1.9em / 1.5 var(--ss-x-name);
  color: #fff;
  background: ${dots(deep("var(--rose)"), "#ffffff30")};
  border-radius: var(--ss-corners);
  outline: var(--ss-border-width) dashed color-mix(in srgb, var(--rose) 20%, #fff);
  outline-offset: calc(-3px - var(--ss-border-width));
  box-shadow: var(--ss-shadow);
  text-shadow: none;
}
`,
};
