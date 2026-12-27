/** What a Poll's and a Prediction's own look is given (decision 72; O-17, O-18). ../widget-look-rules.ts joins every kind. */
import type { LookKind } from "../widget-look-rules.js";
import { COMING, GOING, SECONDS, TEST } from "./cards.js";

export const POLL_LOOK = {
  texts: {
    label: "The small words above the question",
    question: "What is being asked",
    votes: "How many votes in all, such as 126 votes",
    time: "The time left to vote, such as 1:12",
    status: "The time left in words, then Final result",
    test: TEST,
  },
  vars: { "--seconds": SECONDS },
  classes: {
    open: "On the widget while people can vote",
    ended: "On the widget once voting has ended, with the result",
    new: "On the widget for a second after the votes change",
    coming: COMING,
    going: GOING,
  },
  lists: {
    choice: {
      texts: { name: "The choice", share: "Its votes as you show them: 46%, 58 votes, or both" },
      vars: { "--percent": "0 to 100, its share of the votes, for its bar's width in CSS" },
      classes: { won: "On the most voted, once voting has ended", lost: "On the others, once voting has ended" },
    },
  },
} as const satisfies LookKind;

export const PREDICTION_LOOK = {
  texts: {
    label: "The small words above the question",
    question: "What is being predicted",
    points: "How many points in all, such as 12,400 points in all",
    time: "The time until it locks, such as 0:48",
    status: "Locks in 0:48, Locked, who shares the points, or Cancelled, points returned",
    test: TEST,
  },
  vars: { "--seconds": SECONDS },
  classes: {
    open: "On the widget while people can predict",
    locked: "On the widget once it has locked, until the result",
    ended: "On the widget once the result is in",
    cancelled: "On the widget when it was cancelled",
    new: "On the widget for a second after the points change",
    coming: COMING,
    going: GOING,
  },
  lists: {
    outcome: {
      texts: {
        name: "The outcome",
        share: "Its share of the points, such as 46%",
        points: "The points on it, such as 5,700 points",
        people: "How many people chose it, such as 41 people",
      },
      vars: { "--percent": "0 to 100, its share of the points, for its bar's width in CSS", "--colour": "Its colour, as your settings have it" },
      classes: { won: "On the outcome that won, once the result is in", lost: "On the others, once the result is in" },
    },
  },
} as const satisfies LookKind;
