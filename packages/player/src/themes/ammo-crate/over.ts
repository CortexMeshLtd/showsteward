/** What is drawn over the stream now and then: a sound's video, who used a command, and an instant replay. */
import { icon } from "../shooter-icons.js";
import { css, html, type ThemeHtml } from "../theme-html.js";
import { BELT, box, PLATE, STRIPES, WORDS } from "./parts.js";

export const SOUNDS: ThemeHtml = {
  html: html`<div class="card">
  <div class="picture">
    <slot name="video"></slot>
    <div class="still st">{still}</div>
    <div class="bar"></div>
  </div>
  <div class="caption"><span class="name one">{name}</span><span class="by one">{by}</span></div>
</div>`,
  css: css`${box("center")}${WORDS}
body {
  padding: 10px;
}

.card {
  --rivet: radial-gradient(circle, color-mix(in srgb, var(--ss-fill-bottom), var(--tab)) 0 3px, transparent 3.5px);
  zoom: normal;
  display: flex;
  flex-direction: column;
  width: 100%;
  height: 100%;
  isolation: isolate;
  animation: come 0.3s cubic-bezier(0.2, 0.9, 0.3, 1);
}

@keyframes come {
  0% {
    opacity: 0;
    transform: scale(1.12) rotate(-1deg);
  }

  60% {
    opacity: 1;
    transform: scale(0.985);
  }
}

/* The plate it is screwed to. */
.framed .card {
  padding: 18px;
}

.framed .card::before {
  content: "";
  position: absolute;
  inset: 0;
  z-index: -1;
  background:
    var(--rivet) 0 0 / 18px 18px no-repeat,
    var(--rivet) 100% 0 / 18px 18px no-repeat,
    var(--rivet) 0 100% / 18px 18px no-repeat,
    var(--rivet) 100% 100% / 18px 18px no-repeat,
    var(--ss-card);
  opacity: var(--ss-card-opacity);
}

.picture {
  position: relative;
  flex: 1;
  min-height: 0;
  overflow: hidden;
  container-type: size;
}

.framed .picture {
  background: var(--tab);
  border: 4px solid var(--tab);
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
  inset: auto 0 0;
  height: 10px;
  background: repeating-linear-gradient(90deg, var(--brass) 0 11px, transparent 11px 16px);
  clip-path: inset(0 calc(100% - var(--share) * 100%) 0 0);
}

.playing .bar {
  animation: bar calc(var(--length) * 1s) linear calc(var(--at) * -1s) both;
}

@keyframes bar {
  from {
    clip-path: inset(0 100% 0 0);
  }

  to {
    clip-path: inset(0);
  }
}

.caption {
  display: flex;
  flex: none;
  font-size: calc(23px * var(--k));
  line-height: 1.5;
  background: var(--tab);
}

.no-caption .caption {
  display: none;
}

.name {
  flex: none;
  max-width: 60%;
  padding: 0 14px;
  color: var(--tab);
  background: var(--brass);
}

.by {
  padding: 0 14px;
}

/* The Studio's made-up video. */
.still {
  position: absolute;
  inset: 0;
  display: grid;
  place-items: center;
  font-size: 15cqw;
  color: var(--ss-fill-top);
  background: linear-gradient(var(--tab) 0 0) 0 50% / 100% 50% no-repeat, ${STRIPES};
}

.still:empty {
  display: none;
}
`,
};

export const NAME_TAG: ThemeHtml = {
  html: html`<div class="card"><div class="tab">${icon("command")}${icon("award")}<b class="one">{name}</b></div><div class="plate foot"><span class="one">{verb} {what}</span></div></div>`,
  css: css`${box("left", "flex-end")}${PLATE}${WORDS}
body {
  padding: 0 0 5cqh 2.5cqw;
}

.card {
  display: flex;
  max-width: 60%;
  font-size: 27px;
  filter: drop-shadow(var(--ss-shadow));
  animation: come 0.3s cubic-bezier(0.2, 0.9, 0.3, 1);
}

@keyframes come {
  0% {
    opacity: 0;
    transform: translateX(-40px);
  }

  60% {
    opacity: 1;
    transform: translateX(5px);
  }
}

.tab,
.plate {
  display: flex;
  align-items: center;
  gap: 11px;
  min-width: 0;
  height: 46px;
}

.tab {
  flex: none;
  padding: 0 14px 0 12px;
  background: var(--tab);
}

.plate {
  padding: 0 20px 0 14px;
}

.ic {
  display: none;
  width: 26px;
  height: 26px;
  color: var(--brass-light);
}

.command .command,
.reward .award {
  display: block;
}
`,
};

export const REPLAY: ThemeHtml = {
  html: html`<div class="clip">
  <slot name="video"></slot>
  <div class="frame"></div>
  <div class="belt"><div class="fill"></div></div>
</div>
<div class="edge"></div>
<div class="card"><div class="tab">${icon("film")}<b class="st">Replay</b></div><div class="plate foot num">{at} / {length}</div></div>`,
  css: css`${box("left", "flex-start")}${PLATE}${WORDS}${BELT}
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

/* A steel frame with its corners filled in. */
.frame {
  position: absolute;
  inset: 0;
  background:
    linear-gradient(135deg, var(--tab) 60px, transparent 60.5px) 0 0 / 50% 50% no-repeat,
    linear-gradient(225deg, var(--tab) 60px, transparent 60.5px) 100% 0 / 50% 50% no-repeat,
    linear-gradient(45deg, var(--tab) 60px, transparent 60.5px) 0 100% / 50% 50% no-repeat,
    linear-gradient(315deg, var(--tab) 60px, transparent 60.5px) 100% 100% / 50% 50% no-repeat;
  border: 14px solid var(--ss-fill-bottom);
  outline: 6px solid var(--tab);
  outline-offset: -20px;
}

body {
  padding: 5cqh 0 0 3.2cqw;
}

.card {
  display: flex;
  font-size: 32px;
  filter: drop-shadow(var(--ss-shadow));
  transition:
    opacity calc(var(--wipe) * 1s) ease-out,
    transform calc(var(--wipe) * 1s) ease-out;
}

.coming-in .card {
  animation: come 0.3s cubic-bezier(0.2, 0.9, 0.3, 1);
}

@keyframes come {
  0% {
    opacity: 0;
    transform: scale(1.3) rotate(-2deg);
  }

  60% {
    opacity: 1;
    transform: scale(0.97);
  }
}

.going-out .card {
  opacity: 0;
  transform: translateX(-38px);
}

.tab {
  display: flex;
  align-items: center;
  gap: 12px;
  padding: 0 16px;
  line-height: 56px;
  text-transform: uppercase;
  background: var(--tab);
}

.tab b {
  font-size: 38px;
}

.ic {
  width: 34px;
  height: 34px;
  color: var(--brass-light);
}

.plate {
  padding: 0 22px 0 16px;
  line-height: 56px;
}

.belt {
  position: absolute;
  right: 3.2%;
  bottom: 4.6%;
  left: 3.2%;
}

.fill {
  clip-path: inset(0 calc(100% - var(--share) * 100%) 0 0);
  transition: none;
}

/* As wide as the stage and moved across it: the striped bar is what goes in front. */
.edge {
  opacity: 0;
}

.edge::after {
  content: "";
  position: absolute;
  inset: 0 -20px 0 auto;
  width: 40px;
  background: ${STRIPES};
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
