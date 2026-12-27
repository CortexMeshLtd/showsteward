/**
 * The rule editor's words for the poll and prediction actions of decision record 40 (S-17 "the new
 * actions"; the same actions serve deck buttons and hotkeys, S-22). Kept apart from rule-words.ts,
 * which asks here first for these actions.
 *
 * The Core's actions and their params:
 *   twitch.poll.start         {question, choices, seconds, pointsPerVote}
 *   twitch.poll.end           {removeFromChat}
 *   twitch.prediction.start   {question, outcomes, seconds}
 *   twitch.prediction.lock    {}
 *   twitch.prediction.resolve {do: "pay-out" | "cancel", winner: "args" | 1-based outcome position}
 */
import { POLL_LIMITS, PREDICTION_LIMITS, secondsWords, type ActionNode } from "@showsteward/protocol";

type ActionStep = Extract<ActionNode, { type: "action" }>;

/** The actions this file has words for, in the menu's order. */
export const POLL_ACTIONS: readonly string[] = [
  "twitch.poll.start",
  "twitch.poll.end",
  "twitch.prediction.start",
  "twitch.prediction.lock",
  "twitch.prediction.resolve",
];

/** "Add an action"'s "Polls and predictions" group (S-17). */
export const POLL_MENU: readonly { action: string; label: string; note?: string }[] = [
  { action: "twitch.poll.start", label: "Start a poll" },
  { action: "twitch.poll.end", label: "End the poll" },
  { action: "twitch.prediction.start", label: "Start a prediction" },
  { action: "twitch.prediction.lock", label: "Lock the prediction" },
  { action: "twitch.prediction.resolve", label: "Pay out or cancel the prediction", note: "Pays out points; can't be undone." },
];

/** How long a poll or prediction stays open, as the step's list offers (seconds). */
export const POLL_TIMES: readonly number[] = [30, 60, 120, 300, 600, 1800];
export const PREDICTION_TIMES: readonly number[] = [30, 60, 120, 300, 600, 1800];

const str = (v: unknown): string => (typeof v === "string" ? v : "");
const list = (v: unknown): string[] => (Array.isArray(v) ? v.map(str) : []);
const filled = (v: unknown): string[] => list(v).filter((c) => c.trim() !== "");
const clip = (text: string, max: number): string => (text.length > max ? `${text.slice(0, max - 1)}…` : text);
const chars = (text: string): number => Array.from(text.trim()).length;
const num = (v: unknown): number | null => (typeof v === "number" && Number.isFinite(v) ? v : null);

/** "Open for 2 minutes · no channel points voting" (S-17), or with "100 points a vote". */
export function pollOpenWords(seconds: unknown, pointsPerVote: unknown): string {
  const s = num(seconds);
  const points = num(pointsPerVote);
  const time = s === null ? "Open for a time you choose" : `Open for ${secondsWords(s)}`;
  return `${time} · ${points === null ? "no channel points voting" : `${points.toLocaleString("en-GB")} points a vote`}`;
}

/** The outcome a resolve step pays out to, in words. */
function winnerWords(winner: unknown): string {
  return typeof winner === "number" ? `outcome ${winner}` : "the outcome named in {args}";
}

/** A step's title. Null for other actions. */
export function pollStepTitle(node: ActionStep): string | null {
  const p = node.params;
  switch (node.action) {
    case "twitch.poll.start":
      return str(p.question).trim() ? `Start a poll "${clip(str(p.question).trim(), 60)}"` : "Start a poll";
    case "twitch.poll.end":
      return p.removeFromChat === true ? "End the poll and take it out of chat" : "End the poll";
    case "twitch.prediction.start":
      return str(p.question).trim() ? `Start a prediction "${clip(str(p.question).trim(), 60)}"` : "Start a prediction";
    case "twitch.prediction.lock":
      return "Lock the prediction";
    case "twitch.prediction.resolve":
      return p.do === "cancel" ? "Cancel the prediction and give points back" : `Pay out the prediction to ${winnerWords(p.winner)}`;
    default:
      return null;
  }
}

/** A step's line under its title; undefined for other actions. */
export function pollStepDetail(node: ActionStep): string | null | undefined {
  const p = node.params;
  switch (node.action) {
    case "twitch.poll.start": {
      const n = filled(p.choices).length;
      return `${n} ${n === 1 ? "choice" : "choices"} · ${pollOpenWords(p.seconds, p.pointsPerVote).replace(/^Open/, "open")}`;
    }
    case "twitch.prediction.start": {
      const n = filled(p.outcomes).length;
      const s = num(p.seconds);
      return `${n} ${n === 1 ? "outcome" : "outcomes"} · viewers can predict for ${s === null ? "a time you choose" : secondsWords(s)}`;
    }
    case "twitch.poll.end":
      return "Whichever poll is running";
    case "twitch.prediction.lock":
      return "Whichever prediction is open";
    case "twitch.prediction.resolve":
      return p.do === "cancel" ? "Everyone gets their points back" : "Pays out points; can't be undone";
    default:
      return undefined;
  }
}

/** A new step's params. Undefined for other actions. */
export function pollNewParams(action: string): Record<string, unknown> | undefined {
  switch (action) {
    case "twitch.poll.start":
      return { question: "", choices: ["", ""], seconds: 120, pointsPerVote: null };
    case "twitch.poll.end":
      return { removeFromChat: false };
    case "twitch.prediction.start":
      return { question: "", outcomes: ["", ""], seconds: 60 };
    case "twitch.prediction.lock":
      return {};
    case "twitch.prediction.resolve":
      return { do: "pay-out", winner: "args" };
    default:
      return undefined;
  }
}

/** Words with {variables} are filled in when the step runs, so their length is only known then. */
const fixed = (text: string): boolean => !/\{[A-Za-z0-9_]+\}/.test(text);

/** What is missing before the step can run, or null. */
export function pollActionGap(node: ActionStep): string | null {
  const p = node.params;
  switch (node.action) {
    case "twitch.poll.start": {
      const L = POLL_LIMITS;
      const question = str(p.question);
      if (!question.trim()) return "Type the poll's question.";
      if (fixed(question) && chars(question) > L.question) return `The question can be at most ${L.question} characters.`;
      const choices = filled(p.choices);
      if (choices.length < L.minChoices) return `A poll needs at least ${L.minChoices} choices.`;
      if (choices.length > L.maxChoices) return `Twitch allows at most ${L.maxChoices} choices.`;
      const long = choices.findIndex((c) => fixed(c) && chars(c) > L.choice);
      if (long >= 0) return `Choice ${long + 1} can be at most ${L.choice} characters.`;
      return null;
    }
    case "twitch.prediction.start": {
      const L = PREDICTION_LIMITS;
      const question = str(p.question);
      if (!question.trim()) return "Type the prediction's question.";
      if (fixed(question) && chars(question) > L.question) return `The question can be at most ${L.question} characters.`;
      const outcomes = filled(p.outcomes);
      if (outcomes.length < L.minOutcomes) return `A prediction needs at least ${L.minOutcomes} outcomes.`;
      if (outcomes.length > L.maxOutcomes) return `Twitch allows at most ${L.maxOutcomes} outcomes.`;
      const long = outcomes.findIndex((c) => fixed(c) && chars(c) > L.outcome);
      if (long >= 0) return `Outcome ${long + 1} can be at most ${L.outcome} characters.`;
      return null;
    }
    default:
      return null;
  }
}
