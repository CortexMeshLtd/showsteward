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
  it("goes quietly once it is answered, offers a restart only for one that isn't responding, and can ask again after it couldn't be ended", () => {
    expect(play("answered").effects).toEqual([["exit"]]);
    expect(play("no-answer").state.view).toBe("running");
    expect(play("no-answer", "not-responding", "restart", "not-ended", "front").effects.at(-1)).toEqual(["show", "ask"]);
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
