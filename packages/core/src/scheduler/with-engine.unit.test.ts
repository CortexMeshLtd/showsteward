/**
 * The engine and the alert queue together, on a fake clock: what each does on its own is tested beside it, and the faults
 * the audit of 2026-12-23 found were all between the two (a rule stopped while its alert plays, closing, panic, Clear).
 */
import { REAL_MONEY_EVENTS, type StreamEvent } from "@showsteward/protocol";
import { describe, expect, it } from "vitest";
import {
  createActionRegistry,
  createEngine,
  createEventBus,
  MAX_HELD_COMMANDS,
  parseActionNode,
  showsTestTag,
  type DeliveryMeta,
  type Rule,
  type RunReport,
} from "../engine/index.js";
import { createFakeTime } from "../twitch-fake/index.js";
import { heldBackByPanic } from "../panic/index.js";
import { silentLogger } from "../ports/index.js";
import { createQueuesHandlers } from "../queues-ipc/index.js";
import { createScheduler } from "./scheduler.js";
import { takeTurn } from "./turn.js";

const S = 1000;

function setup(more: { rehearsing?: boolean } = {}) {
  const time = createFakeTime();
  const bus = createEventBus({ clock: time.clock, logger: silentLogger });
  const scheduler = createScheduler({
    clock: time.clock,
    logger: silentLogger,
    schedule: time.schedule,
    rerun: (ruleId, event, options) => engine.runRule(ruleId, event, options),
    rehearsing: () => more.rehearsing === true,
  });
  const actions = createActionRegistry();
  const log: string[] = [];
  let panicOn = false;
  const who = (event: StreamEvent): string => (event.payload as { user?: { displayName?: string } }).user?.displayName ?? "you";
  actions.register<{ ms: number }>({
    name: "test.alert",
    label: "Play an alert",
    timeoutMs: 60 * S,
    parse: (p) => ({ ms: Number(p.ms ?? 5 * S) }),
    async run({ ms }, ctx) {
      const turn = await takeTurn(scheduler.request, ctx, { lane: "alerts", label: ctx.rule.name });
      if (!turn.ok) return void log.push(`${who(ctx.event)} ${turn.outcome}`);
      const how = [ctx.rehearsal ? "pretend" : "", showsTestTag(ctx) ? "tagged Test" : ""].filter(Boolean);
      log.push([`${who(ctx.event)} plays`, ...how].join(" "));
      turn.grant.signal.addEventListener("abort", () => log.push(`${who(ctx.event)} off screen`));
      await ctx.sleep(ms);
      turn.grant.release();
    },
  });
  actions.register<{ scene: string }>({
    name: "obs.switch-scene",
    label: "Switch the OBS scene",
    parse: (p) => ({ scene: String(p.scene) }),
    run: (p, ctx) => void log.push(`${who(ctx.event)} scene ${p.scene}`),
  });
  const rules: Rule[] = [];
  const engine = createEngine({
    bus,
    rules: { list: () => rules },
    actions,
    clock: time.clock,
    schedule: time.schedule,
    logger: silentLogger,
    isCommand: (word) => word !== "lol",
    holdBack: (definition, params, event) => (panicOn ? heldBackByPanic(definition.name, params, event) : null),
    rehearsal: { active: () => more.rehearsing === true, listInstead: () => null },
  });
  const reports: RunReport[] = [];
  engine.subscribe((a) => void (a.type === "finished" && reports.push(a.report)));
  engine.start();
  const queues = createQueuesHandlers({ scheduler, engine, settings: undefined as never, logger: silentLogger });
  const alert = { type: "action", action: "test.alert", params: {} };
  const scene = { type: "action", action: "obs.switch-scene", params: { scene: "Zoom" } };
  const rule = (id: string, trigger: object, steps: object[], over: Partial<Rule> = {}) =>
    void rules.push({
      id,
      name: id,
      kind: "custom",
      enabled: true,
      triggers: [trigger],
      conditions: [],
      actions: { type: "sequence", steps },
      whileRunning: "parallel",
      alsoPlayAlert: true,
      ...over,
    } as unknown as Rule);
  const user = (name: string) => ({ id: `id-${name}`, login: name.toLowerCase(), displayName: name, roles: [] });
  const send = (type: string, name: string, payload: object = {}, meta: Partial<DeliveryMeta> = {}) =>
    engine.handle({ id: `${type}-${name}`, type, timestamp: 0, source: "twitch", payload: { user: user(name), ...payload } }, { test: false, ...meta });
  let n = 0;
  const chat = (name: string, text: string, meta: Partial<DeliveryMeta> = {}) =>
    bus.publish({ type: "chat.message", source: "twitch", payload: { messageId: `m${++n}`, user: user(name), text } }, meta);
  const panic = {
    on() {
      panicOn = true;
      engine.holdCommands();
      scheduler.panicStop();
      engine.cancelAll();
      scheduler.panicHold();
    },
    undo(drop = false) {
      scheduler.panicLetGo({ drop });
      panicOn = false;
      return engine.letCommandsGo({ drop });
    },
  };
  const clear = () => queues["queues.clear"]({ lane: "alerts" });
  const lane = () => scheduler.state().lanes[0]!;
  return { time, bus, scheduler, engine, log, reports, rule, alert, scene, send, chat, panic, clear, lane };
}

const command = { event: "chat.command", command: { name: "zoom", aliases: [] } };

describe("a rule stopped while its alert is on screen", () => {
  it("takes the alert off, frees the lane for the next one, and closing stops the rules before the queue", async () => {
    const { time, rule, alert, send, log, engine, scheduler, reports } = setup();
    rule("follow", { event: "twitch.follow" }, [alert]);
    send("twitch.follow", "Ann");
    await time.settle();
    engine.cancelAll();
    send("twitch.follow", "Bob");
    await time.advance(3 * S);
    expect(log).toEqual(["Ann plays", "Ann off screen", "Bob plays"]);

    // As app/core.ts closes: the run says it was stopped, not that a step of it failed.
    engine.stop();
    scheduler.stop();
    await engine.settled();
    await time.settle();
    expect(log.at(-1)).toBe("Bob off screen");
    expect(reports.map((r) => `${r.status} ${r.failures.length}`)).toEqual(["cancelled 0", "cancelled 0"]);
  });
});

describe("while the panic button is on (decision record 69)", () => {
  it("keeps commands back until Undo, in order, then runs them; a raid's rule doesn't switch the scene; the streamer's press does", async () => {
    const { time, rule, alert, scene, send, chat, panic, log, engine, lane } = setup();
    rule("zoom", command, [scene, alert]);
    rule("raid", { event: "twitch.raid" }, [scene]);
    panic.on();
    chat("Ann", "!zoom");
    chat("Bob", "!zoom in");
    chat("Cy", "!lol"); // nothing answers to it, so it is no command to hold
    send("twitch.raid", "Raider");
    await time.settle();
    expect([log, engine.commandsHeld()]).toEqual([[], 2]);
    engine.fire("raid");
    await time.settle();
    expect(log).toEqual(["you scene Zoom"]);

    expect(panic.undo()).toEqual({ held: 2, pastLimit: 0 });
    await time.advance(20 * S);
    expect(log.slice(1)).toEqual(["Ann scene Zoom", "Bob scene Zoom", "Ann plays", "Bob plays"]);
    expect([engine.commandsHeld(), lane().queued.length]).toEqual([0, 0]);
    chat("Di", "!zoom");
    await time.settle();
    expect(log.at(-2)).toBe("Di scene Zoom");
  });

  it("drops them with Drop everything held, stops at the limit, and leaves a rehearsal's out when it ends", async () => {
    const { time, rule, scene, chat, panic, log, engine } = setup();
    rule("zoom", command, [scene]);
    panic.on();
    for (let i = 0; i < MAX_HELD_COMMANDS + 5; i++) chat("Ann", "!zoom");
    chat("Tester", "!zoom", { test: true }); // the streamer's own test is not held
    await time.settle();
    expect(engine.commandsHeld()).toBe(MAX_HELD_COMMANDS);
    log.length = 0;
    expect(panic.undo(true)).toEqual({ held: MAX_HELD_COMMANDS, pastLimit: 5 });

    panic.on();
    chat("Pretend", "!zoom", { rehearsal: true });
    chat("Real", "!zoom");
    engine.endRehearsal();
    panic.undo();
    await time.settle();
    expect(log).toEqual(["Real scene Zoom"]);
  });
});

describe("Replay (D-47, lesson 147)", () => {
  it("does one step of the running order again, though no rule made it", async () => {
    const { time, scheduler, engine, log, alert, scene, lane } = setup();
    engine.runTree(parseActionNode({ type: "sequence", steps: [scene, alert] }), {
      owner: { id: "show-part-1", name: "Starting", kind: "custom" },
      event: { id: "e1", type: "manual.fired", timestamp: 0, source: "manual", payload: {} },
    });
    await time.advance(10 * S);
    expect(log).toEqual(["you scene Zoom", "you plays"]);
    const [played] = lane().recent;
    expect(scheduler.replay(played!.jobId, { test: false })).toMatchObject({ ok: true });
    await time.advance(10 * S);
    // Its scene stays as it is: only what was on stream comes back. And that replay can be replayed too.
    expect(log).toEqual(["you scene Zoom", "you plays", "you plays"]);
    expect(scheduler.replay(lane().recent[0]!.jobId)).toMatchObject({ ok: true });
    await time.advance(10 * S);
    expect(log.at(-1)).toBe("you plays");
    expect(log).toHaveLength(4);
  });

  it("plays a pretend alert as pretend in its rehearsal, and as a test afterwards, never as real", async () => {
    const more = { rehearsing: true };
    const { time, scheduler, log, rule, alert, send, lane } = setup(more);
    rule("follow", { event: "twitch.follow" }, [alert]);
    send("twitch.follow", "Nia", {}, { rehearsal: true });
    await time.advance(10 * S);
    const pretend = lane().recent[0]!.jobId;
    expect(scheduler.replay(pretend, { test: false })).toMatchObject({ ok: true });
    await time.advance(10 * S);
    more.rehearsing = false;
    expect(scheduler.replay(pretend, { test: false })).toMatchObject({ ok: true });
    await time.advance(10 * S);
    send("twitch.follow", "Ann");
    await time.advance(10 * S);
    expect(scheduler.replay(lane().recent[0]!.jobId, { test: false })).toMatchObject({ ok: true });
    await time.advance(10 * S);
    expect(log).toEqual(["Nia plays pretend", "Nia plays pretend", "Nia plays tagged Test", "Ann plays", "Ann plays"]);
  });
});

describe("Clear (decision record 70)", () => {
  it("drops what waits with the rest of its rule, rules waiting their turn too, and leaves what plays and what real money paid for", async () => {
    const { time, rule, alert, scene, send, log, clear, engine, scheduler } = setup();
    rule("follow", { event: "twitch.follow" }, [alert, scene]);
    rule("points", { event: "twitch.reward.redeemed" }, [alert, scene]);
    rule("cheer", { event: "twitch.cheer" }, [alert, scene]);
    rule("one", { event: "twitch.raid.outgoing" }, [alert], { whileRunning: "queue" });
    send("twitch.follow", "Playing");
    await time.settle();
    send("twitch.reward.redeemed", "Points");
    send("twitch.cheer", "Bits");
    send("twitch.follow", "Late");
    for (const name of ["R1", "R2", "R3"]) send("twitch.raid.outgoing", name);
    await time.settle();
    expect(engine.startsWaiting()).toBe(2);
    expect(scheduler.state().lanes[0]!.queued).toHaveLength(4);

    expect(clear()).toEqual({ cleared: 5, kept: 1 });
    await time.advance(30 * S);
    expect(engine.startsWaiting()).toBe(0);
    // No "Points scene Zoom" and no "Late scene Zoom": those rules stopped with their alerts.
    expect(log.filter((l) => !l.endsWith("dropped") && !l.endsWith("skipped"))).toEqual([
      "Playing plays",
      "Playing scene Zoom",
      "Bits plays",
      "Bits scene Zoom",
    ]);
  });

  it("keeps the paid ones held and counted, after panic too, and lets the hold go when nothing is left", async () => {
    const { time, rule, alert, send, chat, panic, clear, lane, engine, scheduler } = setup();
    rule("follow", { event: "twitch.follow" }, [alert]);
    rule("cheer", { event: "twitch.cheer" }, [alert]);
    rule("zoom", command, [alert]);
    panic.on();
    send("twitch.follow", "Ann");
    send("twitch.cheer", "Bits", { bits: 500 });
    chat("Cy", "!zoom");
    await time.settle();
    expect(clear()).toEqual({ cleared: 2, kept: 1 });
    expect([engine.commandsHeld(), lane().heldBy, lane().heldCounts]).toEqual([0, "panic", { total: 1, byEventType: { "twitch.cheer": 1 }, test: 0 }]);
    panic.undo();
    expect(clear()).toEqual({ cleared: 0, kept: 1 });
    expect(lane().heldBy).toBe("after-panic");
    expect(lane().heldCatchUp?.kinds).toEqual([{ kind: "bits", count: 500 }]);

    scheduler.skip("alerts", lane().queued[0]!.jobId);
    expect(clear()).toEqual({ cleared: 0, kept: 0 });
    expect(lane().heldBy).toBeNull();
  });

  it("counts a paid test as a test, and everything a viewer pays money for as paid", async () => {
    const { time, rule, alert, send, clear } = setup();
    rule("any", { event: "twitch.cheer" }, [alert]);
    rule("sub", { event: "twitch.sub" }, [alert]);
    send("twitch.sub", "First");
    send("twitch.cheer", "Try", {}, { test: true });
    send("twitch.sub", "Sam");
    await time.settle();
    expect(clear()).toEqual({ cleared: 1, kept: 1 });
    expect(REAL_MONEY_EVENTS).toEqual(
      expect.arrayContaining(["twitch.cheer", "twitch.power_up", "twitch.gift.batch", "donation.received", "donation.shop_order"]),
    );
    expect(REAL_MONEY_EVENTS).not.toContain("twitch.reward.redeemed");
  });
});
