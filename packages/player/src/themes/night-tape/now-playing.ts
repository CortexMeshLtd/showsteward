/** The track that plays, in the corner of the screen as a player shows it. */
import { css, html, type ThemeHtml } from "../theme-html.js";
import { TAPE, TEST } from "./parts.js";

export const NOW_PLAYING: ThemeHtml = {
  html: html`<div class="card bk">
  <div class="art"><svg class="note" viewBox="0 0 24 24"><path d="M9 18.5a3.2 2.700 0 1 1-2-2.500V4l13-2.500v13.800a3.200 2.700 0 1 1-2-2.500V6.500L9 8.300z"></path></svg>{cover}</div>
  <div class="words">
    <div class="first"><span class="play num">PLAY</span><b class="title ss-scrolls">{title}</b><span class="test">Test</span></div>
    <div class="second one"><span>{artist}</span><span class="asked">{requested}</span></div>
  </div>
</div>`,
  css: css`${TAPE}${TEST}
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
  display: flex;
  align-items: center;
  max-width: min(100%, 26em);
  min-height: 2.154em;
  font-size: calc(26px * var(--ss-size));
}

.new .card {
  animation: type 0.45s steps(16) backwards;
}

.leaving .card {
  animation: type 0.4s steps(14) reverse forwards;
}

@keyframes type {
  from {
    clip-path: inset(0 100% 0 0);
  }

  to {
    clip-path: inset(0);
  }
}

.art {
  position: relative;
  display: grid;
  flex: none;
  place-items: center;
  align-self: stretch;
  width: 2.154em;
  min-height: 2.154em;
  overflow: hidden;
  background: color-mix(in srgb, var(--ss-card-text) 14%, transparent);
}

.art img {
  position: absolute;
  inset: 0;
  filter: grayscale(1) contrast(1.3);
}

.note {
  width: 1.1em;
  height: 1.1em;
  fill: currentColor;
}

.art:has(img) .note,
body:not(.artwork) .art,
body:not(.test) .test {
  display: none;
}

.words {
  min-width: 0;
  padding: 0 0.538em 0 0.462em;
}

.first {
  display: flex;
  align-items: center;
  gap: 0.4em;
  line-height: 1.04em;
}

.title {
  min-width: 0;
}

.test {
  font-size: 0.75em;
}

.second {
  font-size: 0.846em;
  line-height: 1.045em;
  color: color-mix(in srgb, var(--ss-card-text) 84%, #000);
}

.second:not(:has(> :not(:empty))) {
  display: none;
}

.second > :not(:empty) + .asked:not(:empty)::before {
  content: " · ";
}
`,
};
