import type { LookKind } from "../widget-look-rules.js";

/** Text (O-07), plain or on a card. */
export const TEXT_LOOK = {
  texts: { label: "The small words above the text. Empty without a card", text: "The words" },
  vars: {
    "--text-fit": "1 while the words fit their box at your text size, and less when there are too many: the share of it they fit at. Times your font size",
    "--text-lines": "While .too-long is on, how many lines of the words fit",
  },
  classes: {
    "on-card": "On the widget when it is set to have a card",
    new: "On the widget for a second after the words change",
    "too-long": "On the widget when the words don't fit its box even at the smallest size that can be read",
  },
  lists: {},
} as const satisfies LookKind;
