/** The video of a sound (O-31), on the card or alone, with its name and who played it under it and a bar for how far it has got. */
import { css, html } from "../theme-html.js";
import type { ClassicHtml } from "./classic-html.js";
import { ACROSS, CARD } from "./parts.js";

export const SOUNDS: ClassicHtml = {
  html: html`<div class="card">
  <div class="picture">
    <slot name="video"></slot>
    <div class="still">{still}</div>
    <div class="bar"></div>
  </div>
  <div class="caption"><span class="name">{name}</span><span class="by">{by}</span></div>
</div>`,
  css: css`${CARD}
body {
  box-sizing: border-box;
  padding: 19px;
}

.card {
  display: flex;
  flex-direction: column;
  width: 100%;
  height: 100%;
  padding: 6px;
  overflow: hidden;
  animation: come 0.3s ease-out;
}

@keyframes come {
  from {
    opacity: 0;
    transform: translateY(20px);
  }
}

body:not(.framed) {
  padding: 10px;
}

body:not(.framed) .card {
  padding: 0;
  background: none;
  border: 0;
  box-shadow: none;
}

body:not(.framed) .card::before {
  content: none;
}

.picture {
  position: relative;
  flex: 1;
  min-height: 0;
  overflow: hidden;
  border-radius: 7px;
  container-type: size;
}

::slotted(*) {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
  object-fit: contain;
}

.fill ::slotted(*) {
  object-fit: cover;
}

.bar {
  position: absolute;
  bottom: 0;
  left: 0;
  width: calc(var(--share) * 100%);
  height: 10px;
  background: #ffffffd9;
}

.playing .bar {
  animation: bar calc(var(--length) * 1s) linear calc(var(--at) * -1s) both;
}

@keyframes bar {
  from {
    width: 0;
  }

  to {
    width: 100%;
  }
}

.caption {
  display: flex;
  flex: none;
  justify-content: space-between;
  gap: 19px;
  margin-top: 3px;
  font-size: calc(26px * var(--ss-size));
  font-style: normal;
  font-weight: 700;
  line-height: 1.25;
  white-space: nowrap;
}

.no-caption .caption {
  display: none;
}

.name {
  flex: none;
  color: var(--ss-accent);
}

.name,
.by {
  overflow: hidden;
  text-overflow: ellipsis;
}

/* The Studio's made-up video. */
.still {
  position: absolute;
  inset: 0;
  display: grid;
  place-items: center;
  font: italic 900 15cqw / 1.3 var(--ss-font);
  letter-spacing: 0.04em;
  color: #fff;
  text-shadow: 0.06em 0.06em 0 #a13d75;
  background: radial-gradient(circle at 34% 38%, #ffe6b0 0 7%, transparent 8%), linear-gradient(135deg, #ffd27a, #ff7a59 45%, #7a4bd0);
}

.still:empty {
  display: none;
}
`,
  clean: css`
.card {
  padding: 0;
  border-left: 0;
}

.picture {
  border-radius: 0;
}
`,
  cosy: css`
.name {
  color: ${ACROSS};
}
`,
};
