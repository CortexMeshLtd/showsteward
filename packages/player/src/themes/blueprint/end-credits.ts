/** End credits: the names go up a long roll of squared paper, then the last card. Sizes are shares of the box's width. */
import { css, html, type ThemeHtml } from "../theme-html.js";
import { BASE, GRID } from "./parts.js";

export const END_CREDITS: ThemeHtml = {
  html: html`<div class="paper"></div>
<div class="roll">
  <p class="big">{first}</p>
  <div class="group" each="group">
    <h5><span>{label}</span></h5>
    <div class="names">{names}</div>
  </div>
</div>
<div class="end">
  <p class="big">{last}</p>
  <p class="small">{time}</p>
</div>`,
  css: css`${BASE}
body {
  display: block;
  padding: 0;
  line-height: 1.25;
  text-align: center;
  overflow-wrap: anywhere;
}

.paper {
  position: absolute;
  inset: 0 26%;
  background: ${GRID}, var(--ss-fill-top);
  box-shadow: 0 0 1.6cqw #00000059;
}

/* Its two margins. */
.paper::before {
  content: "";
  position: absolute;
  inset: 0 0.5cqw;
  border-inline: 0.13cqw solid var(--line);
}

.paper::after {
  content: "";
  position: absolute;
  inset: 0 1.4cqw;
  border-inline: 0.13cqw solid color-mix(in srgb, var(--line) 50%, transparent);
}

.roll,
.end {
  position: absolute;
  left: 29%;
  right: 29%;
}

/* From just under the box until the last of it has left the top, in exactly the time that was chosen. */
.roll {
  top: 100%;
}

.rolling .roll {
  animation: up calc(var(--length) * 1s) linear calc(var(--passed) * -1s) forwards;
}

@keyframes up {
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
  visibility: hidden;
  transform: translateY(-50%);
}

.over .end {
  visibility: visible;
  animation: draw 0.9s ease-out;
}

p,
h5 {
  margin: 0;
  font-weight: inherit;
}

.big {
  font-size: 4.4cqw;
  line-height: 1.15;
  text-wrap: balance;
}

.end .big {
  padding-bottom: 0.8cqw;
  border-bottom: 0.13cqw solid var(--line);
}

.small {
  margin-top: 0.8cqw;
  font-size: 2.4cqw;
  color: var(--warm);
}

:is(.big, .small):empty {
  display: none;
}

/* A dimension line, with what it measures in the middle of it. */
h5 {
  position: relative;
  margin: 2.8cqw 0 0.7cqw;
  font-size: 1.9cqw;
  line-height: 1.3;
  color: var(--warm);
  background: linear-gradient(currentColor, currentColor) 50% 50% / calc(100% - 1cqw) 0.13cqw no-repeat;
  border-inline: 0.13cqw solid currentColor;
}

h5 span {
  position: relative;
  display: inline-block;
  max-width: 80%;
  padding: 0 1cqw;
  background: var(--ss-fill-top);
}

h5::before,
h5::after {
  content: "";
  position: absolute;
  top: calc(50% - 0.4cqw);
  left: 0;
  border: 0.4cqw solid transparent;
  border-right: 1cqw solid currentColor;
  border-left: 0;
}

h5::after {
  right: 0;
  left: auto;
  scale: -1 1;
}

.big:empty + .group h5 {
  margin-top: 0;
}

.names {
  font-size: 2.3cqw;
  line-height: 1.4;
}

/* What ShowSteward writes after a name: "14 months". */
.ss-detail {
  font-size: 1.7cqw;
  color: var(--quiet);
}
`,
};
