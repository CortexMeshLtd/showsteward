/**
 * The scheduler with a fake clock and fake plays (S-18, D-20): each on-stream action asks for its
 * turn in a lane, so lanes, the gap between alerts, sharing the screen, the longest wait, follow
 * bundles, going offline, the controls and the settings migration are all seen from the plays'
 * side. The overlay's own use of a turn is tested with the overlay (../overlay).
 */
import { describe, expect, it } from "vitest";
import { parseQueueSettings, type QueueLane, type QueueSettingsInput, type StreamEvent } from "@showsteward/protocol";
import type { RuleKind } from "../engine/index.js";
import { silentLogger, type Clock, type Schedule } from "../ports/index.js";
import { createMemoryFileSystem, createSettings } from "../settings/index.js";
import { schedulerArea, toQueueSettings } from "./lanes.js";
import { createScheduler, type PlayGrant, type SchedulerDeps } from "./scheduler.js";

const S = 1000;

// ---- Fake time: moves only when told ----

function createFakeTime(start = Date.UTC(2026, 11, 17, 19)) {
  let now = start;
  let order = 0;
  const timers: { at: number; order: number; run: () => void; live: boolean }[] = [];
  const settle = async (): Promise<void> => {
    for (let i = 0; i < 5; i++) await new Promise<void>((resolve) => setImmediate(resolve));
  };
  const schedule: Schedule = (run, ms) => {
    const timer = { at: now + ms, order: order++, run, live: true };
    timers.push(timer);
    return () => void (timer.live = false);
  };
  /** How far the computer's clock was moved by hand. */
  let moved = 0;
  const clock: Clock = { now: () => new Date(now + moved), steady: () => now };
  return {
    clock,
    moveClock: (ms: number) => void (moved += ms),
    schedule,
    now: () => now,
    settle,
    async advance(ms: number): Promise<void> {
      const end = now + ms;
      await settle();
      for (;;) {
        let due: (typeof timers)[number] | undefined;
        for (const t of timers) if (t.live && t.at <= end && (!due || t.at < due.at || (t.at === due.at && t.order < due.order))) due = t;
        if (!due) break;
        due.live = false;
        now = due.at;
        due.run();
        await settle();
      }
      for (let i = timers.length - 1; i >= 0; i--) if (!timers[i]?.live) timers.splice(i, 1);
      now = end;
      await settle();
    },
  };
}

interface PlayOptions {
  /** Plays this long, then releases its turn. Absent: holds it until `grants.get(label).release()`. */
  ms?: number;
  eventType?: string;
  test?: boolean;
  kind?: RuleKind;
  eventId?: string;
  /** Default: a rule of its own. */
  ruleId?: string;
  runId?: string;
  /** Set going by a rehearsal (D-47). */
  rehearsal?: boolean;
  /** An alert's own reading. */
  follows?: boolean;
}

function setup(settings: QueueSettingsInput = {}, deps: Partial<SchedulerDeps> = {}) {
  const time = createFakeTime();
  const t0 = time.now();
  let n = 0;
  const scheduler = createScheduler({
    clock: time.clock,
    logger: silentLogger,
    schedule: time.schedule,
    newId: () => `j${++n}`,
    settings: parseQueueSettings(settings),
    ...deps,
  });
  const log: string[] = [];
  const grants = new Map<string, PlayGrant>();
  const at = (): string => `${(time.now() - t0) / S}s`;
  /** One play asking for its turn, as an overlay or chat action does. */
  const play = (lane: QueueLane, label: string, options: PlayOptions = {}) => {
    const event: StreamEvent = {
      id: options.eventId ?? `e-${label}`,
      type: options.eventType ?? "twitch.cheer",
      timestamp: 0,
      source: "twitch",
      payload: { user: { id: label, login: label.toLowerCase(), displayName: label } },
    };
    const answer = scheduler.request({
      lane,
      rule: { id: options.ruleId ?? `r-${label}`, name: label, kind: options.kind ?? "alert" },
      event,
      runId: options.runId ?? `run-${label}`,
      test: options.test === true,
      label,
      ...(options.rehearsal ? { rehearsal: true } : {}),
      ...(options.follows ? { follows: true } : {}),
    });
    void answer.then((a) => {
      if (!a.ok) return void log.push(`${at()} ${label} ${a.outcome}`);
      const g = a.grant;
      log.push(`${at()} ${label} starts${g.short ? " short" : ""}${g.bundle ? ` (${g.bundle.count}: ${g.bundle.names.join(" ")})` : ""}`);
      g.signal.addEventListener("abort", () => log.push(`${at()} ${label} stopped`));
      grants.set(label, g);
      if (options.ms !== undefined) time.schedule(() => g.release(), options.ms);
    });
    return answer;
  };
  const lane = (id: QueueLane) => scheduler.state().lanes.find((l) => l.id === id)!;
  return { time, scheduler, log, grants, play, lane };
}

describe("scheduler: each action takes its turn in its own lane (S-18)", () => {
  it("plays three sounds together and no more: the fourth waits for one to end", async () => {
    const { time, log, play } = setup();
    for (let i = 1; i <= 4; i++) void play("sounds", `S${i}`, { ms: 2 * S });
    await time.advance(10 * S);
    expect(log).toEqual(["0s S1 starts", "0s S2 starts", "0s S3 starts", "2s S4 starts"]);
  });

  it("carries what a viewer paid into the queue view, so Take out can name it (D-54)", async () => {
    const { time, scheduler, play, lane } = setup();
    void play("alerts", "First");
    const event: StreamEvent = { id: "e-boo", type: "sounds.play", timestamp: 0, source: "twitch", payload: {} };
    void scheduler.request({
      lane: "alerts",
      rule: { id: "sound-boo", name: "#boo", kind: "custom" },
      event,
      runId: "run-boo",
      test: false,
      label: "#boo · pebble_pip",
      paid: "50 Coins",
    });
    await time.settle();
    expect(lane("alerts").queued).toMatchObject([{ label: "#boo · pebble_pip", paid: "50 Coins" }]);
    expect(lane("alerts").running[0]).not.toHaveProperty("paid");
  });
});

describe("scheduler: a rehearsal's plays when it ends (D-47)", () => {
  it("lets go of what panic held once only pretend plays waited for the choice, and keeps a hold with a real alert in it", async () => {
    // Bug: panic tried and undone in a rehearsal left every real alert afterwards held, waiting for a choice nobody was asked.
    const { time, scheduler, log, play, lane } = setup();
    scheduler.panicHold();
    void play("alerts", "Pretend", { ms: S, rehearsal: true });
    await time.settle();
    scheduler.panicLetGo({ drop: false });
    expect(lane("alerts").heldBy).toBe("after-panic");
    scheduler.endRehearsal();
    expect([lane("alerts").held, lane("effects").held, lane("sounds").held]).toEqual([false, false, false]);
    void play("alerts", "Real", { ms: S });
    await time.settle();
    expect(log).toEqual(["0s Pretend dropped", "0s Real starts"]);

    // A real effect waits: the lanes share one choice, so the alerts wait for it too.
    scheduler.panicHold();
    void play("alerts", "Pretend2", { ms: S, rehearsal: true });
    void play("effects", "RealEffect", { ms: S, eventType: "chat.command" });
    await time.settle();
    scheduler.panicLetGo({ drop: false });
    scheduler.endRehearsal();
    expect([lane("alerts").heldBy, lane("effects").heldBy]).toEqual(["after-panic", "after-panic"]);
    expect(lane("effects").queued.map((q) => q.label)).toEqual(["RealEffect"]);

    // The streamer's own hold from before panic goes on.
    scheduler.clear();
    scheduler.hold("alerts");
    scheduler.panicHold();
    void play("alerts", "Pretend3", { ms: S, rehearsal: true });
    await time.settle();
    scheduler.panicLetGo({ drop: false });
    scheduler.endRehearsal();
    expect([lane("alerts").heldBy, lane("effects").heldBy]).toEqual(["you", null]);
  });
});

describe("scheduler: an alert's own reading", () => {
  it("plays straight after its animation, before the next alert, and isn't approved a second time", async () => {
    const { time, scheduler, log, play } = setup({ alertGapMs: 2000 });
    void play("alerts", "Cheer", { ms: 4 * S });
    void play("alerts", "Next", { ms: S });
    await time.advance(4 * S);
    scheduler.configure(parseQueueSettings({ approveAlerts: true, alertGapMs: 2000 }));
    void play("alerts", "Reading", { ms: 3 * S, follows: true, eventId: "e-Cheer", runId: "run-Cheer" });
    await time.advance(10 * S);
    expect(log).toEqual(["0s Cheer starts", "4s Reading starts", "9s Next starts"]);
  });
});

describe("scheduler: a burst of follows", () => {
  it("becomes one play for each rule that plays something, and counts each follower once", async () => {
    const { time, play, lane } = setup();
    void play("alerts", "Now");
    // One follower whose rule plays five things is no burst.
    for (let i = 1; i <= 5; i++) void play("alerts", `Ann${i}`, { eventType: "twitch.follow", eventId: "ann", ruleId: "many" });
    await time.settle();
    expect(lane("alerts").queued.map((q) => q.label)).toEqual(["Ann1", "Ann2", "Ann3", "Ann4", "Ann5"]);
    for (const name of ["Bob", "Cy", "Di", "Ed"]) {
      void play("alerts", name, { eventType: "twitch.follow", eventId: name, ruleId: "alert" });
      void play("alerts", `${name}'s tag`, { eventType: "twitch.follow", eventId: name, ruleId: "tag" });
    }
    await time.settle();
    expect(lane("alerts").queued.map((q) => [q.ruleId, q.label])).toEqual([
      ...[1, 2, 3, 4, 5].map((i) => ["many", `Ann${i}`]),
      ["alert", "4 follows"],
      ["tag", "4 follows"],
    ]);
  });
});

describe("scheduler: the computer's clock moved by hand", () => {
  it("leaves the gap between alerts and the longest wait as they were", async () => {
    const { time, log, play } = setup({ alertMaxWaitMs: 30 * S });
    void play("alerts", "A", { ms: S });
    void play("alerts", "B");
    void play("alerts", "C");
    await time.advance(1500);
    time.moveClock(-3600 * S);
    await time.advance(60 * S);
    expect(log).toEqual(["0s A starts", "3s B starts", "30s C timed-out"]);
  });
});

describe("scheduler: what viewers never saw", () => {
  it("can be replayed however many have played since, and what I cleared myself can't", async () => {
    const { time, scheduler, play, lane } = setup({ alertGapMs: 0 }, { rerun: (ruleId) => ({ ruleId, fired: true, runId: "again" }) });
    scheduler.pause("alerts");
    for (let i = 0; i < 50; i++) void play("alerts", `Waiting ${i}`, { eventType: "twitch.watchStreak" });
    void play("alerts", "No room for it");
    scheduler.clear("alerts");
    await time.advance(0);
    const { recent } = lane("alerts");
    expect(recent.map(({ label }) => label).filter((label) => !label.startsWith("Waiting"))).toEqual(["No room for it"]);
    expect(recent).toHaveLength(21);
    expect(scheduler.replay(recent.at(-1)!.jobId)).toEqual({ ok: true, runId: "again" });
  });
});

describe("scheduler: the streamer's controls (S-18, D-20)", () => {
  it("lets three effects wait, says in health what is on hold, and sends nothing outside again on a replay", async () => {
    const reruns: unknown[] = [];
    const { time, scheduler, log, play, lane } = setup({}, { rerun: (ruleId, _e, o) => (reruns.push([ruleId, o]), { ruleId, fired: true, runId: "again" }) });
    scheduler.pause("effects");
    for (const name of ["E1", "E2", "E3", "E4"]) void play("effects", name, { ms: S, kind: "command", eventType: "chat.command" });
    await time.settle();
    expect(log).toEqual(["0s E4 dropped"]); // three may wait in Full-screen effects
    expect(scheduler.clear("effects")).toMatchObject({ cleared: 3, kept: 0 });
    scheduler.resume("effects");
    scheduler.hold("effects");
    void play("effects", "H1", { ms: S, kind: "command" });
    await time.settle();
    expect(scheduler.health()).toEqual({ state: "degraded", reason: "Full-screen effects is on hold. Nothing there plays until you release it." });
    scheduler.release("effects");

    void play("alerts", "Ask", { ms: S });
    await time.advance(2 * S);
    const { jobId } = lane("alerts").recent[0]!;
    expect(scheduler.replay(jobId)).toEqual({ ok: true, runId: "again" });
    expect(scheduler.replay(jobId, { test: false })).toEqual({ ok: true, runId: "again" });
    expect(reruns).toEqual([
      ["r-Ask", { test: true, replay: true, now: true }], // nothing sent outside again, and no Test tag (decision record 46)
      ["r-Ask", { test: false, now: true }],
    ]);
  });

  it("says how a run's plays went once none of them waits or plays any more: one skipped before its turn was never seen", async () => {
    const { time, scheduler, play, grants } = setup();
    const heard: [string, unknown][] = [];
    const follow = (runId: string): void => void scheduler.runPlayed(runId).then((outcomes) => heard.push([runId, outcomes]));
    void play("effects", "Seen", { runId: "seen" });
    void play("effects", "Stopped", { runId: "stopped", ms: S });
    void play("chat", "Its reply", { runId: "stopped", ms: S });
    for (const runId of ["nothing", "seen", "stopped"]) follow(runId);
    await time.settle();
    expect(heard).toEqual([["nothing", []]]);
    grants.get("Its reply")?.release("No page is open.");
    await time.settle();
    expect(heard).toHaveLength(1); // its animation still waits
    scheduler.panicStop();
    await time.settle();
    expect(heard.slice(1)).toEqual([
      ["seen", ["skipped"]],
      ["stopped", ["dropped", "not-shown"]],
    ]);
  });

  it("stops an alert that is stuck on stream after two minutes, and the next one plays after the usual gap", async () => {
    const { time, log, play, lane } = setup();
    void play("alerts", "Stuck");
    void play("alerts", "Next", { ms: S });
    await time.advance(119 * S);
    expect(log).toEqual(["0s Stuck starts"]);
    await time.advance(4 * S);
    expect(log).toEqual(["0s Stuck starts", "120s Stuck stopped", "122s Next starts"]);
    expect(lane("alerts").recent.map(({ label, outcome }) => [label, outcome])).toEqual([
      ["Next", "played"],
      ["Stuck", "timed-out"],
    ]);
  });

  it("stops a play that runs too long and says so in health", async () => {
    const { time, scheduler, log, play } = setup();
    void play("chat", "Stuck");
    await time.advance(31 * S);
    expect(log).toEqual(["0s Stuck starts", "30s Stuck stopped"]);
    expect(scheduler.health()).toEqual({
      state: "degraded",
      reason: "Something played too long in the last five minutes and ShowSteward stopped it. The latest was in Chat messages.",
    });
  });
});

describe("scheduler: a pause with an owner (RAID4-16)", () => {
  it("a raider's clip ending lets go of its own pause only; the streamer's Resume lets go of every pause", async () => {
    const { time, scheduler, log, play, lane } = setup();
    scheduler.pause("alerts", "raid-clip");
    scheduler.pause("alerts"); // the streamer presses Pause while the clip plays
    void play("alerts", "A1", { ms: S });
    scheduler.resume("alerts", "raid-clip");
    await time.settle();
    expect(lane("alerts").paused).toBe(true);
    expect(log).toEqual([]);
    scheduler.pause("alerts", "raid-clip");
    scheduler.resume("alerts");
    await time.settle();
    expect(lane("alerts").paused).toBe(false);
    expect(log).toEqual(["0s A1 starts"]);
  });
});

describe("scheduler: hold, then catch up (D-28, decision record 36)", () => {
  it("plays every held one after the release, however many and however long it takes, and tells of each one's end", async () => {
    const { time, scheduler, log, play } = setup({ alertMaxWaitMs: 30 * S, alertGapMs: 0 });
    const ended: string[] = [];
    scheduler.onOutcome((o) => void ended.push(`${o.eventId} ${o.outcome}`));
    scheduler.hold("alerts");
    const names = Array.from({ length: 60 }, (_, i) => `V${i}`);
    for (const name of names) void play("alerts", name, { ms: 5 * S });
    await time.advance(600 * S);
    expect(scheduler.release("alerts")).toMatchObject({ total: 60 });
    void play("alerts", "Late", { ms: S }); // came after the release: the usual limits
    await time.advance(400 * S);
    expect(log.filter((l) => l.includes("starts"))).toHaveLength(60);
    expect(log).toContain("630s Late timed-out");
    // Read all at once, so more than the state's short list of recent ones.
    expect(ended.filter((e) => e.endsWith(" played"))).toEqual(names.map((n) => `e-${n} played`));
  });

  it("counts every follower of a bundle that was already waiting when the hold began", async () => {
    const { time, scheduler, log, play, lane } = setup();
    void play("alerts", "Now", { ms: 5 * S });
    const names = Array.from({ length: 10 }, (_, i) => `F${i + 1}`);
    for (const name of names) void play("alerts", name, { eventType: "twitch.follow", ruleId: "follow", ms: 5 * S });
    await time.settle();
    expect(lane("alerts").queued.map((q) => q.label)).toEqual(["10 follows"]);
    scheduler.hold("alerts");
    expect(lane("alerts").heldCatchUp).toMatchObject({ kinds: [{ kind: "followers", count: 10 }], events: 10 });
    expect(scheduler.release("alerts", { mode: "summary", catchUpEventId: "cu" })).toMatchObject({
      total: 10,
      byEventType: { "twitch.follow": 10 },
      caughtUp: 10,
      catchUp: { kinds: [{ kind: "followers", count: 10 }], events: 10 },
    });
    await time.advance(0);
    expect(log.at(-1)).toBe("0s F1 caught-up");
  });

  it("counts what comes past the hold limit in the catch-up, and lets the rest play if the catch-up never starts", async () => {
    const { time, scheduler, log, play, lane } = setup();
    scheduler.hold("alerts");
    void play("alerts", "Reward", { eventType: "twitch.reward.redeemed", ms: S });
    const answers = Array.from({ length: 501 }, (_, i) => play("alerts", `V${i}`, { eventType: "twitch.follow", ms: S }));
    await time.settle();
    const last = await answers[500];
    expect(last).toMatchObject({ ok: false, outcome: "dropped", reason: expect.stringContaining('still counts in "Catch up in one"') as unknown });
    expect(lane("alerts")).toMatchObject({ heldPastLimit: 2, heldCatchUp: { kinds: [{ kind: "followers", count: 501 }], more: 495, events: 501 } });
    expect(scheduler.release("alerts", { mode: "summary", catchUpEventId: "never" })).toMatchObject({ caughtUp: 499, catchUp: { events: 501 } });
    await time.advance(2 * S);
    expect(log.filter((l) => l.includes("starts"))).toEqual([]);
    await time.advance(2 * S);
    expect(log.filter((l) => l.includes("starts"))).toEqual(["3s Reward starts"]);
  });
});

describe("scheduler: saved settings", () => {
  it("moves version 1 and 2 lane lists to S-18's settings, keeping the alert gap, the longest wait, together and approval", async () => {
    expect(
      toQueueSettings({
        lanes: [
          { id: "alerts", concurrency: 1, gapMs: 1000, ttlMs: null, approval: null, budget: { runs: 20, windowMs: 60000 } },
          { id: "effects", concurrency: 2 },
        ],
      }),
    ).toEqual({ whenWaitedTooLong: "play", modes: { effects: "together" } });

    const fs = createMemoryFileSystem();
    const time = createFakeTime();
    const first = createSettings({ root: "/s", clock: time.clock, logger: silentLogger, areas: [schedulerArea], fs });
    await first.open();
    await first.set(schedulerArea, parseQueueSettings({}));
    await first.flush();
    const path = [...fs.files.keys()].find((p) => p.endsWith("scheduler.json"))!;
    fs.files.set(
      path,
      JSON.stringify({
        schemaVersion: 1,
        data: { lanes: [{ id: "alerts", concurrency: 2, gapMs: 3000, ttlMs: 600000, approval: { ttlMs: 60000 }, ducks: true }] },
      }),
    );
    const second = createSettings({ root: "/s", clock: time.clock, logger: silentLogger, areas: [schedulerArea], fs });
    await second.open();
    expect(second.get(schedulerArea)).toEqual(
      parseQueueSettings({ alertGapMs: 3000, alertMaxWaitMs: 600000, modes: { alerts: "together" }, approveAlerts: true }),
    );
  });
});
