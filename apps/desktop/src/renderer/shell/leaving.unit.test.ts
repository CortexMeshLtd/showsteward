import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createDelayedSave } from "./delayed-save.js";
import { newestWork, settleAll, settleWork, type OpenWork } from "./leave-guard.js";

function work(options: { quiet?: boolean; results?: (true | string)[] }): OpenWork & { saves: number } {
  let dirty = true;
  const results = [...(options.results ?? [true])];
  return {
    saves: 0,
    quiet: options.quiet ?? false,
    name: () => "Creeper Cosy",
    dirty: () => dirty,
    save() {
      this.saves++;
      const result = results.shift() ?? true;
      if (result === true) dirty = false;
      return Promise.resolve(result);
    },
  };
}

describe("leaving unsaved work", () => {
  it("asks first, and leaves only once it is saved", async () => {
    const w = work({});
    const ask = vi.fn(() => Promise.resolve("save" as const));
    expect(await settleWork([w], ask)).toBe(true);
    expect(ask.mock.calls).toEqual([[w, null]]);
    expect(w.saves).toBe(1);
  });

  it("asks about what only a save made unsaved: a name box saves itself into its page, and the page isn't saved yet", async () => {
    const box = work({ quiet: true });
    const editor = work({});
    // The page has nothing to save until the name box gives it its name.
    const left = () => [box, ...(box.dirty() ? [] : [editor])].filter((w) => w.dirty());
    const ask = vi.fn(() => Promise.resolve("save" as const));
    expect(await settleAll(left, ask)).toBe(true);
    expect([box.saves, editor.saves, ask.mock.calls]).toEqual([1, 1, [[editor, null]]]);
    const other = work({});
    expect(
      await settleAll(
        () => [other],
        () => Promise.resolve("keep"),
      ),
    ).toBe(false);
  });

  it("leaves with what was thrown away, though it still says it isn't saved until its screen goes", async () => {
    const w = work({});
    const ask = vi.fn(() => Promise.resolve("discard" as const));
    expect(await settleAll(() => [w], ask)).toBe(true);
    expect(ask).toHaveBeenCalledTimes(1);
  });

  it("stays when the person keeps editing, and saves nothing", async () => {
    const w = work({});
    expect(await settleWork([w], () => Promise.resolve("keep"))).toBe(false);
    expect(w.saves).toBe(0);
  });

  it("saves an editor that saves by itself without a question", async () => {
    const w = work({ quiet: true });
    const ask = vi.fn(() => Promise.resolve("keep" as const));
    expect(await settleWork([w], ask)).toBe(true);
    expect(ask).not.toHaveBeenCalled();
  });

  it("asks with the reason when it can't be saved, and again when it fails again", async () => {
    const w = work({ quiet: true, results: ["The position is too large.", "The position is too large."] });
    const choices = ["save", "keep"] as const;
    const ask = vi.fn((_w: OpenWork, _reason: string | null) => Promise.resolve(choices[ask.mock.calls.length - 1]!));
    expect(await settleWork([w], ask)).toBe(false);
    expect(ask.mock.calls.map((c) => c[1])).toEqual(["The position is too large.", "The position is too large."]);
    expect(w.saves).toBe(2);
  });

  it("settles every piece of open work before leaving", async () => {
    const discard = vi.fn();
    const first = { ...work({}), discard };
    const second = { ...work({}), discard: vi.fn() };
    const ask = vi.fn((w: OpenWork) => Promise.resolve(w === first ? ("discard" as const) : ("keep" as const)));
    expect(await settleWork([first, second], ask)).toBe(false);
    expect(ask).toHaveBeenCalledTimes(2);
    // Work that is sent as its screen goes hears that it was thrown away.
    expect(discard).toHaveBeenCalledOnce();
    expect(second.discard).not.toHaveBeenCalled();
  });
});

describe("an editor drawn again while the question about it is open", () => {
  it("is asked as it is now: saved work is not asked about again", async () => {
    const drawn = (dirty: boolean): OpenWork => ({ name: () => "the import", dirty: () => dirty, save: () => Promise.resolve(true) });
    const latest = { current: drawn(true) };
    const held = newestWork(latest);
    latest.current = {
      ...drawn(true),
      save: () => {
        latest.current = drawn(false);
        return Promise.resolve(true);
      },
    };
    const ask = vi.fn(() => Promise.resolve("save" as const));
    expect(await settleWork([held], ask)).toBe(true);
    expect(ask).toHaveBeenCalledTimes(1);
  });
});

describe("a delayed save", () => {
  beforeEach(() => void vi.useFakeTimers());
  afterEach(() => void vi.useRealTimers());

  it("sends the newest value once, after the delay", () => {
    const send = vi.fn();
    const s = createDelayedSave<string, number>(300, send);
    s.later("volume", 1);
    vi.advanceTimersByTime(299);
    s.later("volume", 2);
    vi.advanceTimersByTime(299);
    expect(send).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1);
    expect(send.mock.calls).toEqual([["volume", 2]]);
    expect(s.waiting()).toBe(false);
  });

  it("keeps one value for each thing, and flushes them all", () => {
    const send = vi.fn();
    const s = createDelayedSave<string, number>(300, send);
    s.later("phone", 1);
    s.later("tablet", 2);
    s.later("dropped", 3);
    s.drop("dropped");
    s.flush();
    vi.advanceTimersByTime(1000);
    expect(send.mock.calls).toEqual([
      ["phone", 1],
      ["tablet", 2],
    ]);
  });
});
