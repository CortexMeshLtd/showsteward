/**
 * The emotes that float up the emote wall (O-12), as every theme draws them: which ones, how many and when is ShowSteward's,
 * and all the rest is here. Each one's own page is the wall, and what a theme makes of a combo comes after them.
 */
import { css, html } from "./theme-html.js";

export const EMOTES = html`<div class="emote" each="emote">{emote}</div>
`;

export const EMOTES_CSS = css`
/* As tall as the wall and just below it, so moving it up by its own height takes the emote, which is at its top, from the
   bottom edge to the top one. It starts as far in as it had got when this HTML came on. */
.emote {
  --big: calc(var(--size) * 1px);
  position: absolute;
  top: 100%;
  left: calc(var(--left) * 1%);
  width: var(--big);
  height: 100%;
  font-family: var(--ss-font);
  animation: rise calc(var(--seconds) * 1s) linear calc(var(--passed) * -1s) forwards;
}

@keyframes rise {
  0% {
    opacity: 0;
    transform: translate(0, 0);
  }

  8%,
  78% {
    opacity: 1;
  }

  100% {
    opacity: 0;
    transform: translate(calc(var(--drift) * 1px), -100%);
  }
}

/* The picture, an emoji, or the emote's name on a tile where its picture can't be had. */
.ss-picture {
  display: block;
  box-sizing: border-box;
  width: var(--big);
  height: var(--big);
  object-fit: contain;
  transition:
    opacity 0.5s ease-in,
    scale 0.5s ease-in;
}

/* It shrinks away into the burst of its combo. */
.gathering .ss-picture {
  opacity: 0;
  scale: 0.4;
}

.ss-emoji,
.ss-tile {
  display: grid;
  place-items: center;
  overflow: hidden;
  font-size: calc(var(--big) * 0.85);
  line-height: 1;
  text-align: center;
}

.ss-tile {
  padding: 6%;
  border-radius: 24%;
  background: linear-gradient(135deg, var(--tile, var(--ss-main)), color-mix(in srgb, var(--tile, var(--ss-main)) 55%, #000));
  color: #fff;
  font-size: calc(var(--big) * 0.28);
  font-weight: 800;
  overflow-wrap: anywhere;
}

.combo {
  position: absolute;
  inset: 0;
}

/* In ShowSteward's own windows, on a PC set to show less movement: each fades in and out where it is. */
@container style(--ss-calm: 1) {
  .emote.emote {
    top: auto;
    bottom: 0;
    height: auto;
    animation-name: fade;
    animation-duration: calc(var(--seconds) * 1s) !important;
  }
}

@keyframes fade {
  0%,
  100% {
    opacity: 0;
  }

  10%,
  80% {
    opacity: 1;
  }
}
`;
