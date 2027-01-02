import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { AnimationDraft } from "@showsteward/protocol";
import { createDraftKeeper } from "./html-draft.js";

const draft = (html: string): AnimationDraft => ({ html, css: "", document: {}, madeFrom: 1 }) as unknown as AnimationDraft;

describe("what is typed and not saved", () => {
  beforeEach(() => void vi.useFakeTimers());
  afterEach(() => void vi.useRealTimers());

  it("isn't lost when it is typed while the one before is on its way, or as the page goes", async () => {
    const kept: (string | undefined)[] = [];
    let answer = (): void => undefined;
    const keeper = createDraftKeeper((d) => new Promise<void>((done) => ((answer = done), kept.push(d?.html))), String);
    keeper.put(draft("a"));
    const all = keeper.flush();
    keeper.put(draft("b"));
    answer();
    await vi.advanceTimersByTimeAsync(0);
    expect(kept).toEqual(["a", "b"]);
    answer();
    expect(await all).toBe(true);
    keeper.put(draft("c"));
    keeper.stop();
    expect(kept).toEqual(["a", "b", "c"]);
  });

  it("is tried again by itself when it couldn't be, but not once its page has gone", async () => {
    let full = true;
    const kept: (string | undefined)[] = [];
    let tries = 0;
    const keeper = createDraftKeeper((d) => (tries++, full ? Promise.reject(new Error("full")) : Promise.resolve(void kept.push(d?.html))), String);
    keeper.put(draft("a"));
    await vi.advanceTimersByTimeAsync(600);
    expect([tries, kept]).toEqual([1, []]);
    full = false;
    await vi.advanceTimersByTimeAsync(5_000);
    expect([kept, keeper.waiting()]).toEqual([["a"], false]);
    full = true;
    keeper.put(draft("b"));
    keeper.stop();
    await vi.advanceTimersByTimeAsync(0);
    const last = tries;
    await vi.advanceTimersByTimeAsync(60_000);
    expect(tries).toBe(last);
  });
});
