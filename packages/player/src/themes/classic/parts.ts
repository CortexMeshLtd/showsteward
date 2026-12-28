/**
 * What the widgets of Marquee, Clean, Neon and Cosy have in common: one card, drawn from the theme's settings. A theme's
 * own touches are in its folder (../marquee, ../clean, ../neon, ../cosy), as CSS after this.
 */
import { css } from "../theme-html.js";

/** Room round a card for its glow, which its box cuts off. */
export const ROOM = "18px";
/** The widget's box. */
export const BOX = css`
body {
  box-sizing: border-box;
  display: flex;
  align-items: center;
  justify-content: var(--ss-side);
  padding: ${ROOM};
}
`;

/** The card. */
export const CARD = css`
.card {
  position: relative;
  box-sizing: border-box;
  max-width: 100%;
  padding: 5px 14px 6px;
  font: 700 calc(32px * var(--ss-size)) / 1.2 var(--ss-font);
  color: var(--ss-card-text);
  text-shadow: var(--ss-text-shadow);
  background: var(--ss-card);
  border: var(--ss-border);
  border-radius: var(--ss-corners);
  box-shadow: var(--ss-shadow);
  overflow-wrap: anywhere;
}

/* A picture you can see through is a layer of its own, so the words over it stay solid. */
@container not style(--ss-card-opacity: 1) {
  .card {
    isolation: isolate;
    background: none;
  }

  .card::before {
    content: "";
    position: absolute;
    inset: 0;
    z-index: -1;
    border-radius: calc(var(--ss-corners) - var(--ss-border-width));
    background: var(--ss-card);
    opacity: var(--ss-card-opacity);
  }
}

/* A card on the right still reads from the left. */
@container style(--ss-align: center) {
  .card {
    text-align: center;
  }
}
`;

/**
 * A card as wide as its box, but no wider than it needs, at the side it keeps to (`--ss-side`).
 */
export const WIDE = (most: string): string => css`
.card {
  width: min(100%, ${most});
  margin-inline: auto;
}

@container style(--ss-side: left) {
  .card {
    margin-left: 0;
  }
}

@container style(--ss-side: right) {
  .card {
    margin-right: 0;
  }
}
`;

/** The card of what is there for a moment (a name tag, a sound's small alert, the replay, the wheel's result): it is as big as an alert's words. */
export const BIG_CARD = css`${CARD}
.card {
  padding: 17px 31px;
  font-size: calc(35px * var(--ss-size));
  line-height: 1.3;
}
`;

/** For a card that is drawn smaller as a whole: its edge, corners and glow are as wide as they are set all the same. */
export const ZOOM = css`
html {
  --less: min(1, var(--ss-size));
}

.card {
  zoom: var(--ss-size);
  border-width: calc(var(--ss-border-width) / var(--less));
  border-radius: calc(var(--ss-corners) / var(--less));
}
`;

/** Cosy's second colour, across the wheel from its accent: its green beside the rose. */
export const ACROSS = "hsl(from var(--ss-accent) calc(h + 170) calc(s * 0.48) calc(l - 5))";

/** The small words over the rest. They take no room when there are none. */
export const LABEL = css`
.label {
  font-size: calc(23px * var(--ss-size));
  font-weight: 700;
  letter-spacing: 0.16em;
  text-transform: uppercase;
  color: var(--ss-accent);
  opacity: 0.9;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.label:empty {
  display: none;
}
`;

/** A short pop when there is a new one. */
export const POP = css`
.new .card {
  animation: pop 0.9s ease-out;
}

@keyframes pop {
  20% {
    transform: scale(1.06);
  }
}
`;
