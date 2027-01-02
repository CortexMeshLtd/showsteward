import { describe, expect, it } from "vitest";
import { askOnReturn } from "./on-return.js";

/** Answers that come when the test lets them, in any order. */
function program() {
  const asked: { answer: (size: string) => void; refuse: () => void }[] = [];
  return {
    asked,
    ask: () => new Promise<string>((resolve, reject) => asked.push({ answer: resolve, refuse: () => reject(new Error("closed")) })),
  };
}

const settled = (): Promise<void> => new Promise((done) => setImmediate(done));

describe("what another program doesn't announce", () => {
  it("is asked for again each time the window comes back to the front, until it is stopped", async () => {
    const front = new EventTarget();
    const obs = program();
    const taken: (string | null)[] = [];
    const stop = askOnReturn(obs.ask, (size) => taken.push(size), front);
    obs.asked[0]!.answer("1920 × 1080");
    await settled();
    expect(taken).toEqual(["1920 × 1080"]);

    // The canvas is changed in OBS, and the streamer comes back.
    front.dispatchEvent(new Event("focus"));
    expect(obs.asked).toHaveLength(2);
    obs.asked[1]!.answer("1080 × 1920");
    await settled();
    expect(taken).toEqual(["1920 × 1080", "1080 × 1920"]);

    stop();
    front.dispatchEvent(new Event("focus"));
    expect(obs.asked).toHaveLength(2);
  });

  it("takes only the newest question's answer, null when there was none, and nothing once it is stopped", async () => {
    const front = new EventTarget();
    const obs = program();
    const taken: (string | null)[] = [];
    const stop = askOnReturn(obs.ask, (size) => taken.push(size), front);
    front.dispatchEvent(new Event("focus"));
    obs.asked[1]!.answer("the new size");
    obs.asked[0]!.answer("the old size, late");
    await settled();
    expect(taken).toEqual(["the new size"]);

    front.dispatchEvent(new Event("focus"));
    obs.asked[2]!.refuse();
    await settled();
    expect(taken).toEqual(["the new size", null]);

    front.dispatchEvent(new Event("focus"));
    stop();
    obs.asked[3]!.answer("after it was stopped");
    await settled();
    expect(taken).toEqual(["the new size", null]);
  });
});
