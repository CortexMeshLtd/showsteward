/** What everything on the tape is made of: bars of black behind the words, colours that have slipped, tracking bars and torn lines. */
import { css, html } from "../theme-html.js";

/** The words' colour a little to each side of them. `times`: how much further than on small words. */
export const slipped = (times = 1, strength = 55): string =>
  `calc(var(--ss-x-slip) * ${times}) 0 color-mix(in srgb, var(--ss-x-right) ${strength}%, transparent), calc(var(--ss-x-slip) * -${times}) 0 color-mix(in srgb, var(--ss-x-left) ${strength}%, transparent)`;
/** Words on a bar of a colour: black or white, whichever is read on it. */
export const inkOn = (colour: string): string => `oklch(from ${colour} calc((0.62 - l) * 1000) 0 0)`;
/** The lines a tube draws a picture in. */
const LINES = "repeating-linear-gradient(0deg, #ffffff12 0 1px, transparent 1px 3px)";

export const TAPE = css`
*,
::before,
::after {
  box-sizing: border-box;
}

b,
i {
  font-weight: inherit;
  font-style: normal;
}

/* A bar of black behind the words, and colour that has slipped on the tape. */
.bk {
  position: relative;
  isolation: isolate;
  font: 400 26px/1.1 var(--ss-font);
  color: var(--ss-card-text);
  text-shadow: ${slipped()};
}

.bk::before {
  content: "";
  position: absolute;
  inset: 0;
  z-index: -1;
  background: ${LINES}, var(--ss-card);
  opacity: var(--ss-card-opacity);
  border: var(--ss-border);
  border-radius: var(--ss-corners);
  box-shadow: var(--ss-shadow);
}

/* With no bar behind them, the words have the theme's own shadow. */
@container not style(--ss-text-shadow: none) {
  .bk {
    text-shadow: var(--ss-text-shadow);
  }
}

.one {
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.num {
  flex: none;
  color: var(--ss-accent);
  font-variant-numeric: tabular-nums;
  white-space: nowrap;
}

.lb {
  flex: none;
  font-size: 22px;
  color: color-mix(in srgb, var(--ss-card-text) 94%, #000);
  white-space: nowrap;
}

:is(.num, .lb, .one):empty {
  display: none;
}
`;

/** One card, on the side of its box it is set to. It is as wide as it needs to be, and drawn larger with the text size. */
export const PLACED = css`
body {
  display: flex;
  align-items: center;
  justify-content: var(--ss-side);
  box-sizing: border-box;
  padding: 10px;
}

.card {
  max-width: 100%;
  zoom: var(--ss-size);
}
`;

/** The picture jumps sideways when there is something new. */
export const SLIP = css`
@keyframes slip {
  20% {
    transform: translateX(-9px);
  }

  40% {
    transform: translateX(7px);
  }

  60% {
    transform: translateX(-4px);
  }
}
`;

/** A card that comes and goes does it as a tube that is switched on and off: a line first, and a line last. */
export const TUBE = css`
.coming .card {
  animation: on 0.45s ease-out backwards;
}

.going .card {
  animation: off 0.4s ease-in forwards;
}

@keyframes on {
  0% {
    transform: scale(0, 0.012);
  }

  35% {
    transform: scale(1, 0.012);
  }

  65% {
    transform: scale(1, 1.03);
  }

  80% {
    transform: translateX(8px);
  }
}

@keyframes off {
  50% {
    transform: scale(1, 0.012);
  }

  100% {
    transform: scale(0, 0.012);
  }
}
`;

/** The tracking bar of a video player: ticks, and as many of them bright as \`--percent\` says. */
export const TRACK = css`
.track {
  height: 16px;
  background: repeating-linear-gradient(90deg, color-mix(in srgb, var(--ss-card-text) 30%, transparent) 0 6px, transparent 6px var(--tick, 12px));
}

.fill {
  height: 100%;
  background: repeating-linear-gradient(90deg, var(--fill, var(--ss-card-text)) 0 6px, transparent 6px var(--tick, 12px));
  clip-path: inset(0 calc(100% - var(--percent) * 1%) 0 0);
  transition: clip-path 0.8s;
}
`;

/** Torn lines, where the head has lost the tape. */
export const NOISE = css`
.noise {
  height: 26px;
  background:
    repeating-linear-gradient(90deg, #fff 0 9px, transparent 9px 31px, #ffffffb3 31px 37px, transparent 37px 71px) 0 0 / 100% 5px,
    repeating-linear-gradient(90deg, transparent 0 17px, #ffffffd9 17px 41px, transparent 41px 97px) 0 9px / 100% 4px,
    repeating-linear-gradient(90deg, #ffffffa6 0 5px, transparent 5px 53px) 0 16px / 100% 3px;
  background-repeat: no-repeat;
}
`;

/** The record light, which goes on and off. */
export const REC = css`
.rec {
  flex: none;
  width: 13px;
  height: 13px;
  border-radius: 50%;
  background: var(--ss-x-second);
  animation: rec 1.2s steps(2) infinite;
}

@keyframes rec {
  50% {
    opacity: 0;
  }
}
`;

/** Letters cut out of a bright bar: what has just happened, or won. */
export const CUT_OUT = css`
  color: ${inkOn("var(--ss-accent)")};
  text-shadow: none;
`;

/** The word "Test", on a sample. */
export const TEST = css`
.test {
  flex: none;
  padding: 0 7px;
  font-size: 20px;
  line-height: 20px;
  text-transform: uppercase;
  text-shadow: none;
  background: var(--ss-accent);
  color: ${inkOn("var(--ss-accent)")};
}

.test:empty {
  display: none;
}
`;

/** The corners of a viewfinder, round whatever they are in. */
export const CORNERS = html`<i class="corner tl"></i><i class="corner tr"></i><i class="corner bl"></i><i class="corner br"></i>`;
export const VIEWFINDER = css`
.corner {
  --thick: 3px;
  position: absolute;
  width: 30px;
  height: 22px;
  border: 0 solid var(--ss-card-text);
  filter: drop-shadow(1px 1px 0 #000);
}

.tl {
  top: 10px;
  left: 10px;
  border-width: var(--thick) 0 0 var(--thick);
}

.tr {
  top: 10px;
  right: 10px;
  border-width: var(--thick) var(--thick) 0 0;
}

.bl {
  bottom: 10px;
  left: 10px;
  border-width: 0 0 var(--thick) var(--thick);
}

.br {
  right: 10px;
  bottom: 10px;
  border-width: 0 var(--thick) var(--thick) 0;
}
`;
