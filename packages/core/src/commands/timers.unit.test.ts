/**
 * The timer runner's time-of-day and one-off timers (gap fixes 2026-12-22, S-17-timers), with a
 * fake clock and schedule. Dates are made with the local Date constructor, as the runner reads them.
 */
import { ruleSchema } from "@showsteward/protocol";
import { describe, expect, it } from "vitest";
import { silentLogger } from "../ports/index.js";
import { createFakeTime } from "../twitch-fake/index.js";
import { createTimerRunner, nextClockTime } from "./timers.js";

describe("timers at a time of day or date (S-17-timers)", () => {
  it("works out the next time across a month's end, and none with no matching day or for a date gone by", () => {
    const from = new Date(2027, 0, 31, 22, 0).getTime();
    const timer = { intervalSeconds: 600, atStreamStart: false, startDelaySeconds: 0, time: "07:05" };
    expect(nextClockTime({ ...timer, mode: "daily", days: [0, 1, 2, 3, 4, 5, 6] }, from)).toBe(new Date(2027, 1, 1, 7, 5).getTime());
    expect(nextClockTime({ ...timer, mode: "daily", days: [] }, from)).toBeNull();
    expect(nextClockTime({ ...timer, mode: "once", date: "2027-01-31" }, from)).toBeNull();
  });

  it("go off on time though the PC slept since, as its own timers stand still while it does", async () => {
    const time = createFakeTime(new Date(2027, 0, 4, 9, 0).getTime());
    let slept = 0;
    const clock = { now: () => new Date(time.clock.now().getTime() + slept) };
    const timer = { intervalSeconds: 600, mode: "daily", time: "19:30", days: [0, 1, 2, 3, 4, 5, 6] };
    const rule = ruleSchema.parse({ id: "evening", name: "evening", kind: "custom", triggers: [{ event: "timer.fired", timer }] });
    const fired: number[] = [];
    const bus = { publish: () => (fired.push(clock.now().getTime()), { ok: true }), subscribe: () => () => undefined };
    createTimerRunner({ rules: { list: () => [rule] }, bus: bus as never, logger: silentLogger, clock, schedule: time.schedule }).start();
    slept = 5 * 60 * 60_000;
    await time.advance(8 * 60 * 60_000); // 22:00 by the clock
    expect(fired).toEqual([new Date(2027, 0, 4, 19, 30).getTime()]);
  });
});
