import type { ActionNode, ObsRecordingQuestion } from "@showsteward/protocol";
import { describe, expect, it } from "vitest";
import { answerToast, questionAsks, questionWait, questionWhat, questionWhy } from "../status/obs-recording-format.js";
import { draftGaps, newAction, newDraft } from "./rule-form.js";
import { actionMenu, NO_LABELS, plainWords, stepDetail, stepTitle } from "./rule-words.js";
import { OBS_MORE_ACTIONS } from "./obs-words.js";

const act = (action: string, params: Record<string, unknown>): Extract<ActionNode, { type: "action" }> => ({ type: "action", action, params });
const both = (node: ActionNode) => [stepTitle(node, NO_LABELS), stepDetail(node, NO_LABELS)];

describe("the rule editor's OBS actions (S-17, decision record 38)", () => {
  it("words each step as the mock-up's Boss fight rule does", () => {
    expect(both(act("obs.set-filter", { source: "Webcam", filter: "Red alert", to: "on", backAfterMs: 120_000 }))).toEqual([
      'Turn on "Red alert" on "Webcam"',
      "OBS filter · back after 2 minutes",
    ]);
    expect(both(act("obs.chapter", { name: "Boss: {args}" }))).toEqual([
      'Add a recording chapter "Boss: {args}"',
      "Only while OBS records as Hybrid MP4 · never asks",
    ]);
    expect(both(act("obs.set-text", { source: "Boss name", text: "{args}" }))).toEqual(['Set "Boss name" to "{args}"', "OBS text source"]);
    expect(both(act("obs.media", { source: "Boss intro", do: "restart" }))).toEqual(['Restart "Boss intro"', "OBS media source · plays it from the start"]);
    expect(both(act("obs.set-volume", { source: "Game audio", percent: 60, overMs: 1000 }))).toEqual([
      'Set "Game audio" to 60%',
      "OBS source volume · over 1 second",
    ]);
    expect(both(act("obs.set-file", { source: "Logo", file: "C:\\Stream\\logo-winter.png" }))).toEqual([
      'Change "Logo" to "logo-winter.png"',
      "OBS image source · the file stays where it is on this PC",
    ]);
    expect(both(act("obs.media", { source: "Lo-fi loop", do: "pause" }))).toEqual(['Pause "Lo-fi loop"', "OBS media source"]);
    expect(both(act("obs.recording", { start: true }))).toEqual(["Start recording", "Asks you on the dashboard first"]);
    expect(both(act("obs.replay", { play: true }))).toEqual(["Save a replay and play it", "Full-screen effects lane · waits for OBS to save it"]);
    const draft = { ...newDraft(), triggers: [{ event: "chat.command", command: { name: "boss" } }] } as ReturnType<typeof newDraft>;
    const steps = [act("obs.set-filter", { source: "Webcam", filter: "Red alert", to: "on" }), act("obs.chapter", { name: "Boss: {args}" })];
    expect(plainWords({ ...draft, actions: { type: "sequence", stopOnError: false, steps } }, NO_LABELS)).toMatch(
      /, turn on "Red alert" on "Webcam" and add a recording chapter "Boss: \{args\}"\.$/,
    );
  });

  it("lists them in their own groups with the mock-up's labels, starts each with usable settings, and says what is missing", () => {
    const menu = actionMenu(new Set(["obs.switch-scene", ...OBS_MORE_ACTIONS]), false);
    const group = (heading: string) => menu.find((g) => g.heading === heading)?.items.map((i) => [i.label, i.note ?? null]);
    expect(group("On stream")).toEqual([["Save a replay and play it", null]]);
    expect(group("OBS")).toEqual([
      ["Switch scene", null],
      ["Turn a filter on or off", null],
      ["Set a text source's text", null],
      ["Change an image or media file", null],
      ["Play, pause or restart media", null],
      ["Set a source's volume", null],
    ]);
    expect(group("OBS recording")).toEqual([
      ["Start or stop recording", "Asks you on the dashboard each time."],
      ["Add a recording chapter", null],
    ]);
    expect(actionMenu(new Set(["obs.switch-scene"]), false).some((g) => g.heading === "OBS recording")).toBe(false);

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

describe("the recording question and activity (D-31)", () => {
  const question: ObsRecordingQuestion = {
    id: "q",
    start: false,
    ruleName: "Stream ends",
    ruleWhen: "runs when the stream ends",
    recordingForMs: (3 * 3600 + 12 * 60 + 40) * 1000,
    askedAt: 0,
    expiresAt: 60_000,
  };

  it("reads as the mock-up does, while it waits and after", () => {
    // UX-112: the heading is a whole question, and the line under it names the rule.
    expect([questionWhat(question), questionWhat({ ...question, start: true })]).toEqual(["Stop recording in OBS?", "Start recording in OBS?"]);
    expect(questionAsks(question)).toBe('Your rule "Stream ends" asks to.');
    expect(questionWhy(question)).toBe("It runs when the stream ends. OBS has been recording for 3:12:40. Nothing happens unless you allow it.");
    expect(questionWhy({ ...question, start: true, ruleName: "Going live", ruleWhen: "runs when the stream starts" })).toBe(
      "It runs when the stream starts. Nothing happens unless you allow it.",
    );
    expect(questionWait(question, 1, 0)).toBe(
      "It waits 60 more seconds for your answer. With no answer, it is not done. 1 more question waits after this one.",
    );
    expect(questionWait(question, 0, 6_000)).toBe("It waits 54 more seconds for your answer. With no answer, it is not done.");
    expect([answerToast({ ...question, start: true }, true), answerToast({ ...question, start: true }, false)]).toEqual([
      "Recording started",
      "Not done: recording wasn't started",
    ]);
  });
});
