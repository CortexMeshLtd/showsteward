/**
 * The wheel that turns (O-25), as every theme draws it: a list of the choices, once for the slices and once for the words
 * on them. A theme gives it its colours (--wheel-first and the rest, and --rim for a border on .wheel) and says what is round it. It is as big as what it is in.
 */
import { css, html } from "./theme-html.js";

export const WHEEL_FACE = html`<div class="wheel">
      <i class="slice" each="slice"></i>
      <div class="choice" each="slice"><span>{choice}</span></div>
    </div>`;

export const WHEEL_CSS = css`
.wheel {
  position: absolute;
  inset: 0;
  box-sizing: border-box;
  overflow: hidden;
  border-radius: 50%;
  /* What shows in the hairline between one slice and the next, and between them and the rim. */
  background: var(--rim, var(--wheel-between)) radial-gradient(closest-side, var(--wheel-between) calc(100% - 2px), transparent 0) no-repeat;
  transform: rotate(calc(var(--turn) * 1deg));
}

/* The turn is told as far as the wheel: what is on it turns with it, so none of it has to be worked out again on every frame. */
:has(.wheel),
.wheel {
  --turn: inherit;
}

/* Drawn once, and that picture turned. */
.spinning .wheel {
  will-change: transform;
}

/* Every other slice has one of three colours, turn about. */
.first {
  --slice: var(--wheel-first);
  --on: var(--wheel-on-first);
}

.second {
  --slice: var(--wheel-second);
  --on: var(--wheel-on-second);
}

.third {
  --slice: var(--wheel-third);
  --on: var(--wheel-on-third);
}

.between {
  --slice: var(--wheel-between);
  --on: var(--wheel-on-between);
}

/* All of the wheel, see-through but for its own part of it. */
.slice {
  position: absolute;
  inset: 0;
  background: conic-gradient(from calc(var(--start) * 1deg), var(--slice) calc(var(--share) * 360deg), transparent 0);
}

/* One choice's words, from near the hub out to the rim, along the middle of its slice. */
.choice {
  position: absolute;
  left: 50%;
  top: 50%;
  box-sizing: border-box;
  width: 47%;
  padding: 0 1.6em 0 5em;
  transform-origin: 0 0;
  transform: rotate(calc(var(--middle) * 1deg - 90deg)) translateY(-50%);
  text-align: right;
  font-weight: 700;
  color: var(--on);
}

.choice span {
  display: block;
  overflow: hidden;
  font-size: 1.15em;
  line-height: 1.15;
  white-space: nowrap;
  text-overflow: ellipsis;
}

/* A few choices: bigger words, up to two lines. */
.few .choice span {
  display: -webkit-box;
  -webkit-box-orient: vertical;
  -webkit-line-clamp: 2;
  font-size: 1.5em;
  white-space: normal;
  overflow-wrap: anywhere;
}

/* In ShowSteward's own windows, on a PC set to show less movement: it waits, dimmed, and fades up where it landed. */
@container style(--ss-calm: 1) {
  .wheel.wheel {
    opacity: 0.35;
    transform: none;
    transition: opacity 0.6s ease !important;
  }

  .landed .wheel.wheel {
    opacity: 1;
    transform: rotate(calc(var(--turn) * 1deg));
  }
}
`;
