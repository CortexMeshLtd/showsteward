/**
 * Wheels (S-44, O-25): the pick, the queue in the Alerts lane, what happens when it lands, viewers'
 * commands and rewards, tests and rehearsal, and two windows saving the same wheel.
 */
import {
  eventCatalogue,
  WHEEL_LANDED_EVENT,
  WHEEL_LIMITS,
  WHEEL_SHOWN_MS,
  WHEEL_TIMES,
  type PlayerState,
  type Show,
  type StreamEvent,
  type Wheel,
} from "@showsteward/protocol";
import { describe, expect, it } from "vitest";
import { createActionRegistry, createEngine, createEventBus, createRuleStore, rulesArea, type DeliveryMeta, type RuleInput } from "../engine/index.js";
import { silentLogger } from "../ports/index.js";
import { createScheduler } from "../scheduler/index.js";
import { createMemoryFileSystem, createSettings } from "../settings/index.js";
import { showsArea } from "../shows/index.js";
import { createFakeTime } from "../twitch-fake/index.js";
import { wheelPaidArea, wheelsArea } from "./area.js";
import { followWheelRename } from "./follow-rename.js";
import { alertsWaitOf, createWheels, SPIN_NO_REPLAY, type WheelRedemption, type WheelRefund } from "./wheels.js";

const ALL_THE_WAY = WHEEL_SHOWN_MS + WHEEL_TIMES.outMs;

async function setup(
  options: {
    unseen?: string | (() => string | null);
    random?: number[];
    /** The real rule engine and rule store, with "Spin a wheel" registered. */
    engine?: boolean;
    refund?: (redemption: WheelRedemption) => Promise<WheelRefund>;
    /** The disk another copy left, as after a crash. */
    fs?: ReturnType<typeof createMemoryFileSystem>;
    /** Who is signed in; null for nobody yet. */
    signedIn?: string | null;
    /** What windows ask before it has started. */
    before?: (wheels: ReturnType<typeof createWheels>) => void;
  } = {},
) {
  const time = createFakeTime();
  const fs = options.fs ?? createMemoryFileSystem();
  let signedIn = options.signedIn === undefined ? "1" : options.signedIn;
  const channelListeners = new Set<() => void>();
  const settings = createSettings({
    root: "/s",
    clock: time.clock,
    logger: silentLogger,
    areas: [wheelsArea, wheelPaidArea, rulesArea, showsArea],
    fs,
  });
  await settings.open();
  let engine: ReturnType<typeof createEngine> | null = null;
  const scheduler = createScheduler({
    clock: time.clock,
    logger: silentLogger,
    schedule: time.schedule,
    rerun: (ruleId, event, o) => (engine ? engine.runRule(ruleId, event, o) : { ruleId, fired: false, reason: "That rule no longer exists." }),
  });
  const bus = createEventBus({ clock: time.clock, logger: silentLogger, catalogue: eventCatalogue });
  const said: { text: string; replyTo: string | null }[] = [];
  const landed: { event: StreamEvent; meta: DeliveryMeta }[] = [];
  bus.subscribe((event, meta) => void landed.push({ event, meta }), { types: [WHEEL_LANDED_EVENT] });
  let rehearsing = false;
  const randoms = [...(options.random ?? [])];
  const notes: { who: string; text: string; ok: boolean; test: boolean }[] = [];
  /** Whose each Activity line is, so "Delete everything about them" takes it. */
  const people: (string | null)[] = [];
  const refunds: WheelRedemption[] = [];
  let n = 0;
  const rules = createRuleStore({ settings, clock: time.clock, logger: silentLogger, newId: () => `r${++n}` });
  const unseen = options.unseen;
  const wheels = createWheels({
    settings,
    requestPlay: scheduler.request,
    cannotShow: () => (typeof unseen === "function" ? unseen() : (unseen ?? null)),
    pageOpen: () => true,
    // The real lane, as the Core asks it.
    alertsWait: () => alertsWaitOf(scheduler.state().lanes.find((l) => l.id === "alerts")),
    ...(options.refund
      ? {
          refund: (r: WheelRedemption) => {
            refunds.push(r);
            return options.refund!(r);
          },
        }
      : {}),
    note: ({ person, ...line }) => {
      notes.push(line);
      people.push(person?.id ?? null);
    },
    renamed: (from, wheel) => void followWheelRename({ rules, settings, logger: silentLogger }, from, wheel.id),
    say: (_wheel, text, replyTo) => {
      said.push({ text, replyTo });
      return Promise.resolve();
    },
    bus,
    rehearsal: { active: () => rehearsing },
    streamer: () => (signedIn === null ? null : { id: signedIn, login: "bones", displayName: "Bones" }),
    watchChannel: (listener) => (channelListeners.add(listener), () => void channelListeners.delete(listener)),
    random: () => randoms.shift() ?? 0,
    clock: time.clock,
    schedule: time.schedule,
    logger: silentLogger,
  });
  if (options.engine) {
    const actions = createActionRegistry();
    actions.register(wheels.action);
    engine = createEngine({ bus, rules, actions, clock: time.clock, schedule: time.schedule, logger: silentLogger });
    engine.start();
  }
  options.before?.(wheels);
  wheels.start();
  const kept = wheels.state().wheels[0]?.wheel.id;
  const created = kept ? { ok: true as const, id: kept } : wheels.create("Forfeits");
  if (!created.ok || !created.id) throw new Error("no wheel");
  const id = created.id;
  const signIn = (channel: string | null) => {
    signedIn = channel;
    for (const listener of channelListeners) listener();
  };
  const entry = () => wheels.state().wheels.find((e) => e.wheel.id === id)!;
  const change = (edit: (w: Wheel) => Wheel) => {
    const { wheel, rev } = entry();
    const done = wheels.save(rev, edit(wheel));
    expect(done).toMatchObject({ ok: true });
  };
  const spinProp = (): unknown => {
    const state = { layout: { canvas: { width: 1920, height: 1080 }, widgets: [{ id: "w1", type: "wheel", props: {} }] } } as unknown as PlayerState;
    return wheels.withWheel(state).layout.widgets[0]!.live?.spin;
  };
  const command = async (who: string, roles: string[], meta: { test?: boolean; rehearsal?: boolean } = {}) => {
    n += 1;
    const result = bus.publish(
      {
        type: "chat.command",
        source: "twitch",
        payload: { messageId: `m${n}`, user: { id: `id-${who}`, login: who, displayName: who, roles }, command: "spin", args: [], argsText: "" },
      },
      meta,
    );
    expect(result.ok).toBe(true);
    await time.settle();
  };
  /** Spinning, then waiting. */
  const turns = () => {
    const { spinning, waiting } = wheels.state();
    return spinning ? [spinning, ...waiting] : waiting;
  };
  /** A follow alert that holds the Alerts lane for `ms`. */
  const alert = async (ms: number, name = "Follow") => {
    const at = time.clock.now().getTime();
    const answer = await scheduler.request({
      lane: "alerts",
      rule: { id: `alert-${name}`, name, kind: "alert" },
      event: { id: `e-${name}-${at}`, type: "twitch.follow", timestamp: at, source: "twitch", payload: {} },
      runId: `run-${name}-${at}`,
      test: false,
      label: name,
    });
    if (!answer.ok) throw new Error("no turn");
    time.schedule(() => answer.grant.release(), ms);
    return answer;
  };
  const redeem = (viewer: string, meta: { test?: boolean; rehearsal?: boolean } = {}, rewardId = "rw1") => {
    const published = bus.publish(
      {
        type: "twitch.reward.redeemed",
        source: "twitch",
        payload: {
          user: { id: `id-${viewer}`, login: viewer, displayName: viewer },
          redemptionId: `x-${viewer}`,
          reward: { id: rewardId, title: "Spin the wheel", cost: 2000 },
          input: "",
        },
      },
      meta,
    );
    expect(published.ok).toBe(true);
    return published;
  };
  const addRule = (rule: object) => rules.add(rule as RuleInput);
  const by = (l: { event: StreamEvent }) => l.event.payload as { wheel: { id: string; name: string }; via: string; user: { login: string } | null };
  return {
    time,
    fs,
    signIn,
    settings,
    scheduler,
    bus,
    wheels,
    id,
    entry,
    change,
    said,
    landed,
    spinProp,
    command,
    turns,
    alert,
    redeem,
    notes,
    people,
    refunds,
    rules,
    addRule,
    by,
    engine: () => engine!,
    setRehearsing: (on: boolean) => (rehearsing = on),
  };
}

describe("a wheel", () => {
  it("picks by shares, before it spins, and every copy of the overlay is given the same spin", async () => {
    // Yes has 1 share, No has 3: 0.3 of the way is inside No.
    const h = await setup({ random: [0.3, 0.5, 0] });
    h.change((w) => ({ ...w, choices: w.choices.map((c, i) => (i === 1 ? { ...c, shares: 3 } : c)) }));
    expect(h.wheels.spin(h.id, "studio")).toEqual({ ok: true, message: "Forfeits is spinning." });
    await h.time.settle();
    expect(h.spinProp()).toMatchObject({
      wheel: "Forfeits",
      landed: 1,
      choices: [
        { label: "Yes", shares: 1 },
        { label: "No", shares: 3 },
      ],
      by: null,
      test: false,
    });
    expect(h.wheels.state().spinning).toEqual({ wheel: h.id, by: null });
    // Nothing is said until it lands.
    await h.time.advance(WHEEL_TIMES.inMs + WHEEL_TIMES.spinMs - 1);
    expect(h.said).toEqual([]);
    await h.time.advance(1);
    expect(h.said).toEqual([{ text: "Bones spun the wheel: No!", replyTo: null }]);
    expect(h.landed[0]!.event.payload).toEqual({
      wheel: { id: h.id, name: "Forfeits" },
      result: "No",
      user: { id: "1", login: "bones", displayName: "Bones" },
      via: "you",
      shown: true,
      why: "",
    });
    await h.time.advance(WHEEL_TIMES.landedMs);
    expect(h.spinProp()).toBeNull();
    await h.time.advance(WHEEL_TIMES.outMs);
    expect(h.wheels.state()).toMatchObject({ spinning: null, waiting: [] });
  });

  it("spins one at a time, after an alert that is playing", async () => {
    const h = await setup();
    const alert = await h.scheduler.request({
      lane: "alerts",
      rule: { id: "r1", name: "Follow", kind: "alert" },
      event: { id: "e1", type: "twitch.follow", timestamp: 0, source: "twitch", payload: {} },
      runId: "run1",
      test: false,
      label: "Follow",
    });
    if (!alert.ok) throw new Error("no turn");
    h.wheels.spin(h.id, "dashboard");
    h.wheels.spin(h.id, "dashboard");
    await h.time.settle();
    expect(h.spinProp()).toBeNull();
    expect(h.wheels.state().waiting).toHaveLength(2);
    alert.grant.release();
    // S-18's gap between alerts, 2 seconds.
    await h.time.advance(2_000);
    expect(h.spinProp()).not.toBeNull();
    expect(h.wheels.state().waiting).toHaveLength(1);
    await h.time.advance(ALL_THE_WAY);
    expect(h.landed).toHaveLength(1);
    await h.time.advance(ALL_THE_WAY + 2_000);
    expect(h.landed).toHaveLength(2);
  });

  it("takes the choice off when it lands, and says to reset it when none is left", async () => {
    const h = await setup({ random: [0, 0.5, 0, 0, 0.5, 0] });
    h.change((w) => ({ ...w, takeOff: true }));
    h.wheels.spin(h.id, "studio");
    await h.time.advance(ALL_THE_WAY);
    expect(h.entry().wheel.choices.map((c) => c.off)).toEqual([true, false]);
    // Yes is off, so it can only land on No.
    h.wheels.spin(h.id, "studio");
    await h.time.advance(ALL_THE_WAY + 2_000);
    expect(h.landed.map((l) => (l.event.payload as { result: string }).result)).toEqual(["Yes", "No"]);
    expect(h.wheels.spin(h.id, "studio")).toEqual({ ok: false, message: "Every choice on Forfeits has been taken off. Reset it in Wheels first." });
    expect(h.wheels.reset(h.id)).toMatchObject({ ok: true });
    expect(h.entry().wheel.choices.every((c) => !c.off)).toBe(true);
  });

  it("lands at once when viewers can't see it, is still said in chat, and says why", async () => {
    const h = await setup({ unseen: "Not shown: the Just chatting layout doesn't have the wheel" });
    expect(h.wheels.spin(h.id, "hotkey").message).toBe("Forfeits spins, but viewers won't see it: the Just chatting layout doesn't have the wheel.");
    await h.time.advance(10);
    expect(h.spinProp()).toBeNull();
    expect(h.said).toHaveLength(1);
    expect(h.landed[0]!.event.payload).toMatchObject({ shown: false, why: "the Just chatting layout doesn't have the wheel" });
    const outcome = h.scheduler.state().lanes.find((l) => l.id === "alerts")!.recent[0];
    expect(outcome).toMatchObject({ outcome: "not-shown" });
  });

  it("a switched off wheel doesn't spin, and five spins waiting is the most", async () => {
    const h = await setup();
    expect(h.wheels.setOn(h.id, false)).toMatchObject({ ok: true });
    expect(h.wheels.spin(h.id, "deck")).toEqual({ ok: false, message: "Forfeits is switched off. Switch it on in Wheels first." });
    h.wheels.setOn(h.id, true);
    for (let i = 0; i < 5; i++) expect(h.wheels.spin(h.id, "deck").ok).toBe(true);
    expect(h.wheels.spin(h.id, "deck").message).toBe("Forfeits already has 5 spins waiting. Let one finish first.");
  });

  it("the panic button stops a spin at once, saying nothing; one pressed during it, or after its Undo, says it waits for you", async () => {
    const h = await setup();
    h.wheels.spin(h.id, "studio");
    h.wheels.spin(h.id, "studio");
    await h.time.advance(1_000);
    expect(h.spinProp()).not.toBeNull();
    // What the panic button does to alerts (its alerts part in app/core.ts): stop everything, then hold everything.
    expect(h.scheduler.panicStop()).toEqual({ cancelled: 1, dropped: 1 });
    h.scheduler.panicHold();
    await h.time.advance(ALL_THE_WAY);
    expect(h.said).toEqual([]);
    expect(h.landed).toEqual([]);
    expect(h.spinProp()).toBeNull();
    expect(h.wheels.state()).toMatchObject({ spinning: null, waiting: [] });
    // Pressed during the panic: it waits, and says so (WHEEL4-4).
    expect(h.wheels.spin(h.id, "deck")).toEqual({ ok: true, message: "The panic button is holding everything, so Forfeits waits until you choose." });
    await h.time.advance(10 * 60_000);
    expect(h.landed).toEqual([]);
    // Undo, keeping what was held: it still waits for the streamer to choose.
    expect(h.scheduler.panicLetGo({ drop: false })).toMatchObject({ held: 1 });
    expect(h.wheels.spin(h.id, "deck")).toEqual({ ok: true, message: "Alerts held by the panic button wait for you to choose, so Forfeits waits too." });
    await h.time.advance(10 * 60_000);
    expect(h.landed).toEqual([]);
    // They choose to let them play: both spin, one after the other.
    h.scheduler.release("alerts", { mode: "play" });
    await h.time.advance(2 * (ALL_THE_WAY + 2_000));
    expect(h.landed).toHaveLength(2);
  });

  it("says why a spin waits: alerts on hold, paused, or something playing; and it spins once they are let go", async () => {
    const h = await setup();
    h.scheduler.hold("alerts");
    expect(h.wheels.spin(h.id, "dashboard")).toEqual({ ok: true, message: "Alerts are on hold, so Forfeits spins when you let them play." });
    await h.time.advance(10 * 60_000);
    expect(h.landed).toHaveLength(0);
    h.scheduler.release("alerts", { mode: "play" });
    await h.time.advance(ALL_THE_WAY + 2_000);
    expect(h.landed).toHaveLength(1);

    h.scheduler.pause("alerts");
    expect(h.wheels.spin(h.id, "dashboard")).toEqual({ ok: true, message: "Alerts are paused, so Forfeits spins when you resume them." });
    await h.time.advance(30_000);
    expect(h.landed).toHaveLength(1);
    h.scheduler.resume("alerts");
    await h.time.advance(ALL_THE_WAY + 2_000);
    expect(h.landed).toHaveLength(2);

    await h.alert(8_000);
    expect(h.wheels.spin(h.id, "dashboard")).toEqual({ ok: true, message: "Forfeits spins after what is playing now." });
    await h.time.advance(8_000 + 2_000 + ALL_THE_WAY);
    expect(h.landed).toHaveLength(3);
  });

  it("says viewers didn't see it when the scene changes to one without the wheel while it spins", async () => {
    let unseen: string | null = null;
    const h = await setup({ unseen: () => unseen });
    h.wheels.spin(h.id, "dashboard");
    await h.time.advance(2_000);
    unseen = "Not shown: the Just chatting layout doesn't have the wheel";
    await h.time.advance(ALL_THE_WAY);
    expect(h.landed).toHaveLength(1);
    expect(h.landed[0]!.event.payload).toMatchObject({ shown: false, why: "the Just chatting layout doesn't have the wheel" });
    // Still said in chat, by design.
    expect(h.said).toHaveLength(1);
    expect(h.scheduler.state().lanes.find((l) => l.id === "alerts")!.recent[0]).toMatchObject({
      outcome: "not-shown",
      reason: "Not shown: the Just chatting layout doesn't have the wheel",
    });
  });

  it("can't be replayed, and Replay says so in words", async () => {
    const h = await setup({ engine: true, unseen: "Not shown: the Just chatting layout doesn't have the wheel" });
    h.wheels.spin(h.id, "dashboard");
    await h.time.advance(100);
    const recent = h.scheduler.state().lanes.find((l) => l.id === "alerts")!.recent[0]!;
    expect(recent).toMatchObject({ outcome: "not-shown", noReplay: SPIN_NO_REPLAY });
    expect(h.scheduler.replay(recent.jobId)).toEqual({ ok: false, reason: SPIN_NO_REPLAY });
  });
});

describe("viewers spin it", () => {
  it("with its command: who may, how often, and the streamer never waits", async () => {
    const h = await setup();
    h.change((w) => ({ ...w, command: { ...w.command, on: true, who: "subscribers", waitSeconds: 60 } }));
    await h.command("lurker", []);
    expect(h.turns()).toEqual([]);
    await h.command("tin_can_tom", ["subscriber"]);
    expect(h.turns()).toEqual([{ wheel: h.id, by: "tin_can_tom" }]);
    await h.command("tin_can_tom", ["subscriber"]);
    expect(h.turns()).toHaveLength(1);
    await h.command("Bones", ["broadcaster"]);
    expect(h.turns()).toHaveLength(2);
    await h.time.advance(ALL_THE_WAY);
    expect(h.said[0]).toEqual({ text: expect.stringMatching(/^tin_can_tom spun the wheel: /) as string, replyTo: "m2" });
    expect(h.landed[0]!.event.payload).toMatchObject({ via: "command", user: { login: "tin_can_tom" } });
  });

  it("with its channel point reward", async () => {
    const h = await setup();
    h.change((w) => ({ ...w, reward: { on: true, id: "rw1", title: "Spin the wheel", cost: 2000 } }));
    const redeem = (rewardId: string) =>
      h.bus.publish({
        type: "twitch.reward.redeemed",
        source: "twitch",
        payload: {
          user: { id: "1", login: "alexplays", displayName: "alexplays" },
          redemptionId: "x",
          reward: { id: rewardId, title: "Spin the wheel", cost: 2000 },
          input: "",
        },
      });
    redeem("other");
    await h.time.settle();
    expect(h.turns()).toEqual([]);
    redeem("rw1");
    await h.time.settle();
    expect(h.turns()).toEqual([{ wheel: h.id, by: "alexplays" }]);
  });

  it("a redemption that can't spin is said in Activity, and refunded where ShowSteward made the reward", async () => {
    const answers: WheelRefund[] = [
      { kind: "refunded" },
      { kind: "not-ours" },
      { kind: "done-already" },
      { kind: "failed", reason: "Twitch could not be reached just now, so nothing changed. Try again in a moment." },
    ];
    const h = await setup({ refund: () => Promise.resolve(answers.shift() ?? { kind: "refunded" }) });
    h.change((w) => ({ ...w, reward: { on: true, id: "rw1", title: "Spin the wheel", cost: 2000 }, command: { ...w.command, on: true, waitSeconds: 0 } }));
    // Paid spins aren't counted in the five a command may fill: seven all spin.
    for (let i = 1; i <= 7; i++) h.redeem(`viewer${i}`);
    await h.time.settle();
    expect(h.turns()).toHaveLength(7);
    // And a command still has its own five.
    for (let i = 0; i < WHEEL_LIMITS.waiting; i++) expect(h.wheels.spin(h.id, "deck").ok).toBe(true);
    expect(h.wheels.spin(h.id, "deck").ok).toBe(false);
    await h.time.advance(13 * (ALL_THE_WAY + 2_000));
    expect(h.landed.filter((l) => h.by(l).via === "reward").map((l) => h.by(l).user?.login)).toEqual([1, 2, 3, 4, 5, 6, 7].map((i) => `viewer${i}`));
    expect(h.notes).toEqual([]);
    expect(h.refunds).toEqual([]);

    // Every choice taken off, then the wheel switched off: each viewer hears why, and the points go back as Twitch allows.
    h.change((w) => ({ ...w, choices: w.choices.map((c) => ({ ...c, off: true })) }));
    h.redeem("alice");
    await h.time.settle();
    h.change((w) => ({ ...w, on: false, choices: w.choices.map((c) => ({ ...c, off: false })) }));
    h.redeem("bob");
    await h.time.settle();
    h.change((w) => ({ ...w, on: true }));
    // Dropped by the panic button while waiting behind an alert.
    await h.alert(8_000);
    h.redeem("carol");
    await h.time.settle();
    h.scheduler.panicStop();
    await h.time.settle();
    // Spinning when the panic button is pressed.
    h.scheduler.panicLetGo({ drop: true });
    await h.time.advance(5_000);
    h.redeem("dave");
    await h.time.advance(1_000);
    h.scheduler.panicStop();
    await h.time.advance(ALL_THE_WAY);
    expect(h.refunds.map((r) => r.redemptionId)).toEqual(["x-alice", "x-bob", "x-carol", "x-dave"]);
    expect(h.people).toEqual(["id-alice", "id-bob", "id-carol", "id-dave"]);
    expect(h.refunds[0]).toEqual({ rewardId: "rw1", redemptionId: "x-alice", title: "Spin the wheel", cost: 2000 });
    expect(h.notes).toEqual([
      {
        who: "alice",
        text: `'s "Spin the wheel" didn't spin Forfeits. Every choice has been taken off. Their 2,000 points were given back.`,
        ok: true,
        test: false,
      },
      {
        who: "bob",
        text: `'s "Spin the wheel" didn't spin Forfeits. It is switched off. ShowSteward can only give points back for rewards it made, so refund it on Twitch.`,
        ok: false,
        test: false,
      },
      {
        who: "carol",
        text: `'s "Spin the wheel" didn't spin Forfeits. Stopped by the panic button. Twitch had already marked it as done, so the points can't be given back.`,
        ok: false,
        test: false,
      },
      {
        who: "dave",
        text: `'s "Spin the wheel" didn't spin Forfeits. It was stopped before it landed. The points weren't given back: Twitch could not be reached just now, so nothing changed. Try again in a moment.`,
        ok: false,
        test: false,
      },
    ]);
  });

  it("paid spins still waiting when ShowSteward closes are refunded; a test or pretend redemption is listed and never refunded", async () => {
    const h = await setup({ refund: () => Promise.resolve({ kind: "refunded" }) });
    h.change((w) => ({ ...w, reward: { on: true, id: "rw1", title: "Spin the wheel", cost: 2000 } }));
    h.wheels.setOn(h.id, false);
    h.redeem("tester", { test: true });
    h.setRehearsing(true);
    h.redeem("pretend", { rehearsal: true });
    h.setRehearsing(false);
    await h.time.settle();
    expect(h.refunds).toEqual([]);
    expect(h.notes.map((n) => [n.who, n.test])).toEqual([
      ["tester", true],
      ["pretend", true],
    ]);
    h.wheels.setOn(h.id, true);
    await h.alert(60_000);
    h.redeem("erin");
    await h.time.settle();
    expect(h.turns()).toHaveLength(1);
    const closed = h.wheels.stop();
    await h.time.advance(10);
    await closed;
    expect(h.refunds.map((r) => r.redemptionId)).toEqual(["x-erin"]);
    expect(h.notes.at(-1)).toEqual({
      who: "erin",
      text: `'s "Spin the wheel" didn't spin Forfeits. ShowSteward was closing. Their 2,000 points were given back.`,
      ok: true,
      test: false,
    });
  });
});

describe("a crash with paid spins waiting", () => {
  const paidWheel = (h: Awaited<ReturnType<typeof setup>>) => h.change((w) => ({ ...w, reward: { on: true, id: "rw1", title: "Spin the wheel", cost: 2000 } }));

  it("gives their points back at the next start, once, and keeps nothing about one that landed", async () => {
    const h = await setup({ refund: () => Promise.resolve({ kind: "refunded" }) });
    paidWheel(h);
    h.redeem("alice");
    await h.time.advance(ALL_THE_WAY * 2);
    expect(h.landed).toHaveLength(1);
    expect(h.settings.get(wheelPaidArea).waiting).toEqual([]);
    h.redeem("tester", { test: true });
    h.redeem("bob");
    h.redeem("carol");
    await h.time.settle();
    await h.settings.flush();
    // No name is kept: only what gives the points back.
    expect(h.settings.get(wheelPaidArea).waiting).toEqual(
      ["bob", "carol"].map((who) => ({
        channel: "1",
        wheel: "Forfeits",
        rewardId: "rw1",
        redemptionId: `x-${who}`,
        title: "Spin the wheel",
        cost: 2000,
      })),
    );

    // Killed there: nothing closes. A new copy starts on the same disk.
    const again = await setup({ fs: h.fs, refund: () => Promise.resolve({ kind: "refunded" }) });
    await again.time.settle();
    expect(again.refunds.map((r) => r.redemptionId)).toEqual(["x-bob", "x-carol"]);
    expect(again.notes[0]).toMatchObject({
      who: "A viewer",
      text: `'s "Spin the wheel" didn't spin Forfeits. ShowSteward stopped before it landed. Their 2,000 points were given back.`,
      ok: true,
    });
    await again.settings.flush();
    const third = await setup({ fs: h.fs, refund: () => Promise.resolve({ kind: "refunded" }) });
    await third.time.settle();
    expect(third.refunds).toEqual([]);
  });

  it("waits for the channel they were paid on, and asks Twitch again while it can't be reached", async () => {
    const h = await setup({ refund: () => Promise.resolve({ kind: "refunded" }) });
    paidWheel(h);
    h.redeem("bob");
    await h.time.settle();
    await h.settings.flush();
    let reached = false;
    const again = await setup({
      fs: h.fs,
      signedIn: null,
      refund: () => Promise.resolve(reached ? { kind: "refunded" } : { kind: "failed", reason: "Twitch could not be reached." }),
    });
    await again.time.settle();
    again.signIn("2");
    await again.time.settle();
    expect(again.refunds).toEqual([]);
    again.signIn("1");
    await again.time.settle();
    expect(again.refunds).toHaveLength(1);
    expect(again.notes).toEqual([]);
    expect(again.settings.get(wheelPaidArea).waiting).toHaveLength(1);
    reached = true;
    await again.time.advance(60_000);
    expect(again.refunds).toHaveLength(2);
    expect(again.notes).toHaveLength(1);
    expect(again.settings.get(wheelPaidArea).waiting).toEqual([]);
  });
});

describe("tests and rehearsal", () => {
  it("a test shows as one on stream, and nothing is said or taken off", async () => {
    const h = await setup();
    h.change((w) => ({ ...w, takeOff: true, command: { ...w.command, on: true } }));
    await h.command("tin_can_tom", [], { test: true });
    expect(h.spinProp()).toMatchObject({ test: true });
    await h.time.advance(ALL_THE_WAY);
    expect(h.said).toEqual([]);
    expect(h.entry().wheel.choices.every((c) => !c.off)).toBe(true);
    expect(h.landed[0]!.meta.test).toBe(true);
  });

  it("spins a giveaway's names (O-33) marked as names, so family friendly covers them and the result reads Giveaway winner", async () => {
    const h = await setup();
    const spun = h.wheels.spinNames({ names: ["mossy_owl", "Rookwood", "tin_can_tom"], landed: 1, title: "Elden Ring key", test: false });
    expect(spun.ok).toBe(true);
    await h.time.advance(1);
    expect(h.spinProp()).toMatchObject({
      wheel: "Elden Ring key",
      names: true,
      landed: 1,
      choices: [
        { label: "mossy_owl", shares: 1 },
        { label: "Rookwood", shares: 1 },
        { label: "tin_can_tom", shares: 1 },
      ],
    });
    expect(h.wheels.spinNames({ names: ["only_one"], landed: 0, title: "x", test: false })).toMatchObject({ ok: false });
  });

  it("a giveaway's names leave the queue, or the stream, when it is cancelled, and a rehearsal's go with the rehearsal", async () => {
    const h = await setup();
    const spin = (rehearsal = false) => {
      const spun = h.wheels.spinNames({ names: ["mossy_owl", "Rookwood"], landed: 1, title: "Key", test: rehearsal, rehearsal });
      if (!spun.ok) throw new Error(spun.reason);
      return spun;
    };
    const first = spin();
    const second = spin();
    await h.time.advance(1);
    second.cancel();
    expect(await second.done).toBe(false);
    first.cancel();
    expect(await first.done).toBe(false);
    expect(h.spinProp()).toBeNull();

    h.scheduler.hold("alerts");
    const pretend = spin(true);
    await h.time.advance(1);
    expect(h.scheduler.endRehearsal()).toBe(1);
    expect(await pretend.done).toBe(false);
    expect(h.scheduler.state().lanes[0]).toMatchObject({ queued: [], heldCounts: { total: 0, test: 0 } });
  });

  it("a spin by a rehearsal's rule, or the streamer's press in one, says it was pretend also when it lands after the end", async () => {
    const h = await setup({ engine: true });
    await h.rules.add({ name: "Spin", kind: "custom", triggers: [{ event: "twitch.follow" }], actions: { type: "action", action: "wheel.spin", params: { wheel: h.id } } } as never); // prettier-ignore
    h.setRehearsing(true);
    h.bus.publish({ type: "twitch.follow", source: "rehearsal", payload: { user: { id: "9", login: "madeup", displayName: "madeup" } } }, { rehearsal: true });
    h.wheels.spin(h.id, "dashboard");
    await h.time.settle();
    h.setRehearsing(false);
    await h.time.advance(ALL_THE_WAY * 3);
    expect(h.landed.map((l) => l.meta.rehearsal)).toEqual([true, true]);
  });

  it("while rehearsal is on, it spins and lands, but nothing goes to chat and nothing is kept", async () => {
    const h = await setup();
    h.change((w) => ({ ...w, takeOff: true, command: { ...w.command, on: true, waitSeconds: 600 } }));
    h.setRehearsing(true);
    await h.command("pretend_viewer", [], { rehearsal: true });
    expect(h.spinProp()).toMatchObject({ test: false, by: "pretend_viewer" });
    await h.time.advance(ALL_THE_WAY);
    expect(h.said).toEqual([]);
    expect(h.entry().wheel.choices.every((c) => !c.off)).toBe(true);
    expect(h.landed[0]!.meta.rehearsal).toBe(true);
    // Its wait wasn't started either.
    await h.command("tin_can_tom", []);
    expect(h.turns()).toHaveLength(1);
    // A real viewer's spin meanwhile is real: said, and its choice taken off.
    await h.time.advance(ALL_THE_WAY + 2_000);
    expect(h.said).toHaveLength(1);
    expect(h.landed[1]!.meta.rehearsal).not.toBe(true);
    expect(h.entry().wheel.choices.filter((c) => c.off)).toHaveLength(1);
  });
});

describe("saving", () => {
  it("takes what a window kept while the Core was away, also when that comes before it has started", async () => {
    const closed = await setup();
    await closed.settings.flush();
    let answer: unknown;
    const { entry } = await setup({
      fs: closed.fs,
      before: (wheels) => {
        const { wheel, rev } = wheels.state().wheels[0]!;
        answer = wheels.save(rev, { ...wheel, name: "Typed meanwhile" });
      },
    });
    expect(answer).toMatchObject({ ok: true });
    expect(entry().wheel.name).toBe("Typed meanwhile");
  });

  it("refuses a save from a window that started from an older one", async () => {
    const h = await setup();
    const { wheel, rev } = h.entry();
    expect(h.wheels.save(rev, { ...wheel, name: "Dares" })).toMatchObject({ ok: true });
    expect(h.wheels.save(rev, { ...wheel, name: "Forfeits 2" })).toEqual({
      ok: false,
      reason: "This wheel was changed somewhere else, so here it is as it is now.",
      changedElsewhere: true,
    });
    expect(h.entry().wheel.name).toBe("Dares");
  });

  it("two wheels can't have the same command, and Delete pressed twice or Undo pressed twice do it once", async () => {
    const h = await setup();
    h.change((w) => ({ ...w, command: { ...w.command, on: true } }));
    const other = h.wheels.create();
    if (!other.ok || !other.id) throw new Error("no wheel");
    const second = h.wheels.state().wheels.find((e) => e.wheel.id === other.id)!;
    expect(second.wheel.name).toBe("Wheel");
    expect(h.wheels.save(second.rev, { ...second.wheel, command: { ...second.wheel.command, on: true } })).toMatchObject({
      ok: false,
      reason: '!spin is already used by the wheel "Forfeits".',
    });
    const { wheel } = h.entry();
    expect(h.wheels.remove(h.id)).toMatchObject({ ok: true, id: h.id });
    expect(h.wheels.remove(h.id)).toMatchObject({ ok: true, id: null });
    expect(h.wheels.restore(wheel, 0)).toMatchObject({ ok: true });
    expect(h.wheels.restore(wheel, 0)).toMatchObject({ ok: true });
    expect(h.wheels.state().wheels.map((e) => e.wheel.name)).toEqual(["Forfeits", "Wheel"]);
    // Back as it was: the same id, choices, shares, command, reward, words and take-off.
    expect(h.entry().wheel).toEqual(wheel);
  });

  it("lists the commands of the wheels that are on, for rehearsal's pretend audience", async () => {
    const h = await setup();
    expect(h.wheels.commands()).toEqual([]);
    h.change((w) => ({ ...w, command: { ...w.command, on: true, word: "forfeit" } }));
    expect(h.wheels.commands()).toEqual(["!forfeit"]);
    h.wheels.setOn(h.id, false);
    expect(h.wheels.commands()).toEqual([]);
  });
});

describe("rules", () => {
  const spinRule = (wheel: string, event = WHEEL_LANDED_EVENT) => ({
    name: `Then ${wheel}`,
    kind: "custom",
    triggers: [{ event }],
    conditions: [],
    actions: { type: "action", action: "wheel.spin", params: { wheel } },
  });

  it("'The wheel lands' then 'Spin a wheel' of the same wheel spins it once more, not again and again, with an alert ahead", async () => {
    for (const ahead of [0, 12_000]) {
      const h = await setup({ engine: true });
      await h.addRule(spinRule("Forfeits"));
      if (ahead > 0) await h.alert(ahead);
      h.wheels.spin(h.id, "dashboard");
      await h.time.advance(120_000);
      // Yours, then the rule's: the rule's landing was its own doing, so it didn't start the rule again.
      expect(h.landed.map((l) => h.by(l).via)).toEqual(["you", "rule"]);
    }
  });

  it("'The wheel lands' then 'Spin Bonus' spins Bonus once for each spin of yours, however many alerts come in meanwhile", async () => {
    for (const alerts of [0, 1, 50]) {
      const h = await setup({ engine: true });
      expect(h.wheels.create("Bonus")).toMatchObject({ ok: true });
      await h.addRule(spinRule("Bonus"));
      h.wheels.spin(h.id, "dashboard");
      // Follows every 12 seconds from 3 seconds in (a raid's followers, a busy night): each holds the lane for 8 seconds.
      for (let k = 0; k < alerts; k++) h.time.schedule(() => void h.alert(8_000, `F${k}`), 3_000 + k * 12_000);
      await h.time.advance(10 * 60_000);
      expect(h.landed.map((l) => h.by(l).wheel.name)).toEqual(["Forfeits", "Bonus"]);
    }
  });

  it("a rule run for a viewer's event spins it for that viewer", async () => {
    const h = await setup({ engine: true });
    await h.addRule(spinRule("Forfeits", "twitch.follow"));
    h.bus.publish({
      type: "twitch.follow",
      source: "twitch",
      payload: { user: { id: "9", login: "newfan", displayName: "NewFan" }, followedAt: new Date(0).toISOString() },
    });
    await h.time.advance(ALL_THE_WAY + 3_000);
    expect(h.said).toEqual([{ text: "NewFan spun the wheel: Yes!", replyTo: null }]);
    expect(h.landed[0]!.event.payload).toMatchObject({ via: "rule", user: { id: "9", login: "newfan", displayName: "NewFan" } });
  });

  it("renaming a wheel moves steps that name it to its id, in rules and running orders; a new wheel with the old name isn't spun instead", async () => {
    const h = await setup({ engine: true });
    const rule = await h.addRule(spinRule("forfeits", "manual.fired"));
    const other = await h.addRule(spinRule("Dares", "manual.fired"));
    const show: Show = {
      id: "sh-friday1",
      name: "Friday",
      goLive: false,
      endStream: false,
      parts: [
        {
          id: "pt-start1",
          name: "Start",
          minutes: null,
          movesOn: false,
          things: [{ id: "th-spin01", action: { type: "action", action: "wheel.spin", params: { wheel: "Forfeits" } } }],
        },
      ],
    };
    await h.settings.set(showsArea, { ...h.settings.get(showsArea), shows: [show] });
    h.change((w) => ({ ...w, name: "Dares and forfeits" }));
    await h.time.advance(10);
    expect(h.rules.get(rule.id)!.actions).toMatchObject({ params: { wheel: h.id } });
    // Another wheel's step is left alone.
    expect(h.rules.get(other.id)!.actions).toMatchObject({ params: { wheel: "Dares" } });
    expect(h.settings.get(showsArea).shows[0]!.parts[0]!.things[0]!.action).toMatchObject({ params: { wheel: h.id } });
    const made = h.wheels.create("Forfeits");
    if (!made.ok || !made.id) throw new Error("no wheel");
    h.engine().runRule(rule.id, { id: "m1", type: "manual.fired", timestamp: 0, source: "showsteward", payload: { ruleId: rule.id } }, { now: true });
    await h.time.advance(ALL_THE_WAY + 3_000);
    expect(h.landed.map((l) => h.by(l).wheel.id)).toEqual([h.id]);
  });
});
