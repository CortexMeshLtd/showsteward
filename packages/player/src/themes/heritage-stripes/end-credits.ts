/** End credits: the names go up a door of cream paint as tall as the box, between two sets of stripes. Sizes are shares of its width. */
import { css, html, type ThemeHtml } from "../theme-html.js";
import { COLOURS } from "./parts.js";

export const END_CREDITS: ThemeHtml = {
  html: html`<div class="band"></div>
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
  css: css`${COLOURS}
body {
  font-family: var(--ss-font);
  color: var(--ink);
  text-align: center;
  overflow-wrap: anywhere;
}

/* The paint, with the stripes down both its sides, the first of them outermost. */
.band {
  --half: transparent 0 calc(100% - 3cqw), var(--three) calc(100% - 3cqw) calc(100% - 2cqw), var(--two) calc(100% - 2cqw) calc(100% - 1cqw), var(--one) calc(100% - 1cqw);
  position: absolute;
  inset: 0 24%;
  background:
    linear-gradient(90deg, var(--half)),
    linear-gradient(270deg, var(--half)),
    var(--cream);
}

.roll,
.end {
  position: absolute;
  left: 28.5%;
  right: 28.5%;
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

.big {
  font-synthesis-weight: none;
  font: 700 4.2cqw/1.1 var(--ss-x-big);
  text-wrap: balance;
}

/* The last words are on dark paint, under a stripe of each colour. */
.end .big {
  padding: 2.3cqw 1.2cqw 1.2cqw;
  color: var(--cream);
  background: linear-gradient(var(--stripes)) 0 0 / 100% 1.2cqw no-repeat, var(--ink);
  border-radius: 0 0 2cqw;
}

.small {
  margin-top: 1.2cqw;
  font-size: 2.6cqw;
  font-style: italic;
  font-weight: 600;
}

:is(.big, .small):empty {
  display: none;
}

h5 {
  padding: 3.2cqw 0 0.9cqw;
  font-synthesis-weight: none;
  font: 700 2cqw/1.2 var(--ss-x-big);
  color: var(--deep);
}

/* A dash of road at each side of a heading. */
h5 span::before,
h5 span::after {
  content: "";
  display: inline-block;
  width: 2.4cqw;
  height: 0.2cqw;
  margin: 0 0.9cqw;
  vertical-align: 0.55cqw;
  background: var(--soft);
}

.big:empty + .group h5 {
  padding-top: 0;
}

.names {
  font-size: 2.3cqw;
  font-style: italic;
  font-weight: 600;
  line-height: 1.34;
}

/* What ShowSteward writes after a name: "14 months". */
.ss-detail {
  font-size: 1.7cqw;
  font-style: normal;
  font-weight: 500;
  color: var(--soft);
}
`,
};
