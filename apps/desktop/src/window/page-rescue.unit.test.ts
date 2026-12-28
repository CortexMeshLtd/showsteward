/** A window's page that crashes or hangs (REL-12, REL-22). */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ANSWER_MS, createPageRescue, RESCUES, RESCUES_MS } from "./page-rescue.js";

beforeEach(() => void vi.useFakeTimers());
afterEach(() => void vi.useRealTimers());

function setup(gapMs = 0) {
  const world = { gone: false, reloads: 0, said: [] as string[], asked: [] as string[], answer: (_again: boolean): void => undefined, there: false };
  const rescue = createPageRescue({
    gone: () => world.gone,
    reload: () => void world.reloads++,
    answered: () => (world.there ? Promise.resolve(true) : new Promise(() => undefined)),
    report: (what) => world.said.push(what),
    ask: (about, signal) =>
      new Promise((resolve) => {
        world.asked.push(about);
        world.answer = resolve;
        signal.addEventListener("abort", () => resolve(false));
      }),
    gapMs,
  });
  return { rescue, world };
}
const tick = () => vi.advanceTimersByTimeAsync(0);

describe("a page that stops", () => {
  it("is opened again a few times, then asked about, and counts afresh after a yes", async () => {
    const { rescue, world } = setup();
    for (let i = 0; i < RESCUES; i++) {
      rescue.stopped("oom");
      expect(world.reloads).toBe(i); // not from inside the event
      await tick();
    }
    expect([world.reloads, world.asked]).toEqual([RESCUES, []]);
    rescue.stopped("crashed");
    await tick();
    expect([world.reloads, world.asked]).toEqual([RESCUES, ["stopped"]]);
    expect(world.said.at(-1)).toBe("keeps stopping (crashed)");
    world.answer(true);
    await tick();
    expect(world.reloads).toBe(RESCUES + 1);
    rescue.stopped("crashed");
    await tick();
    expect([world.reloads, world.asked.length]).toEqual([RESCUES + 2, 1]);
  });

  it("is opened again by itself once the others are long ago, and never when it was closed or ended tidily", async () => {
    const { rescue, world } = setup();
    for (let i = 0; i < RESCUES; i++) {
      rescue.stopped("crashed");
      await tick();
    }
    await vi.advanceTimersByTimeAsync(RESCUES_MS);
    rescue.stopped("crashed");
    await tick();
    expect([world.reloads, world.asked]).toEqual([RESCUES + 1, []]);
    rescue.stopped("clean-exit");
    await tick();
    expect([world.reloads, world.asked]).toEqual([RESCUES + 1, []]);
    world.gone = true;
    rescue.stopped("crashed");
    await tick();
    expect(world.reloads).toBe(RESCUES + 1);
  });

  it("waits out the gap when it stops again soon, where it used to stay empty (REL-22)", async () => {
    const { rescue, world } = setup(10_000);
    rescue.stopped("crashed");
    await tick();
    await vi.advanceTimersByTimeAsync(4_000);
    rescue.stopped("crashed");
    await vi.advanceTimersByTimeAsync(5_900);
    expect(world.reloads).toBe(1);
    await vi.advanceTimersByTimeAsync(200);
    expect(world.reloads).toBe(2);
  });
});

it("a page that hangs is only opened again when the streamer says so, and the question goes once it answers", async () => {
  const { rescue, world } = setup();
  rescue.hangs();
  rescue.hangs();
  await vi.advanceTimersByTimeAsync(ANSWER_MS);
  expect(world.asked).toEqual(["hangs"]);
  rescue.answers();
  await tick();
  expect(world.reloads).toBe(0);
  rescue.hangs();
  await vi.advanceTimersByTimeAsync(ANSWER_MS);
  world.answer(true);
  await tick();
  expect([world.reloads, world.asked.length]).toEqual([1, 2]);
});

it("a page that is only asking about work that isn't saved, or answers in time, is never said to hang", async () => {
  const { rescue, world } = setup();
  world.there = true;
  rescue.hangs();
  await vi.advanceTimersByTimeAsync(ANSWER_MS * 2);
  world.there = false;
  rescue.hangs();
  await vi.advanceTimersByTimeAsync(ANSWER_MS - 1);
  rescue.answers();
  await vi.advanceTimersByTimeAsync(ANSWER_MS);
  expect([world.said, world.asked]).toEqual([[], []]);
});
