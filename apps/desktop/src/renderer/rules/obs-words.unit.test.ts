import type { ActionNode } from "@showsteward/protocol";
import { describe, expect, it } from "vitest";
import { draftGaps, newAction, newDraft } from "./rule-form.js";
import { type ObsRecordingQuestion } from "@showsteward/protocol";
import { answerToast, questionWait, questionWhy } from "../status/obs-recording-format.js";
import { OBS_MORE_ACTIONS } from "./obs-words.js";
import { actionMenu, NO_LABELS, stepDetail, stepTitle } from "./rule-words.js";

const act = (action: string, params: Record<string, unknown>): Extract<ActionNode, { type: "action" }> => ({ type: "action", action, params });

describe("the rule editor's OBS actions (S-17, decision record 38)", () => {
  it("starts each with usable settings, and says what is missing", () => {
    const start = { animation: null, scene: null };
    const gaps = (node: ActionNode) => draftGaps({ ...newDraft(), name: "x", triggers: [{ event: "stream.started" }], actions: node }).map((g) => g.text);
    expect(newAction("obs.set-volume", start)).toEqual(act("obs.set-volume", { source: "", percent: 60, overMs: 1000 }));
    expect(gaps(newAction("obs.set-filter", start))).toEqual(["Choose the OBS source the filter is on."]);
    expect(gaps(act("obs.set-filter", { source: "Webcam", filter: "", to: "on" }))).toEqual(["Choose the filter."]);
    expect(gaps(act("obs.set-file", { source: "Logo", file: "logo.png" }))).toEqual(["Give the file's full path, such as C:\\Stream\\logo-winter.png."]);
    expect(gaps(newAction("obs.recording", start))).toEqual([]);
    expect(gaps(newAction("obs.replay", start))).toEqual([]);
  });
});

describe("what the scenarios of OBS in a rule don't show", () => {
  it("lists the actions in groups of their own, and only those this copy has", () => {
    const menu = actionMenu(new Set(["obs.switch-scene", ...OBS_MORE_ACTIONS]), false).filter((g) => /^OBS/.test(g.heading));
    expect(menu.map((g) => [g.heading, g.items.length, g.items[0]?.label, g.items[0]?.note])).toEqual([
      ["OBS", 6, "Switch scene", undefined],
      ["OBS recording", 2, "Start or stop recording", "Asks you on the dashboard each time."],
    ]);
    expect(actionMenu(new Set(["obs.switch-scene"]), false).map((g) => [g.heading, g.items.length])).toEqual([["OBS", 1]]);
  });

  it("names a pause", () => {
    const pause = act("obs.media", { source: "Lo-fi loop", do: "pause" });
    expect([stepTitle(pause, NO_LABELS), stepDetail(pause, NO_LABELS)]).toEqual(['Pause "Lo-fi loop"', "OBS media source"]);
  });

  it("says before recording starts or stops why, how long it waits, and how many more wait", () => {
    const question: ObsRecordingQuestion = {
      id: "q",
      start: true,
      ruleName: "Going live",
      ruleWhen: "runs when the stream starts",
      recordingForMs: 5_000,
      askedAt: 0,
      expiresAt: 60_000,
    };
    expect(questionWhy(question)).toBe("It runs when the stream starts. Nothing happens unless you allow it.");
    const wait = "It waits 54 more seconds for your answer. With no answer, it is not done.";
    expect([0, 1, 2].map((more) => questionWait(question, more, 6_000))).toEqual([
      wait,
      `${wait} 1 more question waits after this one.`,
      `${wait} 2 more questions wait after this one.`,
    ]);
    expect([answerToast(question, true), answerToast(question, false)]).toEqual(["Recording started", "Not done: recording wasn't started"]);
  });
});
