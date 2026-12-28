/** What each of the four themes does to everything drawn on the common card (CARD in parts.ts), and to the big one (BIG_CARD). */
import { css } from "../theme-html.js";
import type { ClassicTheme } from "./classic-html.js";

export const CARD_TOUCHES: Record<ClassicTheme, string> = {
  /** A cinema sign: a dark card with a pink edge that glows, cyan labels in wide capitals. All of it is in its settings. */
  marquee: "",
  /** No card at all: white words with a soft shadow, beside a thin line. */
  clean: css`
.card {
  padding: 1px 0 2px 11px;
  font-weight: 600;
  border-left: calc(var(--ss-x-line) / 2) solid var(--ss-main);
}

.label {
  letter-spacing: 0.12em;
}

/* The words' shadow is all there is behind them, so it is never cut off square. */
:is(.label, .name, .artist, .asked) {
  overflow: clip;
  overflow-clip-margin: 14px;
}
`,
  /** A glowing outline round a dark card, and slanted words. */
  neon: css`
.card {
  font-style: italic;
}

.label {
  letter-spacing: 0.12em;
  text-shadow: 0 0 10px var(--ss-accent);
  overflow: clip;
  overflow-clip-margin: 24px;
}
`,
  /** Paper cards with round corners and a thick lower edge. */
  cosy: css`
.label {
  letter-spacing: 0.06em;
}
`,
};

export const BIG_CARD_TOUCHES: Record<ClassicTheme, string> = {
  ...CARD_TOUCHES,
  clean: css`
.card {
  padding: 6px 0 6px 23px;
  font-weight: 600;
  border-left: var(--ss-x-line) solid var(--ss-main);
}

.label {
  letter-spacing: 0.2em;
}
`,
  neon: css`
.card {
  font-style: italic;
}

.label {
  letter-spacing: 0.2em;
  text-shadow: 0 0 19px var(--ss-accent);
  overflow: clip;
  overflow-clip-margin: 24px;
}
`,
};
