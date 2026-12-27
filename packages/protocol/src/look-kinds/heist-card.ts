/** What a Heist card's own look is given (decision 72; O-28). ../widget-look-rules.ts joins every kind. */
import type { LookKind } from "../widget-look-rules.js";
import { COMING, GOING, SECONDS } from "./cards.js";

export const HEIST_CARD_LOOK = {
  texts: {
    label: "The small words at the top",
    heading: "The large words: Gathering a crew, Last call, then how many got away",
    time: "The time left to join, such as 0:42",
    crew: "How many are in, and with how much, such as 3 in the crew · 1,700 Coins in",
    join: "How to join, as you wrote it",
    amount: "What was taken home in all, such as 3,000 Coins",
    more: "How many names didn't fit, such as and 14 more",
  },
  vars: { "--percent": "100 to 0, the time left to join, for a bar's width in CSS", "--seconds": SECONDS },
  classes: {
    open: "On the widget while people can join",
    "last-call": "On the widget for the last 10 seconds to join, with open",
    ended: "On the widget once it is known who got away",
    new: "On the widget for a second after somebody joins",
    coming: COMING,
    going: GOING,
  },
  lists: {
    person: {
      texts: { name: "Who it is", amount: "What they put in, then what they took home, or caught" },
      vars: {},
      classes: {
        newest: "On the last to join",
        new: "On somebody for a second after they join",
        won: "On those who got away",
        lost: "On those who were caught",
      },
    },
  },
} as const satisfies LookKind;
