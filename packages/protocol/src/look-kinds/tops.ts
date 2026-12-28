import type { LookKind } from "../widget-look-rules.js";

/** The leaderboard (S-O26) and Top of the stream (O-13): who leads, and by how much. */
export const LEADERBOARD_LOOK = {
  texts: { label: "The small words above the list", nobody: "What it says while nobody has any points, and empty after that" },
  vars: {},
  classes: { empty: "On the widget while nobody has any points" },
  lists: {
    viewer: {
      texts: { place: "Their place: 1, 2, 3", name: "Who it is", amount: "How many points they have. Empty with amounts off" },
      vars: {},
      classes: { first: "On the viewer at the top", up: "On a viewer who has just moved up, for as long as they are lit up" },
    },
  },
} as const satisfies LookKind;

export const STREAM_TOPS_LOOK = {
  texts: { label: "The small words above the rows" },
  vars: {},
  classes: {},
  lists: {
    row: {
      texts: {
        kind: 'What the row is for: "Top cheerer"',
        name: 'Who leads, or "Be the first"',
        amount: "By how much. Empty with amounts off, and while nobody leads",
      },
      vars: {},
      classes: {
        empty: "On a row nobody leads yet",
        new: "On a row for a second after its leader or amount changes",
        lead: "On a row for 3 seconds after somebody new leads it",
        ahead: "On a row for 3 seconds after its leader gets further ahead",
        "top-cheerer": "On the row for the top cheerer",
        "top-gifter": "On the row for the top gifter",
        "biggest-donation": "On the row for the biggest donation",
        "top-donor": "On the row for the top donor",
        "biggest-cheer": "On the row for the biggest cheer",
        "biggest-raid": "On the row for the biggest raid",
      },
    },
  },
} as const satisfies LookKind;
