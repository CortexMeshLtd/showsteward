/** The small things over the stream: a sound somebody played and its video, who used a command or a reward, and an instant replay. */
import { css, html, type ThemeHtml } from "../theme-html.js";
import { HEDGE, HEDGE_CSS, TWINE } from "./hedge.js";
import { eyes, GROW, sprig, TWIG, VINE, VINE_CSS, WOOD } from "./parts.js";

const LINE = css`${WOOD}${GROW}
.card {
  position: relative;
  padding: 16px 0 0 12px;
  zoom: var(--ss-size);
  animation: dark 0.3s ease-out;
}

.twig {
  top: 0;
  left: 0;
  width: 108px;
  height: 36px;
  animation: grow 0.8s ease-out;
}

.hole {
  display: flex;
  align-items: center;
  gap: 11px;
  height: 44px;
  padding: 0 20px 2px;
  font-size: 25px;
  white-space: nowrap;
}

.name {
  font-size: 33px;
}

.sign {
  flex: none;
  width: 23px;
  height: 23px;
  fill: var(--pale);
}

@keyframes dark {
  from {
    opacity: 0;
    transform: translateY(12px);
  }
}
`;

export const SOUND_ALERT: ThemeHtml = {
  html: html`<div class="card">${TWIG}<div class="hole"><svg class="sign" viewBox="0 0 24 24"><path d="M9 18.5a3.2 2.7 0 1 1-2-2.5V4l13-2.5v13.8a3.2 2.7 0 1 1-2-2.5V6.5L9 8.3z"></path></svg><div class="line"><span class="piece" each="piece">{words}</span></div></div></div>`,
  css: css`${LINE}
.card {
  max-width: 100%;
}

/* A long name ends in "…" before the sound's name is cut. */
.line {
  display: flex;
  align-items: baseline;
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
  font-family: var(--ss-x-name);
  font-weight: 400;
  letter-spacing: 0.03em;
}

.piece.sound {
  flex: none;
  color: var(--pale);
}
`,
};

export const NAME_TAG: ThemeHtml = {
  html: html`<div class="card">${TWIG}<div class="hole"><svg class="sign" viewBox="0 0 24 24"><path class="for-command" d="M3 4h4l9 8-9 8H3l9-8zM14 18h8v3h-8z"></path><path class="for-reward" d="m12 2 3 6.4 7 .9-5.2 4.8 1.4 6.9L12 17.6 5.8 21l1.4-6.9L2 9.3l7-.9z"></path></svg><b class="name one jo">{name}</b><span>{verb}</span><span class="what one">{what}</span></div></div>`,
  css: css`${LINE}
body {
  display: grid;
  grid-template-columns: minmax(0, max-content);
  place-content: end start;
  box-sizing: border-box;
  padding: 46px;
}

.name {
  flex-shrink: 0.2;
}

.what {
  color: var(--pale);
}

.reward .for-command,
.command .for-reward {
  display: none;
}
`,
};

/** A sound's video in the hedge: its name and who played it under it, and a stem that reddens as it plays. */
export const SOUNDS: ThemeHtml = {
  html: html`<div class="card hole">
  <div class="view">
    <slot name="video"></slot>
    <div class="still jo">{still}</div>
  </div>
  <div class="bar">${VINE}</div>
  <div class="caption"><span class="name one jo">{name}</span><span class="by one">{by}</span></div>
  ${TWINE("one-corner")}${TWINE("two-corner")}
</div>`,
  css: css`${WOOD}${VINE_CSS}
body {
  box-sizing: border-box;
  padding: 14px;
}

.card {
  --round: 1.3;
  display: flex;
  flex-direction: column;
  width: 100%;
  height: 100%;
  padding: 12px;
  animation: dark 0.4s ease-out;
}

@keyframes dark {
  from {
    opacity: 0;
    transform: translateY(16px);
  }
}

.one-corner {
  top: -14px;
  left: -14px;
}

.two-corner {
  right: -14px;
  bottom: -14px;
  transform: rotate(180deg);
}

body:not(.framed) .card {
  padding: 0;
}

body:not(.framed) :is(.card::before, .sprig) {
  display: none;
}

.view {
  position: relative;
  flex: 1;
  min-height: 0;
  overflow: hidden;
  border-radius: min(4px, var(--ss-corners)) var(--ss-corners);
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

/* Along the edge of the picture. */
.bar {
  --percent: calc(var(--share) * 100);
  flex: none;
  height: 14px;
  padding: 0 34px;
}

.vine {
  top: -8px;
}

.ripe,
.tip {
  transition: none;
}

.playing .ripe {
  animation: redden calc(var(--length) * 1s) linear calc(var(--at) * -1s) both;
}

.playing .tip {
  animation: along calc(var(--length) * 1s) linear calc(var(--at) * -1s) both;
}

@keyframes redden {
  from {
    clip-path: inset(-10px 100% -10px 0);
  }

  to {
    clip-path: inset(-10px 0 -10px 0);
  }
}

@keyframes along {
  from {
    transform: none;
  }

  to {
    transform: translateX(100%);
  }
}

.caption {
  display: flex;
  flex: none;
  align-items: baseline;
  justify-content: center;
  gap: 14px;
  padding: 2px 30px 0;
  font-size: calc(22px * var(--ss-size));
}

.no-caption .caption {
  display: none;
}

.name {
  flex: none;
  max-width: 70%;
  font-size: 1.4em;
  color: var(--pale);
}

/* The Studio's made-up video. */
.still {
  position: absolute;
  inset: 0;
  display: grid;
  place-items: center;
  font-size: 24cqw;
  line-height: 1;
  color: var(--ss-card-text);
  background: radial-gradient(circle at 74% 24%, var(--ss-x-second) 0 7%, transparent 7.5%), linear-gradient(#2a3548, var(--ss-x-glow) 80%, #0a060a);
}

.still:empty {
  display: none;
}
`,
};

/** The clip over the whole stage: thorns are drawn across it from the left, off to the right at its end, and stay round it between. */
export const REPLAY: ThemeHtml = {
  html: html`<div class="clip">
  <slot name="video"></slot>
  ${HEDGE("left")}${HEDGE("right")}
</div>
<div class="edge"><div class="tangle">${HEDGE("one")}${HEDGE("two")}${HEDGE("three")}</div></div>
<div class="card">${TWIG}<div class="hole"><span class="word jo">Replay</span><span class="time">{at} / {length}</span>${sprig("look", 60, 30, eyes(30, 15, 11))}</div></div>
<div class="run">${VINE}</div>`,
  css: css`${WOOD}${VINE_CSS}${HEDGE_CSS}
.clip,
.edge,
::slotted(*) {
  position: absolute;
  inset: 0;
}

.clip {
  overflow: hidden;
}

::slotted(*) {
  width: 100%;
  height: 100%;
  object-fit: cover;
  background: #000;
}

.left {
  left: 0;
  transform: translateX(-32%);
}

.right {
  right: 0;
  transform: translateX(32%) scaleX(-1);
}

.card {
  position: absolute;
  top: 5%;
  left: 7.5%;
  padding: 24px 0 0 14px;
  zoom: var(--ss-size);
}

.twig {
  top: 0;
  left: 0;
  width: 168px;
  height: 56px;
}

.hole {
  --round: 1.6;
  --glow-by: 100%;
  display: flex;
  align-items: center;
  gap: 20px;
  height: 78px;
  padding: 0 96px 3px 30px;
}

.word {
  font-size: 62px;
}

.time {
  font-size: 33px;
  color: var(--pale);
  font-variant-numeric: tabular-nums;
}

.look {
  top: 25px;
  right: 20px;
}

.on-show .look {
  animation: blink 2.8s steps(1) infinite;
}

@keyframes blink {
  0%,
  88%,
  96% {
    opacity: 1;
  }

  92% {
    opacity: 0;
  }
}

/* How far it has got, along the bottom. */
.run {
  --percent: calc(var(--share) * 100);
  position: absolute;
  right: 9%;
  bottom: 5%;
  left: 9%;
}

.run .vine {
  height: 40px;
  filter: drop-shadow(0 0 3px #0a060a) drop-shadow(0 2px 5px #0a060a);
}

.run .berry {
  top: 6px;
  left: -14px;
  width: 28px;
  height: 28px;
}

.run :is(.ripe, .tip) {
  transition: none;
}

:is(.coming-in, .going-out) :is(.card, .run) {
  animation: seen calc(var(--wipe) * 1s) ease-out both;
}

.going-out :is(.card, .run) {
  animation-direction: reverse;
}

@keyframes seen {
  0%,
  45% {
    opacity: 0;
  }
}

/* As wide as the stage and moved across it: the tangle is what goes in front. */
.edge {
  opacity: 0;
}

.tangle {
  position: absolute;
  top: 0;
  right: -110px;
  bottom: 0;
  width: 260px;
  background: linear-gradient(90deg, transparent, #0a060a 30% 70%, transparent);
}

.one {
  left: 0;
}

.two {
  left: 60px;
  transform: scaleX(-1);
}

.three {
  left: 120px;
  transform: scaleY(-1);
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
