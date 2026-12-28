/** The track that plays, in a hollow in the corner of the screen. */
import { css, html, type ThemeHtml } from "../theme-html.js";
import { TEST, WOOD } from "./parts.js";

export const NOW_PLAYING: ThemeHtml = {
  html: html`<div class="card hole">
  <div class="art"><svg class="note" viewBox="0 0 24 24"><path d="M9 18.5a3.2 2.7 0 1 1-2-2.5V4l13-2.5v13.8a3.2 2.7 0 1 1-2-2.5V6.5L9 8.3z"></path></svg>{cover}</div>
  <div class="words">
    <div class="first"><b class="title jo ss-scrolls">{title}</b><span class="test">Test</span></div>
    <div class="by one"><span>{artist}</span><span class="asked">{requested}</span></div>
  </div>
</div>`,
  css: css`${WOOD}${TEST}
body {
  display: flex;
  align-items: flex-end;
  justify-content: var(--ss-side);
  box-sizing: border-box;
  padding: 10px;
}

.at-top {
  align-items: flex-start;
}

/* In em, of which the title has one. */
.card {
  --round: 1.33;
  display: flex;
  align-items: center;
  gap: 0.43em;
  max-width: min(100%, 20em);
  min-height: 2.36em;
  padding: 0.2em 0.72em 0.2em 0.25em;
  font-size: calc(28px * var(--ss-size));
}

body:not(.artwork) .card {
  padding-left: 0.6em;
}

.new .card {
  animation: dark 0.4s ease-out backwards;
}

.leaving .card {
  animation: dark 0.4s ease-in reverse forwards;
}

@keyframes dark {
  from {
    opacity: 0;
    transform: translateY(0.4em);
  }
}

.art {
  position: relative;
  display: grid;
  flex: none;
  place-items: center;
  width: 1.86em;
  height: 1.86em;
  overflow: hidden;
  border-radius: min(3px, var(--ss-corners)) calc(var(--ss-corners) * 0.89 * var(--ss-size));
  color: var(--pale);
  background: var(--bed);
}

.art img {
  position: absolute;
  inset: 0;
}

.note {
  width: 1em;
  height: 1em;
  fill: currentColor;
}

.art:has(img) .note,
body:not(.artwork) .art,
body:not(.test) .test {
  display: none;
}

.words {
  min-width: 0;
}

.first {
  display: flex;
  align-items: center;
  gap: 0.4em;
  line-height: 1.07em;
}

.title {
  min-width: 0;
}

.test {
  font-size: 0.6em;
}

.by {
  font-size: 0.68em;
  line-height: 1.21em;
  color: color-mix(in srgb, var(--ss-card-text) 88%, var(--ss-x-glow));
}

.by:not(:has(> :not(:empty))) {
  display: none;
}

.by > :not(:empty) + .asked:not(:empty)::before {
  content: " · ";
}
`,
};
