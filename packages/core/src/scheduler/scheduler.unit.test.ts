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
  /** The event's own fields, after its user. */
  payload?: Record<string, unknown>;
  eventId?: string;
  /** Default: a rule of its own. */
  ruleId?: string;
  follows?: boolean;
  skipApproval?: boolean;
  runId?: string;
  alertsInFront?: boolean;
  /** Set going by a rehearsal (D-47). */
  rehearsal?: boolean;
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
      payload: { user: { id: label, login: label.toLowerCase(), displayName: label }, ...options.payload },
    };
    const answer = scheduler.request({
      lane,
      rule: { id: options.ruleId ?? `r-${label}`, name: label, kind: options.kind ?? "alert" },
      event,
      runId: options.runId ?? `run-${label}`,
      test: options.test === true,
      label,
      ...(options.follows ? { follows: true } : {}),
      ...(options.skipApproval ? { skipApproval: true } : {}),
      ...(options.alertsInFront ? { alertsInFront: true } : {}),
      ...(options.rehearsal ? { rehearsal: true } : {}),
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
  it("plays one alert at a time with a two-second gap, never holds a chat reply behind an animation, and keeps alerts and effects apart unless they share the screen", async () => {
    const { time, scheduler, log, play } = setup();
    void play("alerts", "A1", { ms: 5 * S });
    void play("alerts", "A2", { ms: 5 * S });
    void play("effects", "E1", { ms: 3 * S, kind: "command" });
    void play("chat", "C1", { ms: 0, kind: "command" });
    await time.advance(20 * S);
    // E1 waits for A1; A2 waits out the gap (5 s to 7 s), then for E1 (until 8 s).
    expect(log).toEqual(["0s A1 starts", "0s C1 starts", "5s E1 starts", "8s A2 starts"]);

    scheduler.configure(parseQueueSettings({ shareScreen: true }));
    log.length = 0;
    void play("alerts", "A3", { ms: 5 * S });
    void play("effects", "E2", { ms: 5 * S });
    for (let i = 1; i <= 4; i++) void play("sounds", `S${i}`, { ms: 2 * S });
    await time.advance(10 * S);
    // "Sounds playing together: 3": the fourth waits for one to end.
    expect(log).toEqual(["20s A3 starts", "20s E2 starts", "20s S1 starts", "20s S2 starts", "20s S3 starts", "22s S4 starts"]);
  });

  it("skips or shortens what waited too long, bundles a burst of follows, and clears or keeps what waits when the stream goes offline", async () => {
    const { time, scheduler, log, grants, play, lane } = setup({ alertMaxWaitMs: 30 * S });
    void play("alerts", "A0");
    void play("alerts", "A1");
    await time.advance(31 * S);
    expect(log).toEqual(["0s A0 starts", "30s A1 timed-out"]);
    expect(lane("alerts").recent[0]).toMatchObject({
      label: "A1",
      outcome: "timed-out",
      reason: "It waited longer than 30 seconds in Alerts, so it was skipped. You can replay it from Activity.",
    });

    scheduler.configure(parseQueueSettings({ alertMaxWaitMs: 30 * S, whenWaitedTooLong: "short" }));
    void play("alerts", "A2", { ms: S });
    await time.advance(31 * S); // A2 has waited 30 s by 61 s: it will play a short version
    for (const name of ["Ann", "Bob", "Cy", "Di", "Ed"]) void play("alerts", name, { eventType: "twitch.follow", ruleId: "follow", ms: S });
    await time.settle();
    expect(lane("alerts").queued.map((q) => q.label)).toEqual(["A2", "5 follows"]);
    grants.get("A0")?.release();
    await time.advance(10 * S);
    expect(log.slice(2)).toEqual([
      "62s Bob bundled",
      "62s Cy bundled",
      "62s Di bundled",
      "62s Ed bundled",
      "64s A2 starts short",
      "67s Ann starts (5: Ann Bob Cy Di Ed)",
    ]);

    log.length = 0;
    scheduler.setLive(true);
    void play("alerts", "Hold");
    void play("alerts", "Gone", { ms: S });
    void play("alerts", "Practice", { ms: S, test: true });
    await time.settle();
    scheduler.setLive(false); // "Clear what's waiting": real plays go, tests stay
    scheduler.configure(parseQueueSettings({ whenOffline: "keep" }));
    void play("alerts", "Kept", { ms: S });
    await time.settle();
    scheduler.setLive(true);
    scheduler.setLive(false); // "Keep it for next time"
    grants.get("Hold")?.release();
    await time.advance(10 * S);
    expect(lane("alerts").queued).toMatchObject([{ label: "Kept", keptForNextStream: true }]);
    scheduler.setLive(true);
    await time.advance(5 * S);
    expect(log).toEqual(["72s Hold starts", "72s Gone dropped", "74s Practice starts", "82s Kept starts"]);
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

describe("scheduler: a held alert the streamer refuses or takes out (REL-16)", () => {
  it("is not counted, nor thanked in Catch up in one", async () => {
    const { time, scheduler, play, lane } = setup({ approveAlerts: true });
    scheduler.hold("alerts");
    for (const name of ["Stays", "Refused", "TakenOut"]) void play("alerts", name, { eventType: "twitch.sub", ruleId: "sub", ms: S });
    await time.settle();
    expect(lane("alerts").heldCounts.byEventType).toEqual({ "twitch.sub": 3 });
    const job = (label: string): string => lane("alerts").queued.find((q) => q.label === label)!.jobId;
    expect(scheduler.reject(job("Refused"))).toBe(true);
    expect(scheduler.skip("alerts", job("TakenOut"))).toBe(1);
    expect(lane("alerts").heldCounts).toEqual({ total: 1, byEventType: { "twitch.sub": 1 }, test: 0 });
    expect(scheduler.release("alerts", { mode: "summary" }).catchUp?.events).toBe(1);
  });
});

describe("scheduler: a rehearsal's plays when it ends (D-47)", () => {
  it("leaves out every one still waiting or held, says why, and takes them out of Catch up in one", async () => {
    // Bug: a pretend follow still held played for real after the rehearsal had ended.
    const { time, scheduler, log, play, lane } = setup();
    void play("alerts", "Real", { ms: 5 * S });
    void play("alerts", "PretendWaiting", { ms: S, rehearsal: true });
    void play("chat", "PretendLine", { ms: 0, kind: "command", rehearsal: true });
    await time.settle();
    scheduler.hold("alerts");
    void play("alerts", "RealFollow", { eventType: "twitch.follow", ruleId: "follow", ms: S });
    void play("alerts", "PretendFollow", { eventType: "twitch.follow", ruleId: "follow", ms: S, rehearsal: true });
    await time.settle();
    expect(lane("alerts").heldCounts.byEventType).toEqual({ "twitch.cheer": 1, "twitch.follow": 2 });

    // Chat lines are left out too, but only what plays on stream is counted.
    expect(scheduler.endRehearsal()).toBe(2);
    await time.settle();
    expect(log).toEqual(["0s Real starts", "0s PretendLine starts", "0s PretendWaiting dropped", "0s PretendFollow dropped"]);
    expect(lane("alerts").recent.find((o) => o.label === "PretendFollow")).toMatchObject({
      outcome: "dropped",
      reason: "Left from the rehearsal: it ended before this had its turn, so it won't play.",
    });
    // Only the real follow is still held, and only it goes into the catch-up.
    expect(lane("alerts").heldCounts.byEventType).toEqual({ "twitch.follow": 1 });
    expect(lane("alerts").queued.map((q) => q.label)).toEqual(["RealFollow"]);
    const summary = scheduler.release("alerts", { mode: "summary" });
    expect(summary.catchUp?.events).toBe(1);
    expect(scheduler.endRehearsal()).toBe(0);
  });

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

describe("scheduler: an instant replay lets alerts play in front of it (O-14)", () => {
  it("with the screen not shared, an alert during the replay starts at once, while the replay still waits for an alert and other effects still wait for it", async () => {
    // Bug: the alert waited until the replay ended, about 8 seconds late (plan step 9h/alert-over-replay).
    const { time, log, play } = setup();
    void play("effects", "Replay", { ms: 8 * S, kind: "command", alertsInFront: true });
    await time.advance(S);
    void play("alerts", "A1", { ms: 3 * S });
    void play("effects", "E1", { ms: S, kind: "command" });
    await time.advance(20 * S);
    // A1 plays in front of the replay at 1 s; E1 waits for the replay to end at 8 s, as one effect at a time.
    expect(log).toEqual(["0s Replay starts", "1s A1 starts", "8s E1 starts"]);

    log.length = 0;
    void play("alerts", "A2", { ms: 3 * S });
    void play("effects", "Replay2", { ms: 8 * S, kind: "command", alertsInFront: true });
    await time.advance(20 * S);
    // A replay that asks while an alert plays waits for it, as any effect does.
    expect(log).toEqual(["21s A2 starts", "24s Replay2 starts"]);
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

describe("scheduler: a turn that showed nothing", () => {
  it("is kept as not shown, with why, needs no gap after it, and can be replayed", async () => {
    const { time, scheduler, log, grants, play, lane } = setup({}, { rerun: (ruleId) => ({ ruleId, fired: true, runId: "again" }) });
    void play("alerts", "Ada");
    void play("alerts", "Ben", { ms: 4 * S });
    await time.advance(0);
    grants.get("Ada")!.release("No page was open");
    await time.advance(0);
    expect(log).toEqual(["0s Ada starts", "0s Ben starts"]);
    const recent = lane("alerts").recent[0]!;
    expect(recent).toMatchObject({ label: "Ada", outcome: "not-shown", reason: "No page was open" });
    expect(scheduler.replay(recent.jobId)).toEqual({ ok: true, runId: "again" });
  });
});

describe("scheduler: Read aloud readings (decision record 40)", () => {
  it("plays an alert's own reading straight after its animation, before the next alert, and never asks to approve a reading", async () => {
    const { time, scheduler, log, play } = setup({ alertGapMs: 2000 });
    void play("alerts", "Cheer", { ms: 4 * S });
    void play("alerts", "Next", { ms: S });
    await time.advance(4 * S);
    // The cheer's animation has ended and the gap has begun; its reading asks now, after "Next" is already waiting.
    void play("alerts", "Reading", { ms: 3 * S, follows: true, eventId: "e-Cheer", runId: "run-Cheer" });
    await time.advance(10 * S);
    expect(log).toEqual(["0s Cheer starts", "4s Reading starts", "9s Next starts"]);

    scheduler.configure(parseQueueSettings({ approveAlerts: true, alertGapMs: 0 }));
    void play("alerts", "Tts", { ms: S, skipApproval: true, kind: "command" });
    await time.advance(2 * S);
    expect(log.at(-1)).toBe("14s Tts starts");
  });
});

describe("scheduler: the streamer's controls (S-18, D-20)", () => {
  it("pauses, skips, clears, holds and releases, asks for approval, refuses past the cap, replays and panics", async () => {
    const reruns: unknown[] = [];
    const { time, scheduler, log, grants, play, lane } = setup(
      { approveAlerts: true },
      { rerun: (ruleId, _e, o) => (reruns.push([ruleId, o]), { ruleId, fired: true, runId: "again" }) },
    );
    void play("alerts", "Ask");
    void play("alerts", "No");
    await time.settle();
    expect(lane("alerts").queued.map((q) => q.awaitingApproval)).toEqual([true, true]);
    expect(scheduler.approve("j1")).toBe(true);
    expect(scheduler.reject("j2")).toBe(true);
    await time.settle();
    expect(log).toEqual(["0s Ask starts", "0s No dropped"]);
    expect(scheduler.skip("alerts")).toBe(1);
    await time.settle();
    expect(log.at(-1)).toBe("0s Ask stopped");

    log.length = 0;
    scheduler.pause("effects");
    for (const name of ["E1", "E2", "E3", "E4"]) void play("effects", name, { ms: S, kind: "command", eventType: "chat.command" });
    await time.settle();
    expect(log).toEqual(["0s E4 dropped"]); // three may wait in Full-screen effects
    expect(scheduler.clear("effects")).toMatchObject({ cleared: 3, kept: 0 });
    scheduler.resume("effects");
    scheduler.hold("effects");
    void play("effects", "H1", { ms: S, kind: "command" });
    void play("effects", "H2", { ms: S, kind: "command", test: true });
    await time.settle();
    expect(scheduler.health()).toEqual({ state: "degraded", reason: "Full-screen effects is on hold. Nothing there plays until you release it." });
    expect(scheduler.release("effects")).toMatchObject({ lanes: ["effects"], total: 1, byEventType: { "twitch.cheer": 1 }, test: 1 });
    await time.advance(5 * S);
    expect(log.slice(-2)).toEqual(["0s H1 starts", "1s H2 starts"]);

    expect(scheduler.replay("j1")).toEqual({ ok: true, runId: "again" });
    expect(scheduler.replay("j1", { test: false })).toEqual({ ok: true, runId: "again" });
    expect(reruns).toEqual([
      ["r-Ask", { test: true, replay: true, now: true }], // nothing sent outside again, and no Test tag (decision record 46)
      ["r-Ask", { test: false, now: true }],
    ]);

    void play("chat", "Long");
    void play("chat", "Next", { ms: S });
    await time.settle();
    expect(scheduler.panicStop()).toEqual({ cancelled: 1, dropped: 1 });
    await time.settle();
    expect(grants.get("Long")?.signal.aborted).toBe(true);
    expect(log.slice(-3)).toEqual(["5s Long starts", "5s Long stopped", "5s Next skipped"]);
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

  it("lets raids through a hold, catches the rest up in one with the catch-up first, keeps each one replayable, and plays the others after it", async () => {
    const reruns: string[] = [];
    const { time, scheduler, log, play, lane } = setup(
      {},
      { rerun: (ruleId, _e, o) => (reruns.push(`${ruleId} test=${o.test}`), { ruleId, fired: true, runId: "again" }) },
    );
    scheduler.hold("alerts");
    const follow = { eventType: "twitch.follow", ms: 5 * S };
    for (const name of ["F1", "F2", "F3", "F4", "F5"]) void play("alerts", name, follow);
    void play("alerts", "Sub", { eventType: "twitch.sub", payload: { tier: 1, isGift: false }, ms: 5 * S });
    void play("alerts", "Bits", { eventType: "twitch.cheer", payload: { bits: 500 }, ms: 5 * S });
    void play("alerts", "Gift", { eventType: "twitch.gift.batch", payload: { count: 5, tier: 1 }, ms: 5 * S });
    void play("alerts", "Reward", { eventType: "twitch.reward.redeemed", ms: 5 * S });
    void play("alerts", "Test", { eventType: "twitch.follow", test: true, ms: 5 * S });
    void play("alerts", "Raid", { eventType: "twitch.raid", payload: { viewers: 42 }, ms: 5 * S });
    await time.advance(10 * S);
    // The raid plays straight away; five follows in ten seconds are not bundled while held.
    expect(log).toEqual(["0s Raid starts"]);
    const held = lane("alerts");
    expect(held.heldSince).toBe(time.now() - 10 * S);
    expect(held.heldCatchUp).toEqual({
      kinds: [
        { kind: "followers", count: 5 },
        { kind: "subs", count: 1 },
        { kind: "gifted-subs", count: 5 },
        { kind: "bits", count: 500 },
      ],
      names: ["F1", "Sub", "Gift", "Bits", "F2", "F3"],
      more: 2,
      events: 8,
    });
    expect(held.heldApart).toBe(2); // the reward and the test play on their own

    const released = scheduler.release("alerts", { mode: "summary", catchUpEventId: "cu" });
    expect(released).toMatchObject({ caughtUp: 8, total: 9, test: 1, catchUp: { events: 8 } });
    void play("alerts", "Catch-up", { eventType: "alerts.catch_up", eventId: "cu", ms: 8 * S });
    await time.advance(30 * S);
    expect(log.slice(1, 3)).toEqual(["10s F1 caught-up", "10s F2 caught-up"]);
    // The catch-up goes first, then what was held that it does not count, in order.
    expect(log.filter((l) => l.includes("starts"))).toEqual(["0s Raid starts", "10s Catch-up starts", "20s Reward starts", "27s Test starts"]);
    const after = lane("alerts");
    expect(after.held).toBe(false);
    expect(after.lastCatchUp).toEqual({ eventId: "cu", at: time.now() - 30 * S, events: 8, summary: "5 follows, 1 sub, 5 gifted subs and 500 bits" });
    const caught = after.recent.filter((o) => o.outcome === "caught-up");
    expect(caught).toHaveLength(8);
    // Each one can be replayed on its own, the first ones too once they have left the recent list.
    expect(scheduler.replay("j1")).toEqual({ ok: true, runId: "again" });
    expect(reruns).toEqual(["r-F1 test=true"]);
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
