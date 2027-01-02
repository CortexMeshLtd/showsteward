import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { type Notice, type QueueState, type StreamEvent } from "@showsteward/protocol";
import type { BusListener, DeliveryMeta } from "../engine/index.js";
import { silentLogger } from "../ports/index.js";
import { createMemoryFileSystem, createSettings, defineArea } from "../settings/index.js";
import { guidanceArea, notificationsArea } from "./area.js";
import { alertWords, createNotifications, eventNotice } from "./notifications.js";
import { createStartupReport } from "./startup.js";

const ROOT = join("/", "fake", "settings");
const doc = (schemaVersion: number, data: unknown): string => JSON.stringify({ schemaVersion, data });

async function setup() {
  const settings = createSettings({
    root: ROOT,
    clock: { now: () => new Date(1_000) },
    logger: silentLogger,
    areas: [notificationsArea, guidanceArea],
    fs: createMemoryFileSystem(),
  });
  await settings.open();
  let listener: BusListener | null = null;
  const sent: Notice[] = [];
  const system: Notice[] = [];
  const timers: { run: () => void; cancelled: boolean }[] = [];
  let id = 0;
  const notifications = createNotifications({
    settings,
    bus: { subscribe: (heard) => ((listener = heard), () => undefined) },
    live: () => false,
    windowOpen: () => true,
    publish: (n) => sent.push(n),
    system: (n) => system.push(n),
    systemGone: () => undefined,
    clock: { now: () => new Date(2_000) },
    logger: silentLogger,
    newId: () => `n${++id}`,
    schedule: (run) => {
      const timer = { run, cancelled: false };
      timers.push(timer);
      return { cancel: () => (timer.cancelled = true) };
    },
  });
  notifications.start();
  const fire = (): void => {
    for (const t of timers.splice(0)) if (!t.cancelled) t.run();
  };
  const hear = (event: StreamEvent, meta: DeliveryMeta): void => void listener?.(event, meta);
  return { notifications, sent, system, fire, hear };
}

describe("notifications (X-08)", () => {
  it("counts one month and one gifted sub as one, and more as more", () => {
    const words = (type: string, payload: object): string[] => {
      const notice = eventNotice({ type, payload: { user: { displayName: "Rookwood" }, ...payload } } as unknown as StreamEvent)!;
      return [notice.title, notice.text];
    };
    expect(words("twitch.resub", { months: 1 })).toEqual(["Rookwood subscribed again", "1 month"]);
    expect(words("twitch.resub", { months: 14 })).toEqual(["Rookwood subscribed again", "14 months"]);
    expect(words("twitch.gift.single", {})).toEqual(["Rookwood gifted a sub", ""]);
    expect(words("twitch.gift.batch", { count: 1 })).toEqual(["Rookwood gifted a sub", ""]);
    expect(words("twitch.gift.batch", { count: 5 })).toEqual(["Rookwood gifted subs", "5 gifted"]);
  });

  it("says nothing of the raid alert when there is none, or it is off", () => {
    const lanes = [{ id: "alerts", paused: false, running: [], queued: [{ eventId: "another" }] }];
    expect(alertWords({ lanes } as unknown as QueueState, "raid-1", "The raid alert")).toBe("");
  });

  it("tells of a membership, and of a donation that is late or too small for an alert, but not of one made while ShowSteward was closed", async () => {
    const { sent, hear } = await setup();
    const payload = { provider: "kofi", donorName: "Rookwood", amount: { value: 5, currency: "GBP" }, message: "" };
    for (const quiet of ["alerts", "later", "everything"] as const)
      hear({ id: quiet, type: "donation.received", source: "kofi", timestamp: 0, payload }, { test: false, quiet });
    expect(sent).toHaveLength(2);
    hear({ id: "m", type: "donation.membership", source: "kofi", timestamp: 0, payload: { ...payload, tier: "Gold", first: true } }, { test: false });
    expect(sent).toHaveLength(3);
  });

  it("loses nothing when the streamer signs out just after the connection dropped", async () => {
    const { notifications, sent, fire } = await setup();
    notifications.observeTwitch({ state: "connected" });
    notifications.observeTwitch({ state: "reconnecting" });
    notifications.observeTwitch({ state: "off" }); // signed out within the grace
    fire();
    expect(sent).toEqual([]);
  });

  it("tells of alerts newly held for approval, but not of one answered before it could be told of", async () => {
    const { notifications, sent, fire } = await setup();
    const queue = (ids: string[]): QueueState => ({ lanes: [{ queued: ids.map((jobId) => ({ jobId, awaitingApproval: true })) }] }) as unknown as QueueState;
    notifications.observeQueues(queue(["a"]));
    fire();
    notifications.observeQueues(queue(["a", "b"]));
    notifications.observeQueues(queue(["a", "b", "c"]));
    fire();
    // Answered before it could be told of.
    notifications.observeQueues(queue(["a", "b", "c", "d"]));
    notifications.observeQueues(queue(["a", "b", "c"]));
    fire();
    expect(sent.map((n) => n.title)).toEqual(["An alert is waiting for your approval", "2 alerts are waiting for your approval"]);
    // Marked, so the dashboard can leave out the toast while its own waiting list is on screen.
    expect(sent.map((n) => n.approval)).toEqual([true, true]);
  });
});

describe("a warning (D-45)", () => {
  it("goes to Windows with its sound, also with a window of ShowSteward on screen", async () => {
    const { notifications, sent, system } = await setup();
    notifications.warn("Your microphone has gone silent", "OBS has heard nothing.");
    expect(sent).toMatchObject([{ title: "Your microphone has gone silent", system: true, sound: true, always: true }]);
    expect(system).toEqual([]); // the window sends it, so it isn't there twice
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

  it("isn't asked again once the backup is kept", async () => {
    const { settings, startup } = await damaged();
    expect(startup.report().settled).toBe(false);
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
