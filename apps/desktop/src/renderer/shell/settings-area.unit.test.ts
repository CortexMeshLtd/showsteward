import { describe, expect, it } from "vitest";
import { createChangeQueue } from "./change-queue.js";
import { areaChanger } from "./settings-area.js";

interface Prefs {
  a: boolean;
  b: boolean;
}

function setUp() {
  const shown: Prefs[] = [];
  const sent: Prefs[] = [];
  const answers: { yes: () => void; no: () => void }[] = [];
  const queue = createChangeQueue<Prefs>((state) => shown.push(state));
  const change = areaChanger<Prefs>(queue, (value) => {
    sent.push(value);
    return new Promise<void>((yes, no) => answers.push({ yes, no: () => no(Object.assign(new Error("The disk is full."), { code: "failed" })) }));
  });
  return { queue, change, shown, sent, answers };
}
/** Every answer that is ready has been taken in: one turn of the event loop. */
const settle = () => new Promise((resolve) => setImmediate(resolve));

describe("a settings area changed as you go (CODE-01)", () => {
  it("keeps the second of two quick changes when the first is refused, and doesn't send the refused one with it", async () => {
    const t = setUp();
    t.queue.follow({ a: false, b: false });
    const first = t.change({ a: true });
    const second = t.change({ b: true });
    expect(t.shown.at(-1)).toEqual({ a: true, b: true });
    await settle();
    t.answers[0]!.no();
    expect(await first).not.toBeNull();
    await settle();
    t.answers[1]!.yes();
    expect(await second).toBeNull();
    expect(t.sent).toEqual([
      { a: true, b: false },
      { a: false, b: true },
    ]);
    expect(t.shown.at(-1)).toEqual({ a: false, b: true });
  });

  it("adds to what another window changed meanwhile, and saves nothing before the area was read", async () => {
    const t = setUp();
    expect(await t.change({ a: true })).toMatch(/haven't been read yet/);
    t.queue.follow({ a: false, b: false });
    t.queue.follow({ a: false, b: true });
    void t.change({ a: true });
    await settle();
    expect(t.sent).toEqual([{ a: true, b: true }]);
  });
});
