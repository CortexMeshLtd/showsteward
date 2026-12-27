import type { LookKind } from "../widget-look-rules.js";

/** Text (O-07), plain or on a card. */
export const TEXT_LOOK = {
  texts: { label: "The small words above the text. Empty without a card", text: "The words" },
  vars: {},
  classes: { "on-card": "On the widget when it is set to have a card", new: "On the widget for a second after the words change" },
  lists: {},
} as const satisfies LookKind;
