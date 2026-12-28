import { describe, expect, it } from "vitest";
import { createToastQueue, type Timers, type ToastState } from "./toast-queue.js";

/** A manual clock: advance(ms) fires whatever falls due. */
function fakeTimers(): Timers & { advance(ms: number): void } {
  let now = 0;
  let next = 1;
  const pending = new Map<number, { at: number; run: () => void }>();
  return {
    now: () => now,
    set(run, ms) {
      const id = next++;
      pending.set(id, { at: now + ms, run });
      return id;
    },
    clear: (handle) => void pending.delete(handle as number),
    advance(ms) {
      const until = now + ms;
      for (;;) {
        const due = [...pending.entries()].filter(([, t]) => t.at <= until).sort((a, b) => a[1].at - b[1].at)[0];
        if (!due) break;
        pending.delete(due[0]);
        now = due[1].at;
        due[1].run();
      }
      now = until;
    },
  };
}

function setup() {
  const timers = fakeTimers();
  let last: ToastState = { visible: [], folded: 0, expanded: false };
  const queue = createToastQueue({ timers, onChange: (s) => (last = s) });
  const titles = (): string[] => last.visible.map((t) => t.title);
  return { timers, queue, titles, state: () => last };
}

describe("toast queue", () => {
  it("removes each kind after its own time, and keeps problems until dismissed", () => {
    const { timers, queue, titles } = setup();
    queue.push({ kind: "done", title: "done" });
    queue.push({ kind: "info", title: "info" });
    queue.push({ kind: "warning", title: "warning" });
    const problem = queue.push({ kind: "problem", title: "problem" });
    queue.expand(); // one more than are shown
    expect(titles()).toEqual(["done", "info", "warning", "problem"]);
    timers.advance(3_000);
    expect(titles()).toEqual(["info", "warning", "problem"]);
    timers.advance(3_000);
    expect(titles()).toEqual(["warning", "problem"]);
    timers.advance(3_999);
    expect(titles()).toEqual(["warning", "problem"]);
    timers.advance(1);
    expect(titles()).toEqual(["problem"]);
    timers.advance(60_000);
    expect(titles()).toEqual(["problem"]);
    queue.dismiss(problem);
    expect(titles()).toEqual([]);
  });

  it("gives a problem a time where the window asks for one (the dashboard, AUD-2), and the pointer still holds it", () => {
    const timers = fakeTimers();
    let last: ToastState = { visible: [], folded: 0, expanded: false };
    const queue = createToastQueue({ timers, onChange: (s) => (last = s), problemLifetimeMs: 30_000 });
    queue.push({ kind: "problem", title: "problem" });
    timers.advance(20_000);
    queue.pause();
    timers.advance(60_000);
    expect(last.visible.map((t) => t.title)).toEqual(["problem"]);
    queue.resume();
    timers.advance(10_000);
    expect(last.visible).toEqual([]);
  });

  it("says when each has gone, timed out or closed, once", () => {
    const { timers, queue } = setup();
    const gone: string[] = [];
    queue.push({ kind: "info", title: "Timed out", lifetimeMs: 30_000, onClose: () => gone.push("Timed out") });
    const closed = queue.push({ kind: "info", title: "Closed", lifetimeMs: 30_000, onClose: () => gone.push("Closed") });
    queue.dismiss(closed);
    queue.dismiss(closed);
    expect(gone).toEqual(["Closed"]);
    timers.advance(30_000);
    expect(gone).toEqual(["Closed", "Timed out"]);
  });

  it("pauses every timer while the pointer is over the toasts", () => {
    const { timers, queue, titles } = setup();
    queue.push({ kind: "done", title: "saved" });
    timers.advance(2_000);
    queue.pause();
    timers.advance(10_000);
    expect(titles()).toEqual(["saved"]);
    queue.resume();
    timers.advance(999);
    expect(titles()).toEqual(["saved"]);
    timers.advance(1);
    expect(titles()).toEqual([]);
  });

  it("shows three at most, newest last, folding the oldest non-problems first", () => {
    const { queue, titles, state } = setup();
    queue.push({ kind: "problem", title: "p1" });
    queue.push({ kind: "info", title: "i1" });
    queue.push({ kind: "info", title: "i2" });
    queue.push({ kind: "info", title: "i3" });
    queue.push({ kind: "done", title: "d1" });
    expect(titles()).toEqual(["p1", "i3", "d1"]);
    expect(state().folded).toBe(2);
    queue.expand();
    expect(titles()).toEqual(["p1", "i1", "i2", "i3", "d1"]);
  });

  it("brings a folded toast back into view when a visible one goes", () => {
    const { timers, queue, titles, state } = setup();
    queue.push({ kind: "warning", title: "w1" });
    queue.push({ kind: "warning", title: "w2" });
    queue.push({ kind: "warning", title: "w3" });
    queue.push({ kind: "done", title: "d1" });
    expect(titles()).toEqual(["w2", "w3", "d1"]);
    timers.advance(3_000);
    expect(titles()).toEqual(["w1", "w2", "w3"]);
    expect(state().folded).toBe(0);
  });
});
