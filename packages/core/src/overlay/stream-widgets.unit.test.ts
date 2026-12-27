import { appContract, drawnProps, type PlayerState, type PlayerWidget, type QueueState } from "@showsteward/protocol";
import { describe, expect, it } from "vitest";
import { createEventBus } from "../engine/index.js";
import { createRehearsal } from "../rehearsal/index.js";
import { createFakeTime } from "../obs/testing.js";
import { silentLogger } from "../ports/index.js";
import { createMemoryFileSystem, createSettings, type SettingsFileSystem } from "../settings/index.js";
import { createEmoteWallAction, hiddenChatNames, withEmoteWallValues } from "./emote-wall.js";
import { createOverlayEvents, EVENT_LIST_ALERT_WAIT_MS, eventListRowOf, overlayEventsArea, withEventListValues } from "./event-list.js";
import type { PlayOutcome } from "../scheduler/index.js";
import { createStreamTops, STREAM_TOPS_UNDO_MS, streamTopsArea, withStreamTops } from "./stream-tops.js";
import { memoryOverlay, pageState } from "../overlay-fake/index.js";
import { createStreamWidgetsHandlers } from "./stream-widgets-ipc.js";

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

const widget = (id: string, type: string, props: Record<string, unknown> = {}): PlayerWidget => ({
  id,
  type,
  x: 0,
  y: 0,
  width: 500,
  height: 300,
  layer: 1,
  visible: true,
  props,
});
const stateWith = (...widgets: PlayerWidget[]): PlayerState => pageState(widgets);
const propsOf = (state: PlayerState, id: string) => {
  const found = state.layout.widgets.find((w) => w.id === id);
  return found && drawnProps(found);
};

describe("the event list's events (O-10)", () => {
  it("joins as each alert starts, never for a dismissed alert or a test, leaves on a ban, and fills each list by its settings", async () => {
    const h = await setup();
    // No alert for a follow: it joins once its rule has had a moment to ask.
    h.bus.publish({ type: "twitch.follow", source: "twitch", payload: { user: viewer("1", "Mossy") } });
    // A cheer whose alert waits behind another.
    const cheer = h.bus.publish({ type: "twitch.cheer", source: "twitch", payload: { user: viewer("2", "Wren"), bits: 500, message: "" } });
    // A raid whose alert is held and then dismissed.
    const raid = h.bus.publish({ type: "twitch.raid", source: "twitch", payload: { user: viewer("3", "Oak"), viewers: 12 } });
    h.bus.publish({ type: "twitch.follow", source: "test", payload: { user: viewer("9", "Tester") } }, { test: true });
    if (!cheer.ok || !raid.ok) throw new Error("not published");
    h.queue.lane.queued.push({ eventId: cheer.value.id }, { eventId: raid.value.id });
    await h.time.advance(EVENT_LIST_ALERT_WAIT_MS);
    expect(h.events.values().items.map((e) => [e.name, e.amount])).toEqual([["Mossy", "followed"]]);

    h.queue.lane.queued = [{ eventId: raid.value.id }];
    h.queue.lane.running.push({ eventId: cheer.value.id });
    h.queue.tell();
    h.queue.lane.queued = [];
    h.queue.lane.recent.push({ eventId: raid.value.id, outcome: "dropped" });
    h.queue.tell();
    await h.time.advance(60_000);
    expect(h.events.values().items.map((e) => [e.kind, e.name, e.amount])).toEqual([
      ["cheer", "Wren", "500 bits"],
      ["follow", "Mossy", "followed"],
    ]);

    h.bus.publish({
      type: "donation.received",
      source: "kofi",
      payload: { provider: "kofi", donorName: "Dee", amount: { value: 5, currency: "GBP" }, message: "a note" },
    });
    await h.time.advance(EVENT_LIST_ALERT_WAIT_MS);
    // A timeout leaves the list alone; a ban takes the viewer's rows off.
    const ban = { user: viewer("2", "Wren"), moderator: null, reason: "", durationSeconds: null };
    h.bus.publish({ type: "twitch.ban", source: "twitch", payload: { ...ban, permanent: false, durationSeconds: 60 } });
    await h.time.advance(0);
    expect(h.events.values().items).toHaveLength(3);
    h.bus.publish({ type: "twitch.ban", source: "twitch", payload: { ...ban, permanent: true } });
    await h.time.advance(0);
    expect(h.events.values().items.map((e) => e.name)).toEqual(["Dee", "Mossy"]);

    // Each list shows its own kinds and count; nothing private reaches the page.
    const state = stateWith(widget("all", "event-list"), widget("money", "event-list", { kinds: ["donation"], count: 1, events: [{ id: "x" }] }));
    const filled = withEventListValues(state, h.events.values());
    expect(propsOf(filled, "all")?.events).toEqual([
      expect.objectContaining({ kind: "donation", name: "Dee", amount: "£5.00" }),
      expect.objectContaining({ kind: "follow", name: "Mossy" }),
    ]);
    expect(propsOf(filled, "money")?.events).toHaveLength(1);
    expect(JSON.stringify(filled)).not.toMatch(/a note|userId/);

    // "Start empty": only events since the stream started; the same one back after a drop changes nothing.
    await h.time.advance(60_000);
    h.bus.publish({ type: "stream.started", source: "twitch", payload: { startedAt: h.time.clock.now().getTime() } });
    await h.time.advance(0);
    const startEmpty = stateWith(widget("fresh", "event-list", { startEmpty: true }));
    expect(propsOf(withEventListValues(startEmpty, h.events.values()), "fresh")?.events).toEqual([]);
    h.bus.publish({ type: "twitch.follow", source: "twitch", payload: { user: viewer("4", "Pip") } });
    await h.time.advance(EVENT_LIST_ALERT_WAIT_MS);
    h.bus.publish({ type: "stream.started", source: "twitch", payload: { startedAt: h.time.clock.now().getTime(), newStream: false } });
    await h.time.advance(0);
    expect(propsOf(withEventListValues(startEmpty, h.events.values()), "fresh")?.events).toEqual([expect.objectContaining({ name: "Pip" })]);

    // Kept through a restart.
    h.events.stop();
    const again = await setup(h.fs);
    expect(again.events.values().items.map((e) => e.name)).toEqual(["Pip", "Dee", "Mossy"]);
  });
});

describe("the event list: what a donor paid for, in an event list row", () => {
  it("says what each payment was for in a few words, under the Donations switch, and never leaves one out for want of a name", () => {
    const row = (type: string, more: object) => {
      const r = eventListRowOf({ type, payload: { provider: "kofi", donorName: "Dee", amount: { value: 12, currency: "GBP" }, message: "a note", ...more } });
      return r && `${r.kind}: ${r.name} ${r.amount}`;
    };
    expect([
      row("donation.received", { donorName: "" }),
      row("donation.membership", { tier: "Gold", first: true }),
      row("donation.membership", { tier: "Gold", first: false }),
      row("donation.shop_order", { items: 2 }),
      row("donation.commission", {}),
      row("donation.commission", { provider: "" }),
    ]).toEqual([
      "donation: Someone £12.00",
      "donation: Dee new member",
      "donation: Dee renewed",
      "donation: Dee £12.00 order",
      "donation: Dee commission",
      null,
    ]);
  });
});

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

describe("Top of the stream (O-13)", () => {
  it("counts this stream's tops, keeps the first of equals, leaves out anonymous gifts and other currencies, and starts again on going live", async () => {
    const h = await setup();
    const cheer = (id: string, name: string, bits: number) =>
      h.bus.publish({ type: "twitch.cheer", source: "twitch", payload: { user: viewer(id, name), bits, message: "" } });
    cheer("1", "Wren", 300);
    await h.time.advance(1000);
    cheer("2", "Oak", 200);
    await h.time.advance(1000);
    cheer("2", "Oak", 100);
    h.bus.publish({ type: "twitch.cheer", source: "twitch", payload: { user: null, bits: 10_000, message: "" } });
    h.bus.publish({ type: "twitch.gift.batch", source: "twitch", payload: { user: viewer("3", "Pip"), tier: 1, count: 5, cumulativeTotal: null } });
    h.bus.publish({ type: "twitch.gift.batch", source: "twitch", payload: { user: null, tier: 1, count: 50, cumulativeTotal: null } });
    h.bus.publish({ type: "twitch.gift.single", source: "twitch", payload: { user: viewer("3", "Pip"), recipient: viewer("5"), tier: 1 } });
    const give = (donorName: string, value: number, currency = "GBP") =>
      h.bus.publish({ type: "donation.received", source: "kofi", payload: { provider: "kofi", donorName, amount: { value, currency }, message: "" } });
    give("Dee", 5);
    give("Bea", 4);
    give("Bea", 3);
    give("Yank", 500, "USD");
    h.bus.publish({ type: "twitch.follow", source: "test", payload: { user: viewer("9") } }, { test: true });
    h.bus.publish({ type: "twitch.cheer", source: "test", payload: { user: viewer("9", "Tester"), bits: 99_999, message: "" } }, { test: true });
    await h.time.advance(0);

    expect(h.tops.leaders()).toEqual({
      // Wren and Oak both have 300: Wren got there first.
      "top-cheerer": { name: "Wren", amount: "300 bits" },
      "top-gifter": { name: "Pip", amount: "6 subs" },
      "biggest-donation": { name: "Dee", amount: "£5.00" },
      "top-donor": { name: "Bea", amount: "£7.00" },
      "biggest-cheer": { name: "Wren", amount: "300 bits" },
      "biggest-raid": null,
    });
    expect(h.tops.variables()).toEqual({ top_cheerer: "Wren (300 bits)", top_gifter: "Pip (6 subs)", top_donation: "Dee (£5.00)" });

    // Filled into the widget and into text widgets that use the values.
    const state = stateWith(
      widget("tops", "stream-tops", { leaders: {} }),
      widget("txt", "text-label", { text: "Top: {top_cheerer}!" }),
      widget("plain", "text-label", { text: "Hi" }),
    );
    const filled = withStreamTops(state, h.tops.values());
    expect(propsOf(filled, "tops")?.leaders).toEqual(h.tops.leaders());
    expect(propsOf(filled, "txt")?.text).toBe("Top: Wren (300 bits)!");
    expect(propsOf(filled, "plain")).toEqual({ text: "Hi" });

    // The same stream back after a drop keeps them; a new one starts them again.
    h.bus.publish({ type: "stream.started", source: "twitch", payload: { startedAt: 1 } });
    await h.time.advance(0);
    const startedAt = h.tops.values().startedAt;
    await h.time.advance(9 * 60_000);
    h.bus.publish({ type: "stream.started", source: "twitch", payload: { startedAt: h.time.clock.now().getTime(), newStream: false } });
    await h.time.advance(0);
    expect(h.tops.values().startedAt).toBe(startedAt);
    expect(h.tops.leaders()["top-cheerer"]).toBeNull();
    h.bus.publish({ type: "twitch.raid", source: "twitch", payload: { user: viewer("7", "Raidy"), viewers: 40 } });
    h.bus.publish({ type: "stream.started", source: "twitch", payload: { startedAt: h.time.clock.now().getTime(), newStream: true, late: true } });
    await h.time.advance(0);
    expect(h.tops.leaders()["biggest-raid"]).toBeNull();
    expect(h.tops.variables().top_donation).toBe("");
  });

  it("starts again by hand, and Undo puts the tops back for a short while (S-O15)", async () => {
    const h = await setup();
    const handlers = createStreamWidgetsHandlers({ events: h.events, tops: h.tops });
    const call = async <M extends keyof typeof handlers>(method: M) => {
      const result = await (handlers[method] as (p: unknown) => unknown)({});
      expect(appContract.spec.methods[method].result.safeParse(result).success).toBe(true);
      return result as Awaited<ReturnType<(typeof handlers)[M]>>;
    };
    h.bus.publish({ type: "twitch.raid", source: "twitch", payload: { user: viewer("7", "Raidy"), viewers: 40 } });
    await h.time.advance(0);
    expect((await call("streamWidgets.state")).tops.leaders["biggest-raid"]).toEqual({ name: "Raidy", amount: "40 raiders" });

    const reset = await call("streamWidgets.resetTops");
    expect(reset.tops).toMatchObject({ startedAt: h.time.clock.now().getTime(), canUndo: true });
    expect(reset.tops.leaders["biggest-raid"]).toBeNull();
    expect((await call("streamWidgets.undoResetTops")).tops.leaders["biggest-raid"]).toEqual({ name: "Raidy", amount: "40 raiders" });

    await call("streamWidgets.resetTops");
    await h.time.advance(STREAM_TOPS_UNDO_MS + 1);
    expect((await call("streamWidgets.state")).tops.canUndo).toBe(false);
    await expect(call("streamWidgets.undoResetTops")).rejects.toThrow(/too late/);
  });
});

describe("the emote wall's hidden names (O-12)", () => {
  it("copies the names every chat box hides, in any layout, into the emote wall, and leaves a layout without one alone", () => {
    const gameplay = stateWith(widget("wall", "emote-wall", { max: 10, hiddenNames: ["old"] }));
    const layouts = [
      { id: "main", name: "Main", widgets: [widget("c1", "chat", { hiddenNames: ["Nightbot", "streamelements"] })] },
      { id: "game", name: "Gameplay", widgets: gameplay.layout.widgets },
      { id: "brb", name: "Breaks", widgets: [widget("c2", "chat", { hiddenNames: ["nightbot", "Fossabot"] })] },
    ];
    const names = () => hiddenChatNames({ layouts });
    expect(propsOf(withEmoteWallValues(gameplay, names), "wall")).toEqual({ max: 10, hiddenNames: ["nightbot", "streamelements", "fossabot"] });
    const none = stateWith(widget("c1", "chat"));
    expect(withEmoteWallValues(none, names)).toBe(none);
  });

  it("turns on and off from a deck button, hotkey or rule, and says so when there is no wall", async () => {
    const overlay = memoryOverlay([widget("wall", "emote-wall", { max: 10 })]);
    const action = createEmoteWallAction(overlay);
    const notes: string[] = [];
    const ctx = (test = false) =>
      ({ signal: new AbortController().signal, test, note: (t: string) => notes.push(t) }) as unknown as Parameters<typeof action.run>[1];
    await action.run(action.parse({}), ctx());
    expect(propsOf(overlay.state(), "wall")).toEqual({ max: 10, on: false });
    await action.run(action.parse({ to: "on" }), ctx(true));
    expect(notes).toEqual(["Test run: would turn the emote wall on"]);
    await action.run(action.parse({ to: "toggle" }), ctx());
    expect(propsOf(overlay.state(), "wall")?.on).toBe(true);
    expect(() => action.parse({ to: "sideways" })).toThrow(/on", "off" or "toggle/);
    overlay.set([]);
    await expect(action.run(action.parse({ to: "on" }), ctx())).rejects.toThrow(/no emote wall/);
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
