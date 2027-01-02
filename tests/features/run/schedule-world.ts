/** My schedule on Twitch: what is on it there, as Twitch's own site shows it, and what of it Twitch won't do. */
import { createFakeSchedule, type FakeSchedule, type FakeStream } from "../../../packages/core/src/twitch-fake/index.js";
import { systemClock } from "../../../packages/core/src/ports/index.js";
import type { World } from "./world.js";

const WEEK = 7 * 24 * 3_600_000;

export class ScheduleWorld {
  readonly it: FakeSchedule;
  /** Where "every day until then" of a table ends. */
  until = 0;
  constructor(private readonly world: World) {
    this.it = createFakeSchedule(world.twitch, systemClock);
  }
  /** Every one there is, a weekly one as its next. */
  streams(): (FakeStream & { next: number })[] {
    const now = this.world.time.now();
    return this.it.streams
      .map((one) => {
        let next = one.startsAt;
        // By the week; no scenario goes over a change of the clocks.
        while (one.weekly && next + one.minutes * 60_000 <= now) next += WEEK;
        return { ...one, next };
      })
      .sort((a, b) => a.next - b.next);
  }
}
