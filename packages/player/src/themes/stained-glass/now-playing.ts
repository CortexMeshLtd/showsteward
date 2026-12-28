/** The track that plays: its cover, and its name on purple glass. */
import { filled } from "../filled-icons.js";
import { css, html, type ThemeHtml } from "../theme-html.js";
import { GLASS, TEST } from "./parts.js";

export const NOW_PLAYING: ThemeHtml = {
  html: html`<div class="all frame">
  <div class="art sun">${filled("note")}{cover}</div>
  <div class="words purple"><div class="t"><b class="ss-scrolls">{title}</b><span class="test">Test</span></div><div class="one a"><span>{artist}</span><span class="r">{requested}</span></div></div>
</div>`,
  css: css`${GLASS}${TEST}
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
  max-width: min(480px, 100%);
  height: calc(56px + var(--w) * 2);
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

/* The light comes to it once it is in its place. */
.new :is(.art, .words) {
  animation: dawn 0.5s ease-out 0.15s backwards;
}

.new .words {
  animation-delay: 0.3s;
}

@keyframes dawn {
  from {
    opacity: 0.25;
  }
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
  width: calc(56px + var(--w));
  height: 56px;
  border-right: var(--w) solid var(--lead);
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
  padding: 1px 16px 0 13px;
}

.t {
  display: flex;
  align-items: center;
  gap: 10px;
  font-size: 23px;
  line-height: 28px;
}

.t b {
  min-width: 0;
}

.a {
  font-size: 19px;
  line-height: 23px;
}

.r:not(:empty)::before {
  content: " · ";
}

.a:not(:has(> :not(:empty))) {
  display: none;
}

.a > :first-child:empty + .r::before {
  content: none;
}
`,
};
