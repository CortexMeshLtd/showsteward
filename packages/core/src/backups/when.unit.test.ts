import { backupScheduleSchema, type BackupSchedule } from "@showsteward/protocol";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { gapMs, lastDueAt, needsAttention, nextDueAt, owedAtStart } from "./when.js";

// The UK's clocks: BST began 29 March 2026 at 01:00 GMT, ends 25 October 2026 at 02:00 BST.
let tz: string | undefined;
beforeAll(() => {
  tz = process.env.TZ;
  process.env.TZ = "Europe/London";
});
afterAll(() => {
  if (tz === undefined) delete process.env.TZ;
  else process.env.TZ = tz;
});

const schedule = (s: Partial<BackupSchedule> = {}): BackupSchedule => backupScheduleSchema.parse({ on: true, ...s });
const local = (y: number, m: number, d: number, h = 0, mi = 0): Date => new Date(y, m - 1, d, h, mi);
const iso = (d: Date | null): string | null => d?.toISOString() ?? null;

describe("when a scheduled backup is due", () => {
  it("runs in UK time: the zone really is London here", () => {
    expect(local(2026, 7, 1, 12).toISOString()).toBe("2026-07-01T11:00:00.000Z");
    expect(local(2026, 12, 1, 12).toISOString()).toBe("2026-12-01T12:00:00.000Z");
  });

  it("daily: the next time at or after now, today or tomorrow", () => {
    const s = schedule({ when: "daily", time: "04:00" });
    expect(nextDueAt(s, local(2026, 12, 22, 3, 59))).toEqual(local(2026, 12, 22, 4));
    expect(nextDueAt(s, local(2026, 12, 22, 4, 0))).toEqual(local(2026, 12, 22, 4));
    expect(nextDueAt(s, local(2026, 12, 22, 4, 1))).toEqual(local(2026, 12, 22 + 1, 4));
    // Over the year's end.
    expect(nextDueAt(s, local(2026, 12, 31, 23))).toEqual(local(2027, 1, 1, 4));
    expect(lastDueAt(s, local(2026, 12, 22, 3))).toEqual(local(2026, 12, 21, 4));
  });

  it("weekly: on its day at its time", () => {
    // 22 December 2026 is a Tuesday.
    const s = schedule({ when: "weekly", day: "monday", time: "04:00" });
    expect(nextDueAt(s, local(2026, 12, 22, 10))).toEqual(local(2026, 12, 28, 4));
    expect(nextDueAt(s, local(2026, 12, 21, 3))).toEqual(local(2026, 12, 21, 4));
    expect(nextDueAt(s, local(2026, 12, 21, 5))).toEqual(local(2026, 12, 28, 4));
    expect(nextDueAt(schedule({ when: "weekly", day: "sunday", time: "23:30" }), local(2026, 12, 22))).toEqual(local(2026, 12, 27, 23, 30));
    expect(lastDueAt(s, local(2026, 12, 22, 10))).toEqual(local(2026, 12, 21, 4));
  });

  it("after each stream, or switched off: no time", () => {
    expect(nextDueAt(schedule({ when: "after-stream" }), local(2026, 12, 22))).toBeNull();
    expect(nextDueAt(schedule({ when: "daily", on: false }), local(2026, 12, 22))).toBeNull();
  });

  it("keeps 04:00 at 04:00 across both UK clock changes", () => {
    const s = schedule({ when: "daily", time: "04:00" });
    // The night the clocks go forward: 04:00 BST, 23 hours after the day before's 04:00 GMT.
    expect(iso(nextDueAt(s, local(2026, 3, 28, 5)))).toBe("2026-03-29T03:00:00.000Z");
    // The night they go back: 04:00 GMT, 25 hours after.
    expect(iso(nextDueAt(s, local(2026, 10, 24, 5)))).toBe("2026-10-25T04:00:00.000Z");
    const weekly = schedule({ when: "weekly", day: "sunday", time: "04:00" });
    expect(iso(nextDueAt(weekly, new Date("2026-03-22T05:00:00Z")))).toBe("2026-03-29T03:00:00.000Z");
    // 01:30 doesn't exist on 29 March: it runs an hour on, at 02:30 BST, and never twice.
    const early = schedule({ when: "daily", time: "01:30" });
    expect(iso(nextDueAt(early, new Date("2026-03-29T00:00:00Z")))).toBe("2026-03-29T01:30:00.000Z");
    expect(local(2026, 3, 29, 1, 30).getHours()).toBe(2);
    // 01:30 happens twice on 25 October: it runs at the first.
    expect(iso(nextDueAt(early, new Date("2026-10-24T23:00:00Z")))).toBe("2026-10-25T00:30:00.000Z");
    expect(iso(nextDueAt(early, new Date("2026-10-25T00:31:00Z")))).toBe("2026-10-26T01:30:00.000Z");
  });
});

describe("runs owed at start, and Home's Needs attention", () => {
  it("is owed when a time passed while closed, or a run was noted as owed", () => {
    const s = schedule({ when: "daily", time: "04:00", last: null, lastGoodAt: local(2026, 12, 21, 4, 1).toISOString() });
    // Closed at night, opened after 04:00: owed.
    expect(owedAtStart(s, local(2026, 12, 22, 9))).toBe(true);
    // Opened before 04:00: the last run was after the last due time.
    expect(owedAtStart(s, local(2026, 12, 22, 3))).toBe(false);
    // However many were missed, it's one run (just "owed").
    expect(owedAtStart(s, local(2026, 12, 29, 9))).toBe(true);
    // A failed run at 04:00 counts as the run for that time (Try again or the next time takes it from there).
    const failed = schedule({
      ...s,
      last: { at: local(2026, 12, 22, 4).toISOString(), ok: false, name: null, bytes: null, locked: false, reason: "x", code: "no-room" },
    });
    expect(owedAtStart(failed, local(2026, 12, 22, 9))).toBe(false);
    // After each stream: owed only when a stream ended without one.
    expect(owedAtStart(schedule({ when: "after-stream" }), local(2026, 12, 22, 9))).toBe(false);
    expect(owedAtStart(schedule({ when: "after-stream", owedSince: local(2026, 12, 21, 23).toISOString() }), local(2026, 12, 22, 9))).toBe(true);
    // Never run: from when it was switched on.
    expect(owedAtStart(schedule({ when: "daily", time: "04:00" }), local(2026, 12, 22, 9))).toBe(false);
    expect(owedAtStart(schedule({ when: "daily", time: "04:00" }), local(2026, 12, 22, 9), local(2026, 12, 21, 20))).toBe(true);
    expect(owedAtStart(schedule({ when: "daily", time: "04:00" }), local(2026, 12, 22, 9), local(2026, 12, 22, 8).toISOString())).toBe(false);
    expect(owedAtStart(schedule({ ...s, on: false, owedSince: "2026-12-21T00:00:00Z" }), local(2026, 12, 22, 9))).toBe(false);
  });

  it("needs attention after two missed in a row, or twice the gap without a good one", () => {
    expect(gapMs({ when: "daily" })).toBe(24 * 3600_000);
    expect(gapMs({ when: "weekly" })).toBe(7 * 24 * 3600_000);
    expect(gapMs({ when: "after-stream" })).toBe(7 * 24 * 3600_000);
    const now = local(2026, 12, 22, 12);
    expect(needsAttention(schedule({ failuresInRow: 1, lastGoodAt: now.toISOString() }), now)).toBe(false);
    expect(needsAttention(schedule({ failuresInRow: 2, lastGoodAt: now.toISOString() }), now)).toBe(true);
    const daysAgo = (d: number): string => new Date(now.getTime() - d * 24 * 3600_000).toISOString();
    expect(needsAttention(schedule({ when: "after-stream", lastGoodAt: daysAgo(13) }), now)).toBe(false);
    expect(needsAttention(schedule({ when: "after-stream", lastGoodAt: daysAgo(15) }), now)).toBe(true);
    expect(needsAttention(schedule({ when: "daily", lastGoodAt: daysAgo(1.5) }), now)).toBe(false);
    expect(needsAttention(schedule({ when: "daily", lastGoodAt: daysAgo(2.5) }), now)).toBe(true);
    // Never made one: counted from when it was switched on.
    expect(needsAttention(schedule({ when: "weekly" }), now)).toBe(false);
    expect(needsAttention(schedule({ when: "weekly" }), now, daysAgo(15))).toBe(true);
    expect(needsAttention(schedule({ when: "weekly", on: false, failuresInRow: 5 }), now)).toBe(false);
  });
});
