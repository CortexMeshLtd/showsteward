/** What the deck sends while the PC is slow: the slider's newest level, and a hold that is always let go. */
import { describe, expect, it } from "vitest";
import { createHold, createLatest } from "./deck-senders.js";

/** Every answer that is ready has been taken in: one turn of the event loop. */
const settle = () => new Promise((resolve) => setImmediate(resolve));

describe("sending to a slow PC", () => {
  it("has one level out at a time, and ends on the newest", async () => {
    const sent: number[] = [];
    const answers: (() => void)[] = [];
    const push = createLatest<number>((level) => {
      sent.push(level);
      return new Promise<void>((resolve) => answers.push(resolve));
    });
    for (const level of [10, 20, 30, 40]) push(level);
    expect(sent).toEqual([10]);
    answers.shift()!();
    await settle();
    expect(sent).toEqual([10, 40]);
    answers.shift()!();
    await settle();
    push(50);
    expect(sent).toEqual([10, 40, 50]);
  });

  it("lets a hold go only after its press was answered, and tries again when that fails", async () => {
    const sent: boolean[] = [];
    let answer: (ok: boolean) => void = () => undefined;
    const hold = createHold(
      (down) => {
        sent.push(down);
        return new Promise<boolean>((resolve) => (answer = resolve));
      },
      () => Promise.resolve(),
    );
    hold(true);
    hold(false);
    expect(sent).toEqual([true]);
    // Even a press that seemed to fail is let go: it may have arrived.
    answer(false);
    await settle();
    expect(sent).toEqual([true, false]);
    answer(false);
    await settle();
    expect(sent).toEqual([true, false, false]);
    answer(true);
    await settle();
    expect(sent).toHaveLength(3);
  });
});
