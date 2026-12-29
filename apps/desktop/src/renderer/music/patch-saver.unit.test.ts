import { describe, expect, it } from "vitest";
import { createPatchSaver } from "./patch-saver.js";

interface Levels {
  stream: number;
  listen: number;
}

/** A Core that answers when told to. */
function setUp() {
  const sent: Partial<Levels>[] = [];
  const answers: { ok: () => void; fail: (err: unknown) => void }[] = [];
  const failures: unknown[] = [];
  const saver = createPatchSaver<Levels>({
    send: (patch) => {
      sent.push(patch);
      return new Promise<void>((resolve, reject) => answers.push({ ok: resolve, fail: reject }));
    },
    failed: (err) => failures.push(err),
    changed: () => undefined,
  });
  /** The answer has been taken in: one turn of the event loop. */
  const answered = (): Promise<void> => new Promise((resolve) => setImmediate(resolve));
  return { saver, sent, answers, failures, answered };
}

describe("a screen that saves as it is changed", () => {
  it("sends one save at a time, then the newest of what came meanwhile", async () => {
    const { saver, sent, answers, answered } = setUp();
    saver.change({ stream: 0.1 });
    saver.change({ stream: 0.2 });
    saver.change({ stream: 0.3 });
    saver.change({ listen: 0.9 });
    expect(sent).toEqual([{ stream: 0.1 }]);
    expect(saver.waiting()).toEqual({ stream: 0.3, listen: 0.9 });
    answers[0]!.ok();
    await answered();
    expect(sent).toEqual([{ stream: 0.1 }, { stream: 0.3, listen: 0.9 }]);
    expect(saver.waiting()).toEqual({ stream: 0.3, listen: 0.9 });
    answers[1]!.ok();
    await answered();
    expect(saver.waiting()).toEqual({});
    expect(sent).toHaveLength(2);
  });

  it("puts back what could not be saved, and keeps what was changed since", async () => {
    const { saver, sent, answers, failures, answered } = setUp();
    saver.change({ stream: 0.1, listen: 0.5 });
    saver.change({ listen: 0.6 });
    answers[0]!.fail(new Error("no"));
    await answered();
    expect(failures).toHaveLength(1);
    expect(saver.waiting()).toEqual({ listen: 0.6 });
    expect(sent[1]).toEqual({ listen: 0.6 });
    answers[1]!.ok();
    await answered();
    expect(saver.waiting()).toEqual({});
    // It still works after a failure.
    saver.change({ stream: 0.7 });
    expect(sent[2]).toEqual({ stream: 0.7 });
  });
});
