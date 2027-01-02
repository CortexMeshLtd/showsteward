import { describe, expect, it, vi } from "vitest";
import { createDrawnBook, whyNotSaved } from "./drawn-book.js";

const drawn = (more: object) => ({ drawn: { hash: "a", state: "shown", ...more } }) as never;

describe("what the previews found out (S-O75)", () => {
  it("doesn't stop a Save of HTML that is only slow", () => {
    expect(whyNotSaved("Goal bar", { ok: true, problems: [] }, { ms: 40, undrawn: null })).toBeNull();
  });

  it("is kept by the version, and told only when it is news", () => {
    const book = createDrawnBook();
    const told = vi.fn();
    book.subscribe(told);
    book.note("goal", null);
    book.note("goal", drawn({}));
    book.note("goal", drawn({ state: "undrawn", why: "beside" }));
    expect([book.of("a"), told.mock.calls.length]).toEqual([null, 0]);
    book.note("goal", drawn({ ms: 2 }));
    book.note("goal", drawn({ ms: 2 }));
    expect([book.of("a"), told.mock.calls.length]).toEqual([{ ms: 2, undrawn: null }, 1]);
    // How it moves comes later, and is news of its own.
    const moves = { fps: 60, still: 60 };
    book.note("goal", drawn({ ms: 2, moves }));
    expect([book.of("a"), told.mock.calls.length]).toEqual([{ ms: 2, moves, undrawn: null }, 2]);
    // An alert's isn't known before it has been tried as every kind of alert.
    book.note("alert", drawn({ hash: "b", ms: 2 }));
    expect(book.of("b")).toBeNull();
    book.note("alert", drawn({ hash: "b", ms: 2, alerts: { done: true, stuck: null, blank: [] } }));
    expect(book.of("b")).toEqual({ ms: 2, undrawn: null });
  });
});
