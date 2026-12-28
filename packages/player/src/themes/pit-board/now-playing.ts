/** The track that plays: its cover in the first slot. */
import { css, html, type ThemeHtml } from "../theme-html.js";
import { BOARD, BOX, MARK, NOTE } from "./parts.js";

export const NOW_PLAYING: ThemeHtml = {
  html: html`<div class="card">
  <div class="art">${NOTE}{cover}</div>
  <div class="words"><b class="title ss-scrolls">{title}</b><div class="one by"><span class="artist">{artist}</span><span class="asked">{requested}</span></div></div>
  <span class="pl ye test">Test</span>
</div>`,
  css: css`${BOX}${BOARD}${MARK}
body {
  align-items: flex-end;
}

.card {
  --x: 0;
  --y: 70px;
  display: flex;
  align-items: center;
  gap: 12px;
  max-width: min(480px, 100%);
  padding: 5px 16px 5px 5px;
}

/* Slid in from the side it is nearer, and out again. */
.at-top .card {
  --y: -70px;
}

.at-right .card {
  --x: 110%;
  --y: 0;
}

.at-left .card {
  --x: -110%;
  --y: 0;
}

.new .card {
  animation: in 0.4s cubic-bezier(0.2, 0.9, 0.3, 1) backwards;
}

.leaving .card {
  animation: go 0.4s ease-in forwards;
}

@keyframes in {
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
  color: var(--on-accent);
  background: var(--ss-accent);
}

.art .mark {
  width: 26px;
  height: 26px;
}

.art img {
  position: absolute;
  inset: 0;
}

body:not(.artwork) .art,
body:not(.test) .test {
  display: none;
}

body:not(.artwork) .card {
  padding-left: 14px;
}

.words {
  min-width: 0;
}

.title {
  display: block;
  line-height: 27px;
}

.by {
  font-size: 21px;
  font-weight: 600;
  line-height: 24px;
  color: var(--soft);
}

.artist:not(:empty) + .asked:not(:empty)::before {
  content: " · ";
}

.by:not(:has(:not(:empty))) {
  display: none;
}
`,
};
