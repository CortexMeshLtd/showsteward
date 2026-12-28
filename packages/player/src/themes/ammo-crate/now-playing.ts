/** The track that plays: its cover in a black edge, beside a plate with what it is. */
import { icon } from "../shooter-icons.js";
import { css, html, type ThemeHtml } from "../theme-html.js";
import { box, PLATE, WORDS } from "./parts.js";

export const NOW_PLAYING: ThemeHtml = {
  html: html`<div class="card">
  <div class="art">${icon("note")}{cover}</div>
  <div class="plate foot words">
    <div class="t ss-scrolls">{title}</div>
    <div class="a one"><span class="by">{artist}</span><span class="asked">{requested}</span></div>
  </div>
</div>`,
  css: css`${box("var(--ss-side)", "flex-end")}${PLATE}${WORDS}
.at-top {
  align-items: flex-start;
}

.card {
  --x: 0px;
  --y: 40px;
  display: flex;
  max-width: min(100%, 560px);
  filter: drop-shadow(var(--ss-shadow));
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
  animation: come 0.4s cubic-bezier(0.2, 0.9, 0.3, 1) backwards;
}

.leaving .card {
  animation: go 0.4s ease-in forwards;
}

@keyframes come {
  0% {
    opacity: 0;
    transform: translate(var(--x), var(--y));
  }

  60% {
    opacity: 1;
    transform: translate(calc(var(--x) * -0.08), calc(var(--y) * -0.08));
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
  width: 60px;
  height: 60px;
  overflow: hidden;
  color: var(--ss-fill-top);
  background: var(--tab);
  border: 4px solid var(--tab);
}

.art img {
  position: absolute;
  inset: 0;
}

body:not(.artwork) .art {
  display: none;
}

.words {
  display: grid;
  align-content: center;
  min-width: 0;
  padding: 4px 18px 4px 12px;
}

.t {
  min-width: 0;
  font-size: 22px;
  line-height: 27px;
}

.a {
  font-size: 18px;
  line-height: 24px;
  font-weight: 600;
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
  line-height: 18px;
  text-align: center;
  color: var(--tab);
  background: var(--brass);
}
`,
};
