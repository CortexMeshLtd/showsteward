import type { ActionNode } from "@showsteward/protocol";
import { describe, expect, it } from "vitest";
import { draftGaps, newAction, newDraft } from "./rule-form.js";
import { actionMenu, NO_LABELS, stepDetail, stepTitle } from "./rule-words.js";
import { POLL_ACTIONS } from "./poll-words.js";

const act = (action: string, params: Record<string, unknown>): Extract<ActionNode, { type: "action" }> => ({ type: "action", action, params });
const both = (node: ActionNode) => [stepTitle(node, NO_LABELS), stepDetail(node, NO_LABELS)];

describe("the rule editor's poll and prediction actions (S-17, decision record 40)", () => {
  it("words each step as the mock-up does", () => {
    expect(both(act("twitch.poll.start", { question: "Where next?", choices: ["Nether", "End", ""], seconds: 120, pointsPerVote: null }))).toEqual([
      'Start a poll "Where next?"',
      "2 choices · open for 2 minutes · no channel points voting",
    ]);
    expect(stepDetail(act("twitch.poll.start", { question: "x", choices: ["a", "b"], seconds: 60, pointsPerVote: 100 }), NO_LABELS)).toBe(
      "2 choices · open for 1 minute · 100 points a vote",
    );
    expect(both(act("twitch.poll.end", { removeFromChat: true }))).toEqual(["End the poll and take it out of chat", "Whichever poll is running"]);
    expect(both(act("twitch.prediction.start", { question: "Boss first try?", outcomes: ["Yes", "No"], seconds: 60 }))).toEqual([
      'Start a prediction "Boss first try?"',
      "2 outcomes · viewers can predict for 1 minute",
    ]);
    expect(both(act("twitch.prediction.lock", {}))).toEqual(["Lock the prediction", "Whichever prediction is open"]);
    expect(both(act("twitch.prediction.resolve", { do: "pay-out", winner: "args" }))).toEqual([
      "Pay out the prediction to the outcome named in {args}",
      "Pays out points; can't be undone",
    ]);
    expect(stepTitle(act("twitch.prediction.resolve", { do: "pay-out", winner: 2 }), NO_LABELS)).toBe("Pay out the prediction to outcome 2");
    expect(stepTitle(act("twitch.prediction.resolve", { do: "cancel", winner: "args" }), NO_LABELS)).toBe("Cancel the prediction and give points back");
  });

  it("lists them after Twitch, starts each with usable settings and says what is missing", () => {
    const menu = actionMenu(new Set(["twitch.shoutout", ...POLL_ACTIONS]), false);
    const headings = menu.map((g) => g.heading);
    expect(headings.indexOf("Polls and predictions")).toBe(headings.indexOf("Twitch") + 1);
    expect(menu.find((g) => g.heading === "Polls and predictions")?.items.map((i) => [i.label, i.note ?? null])).toEqual([
      ["Start a poll", null],
      ["End the poll", null],
      ["Start a prediction", null],
      ["Lock the prediction", null],
      ["Pay out or cancel the prediction", "Pays out points; can't be undone."],
    ]);

    const start = { animation: null, scene: null };
    const gaps = (node: ActionNode) => draftGaps({ ...newDraft(), name: "x", triggers: [{ event: "stream.started" }], actions: node }).map((g) => g.text);
    expect(newAction("twitch.poll.start", start)).toEqual(act("twitch.poll.start", { question: "", choices: ["", ""], seconds: 120, pointsPerVote: null }));
    expect(newAction("twitch.prediction.resolve", start)).toEqual(act("twitch.prediction.resolve", { do: "pay-out", winner: "args" }));
    expect(gaps(newAction("twitch.poll.start", start))).toEqual(["Type the poll's question."]);
    expect(gaps(act("twitch.poll.start", { question: "Next?", choices: ["One", ""], seconds: 120, pointsPerVote: null }))).toEqual([
      "A poll needs at least 2 choices.",
    ]);
    // Words with {variables} are only measured when the step runs.
    expect(gaps(act("twitch.poll.start", { question: "{args}".repeat(20), choices: ["a", "b"], seconds: 120, pointsPerVote: null }))).toEqual([]);
    expect(gaps(newAction("twitch.poll.end", start))).toEqual([]);
    expect(gaps(newAction("twitch.prediction.lock", start))).toEqual([]);
  });
});
