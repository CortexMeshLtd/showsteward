/** The track that plays: a round cover in a pill, and what it is. */
import { icon } from "../shooter-icons.js";
import { css, html, type ThemeHtml } from "../theme-html.js";
import { box, inkOn, PILL, WORDS } from "./parts.js";

export const NOW_PLAYING: ThemeHtml = {
  html: html`<div class="card pill">
  <div class="art">${icon("note")}{cover}</div>
  <div class="words">
    <div class="t ss-scrolls">{title}</div>
    <div class="a one"><span class="by">{artist}</span><span class="asked">{requested}</span></div>
  </div>
</div>`,
  css: css`${box("var(--ss-side)", "flex-end")}${PILL}${WORDS}
.at-top {
  align-items: flex-start;
}

.card {
  --x: 0px;
  --y: 40px;
  --r: calc(var(--ss-corners) * 1.75);
  display: flex;
  align-items: center;
  gap: 10px;
  max-width: min(100%, 560px);
  min-height: 62px;
  padding: 4px 22px 4px 6px;
}

/* Where it comes in from, and goes to. */
.at-top .card {
  --y: -40px;
}

.at-right .card {
  --x: 60px;
  --y: 0px;
}

.at-left .card {
  --x: -60px;
  --y: 0px;
}

.new .card {
  animation: come 0.45s cubic-bezier(0.2, 1.4, 0.4, 1) backwards;
}

.leaving .card {
  animation: go 0.4s ease-in forwards;
}

@keyframes come {
  from {
    opacity: 0;
    transform: translate(var(--x), var(--y)) scale(0.6);
  }
}

@keyframes go {
  to {
    opacity: 0;
    transform: translate(var(--x), var(--y));
  }
}

.art {
  position: relative;
  flex: none;
  display: grid;
  place-items: center;
  width: 50px;
  height: 50px;
  overflow: hidden;
  color: ${inkOn("var(--third)")};
  background: var(--third);
  border-radius: min(calc(var(--r) - 6px), 25px);
}

.art .ic {
  width: 26px;
  height: 26px;
}

.art img {
  position: absolute;
  inset: 0;
}

body:not(.artwork) .art {
  display: none;
}

body:not(.artwork) .card {
  padding-left: 22px;
}

.words {
  min-width: 0;
}

.t {
  min-width: 0;
  font-family: var(--ss-x-big);
  font-size: 22px;
  line-height: 26px;
}

.a {
  font-size: 18px;
  line-height: 23px;
  color: var(--quiet);
}

.by:not(:empty) + .asked:not(:empty)::before {
  content: " · ";
}

.a:not(:has(:not(:empty))) {
  display: none;
}

.test .art::after {
  content: "Test";
  position: absolute;
  inset: auto 0 0;
  font-size: 15px;
  line-height: 20px;
  text-align: center;
  background: var(--third);
}
`,
};
