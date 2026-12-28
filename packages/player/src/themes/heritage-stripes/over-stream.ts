/** The small cards over the stream: a sound's line and its video, who used a command, and an instant replay's frame. */
import { css, html, type ThemeHtml } from "../theme-html.js";
import { CARD, COLOURS, MARK } from "./parts.js";

const drawn = (kind: string, path: string): string => html`<svg class="mark ${kind}" viewBox="0 0 24 24" aria-hidden="true"><path d="${path}"></path></svg>`;
const SPEAKER = drawn(
  "speaker",
  "M2 8.500h4.500L13 3v18l-6.500-5.500H2zM15.500 8a5.500 5.500 0 0 1 0 8zM15.500 4.200V2a10.200 10.200 0 0 1 0 20v-2.200a8 8 0 0 0 0-15.600z",
);
const PROMPT = drawn("command", "M3 6.500 5.500 4l8 8-8 8L3 17.500 8.500 12zM13 17h8v3.500h-8z");
const CUP = drawn(
  "reward",
  "M6 2h12v3h4v3a5 5 0 0 1-5 5 5.500 5.500 0 0 1-3.500 2.800V18H17v4H7v-4h3.500v-2.200A5.500 5.500 0 0 1 7 13a5 5 0 0 1-5-5V5h4zM4.500 7.500V8A2.500 2.500 0 0 0 6 10.200V7.500zM18 7.500v2.700A2.500 2.500 0 0 0 19.500 8v-.5z",
);
const FILM = drawn("film", "M2 4h20v16H2zM4.500 6.500v2h2v-2zm0 4.500v2h2v-2zm0 4.500v2h2v-2zm13-9v2h2v-2zm0 4.500v2h2v-2zm0 4.500v2h2v-2zM9 7v10l7-5z");

/** A line of words, with its drawing in a round door plate before them. */
const LINE = css`${COLOURS}${CARD}${MARK}
.card {
  --round: min(26px, var(--ss-corners));
  display: flex;
  align-items: center;
  gap: 11px;
  padding: 5px 24px 5px 7px;
  font-size: 26px;
  line-height: 40px;
  border-radius: var(--round) 0 var(--round) var(--round);
}

.sign {
  flex: none;
  display: grid;
  place-items: center;
  width: 40px;
  height: 40px;
  border: 3px solid var(--ink);
  border-radius: 50%;
  color: var(--on-one);
  background: var(--one);
}

.mark {
  width: 22px;
  height: 22px;
}
`;
/** In from the side. */
const COME = css`
@keyframes come {
  from {
    opacity: 0;
    transform: translateX(var(--side, -80px));
  }
}
`;

export const SOUND_ALERT: ThemeHtml = {
  html: html`<div class="card"><i class="sign">${SPEAKER}</i><div class="line"><span class="piece" each="piece">{words}</span></div></div>`,
  css: css`${LINE}${COME}
.card {
  animation: come 0.3s ease-out;
}

@container style(--ss-align: right) {
  .card {
    --side: 80px;
  }
}

.going-out .card {
  opacity: 0;
  transform: translateX(var(--side, -80px));
  transition:
    opacity 0.3s ease-in,
    transform 0.3s ease-in;
}

.line {
  display: flex;
  min-width: 0;
  font-style: normal;
  font-weight: 500;
  white-space: pre;
}

.piece {
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
}

/* A long name ends in "…" before the sound's is cut. */
.piece.name,
.piece.sound {
  font-family: var(--ss-x-big);
  font-weight: 700;
  font-synthesis-weight: none;
}

.piece.name {
  flex-shrink: 1000;
}

.piece.sound {
  flex: none;
  color: var(--deep);
}
`,
};

export const SOUNDS: ThemeHtml = {
  html: html`<div class="card">
  <div class="picture">
    <slot name="video"></slot>
    <div class="still">{still}</div>
    <div class="bar"></div>
  </div>
  <div class="caption"><b class="fu one name">{name}</b><span class="one by">{by}</span></div>
</div>`,
  css: css`${COLOURS}${CARD}
body {
  padding: 6px;
}

.card {
  display: flex;
  flex-direction: column;
  height: 100%;
  padding: 12px;
  overflow: hidden;
  zoom: 1;
  animation: come 0.3s ease-out;
}

@keyframes come {
  from {
    opacity: 0;
    transform: translateY(60px);
  }
}

body:not(.framed) .card {
  padding: 0;
  background: none;
  border: 0;
  border-radius: 0;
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

.framed .picture {
  background: #000;
  border-radius: calc(var(--ss-corners) * 0.6) 0;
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

/* How far it has got, as wide as the picture and moved into it. */
.bar {
  position: absolute;
  bottom: 0;
  left: 0;
  width: 100%;
  height: 12px;
  background: linear-gradient(var(--stripes));
  transform: translateX(calc(var(--share) * 100% - 100%));
}

.playing .bar {
  animation: bar calc(var(--length) * 1s) linear calc(var(--at) * -1s) both;
}

@keyframes bar {
  from {
    transform: translateX(-100%);
  }

  to {
    transform: none;
  }
}

.caption {
  display: flex;
  flex: none;
  align-items: center;
  gap: 0.6em;
  margin-top: 8px;
  font-size: calc(22px * var(--ss-size));
  line-height: 1.3;
}

.name {
  flex: 0 0 auto;
  max-width: 70%;
  color: var(--deep);
}

.by {
  font-style: normal;
  font-weight: 500;
}

/* Alone, its words are on paint of their own. */
body:not(.framed) .caption {
  align-self: flex-start;
  max-width: 100%;
  padding: 1px 20px 2px 23px;
  background: var(--edge), var(--cream);
  border-radius: 0 18px 18px 0;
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
  font-synthesis-weight: none;
  font: 700 15cqw / 1.2 var(--ss-x-big);
  color: var(--cream);
  background: linear-gradient(var(--stripes)) 0 88% / 100% 26% no-repeat, var(--ink);
}

.still:empty {
  display: none;
}
`,
};

export const NAME_TAG: ThemeHtml = {
  html: html`<div class="card"><i class="sign">${PROMPT}${CUP}</i><b class="fu one name">{name}</b><span class="verb">{verb}</span><b class="fu one what">{what}</b></div>`,
  css: css`${LINE}${COME}
/* The corner it is in, with as much round it as there is for a glow. */
body {
  display: grid;
  grid-template-columns: minmax(0, max-content);
  place-content: end start;
  padding: 46px;
}

.card {
  animation: come 0.3s ease-out;
}

.verb {
  flex: none;
  font-style: normal;
  font-weight: 500;
  color: var(--soft);
}

.name {
  flex: 0 1 auto;
}

.what {
  color: var(--deep);
}

.sign .mark {
  display: none;
}

.command .command,
.reward .reward {
  display: block;
}
`,
};

export const REPLAY: ThemeHtml = {
  html: html`<div class="clip">
  <slot name="video"></slot>
  <div class="frame"></div>
  <div class="bar"><div class="fill"></div></div>
</div>
<div class="edge"></div>
<div class="card"><i class="sign">${FILM}</i><b class="fu">Replay</b><span class="num time">{at} / {length}</span></div>`,
  css: css`${LINE}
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

/* Cream paint round the whole picture, with a stripe of each colour across two of its corners. */
.frame {
  position: absolute;
  inset: 0;
  border: 20px solid var(--cream);
  overflow: hidden;
}

.frame::before {
  content: "";
  position: absolute;
  inset: 0;
  border-radius: 60px 0;
  box-shadow:
    0 0 0 4px var(--one),
    0 0 0 80px var(--cream);
}

.frame::after {
  content: "";
  position: absolute;
  inset: 0;
  background:
    linear-gradient(135deg, var(--cream) 82px, var(--one) 82px 100px, var(--two) 100px 118px, var(--three) 118px 136px, transparent 136px) 0 0 / 300px 300px no-repeat,
    linear-gradient(315deg, var(--cream) 82px, var(--one) 82px 100px, var(--two) 100px 118px, var(--three) 118px 136px, transparent 136px) 100% 100% / 300px 300px no-repeat;
}

.card {
  position: absolute;
  top: 6.5%;
  right: 4.5%;
  font-size: 34px;
  line-height: 44px;
  transition:
    opacity calc(var(--wipe) * 1s) ease-out,
    transform calc(var(--wipe) * 1s) ease-out;
}

.time {
  font-size: 27px;
  font-style: normal;
  font-weight: 500;
}

.coming-in .card {
  animation: come 0.3s ease-out;
}

@keyframes come {
  from {
    opacity: 0;
    transform: translateX(80px);
  }
}

.going-out .card {
  opacity: 0;
  transform: translateX(80px);
}

.bar {
  position: absolute;
  right: 11%;
  bottom: 5.4%;
  left: 3.2%;
  height: 30px;
  padding: 4px;
  overflow: hidden;
  background: var(--cream);
  border-radius: 15px 0;
}

.fill {
  height: 100%;
  background: linear-gradient(var(--stripes));
  border-radius: 11px 0;
  clip-path: inset(0 calc(100% - var(--share) * 100%) 0 0);
}

/* As wide as the stage and moved across it: the stripes are what goes in front. */
.edge {
  opacity: 0;
}

.edge::after {
  content: "";
  position: absolute;
  top: 0;
  right: -60px;
  bottom: 0;
  width: 120px;
  background: linear-gradient(90deg, var(--stripes));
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
    transform: none;
  }
}
`,
};
