/**
 * The hype train bar (O-19, S-O18): a train Twitch never ended, by a timer that runs a millisecond early. The rest is in
 * tests/features/viewers.
 */
import type { HypeTrainOnStream, PlayerState, PlayerWidget } from "@showsteward/protocol";
import { describe, expect, it } from "vitest";
import { createEventBus } from "../engine/index.js";
import { pageState } from "../overlay-fake/index.js";
import { silentLogger } from "../ports/index.js";
import { createFakeTime, endingEarly } from "../twitch-fake/index.js";
import { createHypeTrainBar, HYPE_TEST_MS } from "./index.js";

const bar: PlayerWidget = { id: "bar", type: "hype-train", x: 0, y: 0, width: 860, height: 330, layer: 1, visible: true, props: { showTimeLeft: true } };
const overlay: PlayerState = pageState([bar]);
const base = { trainId: "t1", total: 3000, trainType: "regular", shared: false, progress: 1240, goal: 2000 };

function setup({ earlyTimers = false } = {}) {
  const time = createFakeTime();
  const bus = createEventBus({ clock: time.clock, logger: silentLogger });
  const hype = createHypeTrainBar({ bus, clock: time.clock, schedule: earlyTimers ? endingEarly(time.schedule) : time.schedule, logger: silentLogger });
  const now = () => time.clock.now().getTime();
  const shown = () => hype.withHypeTrain(overlay).layout.widgets[0]?.live?.train as HypeTrainOnStream | undefined;
  let changes = 0;
  /** What the overlay has: it is only given anything when it is told of a change. */
  let given: HypeTrainOnStream | undefined;
  hype.subscribe(() => {
    changes++;
    given = shown();
  });
  hype.start();
  return { time, bus, hype, now, shown, given: () => given, changes: () => changes };
}

describe("the hype train bar (O-19)", () => {
  it("follows the real train only: nothing late, no test and no sample changes it, and it goes a minute after its end time", async () => {
    const h = setup();
    const train = (type: "begin" | "progress", more: object, test = false) =>
      h.bus.publish({ type: `twitch.hype_train.${type}`, source: "twitch", payload: { ...base, ...more } }, { test });
    const endsAt = h.now() + 300_000;
    train("begin", { level: 1, endsAt });
    train("progress", { level: 2 });
    train("progress", { level: 1 });
    train("progress", { trainId: "test", level: 9 }, true);
    h.hype.test();
    expect(h.shown()).toMatchObject({ id: "t1", level: 2, endsAt });
    await h.time.advance(359_999);
    expect(h.given()).toBeDefined();
    await h.time.advance(1);
    expect(h.given()).toBeUndefined();
    // Another channel signs in: this one's train is not theirs.
    train("begin", { trainId: "t2", level: 1 });
    expect(h.given()).toBeDefined();
    h.hype.clear();
    expect(h.given()).toBeUndefined();
  });
});

describe("a timer that ends a millisecond before the clock says so (POLL-EARLY-TIMER)", () => {
  it("still drops a train Twitch never ended, shows a sample's new level, and takes the sample off", async () => {
    const h = setup({ earlyTimers: true });
    h.bus.publish({ type: "twitch.hype_train.begin", source: "twitch", payload: { ...base, level: 1, endsAt: h.now() + 10_000 } });
    expect(h.given()).toBeDefined();
    await h.time.advance(600_000);
    expect(h.given()).toBeUndefined();

    h.hype.test();
    expect(h.given()).toMatchObject({ test: true, level: 3 });
    await h.time.advance(HYPE_TEST_MS - 5_000);
    expect(h.given()).toMatchObject({ test: true, level: 4 });
    await h.time.advance(60_000);
    expect(h.given()).toBeUndefined();
  });
});
