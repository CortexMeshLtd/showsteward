/** The small things over the stream: a sound's line and its video, who used a command, and an instant replay. */
import { filled } from "../filled-icons.js";
import { css, html, type ThemeHtml } from "../theme-html.js";
import { BAR, BAR_HTML, GLASS } from "./parts.js";

/** Panes in one row, that light one after another. */
const STRIP = css`${GLASS}
.all {
  display: flex;
  overflow: hidden;
  border-radius: var(--ss-corners);
  box-shadow: var(--ss-shadow);
  animation: up 0.35s ease-out;
}

.pane {
  padding: 0 14px 2px;
  font-size: 23px;
  line-height: 34px;
  border: var(--w) solid var(--lead);
  animation: dawn 0.5s ease-out backwards;
}

.pane + .pane {
  margin-left: calc(var(--w) * -1);
}

.pane:nth-child(2) {
  animation-delay: 0.1s;
}

.pane:nth-child(n + 3) {
  animation-delay: 0.2s;
}

.d {
  flex: none;
  display: grid;
  place-items: center;
  width: 46px;
  padding: 0;
}

@keyframes up {
  from {
    opacity: 0;
    transform: scale(0.96);
  }
}

@keyframes dawn {
  from {
    opacity: 0.25;
  }
}
`;

export const SOUND_ALERT: ThemeHtml = {
  html: html`<div class="all"><div class="pane sun d">${filled("sound")}</div><div class="pane line glass"><span class="piece" each="piece">{words}</span></div></div>`,
  css: css`${STRIP}
/* In the corner it shows in. */
body {
  align-items: flex-start;
  padding: 46px;
}

.at-bottom {
  align-items: flex-end;
}

.going-out .all {
  opacity: 0;
  transform: scale(0.96);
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
  color: var(--ray);
}
`,
};

export const SOUNDS: ThemeHtml = {
  html: html`<div class="all frame">
  <div class="picture"><slot name="video"></slot><div class="still">{still}</div></div>
  <div class="bar"><div class="got"></div><div class="leads"></div></div>
  <div class="caption purple"><span class="num">{name}</span><span class="one">{by}</span></div>
</div>`,
  css: css`${GLASS}${BAR}
.all {
  display: flex;
  flex-direction: column;
  width: 100%;
  height: 100%;
  animation: up 0.35s ease-out;
}

@keyframes up {
  from {
    opacity: 0;
    transform: scale(0.96);
  }
}

body:not(.framed) .all {
  border: 0;
  border-radius: 0;
  box-shadow: none;
}

.picture {
  position: relative;
  flex: 1;
  min-height: 0;
  overflow: hidden;
  container-type: size;
}

.framed .picture {
  background: var(--night);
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
  flex: none;
  height: calc(14px + var(--w));
  border-top: var(--w) solid var(--lead);
}

/* As wide as it will get, and drawn as far as it has got. */
.got {
  height: 100%;
  background: linear-gradient(var(--ray), var(--sun) 50%, var(--dusk));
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
  padding: 1px 13px 3px;
  line-height: 27px;
  border-top: var(--w) solid var(--lead);
}

.caption .num {
  flex: 0 1 auto;
  overflow: hidden;
  text-overflow: ellipsis;
}

body:not(.framed) .caption {
  background: none;
  border: 0;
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
  background: radial-gradient(circle at 70% 30%, var(--ray) 0 9%, transparent 10%), linear-gradient(transparent 64%, var(--green) 64%), linear-gradient(var(--sky), var(--purple));
}

.still:empty {
  display: none;
}
`,
};

export const NAME_TAG: ThemeHtml = {
  html: html`<div class="all"><div class="pane sun d">${filled("command")}${filled("reward")}</div><b class="pane one name glass">{name}</b><span class="pane verb purple">{verb}</span><b class="pane one what red">{what}</b></div>`,
  css: css`${STRIP}
body {
  align-items: flex-end;
  justify-content: flex-start;
  padding: 46px;
}

.name {
  flex-shrink: 4;
}

.verb {
  flex: none;
  font-size: 20px;
}

.reward .what {
  background: var(--light), var(--green);
}

.ic {
  display: none;
}

.command .ic.command,
.reward .ic.reward {
  display: block;
}
`,
};

/** The clip over the whole stage in a frame of panes, uncovered from the left behind an edge of light. */
export const REPLAY: ThemeHtml = {
  html: html`<div class="clip">
  <slot name="video"></slot>
  <div class="frame-of"><i></i><i></i><i></i></div>
  ${BAR_HTML}
</div>
<div class="edge"></div>
<div class="all"><div class="pane sun d">${filled("replay")}</div><b class="pane glass">Replay</b><span class="pane purple num">{at} / {length}</span></div>`,
  css: css`${STRIP}${BAR}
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

.frame-of i {
  position: absolute;
  border: solid var(--lead);
}

.frame-of i:nth-child(1) {
  inset: 0 0 auto;
  height: 26px;
  background: linear-gradient(#ffffff40, transparent 60%), repeating-linear-gradient(90deg, var(--red) 0 90px, var(--lead) 90px 96px, var(--sun) 96px 186px, var(--lead) 186px 192px, var(--blue) 192px 282px, var(--lead) 282px 288px, var(--green) 288px 378px, var(--lead) 378px 384px, var(--purple) 384px 474px, var(--lead) 474px 480px);
  border-width: 0 0 6px;
}

.frame-of i:nth-child(2),
.frame-of i:nth-child(3) {
  inset: 20px auto 0 0;
  width: 26px;
  background: linear-gradient(90deg, #ffffff40, transparent 60%), repeating-linear-gradient(180deg, var(--purple) 0 84px, var(--lead) 84px 90px, var(--green) 90px 174px, var(--lead) 174px 180px, var(--blue) 180px 264px, var(--lead) 264px 270px, var(--sun) 270px 354px, var(--lead) 354px 360px, var(--red) 360px 444px, var(--lead) 444px 450px);
  border-width: 0 6px 0 0;
}

.frame-of i:nth-child(3) {
  right: 0;
  left: auto;
  border-width: 0 0 0 6px;
}

.clip .bar {
  position: absolute;
  right: 0;
  bottom: 0;
  left: 0;
  height: 34px;
  border-top: 6px solid var(--lead);
}

.clip .fill {
  width: calc(var(--share) * 100%);
  transition: none;
}

.clip .leads {
  background: repeating-linear-gradient(90deg, transparent 0 calc(10% - 6px), var(--lead) calc(10% - 6px) 10%);
}

.all {
  position: absolute;
  top: 5.4%;
  left: 3.2%;
  transition: opacity calc(var(--wipe) * 1s) ease-out;
}

.pane {
  font-size: 27px;
  line-height: 40px;
}

.d {
  width: 52px;
}

.all .ic {
  width: 25px;
  height: 25px;
}

.going-out .all {
  opacity: 0;
}

/* As wide as the stage and moved across it: the light is what goes in front. */
.edge {
  opacity: 0;
}

.edge::after {
  content: "";
  position: absolute;
  top: 0;
  right: -17px;
  bottom: 0;
  width: 34px;
  background: linear-gradient(90deg, var(--lead) 22%, var(--sun) 22%, var(--ray) 50%, var(--sun) 78%, var(--lead) 78%);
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
