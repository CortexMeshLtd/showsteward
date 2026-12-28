/**
 * The timer runner's time-of-day and one-off timers (gap fixes 2026-12-22, S-17-timers), with a
 * fake clock and schedule. Dates are made with the local Date constructor, as the runner reads them.
 */
import { ruleSchema, type Rule } from "@showsteward/protocol";
import { describe, expect, it } from "vitest";
import { silentLogger } from "../ports/index.js";
import { createFakeTime } from "../twitch-fake/index.js";
import { createTimerRunner, nextClockTime } from "./timers.js";

const HOUR = 60 * 60_000;
const DAY = 24 * HOUR;

function setup(start: number, timers: Record<string, unknown>) {
  const time = createFakeTime(start);
  let slept = 0;
  const clock = { now: () => new Date(time.clock.now().getTime() + slept) };
  let rules: Rule[] = Object.entries(timers).map(([id, timer]) =>
    ruleSchema.parse({ id, name: id, kind: "custom", triggers: [{ event: "timer.fired", timer }] }),
  );
  const fired: { id: string; at: number }[] = [];
  const bus = {
    publish(event: { payload: unknown }) {
      fired.push({ id: (event.payload as { timerId: string }).timerId, at: clock.now().getTime() });
      return { ok: true as const, event: event as never };
    },
    subscribe: () => () => undefined,
  };
  const runner = createTimerRunner({ rules: { list: () => rules }, bus: bus as never, logger: silentLogger, clock, schedule: time.schedule });
  runner.start();
  const set = (next: Record<string, unknown>): void => {
    rules = Object.entries(next).map(([id, timer]) => ruleSchema.parse({ id, name: id, kind: "custom", triggers: [{ event: "timer.fired", timer }] }));
    runner.refresh();
  };
  /** The PC sleeps: its clock goes on, and the timers don't. */
  const sleep = (ms: number): void => void (slept += ms);
  return { time, runner, fired, set, sleep };
}

describe("timers at a time of day or date (S-17-timers)", () => {
  it("run at the time on the chosen days only, by the PC's clock", async () => {
    // Monday 4 January 2027, 09:00 local.
    const start = new Date(2027, 0, 4, 9, 0).getTime();
    const { time, runner, fired } = setup(start, {
      weekdays: { intervalSeconds: 600, mode: "daily", time: "19:30", days: [1, 2, 3, 4, 5] },
      every: { intervalSeconds: 3600 },
    });
    expect(runner.nextAt("weekdays")).toBe(new Date(2027, 0, 4, 19, 30).getTime());
    await time.advance(7 * DAY + 12 * HOUR);
    const days = fired.filter((f) => f.id === "weekdays").map((f) => new Date(f.at));
    expect(days.map((d) => [d.getDate(), d.getHours(), d.getMinutes()])).toEqual([
      [4, 19, 30],
      [5, 19, 30],
      [6, 19, 30],
      [7, 19, 30],
      [8, 19, 30],
      [11, 19, 30],
    ]);
    // The interval timer carries on beside it.
    expect(fired.filter((f) => f.id === "every")).toHaveLength(7 * 24 + 12);
    expect(runner.nextAt("weekdays")).toBe(new Date(2027, 0, 12, 19, 30).getTime());
  });

  it("look at the clock at least hourly, so they run on time after the PC slept, and not at all when more than 5 minutes late", async () => {
    const start = new Date(2027, 0, 4, 9, 0).getTime();
    const { time, runner, fired, sleep } = setup(start, { evening: { intervalSeconds: 600, mode: "daily", time: "19:30", days: [0, 1, 2, 3, 4, 5, 6] } });
    sleep(5 * HOUR);
    await time.advance(8 * HOUR); // 22:00 by the clock
    expect(fired.map((f) => f.at)).toEqual([new Date(2027, 0, 4, 19, 30).getTime()]);
    // Asleep from 19:00 to 19:40 the next day.
    await time.advance(21 * HOUR);
    sleep(40 * 60_000);
    await time.advance(HOUR);
    expect(fired).toHaveLength(1);
    expect(runner.nextAt("evening")).toBe(new Date(2027, 0, 6, 19, 30).getTime());
  });

  it("run a one-off once, never one in the past, and follow a change of time", async () => {
    const start = new Date(2027, 0, 4, 9, 0).getTime();
    const { time, runner, fired, set } = setup(start, {
      once: { intervalSeconds: 600, mode: "once", time: "20:00", date: "2027-01-06" },
      past: { intervalSeconds: 600, mode: "once", time: "08:00", date: "2027-01-04" },
    });
    expect(runner.nextAt("past")).toBeNull();
    set({
      once: { intervalSeconds: 600, mode: "once", time: "21:15", date: "2027-01-06" },
      past: { intervalSeconds: 600, mode: "once", time: "08:00", date: "2027-01-04" },
    });
    expect(runner.nextAt("once")).toBe(new Date(2027, 0, 6, 21, 15).getTime());
    await time.advance(10 * DAY);
    expect(fired.map((f) => [f.id, new Date(f.at).getHours(), new Date(f.at).getMinutes()])).toEqual([["once", 21, 15]]);
    expect(runner.nextAt("once")).toBeNull();
    // A restart or recheck (timed messages' "Post it now" and skip) does not move a clock timer.
    runner.restart("once");
    runner.recheck("once");
    expect(runner.count()).toBe(0);
  });

  it("works out the next time across a month's end and with no matching day", () => {
    const from = new Date(2027, 0, 31, 22, 0).getTime();
    expect(
      nextClockTime({ intervalSeconds: 600, atStreamStart: false, startDelaySeconds: 0, mode: "daily", time: "07:05", days: [0, 1, 2, 3, 4, 5, 6] }, from),
    ).toBe(new Date(2027, 1, 1, 7, 5).getTime());
    expect(nextClockTime({ intervalSeconds: 600, atStreamStart: false, startDelaySeconds: 0, mode: "daily", time: "07:05", days: [] }, from)).toBeNull();
    expect(nextClockTime({ intervalSeconds: 600, atStreamStart: false, startDelaySeconds: 0 }, from)).toBeNull();
  });
});
