/** The video of a sound, who used a command or a reward, and an instant replay. */
import { css, html, type ThemeHtml } from "../theme-html.js";
import { BASE, hatched, icon } from "./parts.js";

export const SOUNDS: ThemeHtml = {
  html: html`<div class="card sheet">
  <div class="picture">
    <slot name="video"></slot>
    <div class="still">{still}</div>
    <div class="along"></div>
  </div>
  <div class="caption"><b class="one">{name}</b><span class="by one">{by}</span></div>
</div>`,
  css: css`${BASE}
.card {
  display: flex;
  flex-direction: column;
  zoom: 1;
  width: 100%;
  height: 100%;
  animation: draw 0.3s ease-out;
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

/* How far it has got, drawn along the bottom. */
.along {
  position: absolute;
  inset: auto 0 0;
  height: 8px;
  background: var(--warm);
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
  justify-content: space-between;
  font-size: calc(24px * var(--ss-size));
  line-height: 1.45;
  background: rgb(from var(--ss-fill-top) r g b / 1);
  border-top: var(--rule);
}

.framed .caption {
  background: none;
}

.no-caption .caption {
  display: none;
}

.caption > * {
  padding: 0 12px;
}

.caption b {
  color: var(--warm);
}

/* The Studio's made-up video. */
.still {
  position: absolute;
  inset: 0;
  display: grid;
  place-items: center;
  font-size: 15cqw;
  color: var(--line);
  background: ${hatched("color-mix(in srgb, var(--line) 18%, transparent)", 14)}, var(--shade);
}

.still:empty {
  display: none;
}
`,
};

export const NAME_TAG: ThemeHtml = {
  html: html`<div class="card sheet"><span class="cell">${icon("command", "is-command")}${icon("award", "is-reward")}</span><div class="words one"><b>{name}</b> {verb} <span class="what">{what}</span></div></div>`,
  css: css`${BASE}
body {
  display: grid;
  grid-template-columns: minmax(0, max-content);
  place-content: end start;
  padding: 46px;
}

.card {
  display: flex;
  zoom: calc(max(0.65, var(--ss-size)) * 1.25);
  line-height: 30px;
  animation: draw 0.3s ease-out;
}

.cell {
  flex: none;
  display: grid;
  place-items: center;
  width: 38px;
  color: var(--warm);
  border-right: var(--rule);
}

.words {
  padding: 0 13px 0 11px;
}

.words b {
  text-decoration: underline 2px;
  text-underline-offset: 4px;
}

.what {
  color: var(--warm);
}

.cell .ic {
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
  <div class="frame"><i></i><i></i><i></i><i></i></div>
  <div class="along"><div class="fill"></div></div>
</div>
<div class="edge"></div>
<div class="card"><div class="sheet"><span class="cell">${icon("film")}</span><b>Replay</b><span class="num">{at} / {length}</span></div></div>`,
  css: css`${BASE}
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

/* A drawing's border: squared paper round it, two lines, and a mark at the middle of each side. */
.frame {
  position: absolute;
  inset: 0;
  border: 22px solid rgb(from var(--ss-fill-top) r g b / 1);
  outline: var(--rule);
  outline-offset: -8px;
  box-shadow: inset 0 0 0 3px var(--line);
}

.frame i {
  position: absolute;
  left: calc(50% - 1.5px);
  top: -14px;
  width: 3px;
  height: 40px;
  background: var(--warm);
}

.frame i:nth-child(2) {
  top: auto;
  bottom: -14px;
}

.frame i:nth-child(n + 3) {
  left: -14px;
  top: calc(50% - 1.5px);
  width: 40px;
  height: 3px;
}

.frame i:nth-child(4) {
  left: auto;
  right: -14px;
}

.card {
  position: absolute;
  top: 54px;
  left: 54px;
  zoom: calc(max(0.65, var(--ss-size)) * 1.35);
  transition:
    opacity calc(var(--wipe) * 1s) ease-out,
    transform calc(var(--wipe) * 1s) ease-out;
}

.sheet {
  display: flex;
  line-height: 31px;
}

.sheet > :not(.cell) {
  padding: 0 13px;
}

.cell {
  display: grid;
  place-items: center;
  width: 38px;
  color: var(--warm);
}

.sheet > * + * {
  border-left: var(--rule);
}

.coming-in .card {
  animation: draw 0.3s ease-out;
}

.going-out .card {
  opacity: 0;
  transform: translateX(-38px);
}

.along {
  position: absolute;
  inset: auto 54px 50px;
  height: 18px;
  overflow: hidden;
  background: rgb(from var(--ss-fill-top) r g b / 0.85);
  border: var(--rule);
}

.fill {
  height: 100%;
  background: ${hatched("var(--warm)")};
  border-right: 4px solid var(--warm);
  transform: translateX(calc((var(--share) - 1) * 100%));
}

/* A ruler goes across in front of it. */
.edge {
  opacity: 0;
}

.edge::after {
  content: "";
  position: absolute;
  inset: 0 -24px 0 auto;
  width: 48px;
  background:
    repeating-linear-gradient(180deg, var(--line) 0 2px, transparent 2px 60px) 0 0 / 26px 100% no-repeat,
    repeating-linear-gradient(180deg, var(--line) 0 2px, transparent 2px 12px) 0 0 / 13px 100% no-repeat,
    rgb(from var(--ss-fill-top) r g b / 1);
  border-inline: 3px solid var(--line);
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
