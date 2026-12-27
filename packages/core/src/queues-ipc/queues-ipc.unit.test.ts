/**
 * The Queues screen's methods (S-18, D-20) on the real scheduler and settings, with every params
 * and result checked against the app contract as the IPC server would.
 */
import { appContract, defaultQueueSettings, type AppContract, type MethodName } from "@showsteward/protocol";
import { describe, expect, it } from "vitest";
import { silentLogger } from "../ports/index.js";
import { createScheduler, schedulerArea } from "../scheduler/index.js";
import { createMemoryFileSystem, createSettings } from "../settings/index.js";
import { createQueuesHandlers } from "./queues-ipc.js";

describe("queues methods", () => {
  it("show the lanes, work the controls, and save only the settings sent, applied as the Core applies them", async () => {
    const clock = { now: () => new Date(Date.UTC(2026, 11, 17, 20)) };
    const settings = createSettings({ root: "/s", clock, logger: silentLogger, areas: [schedulerArea], fs: createMemoryFileSystem() });
    await settings.open();
    const scheduler = createScheduler({ clock, logger: silentLogger });
    settings.subscribe(schedulerArea, (value) => scheduler.configure(value)); // as app/core.ts does
    const handlers = createQueuesHandlers({ scheduler, settings, logger: silentLogger });
    const call = async <M extends keyof typeof handlers & MethodName<AppContract>>(method: M, params: unknown): Promise<unknown> => {
      const parsed = appContract.parseParams(method, params);
      if (!parsed.ok) throw new Error(`params refused: ${parsed.error}`);
      const result = await (handlers[method] as (p: unknown) => unknown)(parsed.value);
      const checked = appContract.parseResult(method, result);
      if (!checked.ok) throw new Error(`result refused: ${checked.error}`);
      return checked.value;
    };

    const state = (await call("queues.getState", {})) as { lanes: { id: string; label: string; mode: string | null }[] };
    expect(state.lanes.map((l) => `${l.label}:${l.mode}`)).toEqual([
      "Alerts:one-at-a-time",
      "Full-screen effects:one-at-a-time",
      "Sounds:together",
      "Chat messages:null",
    ]);

    await call("queues.pause", { lane: "alerts" });
    await call("queues.hold", {});
    expect(await call("queues.release", { mode: "summary" })).toEqual({
      lanes: ["alerts", "effects", "sounds", "chat"],
      total: 0,
      byEventType: {},
      test: 0,
      caughtUp: 0,
      summary: null,
      note: null,
    });
    expect(await call("queues.skip", { lane: "alerts" })).toEqual({ skipped: 0 });
    expect(await call("queues.clear", {})).toEqual({ cleared: 0, kept: 0 });
    expect(await call("queues.approve", { jobId: "nope" })).toEqual({ ok: false });
    expect(await call("queues.replay", { jobId: "nope" })).toEqual({ ok: false, reason: "Replaying is not available in this copy of ShowSteward." });

    const saved = await call("queues.saveSettings", { settings: { alertGapMs: 3000, modes: { sounds: "one-at-a-time" } } });
    expect(saved).toEqual({
      ...defaultQueueSettings(),
      alertGapMs: 3000,
      modes: { alerts: "one-at-a-time", effects: "one-at-a-time", sounds: "one-at-a-time" },
    });
    expect(scheduler.settings()).toEqual(saved);
    await expect(call("queues.saveSettings", { settings: { soundsTogether: 0 } })).rejects.toThrow(/params refused/);
    expect(await call("queues.resetSettings", {})).toEqual(defaultQueueSettings());
    expect(await call("queues.getSettings", {})).toEqual(defaultQueueSettings());
  });
});
