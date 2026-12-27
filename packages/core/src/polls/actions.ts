/**
 * Polls and predictions as engine actions (S-17 "Polls and predictions", S-22's deck buttons and
 * S-20's hotkeys, which run the same actions through a rule):
 *
 *   twitch.poll.start          {question, choices, seconds, pointsPerVote}   "Start a poll" / "Start a saved poll"
 *   twitch.poll.end            {removeFromChat}                              "End the poll"
 *   twitch.prediction.start    {question, outcomes, seconds}                 "Start a prediction" / "Start a saved prediction"
 *   twitch.prediction.lock     {}                                            "Lock the prediction"
 *   twitch.prediction.resolve  {do: "pay-out" | "cancel", winner}            "Pay out or cancel the prediction"
 *
 * The question and the choices are templates ({user}, {args}, ...). `winner` is an outcome's place
 * (1 to 10), or "args": the outcome named in the command that started the rule, by its number
 * ("!winner 2") or its words ("!winner no chance"). A step that Twitch refuses fails with the
 * reason, so the test result and Activity say why. A test run changes nothing on Twitch.
 */
import { PREDICTION_LIMITS, secondsWords, type PollDraft, type PollsResult, type Prediction, type PredictionDraft } from "@showsteward/protocol";
import type { ActionDefinition } from "../engine/index.js";
import type { Polls } from "./polls.js";

type Obj = Record<string, unknown>;
const str = (v: unknown): string => (typeof v === "string" ? v : "");
const texts = (v: unknown, what: string, max: number): string[] => {
  if (!Array.isArray(v) || v.some((x) => typeof x !== "string")) throw new Error(`${what} must be a list of words`);
  if (v.length > max) throw new Error(`at most ${max} ${what}`);
  return v as string[];
};
const seconds = (v: unknown): number => {
  if (typeof v !== "number" || !Number.isInteger(v) || v < 1 || v > 1800) throw new Error("seconds must be a whole number from 1 to 1800");
  return v;
};

const fail = (result: PollsResult): void => {
  if (!result.ok) throw new Error(result.reason);
};

/** The outcome a "pay out" step means: by place, or the one named in {args}. Null when none matches. */
export function pickOutcome(prediction: Pick<Prediction, "outcomes">, winner: number | "args", args: string): number | null {
  const { outcomes } = prediction;
  if (winner !== "args") return winner >= 1 && winner <= outcomes.length ? winner - 1 : null;
  const said = args
    .trim()
    .toLowerCase()
    .replace(/^["']|["']$/g, "");
  if (!said) return null;
  if (/^\d+$/.test(said)) {
    const n = Number(said);
    return n >= 1 && n <= outcomes.length ? n - 1 : null;
  }
  const exact = outcomes.findIndex((o) => o.title.trim().toLowerCase() === said);
  if (exact >= 0) return exact;
  const starts = outcomes.flatMap((o, i) => (o.title.trim().toLowerCase().startsWith(said) ? [i] : []));
  return starts.length === 1 ? starts[0]! : null;
}

export function createPollActions(
  polls: Pick<Polls, "state" | "startPoll" | "endPoll" | "startPrediction" | "lockPrediction" | "payOut" | "cancelPrediction">,
): ActionDefinition[] {
  const startPoll: ActionDefinition<PollDraft> = {
    name: "twitch.poll.start",
    label: "Start a poll",
    outsideEffects: true,
    parse(p: Obj) {
      const points = p.pointsPerVote ?? null;
      if (points !== null && (typeof points !== "number" || !Number.isInteger(points) || points < 1 || points > 1_000_000))
        throw new Error("pointsPerVote must be a whole number from 1 to 1,000,000, or null");
      return {
        question: str(p.question).slice(0, 200),
        choices: texts(p.choices ?? [], "choices", 5),
        seconds: seconds(p.seconds ?? 120),
        pointsPerVote: points,
      };
    },
    async run(params, context) {
      const draft: PollDraft = { ...params, question: context.render(params.question), choices: params.choices.map((c) => context.render(c)) };
      if (context.test) {
        context.note(`Test run: would start the poll "${draft.question}" for ${secondsWords(draft.seconds)}`);
        return;
      }
      const result = await polls.startPoll(draft);
      fail(result);
      context.note(`Started the poll "${draft.question}"`);
    },
  };

  const endPoll: ActionDefinition<{ removeFromChat: boolean }> = {
    name: "twitch.poll.end",
    label: "End the poll",
    outsideEffects: true,
    parse: (p: Obj) => ({ removeFromChat: p.removeFromChat === true }),
    async run(params, context) {
      if (context.test) {
        context.note(
          params.removeFromChat ? "Test run: would end the poll and take it out of chat" : "Test run: would end the poll, keeping the result in chat",
        );
        return;
      }
      fail(await polls.endPoll(params.removeFromChat));
      context.note(params.removeFromChat ? "Ended the poll and took it out of chat" : "Ended the poll");
    },
  };

  const startPrediction: ActionDefinition<PredictionDraft> = {
    name: "twitch.prediction.start",
    label: "Start a prediction",
    outsideEffects: true,
    parse: (p: Obj) => ({
      question: str(p.question).slice(0, 200),
      outcomes: texts(p.outcomes ?? [], "outcomes", PREDICTION_LIMITS.maxOutcomes),
      seconds: seconds(p.seconds ?? 60),
    }),
    async run(params, context) {
      const draft: PredictionDraft = { ...params, question: context.render(params.question), outcomes: params.outcomes.map((o) => context.render(o)) };
      if (context.test) {
        context.note(`Test run: would start the prediction "${draft.question}" for ${secondsWords(draft.seconds)}`);
        return;
      }
      fail(await polls.startPrediction(draft));
      context.note(`Started the prediction "${draft.question}"`);
    },
  };

  const lock: ActionDefinition<Record<string, never>> = {
    name: "twitch.prediction.lock",
    label: "Lock the prediction",
    outsideEffects: true,
    parse: () => ({}),
    async run(_params, context) {
      if (context.test) {
        context.note("Test run: would lock the prediction");
        return;
      }
      fail(await polls.lockPrediction());
      context.note("Locked the prediction");
    },
  };

  const resolve: ActionDefinition<{ do: "pay-out" | "cancel"; winner: number | "args" }> = {
    name: "twitch.prediction.resolve",
    label: "Pay out or cancel the prediction",
    outsideEffects: true,
    parse(p: Obj) {
      const what = p.do ?? "pay-out";
      if (what !== "pay-out" && what !== "cancel") throw new Error('do must be "pay-out" or "cancel"');
      const winner = p.winner ?? "args";
      if (winner !== "args" && !(typeof winner === "number" && Number.isInteger(winner) && winner >= 1 && winner <= PREDICTION_LIMITS.maxOutcomes))
        throw new Error('winner must be "args" or an outcome number from 1 to 10');
      return { do: what, winner };
    },
    async run(params, context) {
      if (params.do === "cancel") {
        if (context.test) {
          context.note("Test run: would cancel the prediction and give everyone their points back");
          return;
        }
        fail(await polls.cancelPrediction());
        context.note("Cancelled the prediction. Everyone got their points back.");
        return;
      }
      const current = polls.state().prediction;
      const args = context.variables.args ?? "";
      if (!current || (current.status !== "open" && current.status !== "locked")) {
        if (context.test) {
          context.note(
            params.winner === "args" ? `Test run: would pay out the outcome named in "${args}"` : `Test run: would pay out outcome ${params.winner}`,
          );
          return;
        }
        throw new Error("There is no prediction waiting for its winner.");
      }
      const at = pickOutcome(current, params.winner, args);
      if (at === null) {
        const asked = params.winner === "args" ? `"${args.trim()}"` : `outcome ${params.winner}`;
        throw new Error(`No outcome matches ${asked}, so nothing was paid.`);
      }
      const outcome = current.outcomes[at]!;
      if (context.test) {
        context.note(`Test run: would pay out "${outcome.title}"`);
        return;
      }
      fail(await polls.payOut(outcome.id));
      context.note(`Paid out "${outcome.title}"`);
    },
  };

  return [startPoll, endPoll, startPrediction, lock, resolve] as ActionDefinition[];
}
