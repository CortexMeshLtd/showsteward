import { beforeEach, describe, expect, it } from "vitest";
import { createMixerSender, type ChannelChange, type MixerSender } from "./mixer-sender.js";

const settle = async (): Promise<void> => {
  for (let i = 0; i < 12; i++) await Promise.resolve();
};

describe("what the mixer's sliders send", () => {
  let sent: { id: string; change: ChannelChange; answer: (err?: Error) => void }[];
  let waits: (() => void)[];
  let failures: unknown[];
  let sender: MixerSender;
  beforeEach(() => {
    sent = [];
    waits = [];
    failures = [];
    sender = createMixerSender({
      send: (id, change) => new Promise((resolve, reject) => sent.push({ id, change, answer: (err) => (err ? reject(err) : resolve(null)) })),
      failed: (err) => failures.push(err),
      changed: () => undefined,
      wait: () => new Promise((resolve) => waits.push(resolve)),
    });
  });
  const volumes = (): unknown[] => sent.map((s) => s.change.volume);
  const pass = async (): Promise<void> => {
    waits.splice(0).forEach((run) => run());
    await settle();
  };

  it("sends the first at once, then only the newest, once the last is answered and its time is up", async () => {
    for (const volume of [10, 20, 30]) sender.change("mic", { volume });
    expect(volumes()).toEqual([10]);
    expect(sender.over("mic")).toEqual({ volume: 30 });
    // Answered at once: still not before its time is up.
    sent[0]!.answer();
    await settle();
    expect(volumes()).toEqual([10]);
    sender.change("mic", { volume: 40 });
    await pass();
    expect(volumes()).toEqual([10, 40]);
    // Its time is up, and it isn't answered: the next waits for the answer.
    sender.change("mic", { volume: 50 });
    await pass();
    expect(volumes()).toEqual([10, 40]);
    sent[1]!.answer();
    await settle();
    expect(volumes()).toEqual([10, 40, 50]);
    sent[2]!.answer();
    await pass();
    expect(sender.over("mic")).toEqual({});
  });

  it("keeps the sounds apart, and two parts of one sound together", async () => {
    sender.change("mic", { volume: 10 });
    sender.change("game", { volume: 5 });
    sender.change("mic", { muted: true });
    sender.change("mic", { volume: 12 });
    expect(sent.map((s) => s.id)).toEqual(["mic", "game"]);
    sent[0]!.answer();
    await pass();
    expect(sent[2]).toMatchObject({ id: "mic", change: { muted: true, volume: 12 } });
  });

  it("stays where the hand put it until it is let go, whatever is answered meanwhile (lesson 48)", async () => {
    sender.hold("mic", { volume: 60 });
    // Held and not moved: a deck's change doesn't move it under the finger.
    expect(sender.over("mic")).toEqual({ volume: 60 });
    sender.change("mic", { volume: 70 });
    sent[0]!.answer();
    await pass();
    expect(sender.over("mic")).toEqual({ volume: 70 });
    sender.release("mic");
    expect(sender.over("mic")).toEqual({});
  });

  it("goes back to what is true when a change is refused, and carries on", async () => {
    sender.hold("mic", { volume: 60 });
    sender.change("mic", { volume: 70 });
    sent[0]!.answer(new Error("gone"));
    await pass();
    expect(failures).toHaveLength(1);
    expect(sender.over("mic")).toEqual({});
    sender.change("mic", { volume: 20 });
    expect(volumes()).toEqual([70, 20]);
  });
});
