/** The track that plays, on a slab with its cover let into it. */
import { filled } from "../filled-icons.js";
import { css, html, type ThemeHtml } from "../theme-html.js";
import { STONE, TEST } from "./parts.js";

export const NOW_PLAYING: ThemeHtml = {
  html: html`<div class="all stone">
  <div class="art">${filled("note")}{cover}</div>
  <div class="words"><div class="t"><b class="ss-scrolls">{title}</b><span class="test">Test</span></div><div class="one a"><span>{artist}</span><span class="r">{requested}</span></div></div>
</div>`,
  css: css`${STONE}${TEST}
body {
  align-items: flex-end;
}

.at-top {
  align-items: flex-start;
}

.all {
  --x: 0;
  --y: 60px;
  display: flex;
  align-items: center;
  gap: 12px;
  max-width: min(470px, 100%);
  height: 66px;
  padding: 0 22px 0 14px;
}

/* Where it comes in from, and goes to. */
.at-top .all {
  --y: -60px;
}

.at-right .all {
  --x: 80px;
  --y: 0;
}

.at-left .all {
  --x: -80px;
  --y: 0;
}

.new .all {
  animation: come 0.4s cubic-bezier(0.2, 0.8, 0.2, 1) backwards;
}

.leaving .all {
  animation: go 0.4s ease-in forwards;
}

@keyframes come {
  from {
    opacity: 0;
    transform: translate(var(--x), var(--y));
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
  width: 48px;
  height: 48px;
  overflow: hidden;
  background: var(--groove);
  clip-path: polygon(10% 0, 92% 4%, 100% 88%, 84% 100%, 4% 95%, 0 14%);
}

.art img {
  position: absolute;
  inset: 0;
}

body:not(.artwork) .art,
body:not(.test) .test {
  display: none;
}

.words {
  min-width: 0;
}

.t {
  display: flex;
  align-items: center;
  gap: 10px;
  font-size: 22px;
  line-height: 27px;
}

.t b {
  min-width: 0;
}

.a {
  font-size: 18px;
  font-weight: 700;
  line-height: 23px;
  color: color-mix(in srgb, var(--ss-card-text) 70%, #8d9ea8);
}

.r:not(:empty)::before {
  content: " · ";
}

.a > :first-child:empty + .r::before,
.a:not(:has(> :not(:empty))) {
  display: none;
}

.a > :first-child:empty + .r::before {
  content: none;
}
`,
};
