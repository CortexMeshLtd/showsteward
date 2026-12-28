/** What a Hype train bar's own look is given (decision 72; O-19). ../widget-look-rules.ts joins every kind. */
import type { LookKind } from "../widget-look-rules.js";
import { COMING, GOING, SECONDS, TEST } from "./cards.js";

export const HYPE_TRAIN_LOOK = {
  texts: {
    level: "The level it is at, such as 3",
    next: "The level after it, such as 4",
    time: "The time left, such as 3:42",
    kind: "What sort of train, such as Golden Kappa, if it is a special one",
    line: "The words under the bar, such as 62% of the way to level 4",
    more: "The words beside those, such as the top cheerer and top gifter",
    bits: "Who has cheered the most",
    subs: "Who has given the most subs",
    test: TEST,
  },
  vars: { "--percent": "0 to 100, how far to the next level, for the bar's width in CSS", "--seconds": SECONDS },
  classes: {
    "level-up": "On the widget for 3 seconds after a new level",
    shared: "On the widget while the train is shared with other channels",
    golden: "On the widget while it is a Golden Kappa train",
    new: "On the widget for a second after the bar moves",
    coming: COMING,
    going: GOING,
  },
  lists: {
    piece: {
      texts: { words: "The words of {more}, in pieces that are each kept on one line" },
      vars: {},
      classes: {},
    },
  },
} as const satisfies LookKind;
