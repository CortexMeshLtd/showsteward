/** Twitch polls and predictions, and the hype train bar (decision record 40). */
export {
  createPolls,
  parsePollsSaved,
  pollProblem,
  pollsArea,
  POLLS_SUBSCRIPTIONS,
  samplePoll,
  samplePrediction,
  TEST_MS,
  type Polls,
  type PollsDeps,
  type PollsSaved,
} from "./polls.js";
export { createPollActions, pickOutcome } from "./actions.js";
export { createHypeTrainBar, HYPE_TEST_MS, HYPE_TRAIN_EVENTS, sampleTrain, type HypeTrainBar, type HypeTrainBarDeps } from "./hype-train-bar.js";
export { readPoll, readPrediction } from "./shapes.js";
export { createPollsHandlers, type PollsHandlerDeps, type PollsMethod } from "./ipc.js";
