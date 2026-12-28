/** The small boards over the stream: a sound's line and its video, who used a command, and an instant replay's frame. */
import { css, html, type ThemeHtml } from "../theme-html.js";
import { BOARD, COLOURS, MARK } from "./parts.js";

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

/** A line of words on a board, with its drawing on a plate before them. */
const LINE = css`${COLOURS}${BOARD}${MARK}
.card {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 5px 14px 5px 5px;
  font-size: 30px;
  line-height: 38px;
}

.sign {
  flex: none;
  display: grid;
  place-items: center;
  width: 42px;
  height: 38px;
  color: var(--on-accent);
  background: var(--bevel), var(--ss-accent);
}

.mark {
  width: 26px;
  height: 26px;
}

.card .pl {
  padding: 0 11px;
}
`;
/** In from the side, as the plates are. */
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
  font-weight: 600;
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
  padding: 0 11px;
  font-weight: 700;
  color: var(--ink);
  text-shadow: none;
  background: var(--bevel), var(--plate);
}

.piece.name {
  flex-shrink: 1000;
}

.piece.sound {
  flex: none;
  color: var(--on-accent);
  background-color: var(--ss-accent);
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
  <div class="caption"><b class="pl ye one name">{name}</b><span class="one by">{by}</span></div>
</div>`,
  css: css`${COLOURS}${BOARD}
body {
  padding: 6px;
}

.card {
  display: flex;
  flex-direction: column;
  height: 100%;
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
  height: 8px;
  background: repeating-linear-gradient(115deg, var(--ss-accent) 0 16px, color-mix(in srgb, var(--ss-accent) 90%, #000) 16px 22px);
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
  gap: 8px;
  margin-top: 5px;
  font-size: calc(24px * var(--ss-size));
  line-height: 1.3;
}

.name {
  flex: 0 0 auto;
  max-width: 70%;
  padding: 0 0.45em;
}

.by {
  padding-right: 6px;
  font-weight: 600;
}

/* Alone, its words are on a board of their own. */
body:not(.framed) .caption {
  align-self: flex-start;
  max-width: 100%;
  padding: 4px;
  background: var(--ink);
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
  font: 800 16cqw / 1.2 var(--ss-font);
  text-transform: uppercase;
  color: var(--ink);
  background: var(--flag) 0 0 / 12cqw 12cqw;
}

.still:not(:empty) {
  -webkit-text-stroke: 0.14em var(--ss-accent);
  paint-order: stroke fill;
}

.still:empty {
  display: none;
}
`,
};

export const NAME_TAG: ThemeHtml = {
  html: html`<div class="card"><i class="sign">${PROMPT}${CUP}</i><b class="pl one name">{name}</b><span class="verb">{verb}</span><b class="one what">{what}</b></div>`,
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
  font-weight: 600;
  color: var(--soft);
}

.name {
  flex: 0 1 auto;
}

.what {
  color: var(--lit);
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
<div class="card"><i class="sign">${FILM}</i><b class="pl ye">Replay</b><span class="num time">{at} / {length}</span></div>`,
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

/* The metal frame of the board round the whole picture, with the flag along the top and the bottom of it. */
.frame {
  position: absolute;
  inset: 0;
  border: 14px solid var(--ss-x-metal);
  box-shadow: inset 0 0 0 5px var(--ink);
}

.frame::before,
.frame::after {
  content: "";
  position: absolute;
  left: 0;
  right: 0;
  height: 24px;
  background: var(--flag) 0 0 / 24px 24px;
}

.frame::before {
  top: 0;
}

.frame::after {
  bottom: 0;
}

.card {
  position: absolute;
  top: 6.5%;
  left: 3.2%;
  font-size: 36px;
  line-height: 44px;
  transition:
    opacity calc(var(--wipe) * 1s) ease-out,
    transform calc(var(--wipe) * 1s) ease-out;
}

.sign {
  height: 44px;
}

.card .pl {
  text-transform: uppercase;
}

.time {
  font-size: 30px;
}

.coming-in .card {
  animation: come 0.3s ease-out;
}

@keyframes come {
  from {
    opacity: 0;
    transform: translateX(-80px);
  }
}

.going-out .card {
  opacity: 0;
  transform: translateX(-80px);
}

.bar {
  position: absolute;
  right: 3.2%;
  bottom: 5.4%;
  left: 3.2%;
  height: 20px;
  padding: 4px;
  overflow: hidden;
  background: var(--ink);
}

.fill {
  height: 100%;
  background: repeating-linear-gradient(115deg, var(--ss-accent) 0 16px, color-mix(in srgb, var(--ss-accent) 90%, #000) 16px 22px);
  clip-path: inset(0 calc(100% - var(--share) * 100%) 0 0);
}

/* As wide as the stage and moved across it: the flag is what goes in front. */
.edge {
  opacity: 0;
}

.edge::after {
  content: "";
  position: absolute;
  top: 0;
  right: -48px;
  bottom: 0;
  width: 96px;
  background: var(--flag) 0 0 / 48px 48px;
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
