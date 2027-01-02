import { type QueueState } from "@showsteward/protocol";
import { describe, expect, it } from "vitest";
import { createEventBus } from "../engine/index.js";
import { createRehearsal } from "../rehearsal/index.js";
import { createFakeTime } from "../obs/testing.js";
import { silentLogger } from "../ports/index.js";
import { createMemoryFileSystem, createSettings, type SettingsFileSystem } from "../settings/index.js";
import { createOverlayEvents, EVENT_LIST_ALERT_WAIT_MS, overlayEventsArea } from "./event-list.js";
import type { PlayOutcome } from "../scheduler/index.js";
import { createStreamTops, streamTopsArea } from "./stream-tops.js";

const viewer = (id: string, name = id) => ({ id, login: name.toLowerCase(), displayName: name });

/** A stand-in Alerts lane: the test says what is running, waiting and done. */
function fakeQueue() {
  const listeners = new Set<(s: QueueState) => void>();
  const lane = {
    id: "alerts",
    running: [] as { eventId: string }[],
    queued: [] as { eventId: string }[],
    recent: [] as { eventId: string; outcome: string }[],
  };
  const state = () => ({ at: 0, stopped: false, live: true, lanes: [lane] }) as unknown as QueueState;
  const outcomes = new Set<(o: PlayOutcome) => void>();
  return {
    lane,
    state,
    onOutcome: (l: (o: PlayOutcome) => void) => (outcomes.add(l), () => void outcomes.delete(l)),
    /** An alert's play ended, as the scheduler says it. */
    end: (eventId: string, outcome: PlayOutcome["outcome"], ran = false) =>
      outcomes.forEach((l) => l({ lane: "alerts", eventId, eventType: "twitch.follow", test: false, outcome, ran })),
    subscribe: (l: (s: QueueState) => void) => (listeners.add(l), () => void listeners.delete(l)),
    tell: () => listeners.forEach((l) => l(state())),
  };
}

async function setup(fs: SettingsFileSystem = createMemoryFileSystem()) {
  const time = createFakeTime();
  const settings = createSettings({ root: "/data/settings", clock: time.clock, logger: silentLogger, areas: [overlayEventsArea, streamTopsArea], fs });
  await settings.open();
  const bus = createEventBus({ clock: time.clock, logger: silentLogger });
  const queue = fakeQueue();
  const rehearsal = createRehearsal();
  const events = createOverlayEvents({ settings, bus, queue, rehearsal, clock: time.clock, schedule: time.schedule, logger: silentLogger });
  const tops = createStreamTops({ settings, bus, rehearsal, clock: time.clock, logger: silentLogger });
  events.start();
  tops.start();
  return { time, settings, bus, queue, events, tops, fs, rehearsal };
}

describe("the event list and the tops: a donation that came late", () => {
  it("is in both at once, in its own place by time, though its alert still waits", async () => {
    const { time, bus, events, tops } = await setup();
    const now = () => time.clock.now().getTime();
    const give = (id: string, donorName: string, timestamp: number, quiet?: "later" | "everything" | "alerts") =>
      bus.publish(
        {
          id,
          type: "donation.received",
          source: "kofi",
          timestamp,
          payload: { provider: "kofi", donorName, amount: { value: 5, currency: "GBP" }, message: "" },
        },
        quiet ? { quiet } : {},
      );
    give("1", "First", now());
    await time.advance(600_000);
    give("2", "Live", now());
    await time.advance(5_000);
    give("3", "Late", now() - 300_000, "later");
    give("3", "Late", now() - 300_000, "later");
    expect(events.values().items.map((e) => e.name)).toEqual(["Live", "Late", "First"]);
    expect(tops.variables().top_donation).toBe("First (£5.00)");
    expect(Object.keys(tops.values().donors)).toContain("late");
    give("4", "Closed", now() - 3_600_000, "everything");
    give("5", "Small", now() - 240_000, "alerts");
    await time.advance(5_000);
    expect(events.values().items.map((e) => e.name)).toEqual(["Live", "Small", "Late", "First", "Closed"]);
  });
});

it("the event list never has an event whose alert was dismissed", async () => {
  const { time, bus, queue, events } = await setup();
  const sent = bus.publish({ type: "twitch.raid", source: "twitch", payload: { user: viewer("3", "Oak"), viewers: 12 } });
  const raid = { eventId: sent.ok ? sent.value.id : "" };
  queue.lane.queued = [raid];
  await time.advance(EVENT_LIST_ALERT_WAIT_MS);
  queue.lane.queued = [];
  queue.lane.recent.push({ ...raid, outcome: "dropped" });
  queue.tell();
  await time.advance(60_000);
  expect(events.values().items).toEqual([]);
});

describe("the event list when many alerts end at once", () => {
  it("settles every one of them: in for a catch-up or a play cut short, out for a cleared queue, and in once another rule's alert plays", async () => {
    const h = await setup();
    const follow = (name: string) => {
      const r = h.bus.publish({ type: "twitch.follow", source: "twitch", payload: { user: viewer(name, name) } });
      if (!r.ok) throw new Error("not published");
      h.queue.lane.queued.push({ eventId: r.value.id });
      return r.value.id;
    };
    const caught = Array.from({ length: 30 }, (_, i) => follow(`C${i}`));
    const cleared = Array.from({ length: 5 }, (_, i) => follow(`X${i}`));
    const twice = follow("Twice");
    await h.time.advance(EVENT_LIST_ALERT_WAIT_MS);
    h.queue.lane.queued = [{ eventId: twice }];
    for (const id of caught) h.queue.end(id, "caught-up");
    for (const id of cleared) h.queue.end(id, "dropped");
    h.queue.end(twice, "dropped"); // its other alert still waits
    h.queue.tell();
    await h.time.advance(0);
    expect(
      h.events
        .values()
        .items.map((e) => e.name)
        .sort(),
    ).toEqual(Array.from({ length: 30 }, (_, i) => `C${i}`).sort());
    h.queue.lane.queued = [];
    h.queue.end(twice, "skipped", true);
    await h.time.advance(0);
    expect(h.events.values().items[0]?.name).toBe("Twice");
  });
});

describe("the event list and the tops during a rehearsal (D-47, REH4-3)", () => {
  it("show the pretend audience while it runs, save only what real people did, and drop the pretend part when it ends", async () => {
    const h = await setup();
    const follow = (id: string, name: string, pretend: boolean) =>
      h.bus.publish({ type: "twitch.follow", source: pretend ? "rehearsal" : "twitch", payload: { user: viewer(id, name) } }, { rehearsal: pretend });
    const give = (donorName: string, value: number, pretend: boolean) =>
      h.bus.publish(
        {
          type: "donation.received",
          source: pretend ? "rehearsal" : "kofi",
          payload: { provider: "kofi", donorName, amount: { value, currency: "GBP" }, message: "" },
        },
        { rehearsal: pretend },
      );
    follow("1", "Rita", false);
    await h.time.advance(EVENT_LIST_ALERT_WAIT_MS);
    h.rehearsal.set(true);
    follow("r1", "pretend_penny", true);
    give("pretend_paul", 50, true);
    // Real people meanwhile.
    follow("2", "RealFollower", false);
    give("RealDonor", 25, false);
    await h.time.advance(EVENT_LIST_ALERT_WAIT_MS);
    // Shown while it runs, the pretend ones with them.
    expect(h.events.values().items.map((e) => e.name)).toEqual(["RealDonor", "RealFollower", "pretend_paul", "pretend_penny", "Rita"]);
    expect(h.tops.leaders()["biggest-donation"]).toEqual({ name: "pretend_paul", amount: "£50.00" });
    // Saved: only what real people did.
    expect(h.settings.get(overlayEventsArea).items.map((e) => e.name)).toEqual(["RealDonor", "RealFollower", "Rita"]);
    expect(Object.keys(h.settings.get(streamTopsArea).donors)).toEqual(["realdonor"]);

    h.rehearsal.set(false);
    await h.time.advance(0);
    expect(h.events.values().items.map((e) => e.name)).toEqual(["RealDonor", "RealFollower", "Rita"]);
    expect(h.tops.leaders()["biggest-donation"]).toEqual({ name: "RealDonor", amount: "£25.00" });
    // A pretend event that comes after the end changes nothing.
    follow("r2", "late", true);
    await h.time.advance(EVENT_LIST_ALERT_WAIT_MS);
    expect(h.events.values().items.map((e) => e.name)).toEqual(["RealDonor", "RealFollower", "Rita"]);
  });
});
