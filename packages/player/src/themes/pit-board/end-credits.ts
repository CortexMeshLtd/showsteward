/** End credits: the names go up a board as tall as the box, each group's heading on a plate. Sizes are shares of its width. */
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
  color: var(--ss-card-text);
  text-align: center;
  overflow-wrap: anywhere;
}

/* The board, with the flag down both its sides. */
.band {
  position: absolute;
  inset: 0 24%;
  background:
    var(--flag) 0 0 / 1.6cqw 1.6cqw repeat-y,
    var(--flag) 100% 0 / 1.6cqw 1.6cqw repeat-y,
    linear-gradient(90deg, transparent 1.6cqw, var(--rail) 1.6cqw 1.9cqw, transparent 1.9cqw calc(100% - 1.9cqw), var(--rail) calc(100% - 1.9cqw) calc(100% - 1.6cqw), transparent calc(100% - 1.6cqw)),
    rgb(from var(--ink) r g b / 0.94);
}

.roll,
.end {
  position: absolute;
  left: 27%;
  right: 27%;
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
  font-size: 4.6cqw;
  font-weight: 800;
  line-height: 1;
  text-transform: uppercase;
  text-wrap: balance;
}

.end .big {
  padding: 0.6cqw 1.2cqw 0.9cqw;
  color: var(--on-accent);
  background: linear-gradient(#ffffff59 0 0.25cqw, transparent 0.25cqw calc(100% - 0.35cqw), #0003 calc(100% - 0.35cqw)), var(--ss-accent);
}

.small {
  margin-top: 1.2cqw;
  font-size: 2.6cqw;
  font-weight: 700;
}

:is(.big, .small):empty {
  display: none;
}

h5 {
  padding: 3.2cqw 0 0.9cqw;
  font-size: 1.9cqw;
  font-weight: 700;
  line-height: 1.2;
}

h5 span {
  display: inline-block;
  padding: 0.1cqw 1.2cqw 0.2cqw;
  color: var(--on-accent);
  background: var(--bevel), var(--ss-accent);
}

.big:empty + .group h5 {
  padding-top: 0;
}

.names {
  font-size: 2.5cqw;
  font-weight: 700;
  line-height: 1.34;
}

/* What ShowSteward writes after a name: "14 months". */
.ss-detail {
  font-size: 1.9cqw;
  font-weight: 600;
  color: var(--lit);
}
`,
};
