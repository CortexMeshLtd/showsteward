/**
 * The hype train bar (O-19, S-O18) from the event bus, and the words its start and end alerts
 * say (O-20).
 */
import type { HypeTrainOnStream, PlayerState, PlayerWidget } from "@showsteward/protocol";
import { describe, expect, it } from "vitest";
import { createEventBus, hypeTrainVariables } from "../engine/index.js";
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
  it("shows the train from its begin, marks a new level, follows a shared train, and goes when it ends", () => {
    const h = setup();
    expect(h.shown()).toBeUndefined();
    h.bus.publish({ type: "twitch.hype_train.begin", source: "twitch", payload: { ...base, level: 1, endsAt: h.now() + 300_000, allTimeHigh: 3 } });
    expect(h.shown()).toMatchObject({ id: "t1", level: 1, progress: 1240, goal: 2000, endsAt: h.now() + 300_000, levelUpAt: null, kind: "regular" });
    // Its own settings stay; only the train is added.
    expect(h.hype.withHypeTrain(overlay).layout.widgets[0]?.props.showTimeLeft).toBe(true);

    h.bus.publish({
      type: "twitch.hype_train.progress",
      source: "twitch",
      payload: { ...base, level: 2, progress: 100, trainType: "golden_kappa", shared: true, sharedWith: ["PixelPaws"], topBits: "Kim" },
    });
    expect(h.shown()).toMatchObject({
      level: 2,
      levelUpAt: h.now(),
      kind: "golden_kappa",
      sharedWith: ["PixelPaws"],
      topBits: "Kim",
      endsAt: h.now() + 300_000,
    });
    // An older progress arriving late is not a step back; a test event is left out.
    h.bus.publish({ type: "twitch.hype_train.progress", source: "twitch", payload: { ...base, level: 1 } });
    h.bus.publish({ type: "twitch.hype_train.progress", source: "test", payload: { ...base, trainId: "test", level: 9 } }, { test: true });
    expect(h.shown()).toMatchObject({ id: "t1", level: 2 });

    h.bus.publish({ type: "twitch.hype_train.end", source: "twitch", payload: { ...base, level: 2, record: false } });
    expect(h.shown()).toBeUndefined();
    // Progress that arrives after the end does not bring it back; the next train shows.
    h.bus.publish({ type: "twitch.hype_train.progress", source: "twitch", payload: { ...base, level: 2, endsAt: h.now() + 200_000 } });
    expect(h.shown()).toBeUndefined();
    h.bus.publish({ type: "twitch.hype_train.begin", source: "twitch", payload: { ...base, trainId: "t2", level: 1, endsAt: h.now() + 300_000 } });
    expect(h.shown()).toMatchObject({ id: "t2" });
    h.hype.clear(); // another channel signed in
    expect(h.shown()).toBeUndefined();
  });

  it("drops a train Twitch never ended a minute after its end time, and runs a 30-second sample for Test in OBS", async () => {
    const h = setup();
    h.bus.publish({ type: "twitch.hype_train.begin", source: "twitch", payload: { ...base, level: 1, endsAt: h.now() + 10_000 } });
    await h.time.advance(69_000);
    expect(h.shown()).toBeDefined();
    await h.time.advance(1_000);
    expect(h.shown()).toBeUndefined();

    expect(h.hype.test()).toEqual({ ok: true, done: "A sample hype train is running on your overlay for 30 seconds" });
    expect(h.shown()).toMatchObject({ test: true, level: 3, levelUpAt: null });
    const before = h.changes();
    await h.time.advance(12_000);
    // The overlay is told of the sample's new level.
    expect(h.changes()).toBe(before + 1);
    expect(h.shown()).toMatchObject({ level: 4, levelUpAt: h.now() });
    await h.time.advance(HYPE_TEST_MS - 12_000);
    expect(h.shown()).toBeUndefined();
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

describe("the hype train alerts' words (O-20)", () => {
  it("says all aboard as it starts, then the level reached and who to thank, or a new record", () => {
    expect(hypeTrainVariables("twitch.hype_train.begin", { level: 1 })).toEqual({
      train: "Hype Train",
      train_big: "All aboard!",
      train_note: "Cheer or sub to fill the bar",
      top: "",
    });
    expect(hypeTrainVariables("twitch.hype_train.end", { level: 4, topBits: "Kim", topSubs: "Lee" })).toEqual({
      train: "Hype Train ended",
      train_big: "Level 4",
      train_note: "thank you Kim, Lee and everyone",
      top: "Kim and Lee",
    });
    expect(hypeTrainVariables("twitch.hype_train.end", { level: 6, topBits: "Kim", topSubs: "Kim", record: true })).toMatchObject({
      train: "New Hype Train record",
      train_note: "the best this channel has had",
      top: "Kim",
    });
  });
});
