/**
 * The wheel (O-25): square, in the middle of its box, with what it landed on over the bottom of it. The wheel that turns is
 * the widget's (widgets/wheel.ts), in the colours given here; the rim, the pointer and the hub are the theme's. Everything
 * is in em, of which its box's shorter side has 56.25, so it grows and shrinks with the box.
 */
import { WHEEL_CSS, WHEEL_FACE } from "../turning-wheel.js";
import { css, html } from "../theme-html.js";
import type { ClassicHtml } from "./classic-html.js";
import { BIG_CARD, LABEL } from "./parts.js";

export const WHEEL: ClassicHtml = {
  html: html`<div class="stage">
  <div class="disc">
    ${WHEEL_FACE}
    <i class="pointer"></i>
    <i class="hub"></i>
  </div>
  <div class="card">
    <div class="label"><span class="who">{label}</span><span class="test">{test}</span></div>
    <div class="result">{result}</div>
  </div>
</div>`,
  css: css`${BIG_CARD}${LABEL}${WHEEL_CSS}
.stage {
  --wheel-first: var(--ss-main);
  --wheel-second: var(--ss-accent);
  --wheel-third: var(--ss-x-bulbs);
  /* The card's colour, a little lighter. */
  --wheel-between: hsl(from var(--ss-fill-top) h s calc(l + 4) / 1);
  --wheel-on-first: color-mix(in srgb, var(--wheel-first) 10%, #000);
  --wheel-on-second: color-mix(in srgb, var(--wheel-second) 10%, #000);
  --wheel-on-third: color-mix(in srgb, var(--wheel-third) 10%, #000);
  --wheel-on-between: var(--ss-card-text);
  --rim: var(--ss-x-bulbs);
  --pointer: var(--ss-main);
  --hub: var(--ss-x-bulbs);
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

@keyframes come {
  from {
    opacity: 0;
    transform: scale(0.85);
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
  filter: drop-shadow(0 1em 2em #00000073);
}

.wheel {
  border: 0.9em solid var(--rim);
}

.pointer {
  position: absolute;
  left: 50%;
  top: -2em;
  z-index: 2;
  width: 4em;
  height: 4.4em;
  transform: translateX(-50%);
  background: var(--pointer);
  clip-path: polygon(0 0, 100% 0, 50% 100%);
}

.hub {
  position: absolute;
  left: 50%;
  top: 50%;
  z-index: 2;
  width: 6em;
  height: 6em;
  border-radius: 50%;
  background: var(--hub);
  transform: translate(-50%, -50%);
}

.card {
  position: absolute;
  left: 50%;
  bottom: 7%;
  z-index: 3;
  display: none;
  width: max-content;
  max-width: 70%;
  padding: 0.667em 2.222em 0.833em;
  font-size: calc(1.8em * max(1, var(--ss-size)));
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
    transform: translateX(-50%) translateY(0.5em);
  }
}

.label {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 0.5em;
  font-size: 0.667em;
  letter-spacing: 0.3em;
}

.who {
  overflow: hidden;
  text-overflow: ellipsis;
}

.test {
  padding: 0.05em 0.45em;
  border-radius: 0.3em;
  font-size: 0.85em;
  font-style: normal;
  letter-spacing: 0.04em;
  text-shadow: none;
  background: #f6c64f;
  color: #2a1c00;
}

.test:empty {
  display: none;
}

.result {
  font-size: 2.222em;
  font-weight: 800;
  line-height: 1.15;
}
`,
  /** Bulbs round the rim. */
  marquee: css`
.wheel {
  outline: 0.5em dotted color-mix(in srgb, var(--ss-x-bulbs), #fff);
  outline-offset: -0.7em;
  text-transform: uppercase;
  letter-spacing: 0.04em;
}
`,
  /** Frosted glass in one colour, turn about with dark glass. */
  clean: css`
.stage {
  --wheel-first: color-mix(in srgb, var(--ss-main) 92%, transparent);
  --wheel-second: var(--wheel-first);
  --wheel-third: var(--wheel-first);
  --wheel-between: color-mix(in srgb, var(--ss-x-glass) 78%, transparent);
  --rim: color-mix(in srgb, var(--ss-main) 95%, transparent);
  --hub: var(--ss-main);
}

/* The stream shows through each slice. */
.wheel {
  background: radial-gradient(closest-side, transparent calc(100% - 0.5px), var(--rim) 0) no-repeat;
}

.card {
  padding: 0.667em 2.222em 0.833em;
  background: color-mix(in srgb, var(--ss-x-glass) 78%, transparent);
  border-bottom: 0.167em solid var(--ss-main);
}
`,
  neon: css`
.stage {
  --wheel-third: var(--ss-x-number);
  --wheel-between: hsl(from var(--ss-fill-top) h s calc(l + 8) / 1);
  --rim: var(--ss-main);
  --pointer: var(--ss-x-number);
  --hub: var(--ss-accent);
}

.disc {
  filter: drop-shadow(0 0 2em var(--ss-main));
}

.result {
  color: var(--ss-x-number);
  text-shadow: 0 0 0.35em var(--ss-x-number);
}
`,
  /** Three pastels that go together, the first of them the accent, on the card's own paper. */
  cosy: css`
.stage {
  --wheel-first: hsl(from var(--ss-main) h calc(s + 15) calc(l + 17.5));
  --wheel-second: hsl(from var(--ss-main) calc(h + 168) 34% 79%);
  --wheel-third: hsl(from var(--ss-main) calc(h + 58) 83% 81%);
  --wheel-between: rgb(from var(--ss-fill-top) r g b / 1);
  --wheel-on-first: var(--ss-card-text);
  --wheel-on-second: var(--ss-card-text);
  --wheel-on-third: var(--ss-card-text);
  --rim: color-mix(in srgb, var(--ss-fill-top), #fff);
  --hub: var(--ss-main);
}

.pointer {
  width: 3.2em;
  border-radius: 50% 50% 50% 50% / 30% 30% 70% 70%;
  clip-path: none;
}
`,
};
