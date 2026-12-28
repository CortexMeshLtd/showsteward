/** The track that plays, in a title block with its cover. */
import { css, html, type ThemeHtml } from "../theme-html.js";
import { BASE, icon, TEST } from "./parts.js";

export const NOW_PLAYING: ThemeHtml = {
  html: html`<div class="card sheet">
  <div class="art">${icon("note")}{cover}</div>
  <div class="words"><b class="t ss-scrolls">{title}</b><div class="a"><span class="test">Test</span><span class="one"><span>{artist}</span><span class="r">{requested}</span></span></div></div>
</div>`,
  css: css`${BASE}${TEST}
body {
  align-items: flex-end;
  padding: 0;
}

.at-top {
  align-items: flex-start;
}

.card {
  display: flex;
  max-width: min(100%, 500px);
  min-height: 64px;
}

.new .card {
  animation: draw 0.4s ease-out backwards;
}

/* On the right it is drawn from that side, and rolled up to it. */
.at-right.new .card {
  animation-name: draw-left;
}

.leaving .card {
  animation: roll 0.4s ease-in forwards;
}

.at-left.leaving .card {
  animation-name: roll-left;
}

@keyframes draw-left {
  from {
    clip-path: inset(0 0 0 100%);
  }

  to {
    clip-path: inset(0);
  }
}

@keyframes roll-left {
  from {
    clip-path: inset(0);
  }

  to {
    clip-path: inset(0 100% 0 0);
  }
}

.art {
  position: relative;
  flex: none;
  display: grid;
  place-items: center;
  width: 54px;
  min-height: 54px;
  overflow: hidden;
  color: var(--warm);
  border-right: var(--rule);
}

.art .ic {
  width: 32px;
  height: 32px;
}

.art img {
  position: absolute;
  inset: 0;
}

.art:has(img) .ic,
body:not(.artwork) .art,
body:not(.test) .test {
  display: none;
}

.words {
  min-width: 0;
  padding: 2px 15px 0 13px;
}

.t {
  display: block;
  font-size: 24px;
  line-height: 27px;
}

.a {
  display: flex;
  align-items: center;
  gap: 8px;
  font-size: 20px;
  line-height: 23px;
  color: color-mix(in srgb, var(--ss-card-text) 88%, var(--ss-fill-top));
}

span:not(:empty) + .r:not(:empty)::before {
  content: " · ";
}
`,
};
