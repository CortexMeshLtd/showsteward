/** The made-up poll and prediction of the Studio's previews (O-17, O-18). */
import type { PollOnStream, PredictionOnStream } from "../polls.js";
import { always, goesAndComesBack, type LookScenes, type LookStages, type LookSceneTimes } from "./scenes.js";

const poll = ({ from, presses }: LookSceneTimes, over: Partial<PollOnStream> = {}): PollOnStream => {
  const more = presses.length;
  return {
    id: "made-up-poll",
    question: "Where do we build next?",
    choices: [
      { title: "The nether fortress", votes: 58 + 3 * more },
      { title: "A copper lighthouse", votes: 39 + 11 * more },
      { title: "An underwater dome", votes: 29 + 2 * more },
    ],
    endsAt: from + 72_000,
    phase: "live",
    ...over,
  };
};
const openPoll: LookScenes<PollOnStream> = always((at) => poll(at), 60_000);

export const POLL_STAGES = {
  usual: openPoll,
  ended: always((at) => poll(at, { phase: "result" })),
  long: always(
    (at) =>
      poll(at, {
        id: "made-up-long-poll",
        question: "Which of these should the whole village help to build first?",
        choices: [
          { title: "The very tall lighthouse", votes: 1_204 },
          { title: "A railway to the far sea", votes: 987 },
          { title: "Somewhere for the llamas", votes: 640 },
          { title: "The bridge we keep on and", votes: 88 },
          { title: "Nothing, just go fishing", votes: 0 },
        ],
      }),
    60_000,
  ),
  away: goesAndComesBack(openPoll),
} satisfies LookStages<PollOnStream>;

const prediction = ({ from, presses }: LookSceneTimes, over: Partial<PredictionOnStream> = {}): PredictionOnStream => {
  const more = presses.length;
  return {
    id: "made-up-prediction",
    question: "Do we beat the wither first try?",
    outcomes: [
      { title: "Yes, first try", points: 12_400 + 250 * more, people: 41 + more },
      { title: "No chance", points: 6_900 + 1_800 * more, people: 27 + 2 * more },
    ],
    locksAt: from + 108_000,
    phase: "open",
    winner: null,
    ...over,
  };
};
const openPrediction: LookScenes<PredictionOnStream> = always((at) => prediction(at), 90_000);

export const PREDICTION_STAGES = {
  usual: openPrediction,
  locked: always((at) => prediction(at, { phase: "locked" })),
  ended: always((at) => prediction(at, { phase: "result", winner: 0 })),
  cancelled: always((at) => prediction(at, { phase: "cancelled" })),
  long: always(
    (at) =>
      prediction(at, {
        id: "made-up-long-prediction",
        question: "How many times will the bridge fall down now?",
        outcomes: [
          ...["Not even once, honestly", "Once, right at the start", "Twice, and both on camera", "Three times before lunch", "Four, with a dog on it"],
          ...["Five and we give up on it", "Six, one for each corner", "Seven, the lucky one", "Eight, and it's on fire", "Nobody is counting it now"],
        ].map((title, i) => ({ title, points: [48_000, 31_500, 12_250, 9_900, 6_400, 3_000, 1_750, 900, 250, 0][i]!, people: 40 - 4 * i })),
      }),
    90_000,
  ),
  away: goesAndComesBack(openPrediction),
} satisfies LookStages<PredictionOnStream>;
