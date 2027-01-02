/** Rehearsal (D-47) with the real running order: packages/core/src/rehearsal/run.ts. */
import { describe, expect, it } from "vitest";
import { countersArea } from "../counters/index.js";
import { createEventBus } from "../engine/index.js";
import { createOverlayLatest, overlayLatestArea, type OverlayLatestDeps } from "../overlay/index.js";
import { silentLogger } from "../ports/index.js";
import type { PlayOutcome } from "../scheduler/index.js";
import { createMemoryFileSystem, createSettings } from "../settings/index.js";
import { createRehearsal, createRehearsalKeeper, createRehearsalRun, rehearsalNowArea, type RehearsalRunDeps } from "../rehearsal/index.js";
import { FRIDAY, MIN, setup as setupShows } from "./shows.harness.js";

type ShowsWorld = Awaited<ReturnType<typeof setupShows>>;

async function setup(options: { leftOver?: { show: string | null; startedAt: number; olderVersion?: boolean }; world?: ShowsWorld } = {}) {
  // A rehearsal never starts or ends the stream: core.ts gives the running order test mode while it runs.
  const world = options.world ?? (await setupShows({ testMode: true }));
  const { time } = world;
  const settings = createSettings({
    root: "/r",
    clock: time.clock,
    logger: silentLogger,
    areas: [rehearsalNowArea, countersArea, overlayLatestArea],
    fs: createMemoryFileSystem(),
    schedule: time.schedule,
  });
  await settings.open();
  await settings.set(overlayLatestArea, { follower: { name: "real_rita" }, donation: null });
  const rehearsal = createRehearsal();
  const bus = createEventBus({ clock: time.clock, logger: silentLogger });
  const heard: { type: string; rehearsal: boolean; payload: unknown }[] = [];
  bus.subscribe((event, meta) => void heard.push({ type: event.type, rehearsal: meta.rehearsal === true, payload: event.payload }));
  // The real latest follower and donation, with a goal bar that counts donations (REH4-3, REH4-13).
  const goal = { props: { counts: "donations", currency: "GBP", current: 10, target: 100 } as Record<string, unknown> };
  const overlay = {
    saved: () => ({ layouts: [{ id: "main", widgets: [{ id: "goal", type: "goal", ...goal }] }] }),
    updateWidget: (_id: string, change: { props: Record<string, unknown> }) => Promise.resolve(void (goal.props = change.props)),
  } as unknown as OverlayLatestDeps["overlay"];
  const latest = createOverlayLatest({ settings, bus, overlay, rehearsal, clock: time.clock, logger: silentLogger });
  latest.start();
  const keeper = createRehearsalKeeper({ settings, areas: [overlayLatestArea], overlay, logger: silentLogger });
  const live = { now: false, listeners: new Set<() => void>() };
  const outcomes = new Set<(o: PlayOutcome) => void>();
  const notes: string[] = [];
  const warnings: string[] = [];
  /** What `stopPretend` was told, and whether the switch was still on then. */
  const stopped: boolean[] = [];
  /** How many of its plays the queues say were still waiting as it ended. */
  const left = { waiting: 0 };
  if (options.leftOver) {
    const { show, startedAt, olderVersion } = options.leftOver;
    // An older ShowSteward took the latest follower down, and saved the pretend one over it.
    const kept = olderVersion
      ? { areas: { "overlay-latest": { follower: { name: "real_rita" }, donation: null } }, counters: [], goals: [] }
      : { areas: {}, counters: [], goals: [] };
    await settings.set(rehearsalNowArea, { running: { startedAt, show, kept } });
    if (olderVersion) await settings.set(overlayLatestArea, { follower: { name: "pretend_penny" }, donation: null });
  }
  const deps: RehearsalRunDeps = {
    rehearsal,
    bus,
    settings,
    keeper,
    shows: world.shows,
    live: () => live.now,
    onLive: (listener) => {
      live.listeners.add(listener);
      return () => void live.listeners.delete(listener);
    },
    alerts: {
      onOutcome: (listener) => {
        outcomes.add(listener);
        return () => void outcomes.delete(listener);
      },
    },
    stopPretend: () => {
      stopped.push(rehearsal.active());
      return left.waiting;
    },
    commands: () => ["!lurk"],
    currency: () => "GBP",
    pretendWarning: (kind) => {
      warnings.push(kind);
      return null;
    },
    note: (text) => void notes.push(text),
    clock: time.clock,
    logger: silentLogger,
    schedule: time.schedule,
    random: () => 0.5,
  };
  const run = createRehearsalRun(deps);
  const stop = run.start();
  await time.settle();
  const goLive = async (): Promise<void> => {
    live.now = true;
    for (const listener of live.listeners) listener();
    await time.settle();
  };
  const alertPlayed = (): void => {
    for (const listener of outcomes) listener({ lane: "alerts", eventId: "e", eventType: "twitch.follow", test: false, outcome: "played", ran: true });
  };
  const real = (type: string, payload: unknown) => bus.publish({ type, source: "twitch", payload });
  return {
    ...world,
    showNotes: world.notes,
    bus,
    settings,
    rehearsal,
    run,
    stop,
    heard,
    notes,
    warnings,
    goLive,
    alertPlayed,
    live,
    latest,
    goal,
    stopped,
    left,
    real,
  };
}

describe("a rehearsal", () => {
  it("doesn't begin, and leaves the show alone, when a real show is started while it is beginning", async () => {
    const t = await setup();
    const beginning = t.run.begin({ show: null, busy: "quiet" });
    expect(t.shows.startShow("dashboard")).toMatchObject({ ok: true });
    expect(await beginning).toMatchObject({ ok: false });
    await t.time.settle();
    expect(t.rehearsal.active()).toBe(false);
    expect(t.settings.get(rehearsalNowArea).running).toBeNull();
    expect(t.running()?.show).toBe(FRIDAY.id);
  });

  it("starts once for a double press, and closing ShowSteward ends it", async () => {
    const t = await setup();
    const [a, b] = await Promise.all([t.run.begin({ show: null, busy: "busy" }), t.run.begin({ show: null, busy: "busy" })]);
    expect([a, b]).toEqual([{ ok: true }, { ok: true }]);
    expect(t.notes.filter((n) => n.startsWith("A rehearsal started"))).toHaveLength(1);
    await t.stop();
    expect(t.rehearsal.active()).toBe(false);
    expect(t.stopped).toEqual([true]);
    expect(t.settings.get(rehearsalNowArea).running).toBeNull();
    // Closing shows no summary.
    expect(t.run.state().summary).toBeNull();
  });

  it("left running by an older ShowSteward that closed, what it took down is put back at the next start, and it never carries on", async () => {
    const t = await setup({ leftOver: { show: null, startedAt: 0, olderVersion: true } });
    expect(t.settings.get(overlayLatestArea).follower).toEqual({ name: "real_rita" });
    expect(t.settings.get(rehearsalNowArea).running).toBeNull();
    expect(t.rehearsal.active()).toBe(false);
    expect(t.notes.at(-1)).toBe("A rehearsal was still on when ShowSteward closed. It has ended, and what the pretend audience did has gone.");
  });

  it("left running when ShowSteward closed, ends the show started during it too, but never one from before it", async () => {
    const first = await setupShows({ testMode: true });
    const startedAt = first.time.clock.now().getTime();
    await first.started();
    const t = await setup({ world: await first.reopen(MIN), leftOver: { show: null, startedAt } });
    await t.time.settle();
    expect(t.running()).toBeNull();

    const real = await setupShows({ testMode: true });
    await real.started();
    const later = await setup({ world: await real.reopen(MIN), leftOver: { show: null, startedAt: real.running()!.startedAt + 1 } });
    await later.time.settle();
    expect(later.running()?.show).toBe(FRIDAY.id);
  });
});
