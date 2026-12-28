/** End credits (O-26): the names go up the middle of the box, then the last card. Sizes are shares of its width, so a smaller box rolls smaller credits. */
import { css, html } from "../theme-html.js";
import type { ClassicHtml } from "./classic-html.js";

export const END_CREDITS: ClassicHtml = {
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
  text-shadow: 0 0.2cqw 0.6cqw #000000d9;
  overflow-wrap: anywhere;
}

/* The names' background: the middle of the card's own colours, whatever they are. */
.band {
  --middle: color-mix(in srgb, var(--ss-fill-top), var(--ss-fill-bottom));
  position: absolute;
  inset: 0;
  background: linear-gradient(90deg, transparent 10%, rgb(from var(--middle) r g b / 0.86) 28% 72%, transparent 90%);
}

.roll,
.end {
  position: absolute;
  left: 10%;
  right: 10%;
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
  animation: come 0.9s ease-out;
}

@keyframes come {
  from {
    opacity: 0;
  }
}

p,
h5 {
  margin: 0;
}

.big {
  font-size: 4.6cqw;
  font-weight: 800;
  line-height: 1.15;
  text-wrap: balance;
}

.small {
  margin-top: 1.2cqw;
  font-size: 2.5cqw;
  font-weight: 600;
}

:is(.big, .small):empty {
  display: none;
}

h5 {
  padding: 3.4cqw 0 0.9cqw;
  font-size: 1.7cqw;
  font-weight: 700;
  letter-spacing: 0.24em;
  text-transform: uppercase;
  color: var(--ss-accent);
}

.big:empty + .group h5 {
  padding-top: 0;
}

.names {
  font-size: 2.5cqw;
  font-weight: 600;
  line-height: 1.45;
}

/* What ShowSteward writes after a name: "14 months". */
.ss-detail {
  font-size: 1.7cqw;
  font-weight: 500;
  opacity: 0.85;
}
`,
  marquee: css`
.big {
  letter-spacing: 0.06em;
  text-transform: uppercase;
  color: var(--ss-x-bulbs);
}
`,
  /** Lighter words, on a plain shade as it has no card. */
  clean: css`
.band {
  background: linear-gradient(90deg, transparent 12%, #0000008c 30% 70%, transparent 88%);
}

.big {
  font-weight: 300;
}

h5 {
  font-weight: 500;
  opacity: 0.85;
}
`,
  neon: css`
.big {
  font-style: italic;
  color: var(--ss-x-number);
  text-shadow: 0 0 1.4cqw var(--ss-x-number);
}

h5 {
  text-shadow: 0 0 1cqw var(--ss-accent);
}
`,
  /** A paper sheet down the middle. Its headings are a darker shade of the accent, to be read on it. */
  cosy: css`
body {
  text-shadow: none;
}

.band {
  inset: 0 20%;
  background: var(--ss-fill-top);
  box-shadow: 0 0 2.4cqw #32190f47;
}

.roll,
.end {
  left: 22%;
  right: 22%;
}

.big {
  font-size: 3.9cqw;
}

h5 {
  letter-spacing: 0.08em;
  color: hsl(from var(--ss-accent) calc(h - 3) calc(s - 17) calc(l - 14.5));
}
`,
};
