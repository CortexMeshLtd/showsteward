/** The track that plays: its cover, as round as a wheel, in the first slot. */
import { css, html, type ThemeHtml } from "../theme-html.js";
import { BOX, CARD, MARK, NOTE } from "./parts.js";

export const NOW_PLAYING: ThemeHtml = {
  html: html`<div class="card">
  <div class="art">${NOTE}{cover}</div>
  <div class="words"><b class="title fu ss-scrolls">{title}</b><div class="one by"><span class="artist">{artist}</span><span class="asked">{requested}</span></div></div>
  <span class="test">Test</span>
</div>`,
  css: css`${BOX}${CARD}${MARK}
body {
  align-items: flex-end;
}

.card {
  --x: 0;
  --y: 74px;
  display: flex;
  align-items: center;
  gap: 13px;
  min-height: 62px;
  max-width: min(478px, 100%);
  padding: 6px 23px 6px 6px;
  border-radius: var(--ss-corners) 0 var(--ss-corners) var(--ss-corners);
}

/* It drives in from the side it is nearer, and off again. */
.at-top .card {
  --y: -74px;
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
  animation: in 0.45s cubic-bezier(0.2, 0.8, 0.3, 1) backwards;
}

.new .art {
  animation: roll 0.6s cubic-bezier(0.2, 0.8, 0.3, 1) backwards;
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

@keyframes roll {
  from {
    transform: rotate(220deg);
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
  border: 3px solid var(--ink);
  border-radius: min(25px, var(--ss-corners));
  color: var(--on-one);
  background: var(--one);
}

.art .mark {
  width: 24px;
  height: 24px;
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
  padding-left: 23px;
}

.words {
  min-width: 0;
}

.title {
  display: block;
  line-height: 27px;
}

.by {
  font-size: 18px;
  font-style: normal;
  font-weight: 500;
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
