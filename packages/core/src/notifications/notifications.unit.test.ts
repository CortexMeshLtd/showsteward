import { join } from "node:path";
import { describe, expect, it } from "vitest";
import {
  chatMessageDisplaySchema,
  DEFAULT_NOTIFICATION_PREFS,
  routeNotice,
  type Notice,
  type ObsWarning,
  type QueueState,
  type StreamEvent,
} from "@showsteward/protocol";
import type { DeliveryMeta, EventBus } from "../engine/index.js";
import { silentLogger } from "../ports/index.js";
import { createMemoryFileSystem, createSettings, defineArea } from "../settings/index.js";
import { guidanceArea, notificationsArea } from "./area.js";
import { alertWords, CONNECTION_GRACE_MS, createNotifications } from "./notifications.js";
import { createStartupReport } from "./startup.js";
import { sampleChatLines } from "./test-lines.js";

const ROOT = join("/", "fake", "settings");
const doc = (schemaVersion: number, data: unknown): string => JSON.stringify({ schemaVersion, data });

async function setup(options: { live?: boolean; windowOpen?: boolean; prefs?: unknown } = {}) {
  const files: Record<string, string> = {};
  if (options.prefs) files[join(ROOT, "notifications.json")] = doc(1, options.prefs);
  const settings = createSettings({
    root: ROOT,
    clock: { now: () => new Date(1_000) },
    logger: silentLogger,
    areas: [notificationsArea, guidanceArea],
    fs: createMemoryFileSystem(files),
  });
  await settings.open();
  const state = { live: options.live ?? false, windowOpen: options.windowOpen ?? true };
  const sent: Notice[] = [];
  const system: Notice[] = [];
  let listener: Parameters<EventBus["subscribe"]>[0] | null = null;
  const timers: { run: () => void; ms: number; cancelled: boolean }[] = [];
  let id = 0;
  const notifications = createNotifications({
    settings,
    bus: {
      subscribe: (fn) => {
        listener = fn;
        return () => (listener = null);
      },
    },
    live: () => state.live,
    windowOpen: () => state.windowOpen,
    publish: (n) => sent.push(n),
    system: (n) => system.push(n),
    clock: { now: () => new Date(2_000) },
    logger: silentLogger,
    newId: () => `n${++id}`,
    schedule: (run, ms) => {
      const timer = { run, ms, cancelled: false };
      timers.push(timer);
      return { cancel: () => (timer.cancelled = true) };
    },
  });
  notifications.start();
  const emit = (type: string, payload: unknown, test = false, quiet?: DeliveryMeta["quiet"]): void =>
    void listener?.({ type, payload } as StreamEvent, { test, ...(quiet ? { quiet } : {}) });
  const fire = (): void => {
    for (const t of timers.splice(0)) if (!t.cancelled) t.run();
  };
  return { notifications, settings, state, sent, system, emit, fire, timers };
}

describe("notifications (X-08)", () => {
  it("routes by the preferences, and lets only problems and connections through while live and quiet", () => {
    expect(routeNotice(DEFAULT_NOTIFICATION_PREFS, "raids", false)).toEqual({ app: true, system: false, sound: true });
    expect(routeNotice(DEFAULT_NOTIFICATION_PREFS, "follows-subs", false)).toBeNull(); // all three off
    expect(routeNotice(DEFAULT_NOTIFICATION_PREFS, "raids", true)).toBeNull();
    expect(routeNotice(DEFAULT_NOTIFICATION_PREFS, "stream-problems", true)).toEqual({ app: true, system: true, sound: true });
    expect(routeNotice({ ...DEFAULT_NOTIFICATION_PREFS, quietWhileLive: false }, "raids", true)).not.toBeNull();
  });

  it("tells of raids and donations in its own words, never of tests, and sends to the system only with no window open", async () => {
    const { sent, system, emit, state } = await setup({
      prefs: { events: { donations: { app: true, system: true, sound: false } } },
    });
    emit("twitch.raid", { user: { displayName: "Rookwood" }, viewers: 34 });
    emit("twitch.raid", { user: { displayName: "Practice" }, viewers: 5 }, true);
    emit("twitch.follow", { user: { displayName: "mossy_owl" } }); // off by default
    expect(sent.map((n) => n.title)).toEqual(["Rookwood is raiding with 34 viewers"]);
    expect(sent[0]).toMatchObject({ event: "raids", app: true, system: false, sound: true });

    const from = (donorName: string, value: number, more: object = {}) => ({
      provider: "kofi",
      donorName,
      amount: { value, currency: "GBP" },
      message: "",
      ...more,
    });
    emit("donation.received", from("Ada", 5, { message: "hi" }));
    expect(sent.at(-1)).toMatchObject({ title: "Ada donated £5.00 on Ko-fi", text: "hi", system: true });
    expect(system).toEqual([]); // the window process sends it while a window is open
    state.windowOpen = false;
    emit("donation.received", from("Bo", 2));
    expect(system.map((n) => n.title)).toEqual(["Bo donated £2.00 on Ko-fi"]);

    // Every payment from a donor, in the same words. One that plays no alert still tells; one from while ShowSteward was closed does not.
    emit("donation.membership", from("Cy", 4, { tier: "Gold", first: true }), false, "alerts");
    emit("donation.shop_order", from("Di", 12, { items: 2 }), false, "everything");
    emit("donation.commission", from("", 30));
    expect(system.slice(1).map((n) => [n.event, n.title])).toEqual([
      ["donations", "Cy became a Gold member on Ko-fi · £4.00"],
      ["donations", "Someone commissioned you on Ko-fi · £30.00"],
    ]);
  });

  it("says what a raid's alert is really doing", () => {
    const item = (eventId: string, more: object = {}) => ({ eventId, awaitingApproval: false, ...more });
    const words = (lane: object) =>
      alertWords({ lanes: [{ id: "alerts", paused: false, running: [], queued: [], ...lane }] } as unknown as QueueState, "raid-1", "The raid alert");
    expect(words({ running: [item("raid-1")] })).toBe("The raid alert is playing now.");
    expect(words({ running: [item("other")], queued: [item("raid-1")] })).toBe("The raid alert plays next.");
    expect(words({ paused: true, queued: [item("raid-1")] })).toBe("The raid alert plays once you resume alerts.");
    expect(words({ queued: [item("raid-1", { awaitingApproval: true })] })).toBe("The raid alert is waiting for your approval.");
    expect(words({})).toBe(""); // no raid alert, or it is off
  });

  it("counts a connection as lost only after the grace, and says it is back only after saying it was lost", async () => {
    const { notifications, sent, fire, timers } = await setup();
    notifications.observeTwitch({ state: "connecting" }); // never connected yet: nothing lost
    expect(timers).toEqual([]);
    notifications.observeTwitch({ state: "connected" });
    notifications.observeTwitch({ state: "reconnecting" });
    expect(timers[0]?.ms).toBe(CONNECTION_GRACE_MS);
    notifications.observeTwitch({ state: "connected" }); // back within the grace: nothing said
    fire();
    expect(sent).toEqual([]);

    notifications.observeTwitch({ state: "reconnecting" });
    fire();
    notifications.observeTwitch({ state: "connected" });
    expect(sent.map((n) => [n.kind, n.title, n.connection])).toEqual([
      ["problem", "Lost the connection to Twitch", "twitch"],
      ["done", "Twitch is connected again", "twitch"],
    ]);
  });

  it("loses nothing when a connection is switched off or signed out", async () => {
    const { notifications, sent, fire } = await setup();
    notifications.observeObs({ status: "connected", warnings: [] });
    notifications.observeObs({ status: "off", warnings: [] });
    fire();
    notifications.observeTwitch({ state: "connected" });
    notifications.observeTwitch({ state: "reconnecting" });
    notifications.observeTwitch({ state: "off" }); // signed out within the grace
    fire();
    notifications.observeObs({ status: "waiting", warnings: [] }); // switched on again, with OBS closed
    fire();
    notifications.observeObs({ status: "connected", warnings: [] });
    expect(sent).toEqual([]);
  });

  it("leaves OBS's warnings to the warnings (D-45), which send theirs to Windows even with a window on screen", async () => {
    const { notifications, sent, system, state } = await setup({
      prefs: {
        ...DEFAULT_NOTIFICATION_PREFS,
        events: { ...DEFAULT_NOTIFICATION_PREFS.events, "stream-problems": { app: false, system: false, sound: false } },
      },
    });
    const drop: ObsWarning = { code: "network-drops", tone: "bad", message: "OBS has dropped 6% of frames." } as ObsWarning;
    notifications.observeObs({ status: "connected", warnings: [drop] });
    expect(sent).toEqual([]);

    notifications.warn("Your microphone has gone silent", "OBS has heard nothing.");
    expect(sent.map((n) => [n.title, n.app, n.system, n.sound, n.always])).toEqual([["Your microphone has gone silent", false, true, true, true]]);
    expect(system).toEqual([]); // the window process sends it while a window is open
    state.windowOpen = false;
    notifications.warn("The disk is filling up", "");
    expect(system.map((n) => n.title)).toEqual(["The disk is filling up"]);
  });

  it("tells of alerts newly held for approval", async () => {
    const { notifications, sent } = await setup();
    const queue = (ids: string[]): QueueState => ({ lanes: [{ queued: ids.map((jobId) => ({ jobId, awaitingApproval: true })) }] }) as unknown as QueueState;
    notifications.observeQueues(queue(["a"]));
    notifications.observeQueues(queue(["a", "b", "c"]));
    expect(sent.map((n) => n.title)).toEqual(["An alert is waiting for your approval", "2 alerts are waiting for your approval"]);
    // Marked, so the dashboard can leave out the toast while its own waiting list is on screen.
    expect(sent.map((n) => n.approval)).toEqual([true, true]);
  });

  it("makes made-up chat lines for D-21's Chat lines test", () => {
    const lines = sampleChatLines(1);
    expect(lines.length).toBe(5);
    for (const line of lines) expect(line.type).toBe("chat.message");
    // A viewer with a role wears Twitch's badge for it, as real chat gives it, so the panel can draw Twitch's picture (Stage 2).
    const displays = lines.map((line) => chatMessageDisplaySchema.parse((line.payload as { display?: unknown }).display));
    expect(displays.map((d) => d.badges)).toEqual([
      undefined,
      [{ setId: "subscriber", id: "0" }],
      [{ setId: "moderator", id: "1" }],
      undefined,
      [{ setId: "vip", id: "1" }],
    ]);
  });
});

describe("start-up report (X-06)", () => {
  const appArea = defineArea<{ volume: number }>({
    name: "app",
    version: 1,
    defaults: { volume: 0.5 },
    parse: (d) => {
      const v = (d as { volume?: unknown }).volume;
      if (typeof v !== "number") throw new Error("bad");
      return { volume: v };
    },
  });
  const damaged = async () => {
    const fs = createMemoryFileSystem({
      [join(ROOT, "app.json")]: '{"schemaVersion": 1, "data": {"vol',
      [join(ROOT, "backups", "app.20261215T231200000Z.rolling.json")]: doc(1, { volume: 0.2 }),
    });
    const settings = createSettings({ root: ROOT, clock: { now: () => new Date(Date.UTC(2026, 11, 17)) }, logger: silentLogger, areas: [appArea], fs });
    await settings.open();
    return { settings, startup: createStartupReport({ settings, logger: silentLogger }) };
  };

  it("lists a part put back from its backup, and keeps it when asked", async () => {
    const { settings, startup } = await damaged();
    const report = startup.report();
    expect(report.settled).toBe(false);
    expect(report.areas).toEqual([
      expect.objectContaining({ area: "app", state: "restored", reason: "the file was cut short or garbled", backupAt: Date.UTC(2026, 11, 15, 23, 12) }),
    ]);
    expect(report.areas[0]?.keptAs).toMatch(/^app\./);
    await startup.choose("keep");
    expect(startup.report().settled).toBe(true);
    expect(settings.get(appArea)).toEqual({ volume: 0.2 });
  });

  it("starts those parts fresh, backing up what they held first", async () => {
    const { settings, startup } = await damaged();
    const after = await startup.choose("fresh");
    expect(after.settled).toBe(true);
    expect(settings.get(appArea)).toEqual({ volume: 0.5 });
    expect(startup.report().areas).toEqual([]);
    expect((await settings.listBackups()).some((b) => b.area === "app" && b.reason === "pre-reset")).toBe(true);
  });
});
