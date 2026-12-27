import type { LookKind } from "../widget-look-rules.js";

/** Next stream (O-24) and the countdown (O-07). */
export const NEXT_STREAM_LOOK = {
  texts: {
    label: "The small words above the time",
    when: 'The day and time: "Tomorrow, 19:00"',
    what: "Its title and category together, or when you are back from a holiday",
    title: "The stream's title. Empty when it is off, and on a holiday",
    category: "The stream's category. Empty when it is off, and on a holiday",
  },
  vars: {},
  classes: { holiday: "On the widget while you are on holiday" },
  lists: {},
} as const satisfies LookKind;

export const COUNTDOWN_LOOK = {
  texts: { label: "The small words above the time", time: "The time left: 04:32. Once it is over, your own words for that, or 00:00" },
  vars: { "--percent": "How much of its time is left, from 100 down to 0", "--seconds": "How many seconds are left" },
  classes: { over: "On the widget once the time is up" },
  lists: {},
} as const satisfies LookKind;
