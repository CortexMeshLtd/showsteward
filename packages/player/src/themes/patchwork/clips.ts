/** The video of a sound, who used a command or a reward, and an instant replay. */
import { css, html, type ThemeHtml } from "../theme-html.js";
import { icon } from "./icons.js";
import { BASE, deep, quilt, quiltCss } from "./parts.js";

export const SOUNDS: ThemeHtml = {
  html: html`<div class="card linen sewn">
  <div class="picture">
    <slot name="video"></slot>
    <div class="still">{still}</div>
    <div class="along"></div>
  </div>
  <div class="caption"><b class="name one">{name}</b><span class="by one">{by}</span></div>
</div>`,
  css: css`${BASE}
.card {
  display: flex;
  flex-direction: column;
  zoom: 1;
  width: 100%;
  height: 100%;
  padding: 14px;
  animation: in 0.3s ease-out;
}

@keyframes in {
  from {
    opacity: 0;
    transform: scale(0.94);
  }
}

body:not(.framed) .card {
  padding: 0;
  outline: 0;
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
  border-radius: min(6px, var(--ss-corners));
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

/* A thread that is pulled through as it plays. */
.along {
  position: absolute;
  inset: auto 0 0;
  height: 10px;
  background: var(--rose);
  border-top: 2px dashed var(--cream);
  transform: scaleX(var(--share));
  transform-origin: 0 0;
}

.playing .along {
  animation: along calc(var(--length) * 1s) linear calc(var(--at) * -1s) both;
}

@keyframes along {
  from {
    transform: scaleX(0);
  }

  to {
    transform: scaleX(1);
  }
}

.caption {
  display: flex;
  flex: none;
  align-items: baseline;
  justify-content: space-between;
  gap: 14px;
  margin-top: 6px;
  padding: 0 4px;
  font-size: calc(21px * var(--ss-size));
}

.no-caption .caption {
  display: none;
}

.name {
  font-weight: 800;
  color: var(--strong);
}

.by {
  color: var(--quiet);
}

/* With no card the words are on a label of their own. */
body:not(.framed) .caption {
  align-self: center;
  max-width: 100%;
  padding: 2px 14px;
  border-radius: var(--ss-corners);
  background: var(--linen);
}

/* The Studio's made-up video. */
.still {
  position: absolute;
  inset: 0;
  display: grid;
  place-items: center;
  font: 800 15cqw / 1.2 var(--ss-x-name);
  color: #fff;
  text-shadow: 0 0.04em 0.12em #00000099;
  background: var(--denim-dots);
}

.still:empty {
  display: none;
}
`,
};

export const NAME_TAG: ThemeHtml = {
  html: html`<div class="card">
  <div class="fab"><span class="button">${icon("command", "is-command")}${icon("rosette", "is-reward")}</span></div>
  <div class="linen sewn one"><b>{name}</b> {verb} <span class="what">{what}</span></div>
</div>`,
  css: css`${BASE}
body {
  display: grid;
  grid-template-columns: minmax(0, max-content);
  place-content: end start;
  padding: 46px;
}

.card {
  display: flex;
  zoom: calc(max(0.6, var(--ss-size)) * 1.25);
  height: 40px;
  animation: in 0.3s ease-out;
}

@keyframes in {
  from {
    opacity: 0;
    transform: scale(0.9);
  }
}

.fab {
  flex: none;
  display: grid;
  place-items: center;
  width: 44px;
  margin-right: -4px;
  border-radius: var(--ss-corners) 0 0 var(--ss-corners);
  background: var(--honey-stripe);
  box-shadow: var(--ss-shadow);
}

.linen {
  padding: 0 17px 0 14px;
  line-height: 40px;
  border-radius: min(3px, var(--ss-corners)) var(--ss-corners) var(--ss-corners) min(3px, var(--ss-corners));
}

.linen b {
  font-weight: 800;
}

.what {
  font-weight: 800;
  color: var(--strong);
}

.button .ic {
  display: none;
}

.command .is-command,
.reward .is-reward {
  display: block;
}
`,
};

export const REPLAY: ThemeHtml = {
  html: html`<div class="clip">
  <slot name="video"></slot>
  <div class="frame">${quilt(24, 1)}${quilt(24, 1)}</div>
  <div class="along"><div class="fill"></div></div>
</div>
<div class="edge"></div>
<div class="card"><span class="linen sewn"><span class="button">${icon("film")}</span>Replay<span class="time num">{at} / {length}</span></span></div>`,
  css: css`${BASE}${quiltCss(24, 1, 7)}
body {
  display: block;
  padding: 0;
}

.clip,
.edge,
::slotted(*) {
  position: absolute;
  inset: 0;
}

::slotted(*) {
  width: 100%;
  height: 100%;
  object-fit: cover;
  background: #000;
}

/* A border of patches over and under it, and a hem down each side. */
.frame {
  position: absolute;
  inset: 0;
  border-inline: 16px solid rgb(from var(--ss-fill-top) r g b / 1);
  box-shadow: inset 0 0 18px #00000080;
}

.frame .quilt {
  position: absolute;
  top: 0;
  left: -16px;
  right: -16px;
  height: 44px;
  border-bottom: 4px solid rgb(from var(--ss-fill-top) r g b / 1);
}

.frame .quilt + .quilt {
  top: auto;
  bottom: 0;
  border-top: 4px solid rgb(from var(--ss-fill-top) r g b / 1);
  border-bottom: 0;
}

.card {
  position: absolute;
  top: 84px;
  left: 52px;
  zoom: calc(max(0.6, var(--ss-size)) * 1.35);
  transition:
    opacity calc(var(--wipe) * 1s) ease-out,
    transform calc(var(--wipe) * 1s) ease-out;
}

.card .linen {
  display: flex;
  align-items: center;
  gap: 9px;
  height: 42px;
  padding: 0 17px 0 12px;
  font-weight: 800;
}

.time {
  font-weight: 600;
  color: var(--quiet);
}

.coming-in .card {
  animation: in 0.3s ease-out;
}

@keyframes in {
  from {
    opacity: 0;
    transform: scale(0.9);
  }
}

.going-out .card {
  opacity: 0;
  transform: translateX(-38px);
}

.along {
  position: absolute;
  inset: auto 52px 66px;
  height: 14px;
  overflow: hidden;
  border-radius: 4px;
  background: rgb(from var(--dip) r g b / 0.9);
}

.fill {
  height: 100%;
  background: var(--rose);
  border-right: 4px solid ${deep("var(--rose)")};
  transform: translateX(calc((var(--share) - 1) * 100%));
}

/* A hem goes across in front of it. */
.edge {
  opacity: 0;
}

.edge::after {
  content: "";
  position: absolute;
  inset: 0 -14px 0 auto;
  width: 28px;
  background: var(--rose-check);
  border-inline: 3px solid rgb(from var(--ss-fill-top) r g b / 1);
}

.coming-in .clip {
  animation: wipe-in calc(var(--wipe) * 1s) linear both;
}

.going-out .clip {
  animation: wipe-out calc(var(--wipe) * 1s) linear both;
}

:is(.coming-in, .going-out) .edge {
  animation: across calc(var(--wipe) * 1s) linear both;
}

@keyframes wipe-in {
  from {
    clip-path: inset(0 100% 0 0);
  }

  to {
    clip-path: inset(0);
  }
}

@keyframes wipe-out {
  from {
    clip-path: inset(0);
  }

  to {
    clip-path: inset(0 0 0 100%);
  }
}

@keyframes across {
  from {
    opacity: 1;
    transform: translateX(-100%);
  }

  99.9% {
    opacity: 1;
  }

  to {
    opacity: 0;
    transform: translateX(0);
  }
}
`,
};
