import type { LookContent, LookDetail, LookFrom, LookResult, LookStartResult } from "@showsteward/protocol";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createPlaceDraft, type PlaceDraftDeps } from "./place-draft.js";

const content = (html: string, more: Partial<LookContent> = {}): LookContent => ({ html, css: "", files: [], ...more });
const detail = (revision: number, html: string, draft: string | null = null, named = true): LookDetail =>
  ({ id: "look-a", revision, named, current: content(html), draft: draft === null ? null : content(draft) }) as unknown as LookDetail;

/** The Core as far as one place goes: at most one look there, changed only by whoever has its newest revision. */
function core(first: LookDetail | null) {
  let look = first;
  const asked: string[] = [];
  const sent: { content: LookContent; from?: LookFrom | undefined }[] = [];
  const arrived: (string | null)[] = [];
  const stale = (): LookResult => ({ ok: false, why: look ? "stale" : "gone", reason: look ? "stale" : "gone", problems: [], look });
  const change = (revision: number, next: () => LookDetail): Promise<LookResult> => {
    if (revision !== look?.revision) return Promise.resolve(stale());
    look = next();
    return Promise.resolve({ ok: true, look });
  };
  const deps: PlaceDraftDeps = {
    start: (made, from): Promise<LookStartResult> => {
      asked.push(`start ${made.html}`);
      sent.push({ content: made, from });
      if (look) return Promise.resolve({ ok: true, made: false, look });
      look = detail(1, "built-in", made.html, false);
      return Promise.resolve({ ok: true, made: true, look });
    },
    saveDraft: ({ revision, content: made, from }) => {
      asked.push(`draft ${made.html} from ${revision}`);
      sent.push({ content: made, from });
      return change(revision, () => detail(revision + 1, look!.current.html, made.html, look!.named));
    },
    dropDraft: ({ revision }) => {
      asked.push("drop");
      return change(revision, () => detail(revision + 1, look!.current.html, null, look!.named));
    },
    read: () => Promise.resolve(look),
    words: () => "no answer",
    arrived: (now) => arrived.push(now?.html ?? null),
  };
  return { asked, sent, arrived, deps, now: () => look, set: (next: LookDetail | null) => (look = next) };
}

beforeEach(() => void vi.useFakeTimers());
afterEach(() => void vi.useRealTimers());

describe("the draft of one place", () => {
  it("is saved a moment after the last key, once, and says so only then", async () => {
    const c = core(detail(1, "a"));
    const draft = createPlaceDraft(c.now(), c.deps);
    draft.set(content("ab"));
    await vi.advanceTimersByTimeAsync(200);
    draft.set(content("abc"));
    expect(draft.state().saved).toBe(false);
    await vi.advanceTimersByTimeAsync(300);
    expect(c.asked).toEqual(["draft abc from 1"]);
    expect(draft.state()).toMatchObject({ saved: true, look: { revision: 2 } });
  });

  it("is made by the first change where there was none, and says where it was put in from", async () => {
    const c = core(null);
    const draft = createPlaceDraft(null, c.deps);
    draft.set(content("a"), { kind: "empty" });
    draft.set(content("ab"));
    await vi.advanceTimersByTimeAsync(300);
    draft.set(content("abc"));
    await vi.advanceTimersByTimeAsync(300);
    expect(c.asked).toEqual(["start ab", "draft abc from 1"]);
    expect(c.sent.map((s) => s.from)).toEqual([{ kind: "empty" }, undefined]);
    expect(draft.state().look?.named).toBe(false);
  });

  it("goes when it is as it was saved again, by Undo or by taking it all out", async () => {
    const c = core(detail(1, "a"));
    const draft = createPlaceDraft(c.now(), c.deps);
    draft.set(content("ab"));
    await vi.advanceTimersByTimeAsync(300);
    draft.set(content("a"));
    await vi.advanceTimersByTimeAsync(300);
    expect(c.now()?.draft).toBeNull();
    draft.set(content("abc"));
    await vi.advanceTimersByTimeAsync(300);
    draft.set(null);
    expect(await draft.flush()).toBe(true);
    // What was saved is still there: only the theme's Save takes it out.
    expect(c.now()).toMatchObject({ current: { html: "a" }, draft: null });
    expect(draft.state().saved).toBe(true);
  });

  it("keeps an alert's own way in and out with its HTML, and takes it out again", async () => {
    const c = core(detail(1, "a"));
    const draft = createPlaceDraft(c.now(), c.deps);
    draft.set(content("a", { ownWay: { inMs: 600, outMs: 900 } }));
    await vi.advanceTimersByTimeAsync(400);
    draft.set(content("ab"));
    await vi.advanceTimersByTimeAsync(400);
    expect(c.sent.map((s) => s.content.ownWay)).toEqual([{ inMs: 600, outMs: 900 }, undefined]);
    expect(c.sent[1]!.content).not.toHaveProperty("ownWay");
  });

  it("is saved from the newest revision when nothing in it changed elsewhere", async () => {
    const c = core(detail(1, "a"));
    const draft = createPlaceDraft(c.now(), c.deps);
    c.set(detail(2, "a"));
    draft.set(content("ab"));
    expect(await draft.flush()).toBe(true);
    expect(c.asked).toEqual(["draft ab from 1", "draft ab from 2"]);
  });

  it("is never saved over another change: the person chooses which to keep", async () => {
    const c = core(detail(1, "a"));
    const draft = createPlaceDraft(c.now(), c.deps);
    draft.set(content("mine"));
    c.set(detail(2, "a", "theirs"));
    expect(await draft.flush()).toMatch(/changed somewhere else/);
    expect(draft.state().clash?.draft?.html).toBe("theirs");
    draft.set(content("mine too"));
    await vi.advanceTimersByTimeAsync(400);
    expect(c.now()?.draft?.html).toBe("theirs");
    draft.keepMine();
    await vi.advanceTimersByTimeAsync(0);
    expect(c.now()?.draft?.html).toBe("mine too");
    expect(c.arrived).toEqual([]);
  });

  it("asks the same when somebody else was first in a place with none", async () => {
    const c = core(null);
    const draft = createPlaceDraft(null, c.deps);
    draft.set(content("mine"));
    c.set(detail(1, "built-in", "an assistant's", false));
    expect(await draft.flush()).toMatch(/changed somewhere else/);
    draft.takeTheirs();
    expect(c.arrived).toEqual(["an assistant's"]);
    expect(draft.state()).toMatchObject({ clash: null, saved: true });
  });

  it("shows a change made elsewhere at once when nothing is typed here, and that it has gone", async () => {
    const c = core(null);
    const draft = createPlaceDraft(null, c.deps);
    c.set(detail(1, "built-in", "theirs", false));
    draft.heard({ id: "look-a", revision: 1 });
    await vi.advanceTimersByTimeAsync(0);
    c.set(null);
    draft.heard(null);
    await vi.advanceTimersByTimeAsync(0);
    expect(c.arrived).toEqual(["theirs", null]);
    expect(draft.state()).toMatchObject({ look: null, clash: null, saved: true });
  });

  it("starts it again when it was deleted elsewhere while something is typed", async () => {
    const c = core(detail(1, "a"));
    const draft = createPlaceDraft(c.now(), c.deps);
    draft.set(content("ab"));
    c.set(null);
    expect(await draft.flush()).toBe(true);
    expect(c.asked).toEqual(["draft ab from 1", "start ab"]);
  });

  it("keeps what is typed when the background service doesn't answer, and says why", async () => {
    const c = core(detail(1, "a"));
    const draft = createPlaceDraft(c.now(), { ...c.deps, saveDraft: () => Promise.reject(new Error("gone")) });
    draft.set(content("ab"));
    expect(await draft.flush()).toBe("no answer");
    expect(draft.state()).toMatchObject({ saved: false, failed: "no answer" });
  });

  it("is sent when the editor goes, and not after Don't save", async () => {
    const c = core(detail(1, "a"));
    const kept = createPlaceDraft(c.now(), c.deps);
    kept.set(content("ab"));
    kept.stop(true);
    await vi.advanceTimersByTimeAsync(0);
    expect(c.now()?.draft?.html).toBe("ab");
    const left = createPlaceDraft(c.now(), c.deps);
    left.set(content("abc"));
    left.stop(false);
    await vi.advanceTimersByTimeAsync(400);
    expect(c.now()?.draft?.html).toBe("ab");
  });
});
