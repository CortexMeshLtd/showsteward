/**
 * What a Giveaway card's own look is given (decision 72; O-32). The winner has no value of its own: `{name}` holds the name
 * on show and nothing else, so no look can say who won before the draw has landed on them.
 */
import type { LookKind } from "../widget-look-rules.js";
import { COMING, GOING, SECONDS, TEST } from "./cards.js";

export const GIVEAWAY_CARD_LOOK = {
  texts: {
    label: "The small words at the top",
    heading: "The large words: the prize, then Last call, Entries closed or Drawing a winner",
    prize: "What can be won",
    how: "How to enter, such as Type !join",
    count: "How many have entered, such as 214",
    who: "Who can enter, such as Followers only",
    time: "The time left to enter, then to claim, such as 1:12",
    name: "The name on show: each in turn in the draw, then the winner",
    before: "The name before it in the draw",
    after: "The name after it in the draw",
    status: "What happens now: Drawing soon, Good luck!, Type in chat to claim or Congratulations!",
    test: TEST,
  },
  vars: { "--percent": "100 to 0, the time left to enter, for a bar's width in CSS", "--seconds": SECONDS },
  classes: {
    open: "On the widget while people can enter",
    "last-call": "On the widget for the last 10 seconds to enter, with open",
    timed: "On the widget while there is a time to count down",
    closed: "On the widget once entries have closed, until the draw",
    drawing: "On the widget during the draw",
    landed: "On the widget once the draw has stopped on the winner, with drawing",
    "on-wheel": "On the widget while the names spin on the Wheel instead",
    won: "On the widget while the winner shows",
    accepted: "On the widget once you have accepted the winner, with won",
    long: "On the widget when the large words are long, to draw them smaller",
    longer: "On the widget when they are longer still",
    "long-prize": "On the widget when what can be won is long",
    "longer-prize": "On the widget when that is longer still",
    new: "On the widget for a second after each name in the draw, after somebody enters, and as a winner is shown",
    coming: COMING,
    going: GOING,
  },
  lists: {
    entry: {
      texts: { name: "Who has just entered", ago: "How long ago, such as 4 s" },
      vars: {},
      classes: { newest: "On the last to enter", new: "On an entry for a second after it comes in" },
    },
    piece: {
      texts: { words: "A piece of how to enter, in the order they are read" },
      vars: {},
      classes: { code: "On what is typed in chat, such as !join", reward: "On the name of the channel point reward" },
    },
  },
} as const satisfies LookKind;
