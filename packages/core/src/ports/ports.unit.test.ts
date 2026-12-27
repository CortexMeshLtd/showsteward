/** scheduleAt: what is due by the clock runs once the clock says so, however early its timer ends. */
import { describe, expect, it } from "vitest";
import { createFakeTime, endingEarly } from "../twitch-fake/index.js";
import { scheduleAt } from "./index.js";

describe("scheduleAt", () => {
  it("runs once, never before its time, when each timer ends early", async () => {
    const time = createFakeTime();
    const now = () => time.clock.now().getTime();
    const at = now() + 1_000;
    const ran: number[] = [];
    scheduleAt(endingEarly(time.schedule), now, at, () => ran.push(now()));
    await time.advance(999);
    expect(ran).toEqual([]);
    await time.advance(5_000);
    expect(ran).toEqual([at]);
  });

  it("waits longer than one timer can, and runs at once for a time already past", async () => {
    const time = createFakeTime();
    const now = () => time.clock.now().getTime();
    const day = 24 * 60 * 60_000;
    const asked: number[] = [];
    const ran: string[] = [];
    const schedule: typeof time.schedule = (run, ms) => {
      asked.push(ms);
      return time.schedule(run, ms);
    };
    scheduleAt(schedule, now, now() + 40 * day, () => ran.push("far"));
    scheduleAt(schedule, now, now() - 5, () => ran.push("past"));
    await time.advance(39 * day);
    expect(ran).toEqual(["past"]);
    await time.advance(2 * day);
    expect(ran).toEqual(["past", "far"]);
    expect(Math.max(...asked)).toBeLessThan(2 ** 31);
  });

  it("is cancelled before its first wait ends, and while it waits for the rest", async () => {
    const time = createFakeTime();
    const now = () => time.clock.now().getTime();
    const ran: string[] = [];
    const early = endingEarly(time.schedule);
    scheduleAt(early, now, now() + 1_000, () => ran.push("first"))();
    const second = scheduleAt(early, now, now() + 1_000, () => ran.push("second"));
    await time.advance(999);
    second();
    await time.advance(5_000);
    expect(ran).toEqual([]);
  });
});
