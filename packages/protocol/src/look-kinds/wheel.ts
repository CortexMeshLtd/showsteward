import type { LookKind } from "../widget-look-rules.js";

/**
 * The wheel (O-25). The HTML draws every slice, so they can have any shape; how far it has turned is told on every frame, by
 * the clock, so it lands where the Core says at the same moment on every page. What it lands on is told only once it has.
 */
export const WHEEL_LOOK = {
  texts: {
    label: '"alexplays spun", the wheel\'s name, or "Giveaway winner"',
    result: "What it landed on. Empty until it has",
    test: '"Test" when it is one',
  },
  vars: { "--turn": "How far the wheel has turned, in degrees, told on every frame while it turns: rotate(calc(var(--turn) * 1deg))" },
  classes: {
    coming: "From the moment it comes in. Not on a page that loads while it turns",
    spinning: "While it turns",
    landed: "Once it has landed, and while it goes after that",
    going: "For the 0.4 seconds it takes to go",
    few: "With 8 choices or fewer, where there is room for bigger words",
  },
  lists: {
    slice: {
      texts: { choice: "The choice's words. Empty on every slice with more than 16 choices, as there is no room" },
      vars: {
        "--share": "How much of the wheel it is, from 0 to 1",
        "--start": "Where it starts, in degrees from the top, clockwise",
        "--middle": "Its middle, in the same degrees",
        "--end": "Where it ends",
      },
      classes: {
        first: "Every other slice is one of three colours, turn about. On the first of them",
        second: "On the second",
        third: "On the third",
        between: "On the slices between those",
        won: "On the slice it landed on, once it has",
      },
    },
  },
} as const satisfies LookKind;
