/** The track that plays: its cover, what it is and who asked for it, in from the side it is nearer. Cosy's cover turns like a record. */
import { css, html } from "../theme-html.js";
import type { ClassicHtml } from "./classic-html.js";
import { DISC, NOTE, TEST_TAG } from "./live-card.js";
import { CARD, ROOM } from "./parts.js";

export const NOW_PLAYING: ClassicHtml = {
  html: html`<div class="card">
  <div class="art">${NOTE}${DISC}{cover}</div>
  <div class="words">
    <div class="label">Now playing<span class="test">Test</span></div>
    <div class="title ss-scrolls">{title}</div>
    <div class="artist">{artist}</div>
    <div class="asked">{requested}</div>
  </div>
  <div class="bars"><span></span><span></span><span></span></div>
</div>`,
  css: css`${CARD}${TEST_TAG}
body {
  display: flex;
  align-items: flex-end;
  justify-content: var(--ss-side);
  box-sizing: border-box;
  padding: ${ROOM};
}

.at-top {
  align-items: flex-start;
}

.card {
  --x: 0em;
  --y: 2.5em;
  display: flex;
  align-items: center;
  gap: 0.45em;
  max-width: min(100%, 21.5em);
  padding: 0.24em 0.6em 0.24em 0.24em;
  font-size: calc(36.48px * var(--ss-size));
  overflow-wrap: normal;
}

/* Where it comes in from, and goes to. */
.at-top .card {
  --y: -2.5em;
}

.at-right .card {
  --x: 4em;
  --y: 0em;
}

.at-left .card {
  --x: -4em;
  --y: 0em;
}

.new .card {
  animation: come 400ms cubic-bezier(0.2, 0.8, 0.2, 1) backwards;
}

.leaving .card {
  animation: go 400ms ease-in forwards;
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
  display: grid;
  flex: none;
  place-items: center;
  width: 2.7em;
  height: 2.7em;
  overflow: hidden;
  border-radius: 0.3em;
  background: linear-gradient(135deg, #3a2a55, #a13d75);
  color: #ffffffb3;
}

.mark {
  width: 1.158em;
  height: 1.158em;
}

.disc,
.art:has(img) .mark,
body:not(.artwork) .art,
body:not(.test) .test {
  display: none;
}

/* With no picture before the words, they keep their distance from the edge. */
body:not(.artwork) .card {
  padding-left: 0.6em;
}

/* The artist and who asked for it share a row. */
.words {
  display: grid;
  grid-template-columns: minmax(0, auto) minmax(0, auto);
  justify-content: start;
  align-items: baseline;
  column-gap: 0.55em;
  min-width: 0;
  line-height: 1.15;
  text-align: left;
}

.label,
.title,
.artist:has(+ .asked:empty),
.artist:empty + .asked {
  grid-column: 1 / -1;
}

.label {
  display: flex;
  align-items: center;
  gap: 0.6em;
  font-size: 0.71em;
  font-weight: 700;
  letter-spacing: 0.14em;
  text-transform: uppercase;
  white-space: nowrap;
  color: var(--ss-accent);
  opacity: 0.9;
}

.artist,
.asked {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.artist {
  font-size: 0.816em;
  font-weight: 500;
  opacity: 0.75;
}

.asked {
  font-size: 0.71em;
  font-weight: 600;
  color: var(--ss-accent);
}

.artist:empty,
.asked:empty {
  display: none;
}

.bars {
  display: flex;
  flex: none;
  align-items: flex-end;
  gap: 0.13em;
  height: 1.2em;
  margin-left: 0.1em;
}

.bars span {
  width: 0.2em;
  height: 100%;
  background: var(--ss-main);
  transform-origin: bottom;
  animation: dance 0.8s ease-in-out infinite alternate;
}

.bars span:nth-child(2) {
  animation-delay: -0.3s;
}

.bars span:nth-child(3) {
  animation-delay: -0.55s;
}

@keyframes dance {
  from {
    transform: scaleY(0.25);
  }
}
`,
  /** Bare words, so a track with no picture has nothing in its place. */
  clean: css`
.card,
body:not(.artwork) .card {
  padding: 0.06em 0 0.06em 0.4em;
}

.art:not(:has(.ss-piece)),
.bars {
  display: none;
}
`,
  neon: css`
.art {
  background: linear-gradient(135deg, #2a2f5c, #6b7bff);
}
`,
  cosy: css`
.art {
  border-radius: 50%;
  background: linear-gradient(135deg, #513018, #d98a3a);
  animation: spin 9s linear infinite;
}

.disc {
  display: block;
}

.note,
.bars {
  display: none;
}

@keyframes spin {
  to {
    transform: rotate(360deg);
  }
}
`,
};
