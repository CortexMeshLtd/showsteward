/** Patchwork's plain cards: Next stream, the countdown, text and a picture. */
import { css, html, type ThemeHtml, WHOLE_LINES } from "../theme-html.js";
import { icon } from "./icons.js";
import { BASE, deep, dots, quilt, quiltCss } from "./parts.js";

export const NEXT_STREAM: ThemeHtml = {
  html: html`<div class="card linen sewn">
  <div class="fab"><span class="button">${icon("calendar")}</span></div>
  <div class="label one">{label}</div>
  <div class="when">{when}</div>
  <div class="what">{what}</div>
</div>`,
  css: css`${BASE}
/* A small one keeps words that can be read. */
.card {
  zoom: max(0.8, var(--ss-size));
  max-width: min(100%, 580px);
  padding: 13px 26px 14px 90px;
}

.fab {
  position: absolute;
  inset: 0 auto 0 0;
  z-index: -1;
  display: grid;
  place-items: center;
  width: 72px;
  border-radius: var(--ss-corners) 0 0 var(--ss-corners);
  background: var(--denim-check);
  border-right: var(--stitch);
}

.button {
  width: 46px;
  height: 46px;
}

.button .ic {
  width: 26px;
  height: 26px;
}

/* In a narrow box, what matters has the room. */
@container (max-width: 330px) {
  .card {
    padding-left: 26px;
  }

  .fab {
    display: none;
  }
}

.when {
  font: 800 38px / 46px var(--ss-x-name);
  color: var(--strong);
  text-wrap: balance;
}

.what {
  display: -webkit-box;
  -webkit-box-orient: vertical;
  -webkit-line-clamp: 2;
  overflow: hidden;
  font-size: 22px;
  line-height: 28px;
  overflow-wrap: anywhere;
}

.what:empty {
  display: none;
}
`,
};

export const COUNTDOWN: ThemeHtml = {
  html: html`<div class="card"><span class="one linen">{label}</span><b class="n num">{time}</b></div>`,
  css: css`${BASE}
/* With no room beside the time, its label goes over it. */
.card {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: var(--ss-side);
}

.linen {
  padding: 0 18px 0 15px;
  line-height: 40px;
}

.linen:empty {
  display: none;
}

.n {
  position: relative;
  z-index: 1;
  min-width: 0;
  margin-left: -4px;
  padding: 3px 17px;
  font-size: 40px;
  font-weight: 800;
  line-height: 52px;
  color: #fff;
  background: ${dots(deep("var(--rose)"), "#ffffff30")};
  border-radius: var(--ss-corners);
  outline: var(--ss-border-width) dashed color-mix(in srgb, var(--rose) 20%, #fff);
  outline-offset: calc(-3px - var(--ss-border-width));
  box-shadow: var(--ss-shadow);
  text-shadow: none;
}

.linen:empty + .n {
  margin-left: 0;
}

/* Your own words may be longer than any time. */
.over .n {
  font-size: 32px;
  line-height: 38px;
  padding-block: 10px;
  white-space: normal;
  overflow-wrap: anywhere;
  animation: hop 0.6s ease-out;
}

@keyframes hop {
  40% {
    transform: translateY(-6px) rotate(-2deg);
  }
}
`,
};

export const TEXT_LABEL: ThemeHtml = {
  html: html`<div class="card"><div class="label one">{label}</div><div class="text">{text}</div></div>`,
  css: css`${BASE}
/* Only its words are made bigger, so a label over them still has room. */
.card {
  zoom: 1;
}

.text {
  white-space: pre-wrap;
  overflow-wrap: anywhere;
}

.on-card .card {
  position: relative;
  isolation: isolate;
  padding: 10px 20px 11px;
  border-radius: var(--ss-corners);
  outline: var(--stitch);
  outline-offset: calc(-3px - var(--ss-border-width));
  box-shadow: var(--ss-shadow);
}

.on-card .card::before {
  content: "";
  position: absolute;
  inset: 0;
  z-index: -1;
  border-radius: inherit;
  background: var(--linen);
  opacity: var(--ss-card-opacity);
}

.on-card .text {
  font-size: calc(26px * var(--ss-size) * var(--text-fit, 1));
  font-weight: 700;
  line-height: 1.23;
}

@container style(--ss-align: center) {
  .card {
    text-align: center;
  }
}

.on-card.new .card {
  animation: hop 0.5s ease-out;
}

@keyframes hop {
  40% {
    transform: translateY(-6px);
  }
}

/* Words alone, from the top of the box, in a colour and a size of their own. */
body:not(.on-card) {
  display: block;
  padding: 0;
  text-align: var(--ss-align);
  text-shadow: none;
}

body:not(.on-card) .text {
  font-size: calc(48px * var(--ss-size) * var(--text-fit, 1));
  line-height: 1.2;
}
${WHOLE_LINES(".text")}`,
};

export const IMAGE: ThemeHtml = {
  html: html`<div class="card">
  ${quilt(6, 4)}
  <div class="mat linen sewn">{picture}</div>
  <div class="tag linen sewn one">{label}</div>
</div>`,
  css: css`${BASE}${quiltCss(6, 4, 5)}
/* A patchwork frame round a linen mat. */
.card {
  position: relative;
  isolation: isolate;
  display: flex;
  flex-direction: column;
  align-items: center;
  zoom: 1;
  max-height: 100%;
}

.quilt {
  position: absolute;
  inset: 0;
  z-index: -1;
  border-radius: calc(var(--ss-corners) * 1.5);
  box-shadow: var(--ss-shadow);
}

.mat {
  display: flex;
  justify-content: center;
  min-height: 0;
  max-width: calc(100% - 44px);
  margin: 22px;
  padding: 12px;
}

.ss-picture {
  display: block;
  min-height: 0;
  max-width: 100%;
  max-height: 100%;
  object-fit: contain;
}

/* The picture gives way, never the words. */
.tag {
  flex: none;
  zoom: max(0.6, var(--ss-size));
  max-width: calc(100% - 30px);
  margin: -14px 0 8px;
  padding: 5px 18px;
  font-weight: 700;
}

.tag:empty,
body:not(.framed) .quilt {
  display: none;
}

body:not(.framed) .mat {
  max-width: 100%;
  margin: 0;
  padding: 0;
  outline: 0;
  box-shadow: none;
}

body:not(.framed) .mat::before {
  content: none;
}

body:not(.framed) {
  padding: 0;
}

body:not(.framed) .tag {
  margin: 6px 0 4px;
}
`,
};
