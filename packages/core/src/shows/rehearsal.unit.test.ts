/** Rehearsal (D-47) with the real running order: packages/core/src/rehearsal/run.ts. */
import { describe, expect, it } from "vitest";
import { countersArea } from "../counters/index.js";
import { createEventBus } from "../engine/index.js";
import { createOverlayLatest, overlayLatestArea, type OverlayLatestDeps } from "../overlay/index.js";
import { silentLogger } from "../ports/index.js";
import type { PlayOutcome } from "../scheduler/index.js";
import { createMemoryFileSystem, createSettings } from "../settings/index.js";
import { createRehearsal, createRehearsalKeeper, createRehearsalRun, rehearsalNowArea, type RehearsalRunDeps } from "../rehearsal/index.js";
import { FRIDAY, MIN, P, setup as setupShows } from "./shows.harness.js";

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
  it("runs the show with a pretend audience, lists what would have gone, and keeps what real people did (REH4-3, REH4-7)", async () => {
    const t = await setup();
    const started = await t.run.begin({ show: FRIDAY.id, busy: "normal" });
    await t.time.settle();
    expect(started).toEqual({ ok: true });
    expect(t.rehearsal.active()).toBe(true);
    expect(t.running()?.show).toBe(FRIDAY.id);
    // Written before the first change, for a crash; it keeps nothing to put back.
    expect(t.settings.get(rehearsalNowArea).running).toMatchObject({ show: FRIDAY.id, kept: { areas: {}, counters: [], goals: [] } });

    // The pretend audience, marked as such.
    await t.time.advance(3 * MIN);
    const chat = t.heard.filter((e) => e.type === "chat.message");
    expect(chat.length).toBeGreaterThan(3);
    expect(t.heard.every((e) => e.rehearsal)).toBe(true);
    t.run.setBusy("stop");
    // A pretend follow and £5: shown while it runs, never saved.
    t.run.make("follow");
    t.run.make("donation");
    await t.time.settle();
    const pretendFollower = t.latest.values().follower?.name;
    expect(pretendFollower).toMatch(/^(pretend|madeup|notreal|imaginary|practice|makebelieve|standin|dummy|rehearsal|fictional)_/);
    expect(t.settings.get(overlayLatestArea).follower).toEqual({ name: "real_rita" });
    expect(t.latest.goalsOnTop()).toEqual({ GBP: 5 });
    expect(t.goal.props.current).toBe(10);
    // Real people meanwhile: a £25 Ko-fi donation and a follow. Saved at once, and shown on top.
    t.real("donation.received", { provider: "kofi", donorName: "RealDonor", amount: { value: 25, currency: "GBP" }, message: "" });
    t.real("twitch.follow", { user: { id: "4242", login: "real_follower", displayName: "real_follower" } });
    await t.time.settle();
    expect(t.goal.props.current).toBe(35);
    expect(t.latest.values()).toMatchObject({ follower: { name: "real_follower" }, donation: { name: "RealDonor" } });
    t.run.make("follow");
    await t.time.settle();
    expect(t.latest.values().follower?.name).not.toBe("real_follower");

    t.alertPlayed();
    t.alertPlayed();
    t.rehearsal.notSent("a shoutout on Twitch");
    expect(t.run.state()).toMatchObject({ on: true, notSentCount: 1, notSent: [{ what: "a shoutout on Twitch" }] });
    expect(t.notes).toContain("Not sent while rehearsing: a shoutout on Twitch");

    // Ten minutes are planned for Chat: twelve is two over.
    t.shows.next("dashboard");
    await t.time.settle();
    expect(t.running()?.part).toBe(P.chat);
    await t.time.advance(12 * MIN);
    expect(await t.run.end()).toEqual({ ok: true });
    // What it set going was stopped in the same turn, with the switch still on (REH4-1).
    expect(t.stopped).toEqual([true]);
    await t.time.settle();

    expect(t.rehearsal.active()).toBe(false);
    expect(t.running()).toBeNull();
    // The real follower and donation stay; the pretend ones and the pretend £5 are gone.
    expect(t.settings.get(overlayLatestArea)).toMatchObject({ follower: { name: "real_follower" }, donation: { name: "RealDonor" } });
    expect(t.latest.values()).toEqual(t.settings.get(overlayLatestArea));
    expect(t.latest.goalsOnTop()).toEqual({});
    expect(t.goal.props.current).toBe(35);
    expect(t.settings.get(rehearsalNowArea).running).toBeNull();
    const summary = t.run.state().summary!;
    expect(summary).toMatchObject({ minutes: 15, parts: 2, ended: "done", putBack: null });
    // Two of four parts were tried: not "Every scene changed" (REH4-7).
    expect(summary.lines.map((l) => [l.tone, l.title, l.detail])).toEqual([
      ["ok", "2 alerts played", null],
      ["ok", "2 of 4 parts tried, with no problems", "Not tried: Gameplay, Ending"],
      ["no", "Chat ran 2 minutes over", "You planned 10 minutes"],
      ["ok", "1 thing only listed, not sent", "They are in Activity."],
    ]);
    expect(summary.lines[2]!.part).toEqual({ show: FRIDAY.id, part: P.chat });
    // Nothing more from the audience once it ended, and a pretend event that comes late changes nothing.
    const before = t.heard.length;
    await t.time.advance(10 * MIN);
    expect(t.heard.length).toBe(before);
    t.bus.publish(
      { type: "twitch.follow", source: "rehearsal", payload: { user: { id: "rehearsal-3", login: "late", displayName: "late" } } },
      { rehearsal: true },
    );
    await t.time.settle();
    expect(t.latest.values().follower).toEqual({ name: "real_follower" });
    expect(t.run.done()).toEqual({ ok: true });
    expect(t.run.state().summary).toBeNull();
  });

  it("says every scene changed only when every part was tried", async () => {
    const t = await setup();
    await t.run.begin({ show: FRIDAY.id, busy: "quiet" });
    await t.time.settle();
    for (let i = 0; i < 3; i++) {
      t.shows.next("dashboard");
      await t.time.settle();
    }
    expect(t.running()?.part).toBe(P.end);
    await t.run.end();
    await t.time.settle();
    expect(t.run.state().summary?.lines.map((l) => l.title)).toContain("Every scene changed");
  });

  it("is refused while live, and ends when the stream goes live with the switch off in that same turn (REH4-4)", async () => {
    const t = await setup();
    t.live.now = true;
    expect(await t.run.begin({ show: FRIDAY.id, busy: "quiet" })).toEqual({ ok: false, reason: "Your stream is live, so you can't rehearse now." });
    expect(t.rehearsal.active()).toBe(false);
    expect(t.settings.get(rehearsalNowArea).running).toBeNull();

    t.live.now = false;
    expect(await t.run.begin({ show: FRIDAY.id, busy: "quiet" })).toEqual({ ok: true });
    await t.time.settle();
    // Stream status tells its listeners, then publishes stream.started at once: by then the switch must be off.
    t.live.now = true;
    for (const listener of t.live.listeners) listener();
    expect(t.rehearsal.active()).toBe(false);
    expect(t.stopped).toEqual([true]);
    expect(t.running()).toBeNull();
    await t.time.settle();
    expect(t.run.state().summary?.ended).toBe("live");
    expect(t.notes).toContain("Your stream went live, so the rehearsal ended.");
  });

  it("says in Activity how many alerts were left from it, still waiting as it ended", async () => {
    const t = await setup();
    await t.run.begin({ show: null, busy: "quiet" });
    await t.time.settle();
    t.left.waiting = 2;
    await t.run.end();
    await t.time.settle();
    expect(t.notes).toContain("The rehearsal ended. What it changed has gone. 2 alerts still waiting from it were left from the rehearsal and won't play.");

    // None left: the line is as before.
    t.left.waiting = 0;
    await t.run.begin({ show: null, busy: "quiet" });
    await t.time.settle();
    await t.run.end();
    await t.time.settle();
    expect(t.notes.filter((n) => n === "The rehearsal ended. What it changed has gone.")).toHaveLength(1);
  });

  it("is refused, with a show or without, while a real show runs (REH4-12)", async () => {
    const t = await setup({ world: await setupShows({ testMode: false }) });
    await t.started();
    expect(await t.run.begin({ show: null, busy: "quiet" })).toEqual({ ok: false, reason: "A show is running. End it before you rehearse." });
    expect(t.rehearsal.active()).toBe(false);
    expect(t.running()?.show).toBe(FRIDAY.id);
  });

  it("begun without a show, ends a show started during it when the stream goes live, so the real show isn't pretend", async () => {
    // The bug this catches: the pretend show went on through the real stream, and nothing its rules did reached Twitch.
    const pretend = { on: () => false };
    const world = await setupShows({
      testMode: true,
      get rehearsing() {
        return pretend.on();
      },
    });
    const t = await setup({ world });
    pretend.on = () => t.rehearsal.active();
    await t.run.begin({ show: null, busy: "quiet" });
    await t.started();
    expect(t.told.map((e) => e.rehearsal)).toEqual([true, true]);
    await t.goLive();
    expect(t.running()).toBeNull();
    expect(t.showNotes).toContain('The rehearsal of the show "Friday" ended.');

    // Started again, it is real.
    await t.time.advance(MIN);
    await t.started();
    expect(t.told.slice(2).map((e) => [e.type, e.rehearsal])).toEqual([
      ["show.started", false],
      ["show.part_started", false],
    ]);
  });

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

  it("acts as busy as asked, and its buttons make things happen at once", async () => {
    const t = await setup();
    await t.run.begin({ show: null, busy: "normal" });
    expect(t.run.setBusy("stop")).toEqual({ ok: true });
    await t.time.advance(30 * MIN);
    expect(t.heard).toEqual([]);

    for (const what of ["follow", "sub", "gift", "donation", "raid"] as const) expect(t.run.make(what)).toEqual({ ok: true });
    expect(t.heard.map((e) => e.type)).toEqual(["twitch.follow", "twitch.sub", "twitch.gift.batch", "donation.received", "twitch.raid"]);
    t.run.make("busy-chat");
    await t.time.advance(MIN);
    expect(t.heard.filter((e) => e.type === "chat.message")).toHaveLength(24);
    // The ad breaks module times the break and ends it (REH4-2): the rehearsal sends only its start.
    t.run.make("ad-break");
    await t.time.advance(MIN);
    expect(t.heard.slice(-1).map((e) => [e.type, e.rehearsal])).toEqual([["twitch.ad_break.started", true]]);
    t.run.make("mic-silent");
    expect(t.warnings).toEqual(["mic-silent"]);

    await t.run.end();
    await t.time.settle();
    expect(t.run.make("follow")).toEqual({ ok: false, reason: "No rehearsal is running." });
  });

  it("left running by an older ShowSteward that closed, what it took down is put back at the next start, and it never carries on", async () => {
    const t = await setup({ leftOver: { show: null, startedAt: 0, olderVersion: true } });
    expect(t.settings.get(overlayLatestArea).follower).toEqual({ name: "real_rita" });
    expect(t.settings.get(rehearsalNowArea).running).toBeNull();
    expect(t.rehearsal.active()).toBe(false);
    expect(t.notes.at(-1)).toBe("A rehearsal was still on when ShowSteward closed. It has ended, and what the pretend audience did has gone.");
  });

  it("left running when ShowSteward closed, ends the show run it started if that run is carried on (REH4-6)", async () => {
    const first = await setupShows({ testMode: true });
    const rehearsedFrom = first.time.clock.now().getTime();
    await first.started();
    const again = await first.reopen(MIN);
    expect(again.running()?.show).toBe(FRIDAY.id);
    const t = await setup({ world: again, leftOver: { show: FRIDAY.id, startedAt: rehearsedFrom } });
    await t.time.settle();
    expect(t.running()).toBeNull();
    expect(t.showNotes).toContain('The rehearsal of the show "Friday" ended.');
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

  it("left running when ShowSteward closed, never ends the same show started for real afterwards (REH4-6)", async () => {
    // The show was not carried on (it was last running long ago), so no show is running when ShowSteward opens.
    const t = await setup({ world: await setupShows({ testMode: false }), leftOver: { show: FRIDAY.id, startedAt: 0 } });
    expect(t.running()).toBeNull();
    // Two minutes after opening, the streamer presses Start show, for real.
    await t.time.advance(2 * MIN);
    expect(t.shows.startShow("dashboard")).toMatchObject({ ok: true });
    await t.time.settle();
    expect(t.running()?.show).toBe(FRIDAY.id);
    expect(t.showNotes).not.toContain('The rehearsal of the show "Friday" ended.');
  });
});
