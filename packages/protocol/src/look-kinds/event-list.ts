import type { LookKind } from "../widget-look-rules.js";

/** The event list (O-10): its rows, with a class for what each is. */
export const EVENT_LIST_LOOK = {
  texts: { label: "The small words above the list" },
  vars: {},
  classes: {},
  lists: {
    event: {
      texts: { name: "Who it was", amount: 'What they did: "7 months", "£5.00". Empty with amounts off' },
      vars: {},
      classes: {
        follow: "On a follow",
        sub: "On a sub",
        gift: "On gifted subs",
        cheer: "On a cheer",
        raid: "On a raid",
        donation: "On a donation",
        new: "On an event for a second after it comes in",
      },
    },
  },
} as const satisfies LookKind;
