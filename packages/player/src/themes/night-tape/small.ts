/** The small things over the stream: a sound somebody played and its video, who used a command or a reward, and an instant replay. */
import { css, html, type ThemeHtml } from "../theme-html.js";
import { CORNERS, inkOn, NOISE, slipped, TAPE, TRACK, VIEWFINDER } from "./parts.js";

const TYPED = css`
@keyframes type {
  from {
    clip-path: inset(0 100% 0 0);
  }

  to {
    clip-path: inset(0);
  }
}
`;
const LINE = css`${TAPE}${TYPED}
.card {
  display: flex;
  align-items: center;
  gap: 11px;
  height: 38px;
  padding: 0 14px;
  font-size: 30px;
  line-height: 38px;
  white-space: nowrap;
  zoom: var(--ss-size);
  animation: type 0.3s steps(14) backwards;
}

.sign {
  flex: none;
  width: 24px;
  height: 24px;
  fill: var(--ss-x-second);
}
`;

export const SOUND_ALERT: ThemeHtml = {
  html: html`<div class="card bk"><svg class="sign" viewBox="0 0 24 24"><path d="M2 8h5l6-6v20l-6-6H2zM16 7h2v10h-2zM20 4h2v16h-2z"></path></svg><div class="line"><span class="piece" each="piece">{words}</span></div></div>`,
  css: css`${LINE}
.card {
  max-width: 100%;
}

.sign {
  fill: currentColor;
}

.going-out .card {
  animation: type 0.3s steps(14) reverse both;
}

/* A long name ends in "…" before the sound's name is cut. */
.line {
  display: flex;
  min-width: 0;
  white-space: pre;
}

.piece {
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
}

.piece.name {
  flex-shrink: 1000;
}

.piece.sound {
  flex: none;
  color: var(--ss-accent);
}
`,
};

export const NAME_TAG: ThemeHtml = {
  html: html`<div class="card bk"><svg class="sign" viewBox="0 0 24 24"><path class="for-command" d="M3 4h4l9 8-9 8H3l9-8zM14 18h8v3h-8z"></path><path class="for-reward" d="M4 2l17 10L4 22z"></path></svg><span class="line"><b class="name">{name}</b> {verb} <span class="what">{what}</span></span></div>`,
  css: css`${LINE}
body {
  display: grid;
  grid-template-columns: minmax(0, max-content);
  place-content: end start;
  box-sizing: border-box;
  padding: 46px;
}

.line {
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
}

.what {
  color: var(--ss-accent);
}

.reward .for-command,
.command .for-reward {
  display: none;
}
`,
};

/** A sound's video, as it is seen in the camera: its name and who played it under it, and the tape running along the bottom. */
export const SOUNDS: ThemeHtml = {
  html: html`<div class="card bk">
  <div class="view">
    <slot name="video"></slot>
    <div class="still">{still}</div>
    ${CORNERS}
    <div class="bar"></div>
  </div>
  <div class="caption"><span class="name one">{name}</span><span class="by one">{by}</span></div>
</div>`,
  css: css`${TAPE}${VIEWFINDER}
body {
  box-sizing: border-box;
  padding: 6px;
}

.card {
  display: flex;
  flex-direction: column;
  width: 100%;
  height: 100%;
  padding: 7px;
  animation: on 0.4s ease-out;
}

@keyframes on {
  0% {
    transform: scale(0, 0.012);
  }

  40% {
    transform: scale(1, 0.012);
  }

  80% {
    transform: scale(1, 1.03);
  }
}

body:not(.framed) .card {
  padding: 0;
}

body:not(.framed) :is(.card::before, .corner) {
  display: none;
}

.view {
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

/* Above the tape that runs along the bottom. */
:is(.bl, .br) {
  bottom: 20px;
}

.bar {
  position: absolute;
  right: 0;
  bottom: 0;
  left: 0;
  height: 10px;
  background: repeating-linear-gradient(90deg, var(--ss-card-text) 0 6px, #050607 6px 10px);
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
  justify-content: space-between;
  gap: 16px;
  padding: 5px 5px 0;
  font-size: calc(28px * var(--ss-size));
}

.no-caption .caption {
  display: none;
}

.name {
  flex: none;
  max-width: 70%;
  color: var(--ss-accent);
}

/* The Studio's made-up video. */
.still {
  position: absolute;
  inset: 0;
  display: grid;
  place-items: center;
  font: 400 20cqw/1 var(--ss-font);
  color: ${inkOn("var(--ss-x-screen)")};
  text-shadow: ${slipped(3, 70)};
  background: repeating-linear-gradient(0deg, #00000038 0 2px, transparent 2px 5px), var(--ss-x-screen);
}

.still:empty {
  display: none;
}
`,
};

/** The clip over the whole stage, as a tape is looked at again: it is torn in from the left behind a band of noise, and off to the right. */
export const REPLAY: ThemeHtml = {
  html: html`<div class="clip">
  <slot name="video"></slot>
  <div class="scan"></div>
  ${CORNERS}
</div>
<div class="edge"><div class="tear"><div class="noise"></div></div></div>
<div class="card bk"><svg class="sign" viewBox="0 0 24 24"><path d="M23 3L13 12l10 9zM12 3L2 12l10 9z"></path></svg>REPLAY</div>
<div class="tape bk"><div class="track"><div class="fill"></div></div><span class="time">{at} / {length}</span></div>`,
  css: css`${TAPE}${VIEWFINDER}${NOISE}${TRACK}
.clip,
.edge,
.scan,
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

.scan {
  background: repeating-linear-gradient(0deg, #00000024 0 2px, transparent 2px 5px);
}

.corner {
  --thick: 7px;
  width: 90px;
  height: 66px;
  margin: 24px;
}

.card {
  position: absolute;
  top: 5.5%;
  left: 3.6%;
  display: flex;
  align-items: center;
  gap: 14px;
  padding: 0 20px 4px;
  font-size: 60px;
  line-height: 60px;
  text-shadow: ${slipped(1.5)};
  zoom: var(--ss-size);
}

.sign {
  width: 38px;
  height: 38px;
  margin-top: 4px;
  fill: var(--ss-accent);
}

.on-show .sign {
  animation: blink 1.2s steps(2) infinite;
}

@keyframes blink {
  50% {
    opacity: 0;
  }
}

.tape {
  --tick: 16px;
  --percent: calc(var(--share) * 100);
  position: absolute;
  right: 3.6%;
  bottom: 5.5%;
  left: 3.6%;
  display: flex;
  align-items: center;
  gap: 22px;
  padding: 0 20px;
  font-size: calc(44px * var(--ss-size));
  line-height: 1.2;
}

.track {
  flex: 1;
  height: 22px;
}

.fill {
  transition: none;
}

.time {
  color: var(--ss-accent);
  font-variant-numeric: tabular-nums;
}

.coming-in :is(.card, .tape),
.going-out :is(.card, .tape) {
  animation: seen calc(var(--wipe) * 1s) steps(1) both;
}

.going-out :is(.card, .tape) {
  animation-direction: reverse;
}

@keyframes seen {
  0% {
    opacity: 0;
  }

  60% {
    opacity: 1;
  }
}

/* As wide as the stage and moved across it: the torn band is what goes in front. */
.edge {
  overflow: hidden;
  opacity: 0;
}

.tear {
  position: absolute;
  top: 0;
  right: -40px;
  bottom: 0;
  width: 220px;
  overflow: hidden;
  background: #050607;
}

.tear .noise {
  height: 100%;
  background-size:
    100% 9px,
    100% 7px,
    100% 5px;
  background-repeat: repeat-y;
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
