/** End credits: the names go up a long runner of linen, edged with patches, then the last card. Sizes are shares of the box's width. */
import { css, html, type ThemeHtml } from "../theme-html.js";
import { BASE, quilt, quiltCss, WEAVE } from "./parts.js";

export const END_CREDITS: ThemeHtml = {
  html: html`<div class="sheet">${quilt(1, 10)}${quilt(1, 10)}</div>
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
  css: css`${BASE}${quiltCss(1, 10)}
body {
  display: block;
  padding: 0;
  line-height: 1.3;
  text-align: center;
  overflow-wrap: anywhere;
}

.sheet {
  position: absolute;
  inset: 0 25%;
  background: ${WEAVE}, var(--ss-fill-top);
  box-shadow: 0 0 1.6cqw #00000059;
}

/* A strip of patches down each side. */
.quilt {
  position: absolute;
  inset: 0 auto 0 0;
  width: 3cqw;
}

.quilt + .quilt {
  left: auto;
  right: 0;
  scale: 1 -1;
}

.roll,
.end {
  position: absolute;
  left: 30%;
  right: 30%;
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
  font: 800 3.9cqw / 1.2 var(--ss-x-name);
  color: var(--strong);
  text-wrap: balance;
}

.small {
  margin-top: 1cqw;
  font-size: 2.1cqw;
}

:is(.big, .small):empty {
  display: none;
}

h5 {
  width: fit-content;
  margin: 2.8cqw auto 0.7cqw;
  padding: 0 1cqw 0.2cqw;
  font-size: 1.7cqw;
  font-weight: 800;
  color: var(--strong);
  border-bottom: 0.13cqw dashed var(--ss-border-colour);
}

.big:empty + .group h5 {
  margin-top: 0;
}

.names {
  font-size: 2.1cqw;
  line-height: 1.45;
}

/* What ShowSteward writes after a name: "14 months". */
.ss-detail {
  font-size: 1.5cqw;
  color: var(--quiet);
}
`,
};
