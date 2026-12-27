/**
 * The dashboard card's methods (D-32, D-33) and the widget pages' "Test in OBS" (S-O17, S-O18).
 * Every one answers with what happened rather than failing as a call.
 */
import type { AppMethodHandlers, PollDraft, PollsResult, PollsState, PredictionDraft } from "@showsteward/protocol";

export type PollsMethod =
  | "polls.get"
  | "polls.start"
  | "polls.end"
  | "polls.hideOnStream"
  | "polls.testOnStream"
  | "predictions.start"
  | "predictions.lock"
  | "predictions.payOut"
  | "predictions.cancel";

/** What the handlers need from the polls module and the hype train bar. */
export interface PollsHandlerDeps {
  state(): PollsState;
  startPoll(draft: PollDraft): Promise<PollsResult>;
  endPoll(removeFromChat: boolean): Promise<PollsResult>;
  hideOnStream(kind: "poll" | "prediction", hidden: boolean): PollsResult;
  test(widget: "poll" | "prediction" | "hype-train"): PollsResult;
  startPrediction(draft: PredictionDraft): Promise<PollsResult>;
  lockPrediction(): Promise<PollsResult>;
  payOut(outcomeId: string): Promise<PollsResult>;
  cancelPrediction(): Promise<PollsResult>;
}

export function createPollsHandlers(deps: PollsHandlerDeps): Pick<AppMethodHandlers, PollsMethod> {
  return {
    "polls.get": () => deps.state(),
    "polls.start": (draft) => deps.startPoll(draft),
    "polls.end": ({ removeFromChat }) => deps.endPoll(removeFromChat),
    "polls.hideOnStream": ({ kind, hidden }) => deps.hideOnStream(kind, hidden),
    "polls.testOnStream": ({ widget }) => deps.test(widget),
    "predictions.start": (draft) => deps.startPrediction(draft),
    "predictions.lock": () => deps.lockPrediction(),
    "predictions.payOut": ({ outcomeId }) => deps.payOut(outcomeId),
    "predictions.cancel": () => deps.cancelPrediction(),
  };
}
