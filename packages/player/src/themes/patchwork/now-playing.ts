/** The track that plays: its cover sewn to a linen label. */
import { css, html, type ThemeHtml } from "../theme-html.js";
import { icon } from "./icons.js";
import { BASE, TEST } from "./parts.js";

export const NOW_PLAYING: ThemeHtml = {
  html: html`<div class="card">
  <div class="art">${icon("note")}{cover}</div>
  <div class="words linen sewn"><b class="t ss-scrolls">{title}</b><div class="a"><span class="test">Test</span><span class="one"><span>{artist}</span><span class="r">{requested}</span></span></div></div>
</div>`,
  css: css`${BASE}${TEST}
body {
  align-items: flex-end;
}

.at-top {
  align-items: flex-start;
}

.card {
  --x: 0;
  --y: 40px;
  display: flex;
  max-width: min(100%, 480px);
  min-height: 62px;
}

/* In from the side it is on, and back to it. */
.at-top .card {
  --y: -40px;
}

.at-right .card {
  --x: 60px;
  --y: 0;
}

.at-left .card {
  --x: -60px;
  --y: 0;
}

.new .card {
  animation: come 0.4s cubic-bezier(0.2, 0.8, 0.2, 1) backwards;
}

.leaving .card {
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
  width: 62px;
  min-height: 62px;
  overflow: hidden;
  color: #fff;
  background: var(--sage-dots);
  border-radius: var(--ss-corners) 0 0 var(--ss-corners);
  outline: 2px dashed var(--cream);
  outline-offset: -6px;
  box-shadow: var(--ss-shadow);
}

.art .ic {
  width: 30px;
  height: 30px;
  filter: drop-shadow(0 1px 1px #0006);
}

.art img {
  position: absolute;
  inset: 0;
}

.art:has(img) {
  outline: 0;
}

.words {
  min-width: 0;
  padding: 5px 20px 5px 16px;
  border-radius: 0 var(--ss-corners) var(--ss-corners) 0;
}

body:not(.artwork) .art,
body:not(.test) .test {
  display: none;
}

body:not(.artwork) .words {
  border-radius: var(--ss-corners);
}

.t {
  display: block;
  font-size: 22px;
  font-weight: 800;
  line-height: 28px;
}

.a {
  display: flex;
  align-items: center;
  gap: 8px;
  font-size: 18px;
  line-height: 23px;
  color: var(--quiet);
}

span:not(:empty) + .r:not(:empty)::before {
  content: " · ";
}
`,
};
