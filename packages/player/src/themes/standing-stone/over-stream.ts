/** The small things over the stream: a sound's line and its video, who used a command, and an instant replay. */
import { filled } from "../filled-icons.js";
import { css, html, type ThemeHtml } from "../theme-html.js";
import { CUT, GROOVE, STONE } from "./parts.js";

/** In from the ground. */
const UP = css`
@keyframes come {
  from {
    opacity: 0;
    transform: translateY(24px);
  }
}
`;

export const SOUND_ALERT: ThemeHtml = {
  html: html`<div class="all stone">${filled("sound")}<div class="line"><span class="piece" each="piece">{words}</span></div></div>`,
  css: css`${STONE}${UP}
/* In the corner it shows in. */
body {
  align-items: flex-start;
  padding: 46px;
}

.at-bottom {
  align-items: flex-end;
}

.all {
  display: flex;
  align-items: center;
  gap: 10px;
  height: 42px;
  padding: 0 22px 1px 15px;
  font-size: 23px;
  animation: come 0.3s ease-out;
}

.going-out .all {
  opacity: 0;
  transform: translateY(20px);
  transition:
    opacity 0.3s ease-in,
    transform 0.3s ease-in;
}

.line {
  display: flex;
  min-width: 0;
  white-space: pre;
}

/* A long name ends in "…" before the sound's name is cut. */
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
  color: var(--ember);
}
`,
};

export const SOUNDS: ThemeHtml = {
  html: html`<div class="all stone">
  <div class="picture"><slot name="video"></slot><div class="still rune">{still}</div></div>
  <div class="cut"><div class="got"></div></div>
  <div class="caption"><span class="num">{name}</span><span class="one">{by}</span></div>
</div>`,
  css: css`${STONE}${CUT}${UP}
.all {
  display: flex;
  flex-direction: column;
  width: 100%;
  height: 100%;
  padding: 12px 14px 9px;
  animation: come 0.3s ease-out;
}

body:not(.framed) .all {
  padding: 0;
  clip-path: none;
}

body:not(.framed) .all::before {
  content: none;
}

.picture {
  position: relative;
  flex: 1;
  min-height: 0;
  overflow: hidden;
  container-type: size;
}

.framed .picture {
  clip-path: var(--chip-too);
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

.cut {
  flex: none;
  height: 14px;
  margin-top: 8px;
}

/* As wide as it will get, and drawn as far as it has got. */
.got {
  height: 100%;
  background: var(--embers);
  clip-path: inset(0 calc(100% - var(--share) * 100%) 0 0);
}

.playing .got {
  animation: play calc(var(--length) * 1s) linear calc(var(--at) * -1s) both;
}

@keyframes play {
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
  gap: 14px;
  margin-top: 4px;
  line-height: 27px;
}

.caption .num {
  flex: 0 1 auto;
  overflow: hidden;
  text-overflow: ellipsis;
}

body:not(.framed) .caption {
  text-shadow:
    0 0 3px #000,
    0 2px 5px #000;
}

.no-caption .caption {
  display: none;
}

/* The Studio's made-up video. */
.still {
  position: absolute;
  inset: 0;
  display: grid;
  place-items: center;
  font-size: 13cqw;
  color: var(--ember-white);
  text-shadow: none;
  background: linear-gradient(transparent 62%, var(--ember-deep) 62%), radial-gradient(circle at 70% 34%, var(--ember) 0 9%, transparent 10%), linear-gradient(#24303c, #6b4a4a);
}

.still:empty {
  display: none;
}
`,
};

export const NAME_TAG: ThemeHtml = {
  html: html`<div class="all stone">${filled("command")}${filled("reward")}<b class="one name">{name}</b><span class="lb">{verb}</span><b class="one what">{what}</b></div>`,
  css: css`${STONE}${UP}
body {
  align-items: flex-end;
  justify-content: flex-start;
  padding: 46px;
}

.all {
  display: flex;
  align-items: center;
  gap: 9px;
  height: 42px;
  padding: 0 22px 1px 15px;
  font-size: 23px;
  animation: come 0.3s ease-out;
}

.name {
  flex-shrink: 4;
}

.lb {
  flex: none;
  font-size: 20px;
}

.what {
  color: var(--ember);
}

.command,
.reward {
  color: inherit;
}

.ic {
  display: none;
}

.command .ic.command,
.reward .ic.reward {
  display: block;
  color: var(--moss);
}
`,
};

/** The clip over the whole stage in a frame of rock, uncovered from the left behind an edge of embers. */
export const REPLAY: ThemeHtml = {
  html: html`<div class="clip">
  <slot name="video"></slot>
  <div class="frame"><i></i><i></i><i></i><i></i></div>
  <div class="cut"><div class="fill"></div></div>
</div>
<div class="edge"></div>
<div class="all stone">${filled("replay")}Replay<span class="num">{at} / {length}</span></div>`,
  css: css`${STONE}${GROOVE}
body {
  display: block;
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

/* Four lengths of rock, each chipped its own way. */
.frame i {
  position: absolute;
  background:
    radial-gradient(circle, #0000004d 1.5px, transparent 2px) 5px 9px / 37px 23px,
    radial-gradient(circle, #ffffff2e 1px, transparent 1.5px) 16px 3px / 29px 31px,
    linear-gradient(var(--ss-fill-top), var(--ss-fill-bottom));
}

.frame i:nth-child(1) {
  inset: 0 0 auto;
  height: 28px;
  clip-path: polygon(0 0, 100% 0, 100% 80%, 82% 100%, 61% 78%, 38% 96%, 17% 76%, 0 100%);
}

.frame i:nth-child(2) {
  inset: auto 0 0;
  height: 46px;
  clip-path: polygon(0 14%, 24% 0, 43% 13%, 66% 0, 87% 14%, 100% 2%, 100% 100%, 0 100%);
}

.frame i:nth-child(3) {
  inset: 0 auto 0 0;
  width: 28px;
  clip-path: polygon(0 0, 88% 0, 100% 24%, 76% 45%, 98% 68%, 80% 88%, 92% 100%, 0 100%);
}

.frame i:nth-child(4) {
  inset: 0 0 0 auto;
  width: 28px;
  clip-path: polygon(12% 0, 100% 0, 100% 100%, 0 100%, 20% 79%, 2% 57%, 24% 31%, 4% 13%);
}

.clip .cut {
  position: absolute;
  right: 3.2%;
  bottom: 13px;
  left: 3.2%;
  height: 20px;
}

.clip .fill {
  width: calc(var(--share) * 100%);
  transition: none;
}

.all {
  position: absolute;
  top: 5.4%;
  left: 3.2%;
  display: flex;
  align-items: center;
  gap: 11px;
  height: 48px;
  padding: 0 24px 2px 17px;
  font-size: 27px;
  transition:
    opacity calc(var(--wipe) * 1s) ease-out,
    transform calc(var(--wipe) * 1s) ease-out;
}

.all .ic {
  width: 25px;
  height: 25px;
}

.coming-in .all {
  animation: come 0.3s ease-out;
}

@keyframes come {
  from {
    opacity: 0;
    transform: translateY(24px);
  }
}

.going-out .all {
  opacity: 0;
  transform: translateY(30px);
}

/* As wide as the stage and moved across it: the line is what goes in front. */
.edge {
  opacity: 0;
}

.edge::after {
  content: "";
  position: absolute;
  top: 0;
  right: -13px;
  bottom: 0;
  width: 26px;
  background: linear-gradient(90deg, var(--ember-deep), var(--ember) 45%, var(--ember-white) 55%, var(--ember));
  clip-path: polygon(20% 0, 90% 0, 60% 12%, 100% 27%, 72% 41%, 96% 58%, 64% 73%, 100% 88%, 80% 100%, 10% 100%, 34% 84%, 0 66%, 28% 49%, 4% 33%, 36% 16%);
}

.coming-in .clip {
  animation: wipe-in calc(var(--wipe) * 1s) linear both;
}

.going-out .clip {
  animation: wipe-out calc(var(--wipe) * 1s) linear both;
}

.coming-in .edge,
.going-out .edge {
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
