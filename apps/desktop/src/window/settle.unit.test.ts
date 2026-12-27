import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createSettler, HERE_MS, type SettlePage } from "./settle.js";

function page(name: string, log: string[]): SettlePage & { id: number; go: () => void } {
  let gone = (): void => undefined;
  return {
    id: 0,
    ask(id) {
      this.id = id;
      log.push(`ask ${name}`);
    },
    onGone(run) {
      gone = run;
      return () => (gone = () => undefined);
    },
    show: () => log.push(`show ${name}`),
    go: () => gone(),
  };
}
const turn = (): Promise<unknown> => vi.advanceTimersByTimeAsync(0);

describe("settling the windows before ShowSteward stops", () => {
  beforeEach(() => void vi.useFakeTimers());
  afterEach(() => void vi.useRealTimers());

  it("asks one window at a time, brings forward only the one with a question, and waits as long as it takes", async () => {
    const log: string[] = [];
    const [dashboard, studio] = [page("dashboard", log), page("studio", log)];
    const { settle, answer } = createSettler(() => [dashboard, studio]);
    const all = settle();
    expect(settle()).toBe(all); // pressed twice: one question
    answer(dashboard.id, "here");
    answer(dashboard.id, "settled");
    await turn();
    answer(studio.id, "here");
    answer(studio.id, "asking");
    await vi.advanceTimersByTimeAsync(10 * 60_000);
    expect(log).toEqual(["ask dashboard", "ask studio", "show studio"]);
    answer(dashboard.id, "kept"); // an old answer changes nothing
    answer(studio.id, "settled");
    await expect(all).resolves.toBe(true);
  });

  it("stops at the first window that keeps editing", async () => {
    const log: string[] = [];
    const [dashboard, studio] = [page("dashboard", log), page("studio", log)];
    const { settle, answer } = createSettler(() => [dashboard, studio]);
    const all = settle();
    answer(dashboard.id, "kept");
    await expect(all).resolves.toBe(false);
    expect(log).toEqual(["ask dashboard"]);
  });

  it("does not wait for a page that is stuck or goes away", async () => {
    const log: string[] = [];
    const [dashboard, studio] = [page("dashboard", log), page("studio", log)];
    const { settle, answer } = createSettler(() => [dashboard, studio]);
    const all = settle();
    await vi.advanceTimersByTimeAsync(HERE_MS);
    answer(studio.id, "here");
    answer(studio.id, "asking");
    studio.go();
    await expect(all).resolves.toBe(true);
    await expect(createSettler(() => []).settle()).resolves.toBe(true);
  });
});
