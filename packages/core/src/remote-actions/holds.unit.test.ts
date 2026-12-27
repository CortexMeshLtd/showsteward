/**
 * Held controls (holds.ts): each client's hold is its own, and ends when it is let go, when the client
 * goes, or after the limit if nobody renews it; always once, saying which.
 */
import { describe, expect, it } from "vitest";
import { createHolds } from "./holds.js";

describe("holds", () => {
  it("ends once, with why: let go, gone, or too long without being renewed", () => {
    const timers = new Set<() => void>();
    const holds = createHolds({
      setTimer: (fn) => {
        timers.add(fn);
        return () => timers.delete(fn);
      },
    });
    const log: string[] = [];
    const hold = (client: string) =>
      holds.down("lower", client, { begin: () => void log.push(`${client} begins`), end: (why) => void log.push(`${client} ${why}`) });

    expect(hold("phone")).toBe(true);
    expect(hold("deck")).toBe(true);
    expect(holds.up("lower", "phone")).toBe(true);
    expect(holds.up("lower", "phone")).toBe(false);
    expect(holds.held("lower")).toBe(true);
    holds.clientGone("deck");
    expect(holds.held("lower")).toBe(false);

    hold("loupedeck");
    const first = [...timers][0]!;
    // Pressed again while held: the same hold, with its time starting over.
    expect(hold("loupedeck")).toBe(false);
    expect(timers.has(first)).toBe(false);
    for (const fn of [...timers]) fn();
    expect(holds.held("lower")).toBe(false);
    expect(log).toEqual(["phone begins", "deck begins", "phone let-go", "deck gone", "loupedeck begins", "loupedeck too-long"]);
  });
});
