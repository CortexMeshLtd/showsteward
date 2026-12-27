import { describe, expect, it } from "vitest";
import {
  restartArgs,
  SECOND_COPY_START,
  secondCopyStep,
  stuckProcess,
  windowEndpoint,
  type SecondCopyEffect,
  type SecondCopyEvent,
  type SecondCopyState,
} from "./second-copy.js";

/** Plays events from the start; gives the state reached and every effect on the way. */
function play(...events: SecondCopyEvent["kind"][]): { state: SecondCopyState; effects: SecondCopyEffect[][] } {
  let state = SECOND_COPY_START;
  const effects: SecondCopyEffect[][] = [];
  for (const kind of events) {
    const step = secondCopyStep(state, { kind });
    state = step.state;
    effects.push(step.effects);
  }
  return { state, effects };
}

describe("X-13: a second copy of ShowSteward (UX-098)", () => {
  it("goes quietly when the copy that is running answers: no dialog", () => {
    expect(play("answered").effects).toEqual([["exit"]]);
  });

  it("shows ShowSteward is already running when no answer comes", () => {
    const { state, effects } = play("no-answer");
    expect(state).toEqual({ view: "running", triedAgain: false });
    expect(effects).toEqual([["show"]]);
  });

  it("Bring it to the front asks again; an answer then closes the dialog", () => {
    const { state, effects } = play("no-answer", "front", "answered");
    expect(effects).toEqual([["show"], ["show", "ask"], ["exit"]]);
    expect(state.view).toBe("trying");
  });

  it("after a second try with no answer: It isn't responding, with Restart ShowSteward", () => {
    const { state, effects } = play("no-answer", "front", "no-answer");
    expect(state).toEqual({ view: "stuck", triedAgain: true });
    expect(effects.at(-1)).toEqual(["show"]);
  });

  it("It isn't responding opens the restart straight away, as drawn", () => {
    expect(play("no-answer", "not-responding").state).toEqual({ view: "stuck", triedAgain: false });
  });

  it("Restart ShowSteward ends the stuck copy, then starts the window program again and goes", () => {
    const { effects } = play("no-answer", "front", "no-answer", "restart", "ended");
    expect(effects.at(-2)).toEqual(["show", "end-first"]);
    expect(effects.at(-1)).toEqual(["restart", "exit"]);
  });

  it("says so when the stuck copy cannot be ended, and Bring it to the front can still be tried", () => {
    const { state } = play("no-answer", "not-responding", "restart", "not-ended");
    expect(state.view).toBe("cannot-end");
    expect(secondCopyStep(state, { kind: "front" }).effects).toEqual(["show", "ask"]);
  });

  it("Close this goes at any time but while the restart runs, and a late answer closes the dialog", () => {
    expect(play("no-answer", "close").effects.at(-1)).toEqual(["exit"]);
    expect(play("no-answer", "not-responding", "close").effects.at(-1)).toEqual(["exit"]);
    // The copy that was stuck came back and showed its window.
    expect(play("no-answer", "answered").effects.at(-1)).toEqual(["exit"]);
    const ending = play("no-answer", "not-responding", "restart");
    expect(secondCopyStep(ending.state, { kind: "close" }).effects).toEqual([]);
    expect(secondCopyStep(ending.state, { kind: "answered" }).effects).toEqual([]);
  });

  it("ignores buttons that do not belong to what shows", () => {
    expect(play("restart").effects).toEqual([[]]);
    expect(play("no-answer", "restart").effects.at(-1)).toEqual([]);
    expect(play("no-answer", "ended").effects.at(-1)).toEqual([]);
  });
});

describe("X-13: the channel and the stuck copy", () => {
  it("answers beside the Core's own channel, never on a network port", () => {
    expect(windowEndpoint("\\\\.\\pipe\\showsteward-abc")).toBe("\\\\.\\pipe\\showsteward-abc-window");
    expect(windowEndpoint("/run/user/1000/showsteward/abc.sock")).toBe("/run/user/1000/showsteward/abc-window.sock");
  });

  it("ends only the process window.json names for this channel, never itself", () => {
    const endpoint = "\\\\.\\pipe\\showsteward-abc-window";
    expect(stuckProcess({ pid: 4242, endpoint }, endpoint, 1)).toBe(4242);
    expect(stuckProcess({ pid: 4242, endpoint: "\\\\.\\pipe\\showsteward-other-window" }, endpoint, 1)).toBeNull();
    expect(stuckProcess({ pid: 1, endpoint }, endpoint, 1)).toBeNull();
    expect(stuckProcess({ pid: "4242", endpoint }, endpoint, 1)).toBeNull();
    expect(stuckProcess(null, endpoint, 1)).toBeNull();
  });

  it("starts again with its own arguments, less a debugger's and Chromium's", () => {
    expect(restartArgs(["electron.exe", "apps/desktop", "--studio", "--inspect=0", "--remote-debugging-port=0", "--original-process-start-time=1"])).toEqual([
      "apps/desktop",
      "--studio",
    ]);
  });
});
