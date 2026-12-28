/** What is drawn over the stream now and then: a sound's video, who used a command, and an instant replay. */
import { icon } from "../shooter-icons.js";
import { css, html, type ThemeHtml } from "../theme-html.js";
import { BLOTS } from "./blots.js";
import { box, inkOn, OUTLINED, PILL, SPLASH, splash, splashOf, TUBE, TUBE_HTML, WORDS } from "./parts.js";

export const SOUNDS: ThemeHtml = {
  html: html`<div class="card">
  <div class="picture">
    <slot name="video"></slot>
    <div class="still"><svg viewBox="0 0 400 400" aria-hidden="true"><path d="${BLOTS.stage}"></path></svg><b class="hd outlined">{still}</b></div>
    <div class="bar"></div>
  </div>
  <div class="caption pill"><span class="name one hd">{name}</span><span class="by one">{by}</span></div>
</div>`,
  css: css`${box("center")}${PILL}${WORDS}${OUTLINED}
body {
  padding: 10px;
}

.card {
  zoom: normal;
  display: flex;
  flex-direction: column;
  width: 100%;
  height: 100%;
  isolation: isolate;
  animation: splat 0.35s cubic-bezier(0.2, 1.4, 0.4, 1);
}

@keyframes splat {
  from {
    opacity: 0;
    transform: scale(0.5);
  }
}

.framed .card {
  padding: 12px;
}

.framed .card::before {
  content: "";
  position: absolute;
  inset: 0;
  z-index: -1;
  background: var(--ss-card);
  border: var(--ss-border);
  border-radius: calc(min(var(--ss-corners), 40px) + 10px);
  opacity: var(--ss-card-opacity);
}

.picture {
  position: relative;
  flex: 1;
  min-height: 0;
  overflow: hidden;
  border-radius: min(var(--ss-corners), 40px);
  container-type: size;
}

.framed .picture {
  background: var(--glass);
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
  inset: auto 10px 10px;
  height: 12px;
  background: linear-gradient(transparent 3px, rgb(255 255 255 / calc(var(--ss-x-shine) * 1%)) 3px 5px, transparent 5px), var(--paint);
  border-radius: 6px;
  clip-path: inset(0 calc(100% - var(--share) * 100%) 0 0 round 6px);
}

.playing .bar {
  animation: bar calc(var(--length) * 1s) linear calc(var(--at) * -1s) both;
}

@keyframes bar {
  from {
    clip-path: inset(0 100% 0 0 round 6px);
  }

  to {
    clip-path: inset(0 0 0 0 round 6px);
  }
}

.caption {
  --r: 0px;
  display: flex;
  flex: none;
  align-items: center;
  gap: 12px;
  margin-top: 8px;
  font-size: calc(23px * var(--k));
  line-height: 1.5;
}

.framed .caption::before {
  content: none;
}

body:not(.framed) .caption {
  --r: calc(var(--ss-corners) * 1.2);
  align-self: flex-start;
  max-width: 100%;
  padding-right: 18px;
}

.no-caption .caption {
  display: none;
}

.name {
  flex: none;
  max-width: 60%;
  padding: 0 18px;
  color: ${inkOn("var(--third)")};
  background: var(--third);
  border-radius: calc(var(--ss-corners) * 1.2);
}

/* The Studio's made-up video. */
.still {
  position: absolute;
  inset: 0;
  display: grid;
  place-items: center;
  font-size: 15cqw;
  background: var(--glass);
}

.still svg {
  position: absolute;
  top: calc(50% - 62cqmin);
  left: calc(50% - 62cqmin);
  width: 124cqmin;
  height: 124cqmin;
  fill: var(--second);
}

.still b {
  --line: 0.05em;
  position: relative;
}

.still:has(b:empty) {
  display: none;
}
`,
};

export const NAME_TAG: ThemeHtml = {
  html: html`<div class="card pill">${splashOf("heart", `${icon("command")}${icon("award")}`)}<b class="one hd">{name}</b><span class="one what">{verb} {what}</span></div>`,
  css: css`${box("left", "flex-end")}${PILL}${WORDS}${SPLASH}
body {
  padding: 0 0 5cqh 3.4cqw;
}

.card {
  --r: calc(var(--ss-corners) * 1.4);
  display: flex;
  align-items: center;
  gap: 11px;
  max-width: 60%;
  height: 48px;
  padding: 0 24px 0 44px;
  font-size: 27px;
  transform-origin: 0 50%;
  animation: splat 0.35s cubic-bezier(0.2, 1.5, 0.4, 1);
}

@keyframes splat {
  from {
    opacity: 0;
    transform: scale(0.4);
  }
}

.sp {
  --on: var(--second);
  position: absolute;
  top: calc(50% - 38px);
  left: -26px;
  width: 76px;
  height: 76px;
}

.reward .sp {
  --on: var(--third);
}

.one.hd {
  flex: none;
  color: var(--number);
}

.sp .ic {
  display: none;
  width: 26px;
  height: 26px;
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
  <div class="frame"><svg class="one-blot" viewBox="0 0 400 400" aria-hidden="true"><path d="${BLOTS.stage}"></path></svg><svg class="two-blot" viewBox="0 0 400 400" aria-hidden="true"><path d="${BLOTS.stage}"></path></svg></div>
  ${TUBE_HTML}
</div>
<div class="edge"></div>
<div class="card pill">${splash("coin", "film")}<b class="hd">Replay</b><span class="num">{at} / {length}</span></div>`,
  css: css`${box("left", "flex-start")}${PILL}${WORDS}${SPLASH}${TUBE}
.clip,
.edge,
.frame,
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

/* A dark frame with round corners, and paint thrown at two of them. */
.frame {
  overflow: hidden;
}

.frame::before {
  content: "";
  position: absolute;
  inset: 16px;
  border-radius: calc(var(--ss-corners) * 2);
  box-shadow: 0 0 0 60px var(--ss-fill-top);
}

.frame svg {
  position: absolute;
  width: 420px;
  height: 420px;
}

.one-blot {
  top: -250px;
  right: -230px;
  fill: var(--second);
}

.two-blot {
  bottom: -260px;
  left: -230px;
  fill: var(--third);
}

body {
  padding: 5.4cqh 0 0 4.6cqw;
}

.card {
  --r: calc(var(--ss-corners) * 1.7);
  display: flex;
  align-items: center;
  gap: 16px;
  height: 58px;
  padding: 0 28px 0 54px;
  font-size: 30px;
  transition:
    opacity calc(var(--wipe) * 1s) ease-out,
    transform calc(var(--wipe) * 1s) ease-out;
}

.card .hd {
  font-size: 36px;
}

.card .num {
  color: var(--quiet);
}

.sp {
  position: absolute;
  top: calc(50% - 47px);
  left: -34px;
  width: 94px;
  height: 94px;
}

.sp .ic {
  width: 30px;
  height: 30px;
}

.coming-in .card {
  animation: splat 0.35s cubic-bezier(0.2, 1.5, 0.4, 1);
}

@keyframes splat {
  from {
    opacity: 0;
    transform: scale(0.4);
  }
}

.going-out .card {
  opacity: 0;
  transform: translateY(40px) scaleY(1.3);
}

.tube {
  position: absolute;
  right: 5%;
  bottom: 5.4%;
  left: 5%;
  height: 24px;
}

/* It is told how far it is as a share. */
.tube {
  --percent: calc(var(--share) * 100);
}

.fill,
.fill::after,
.drips i {
  transition: none;
}

/* As wide as the stage and moved across it: the three paints are what goes in front. */
.edge {
  opacity: 0;
}

.edge::after {
  content: "";
  position: absolute;
  inset: 0 -45px 0 auto;
  width: 90px;
  background: linear-gradient(90deg, var(--third) 0 26px, var(--second) 26px 52px, var(--paint) 52px);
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
