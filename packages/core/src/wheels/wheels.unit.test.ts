/**
 * Wheels (S-44, O-25): closing while a spin is still being worked out, paid spins after a crash, two windows saving, and
 * wheels in rules. Spinning is in tests/features/viewers.
 */
import {
  eventCatalogue,
  WHEEL_LANDED_EVENT,
  WHEEL_SHOWN_MS,
  WHEEL_TIMES,
  type PlayerState,
  type Show,
  type StreamEvent,
  type Wheel,
} from "@showsteward/protocol";
import { describe, expect, it, vi } from "vitest";
import { createActionRegistry, createEngine, createEventBus, createRuleStore, rulesArea, type DeliveryMeta, type RuleInput } from "../engine/index.js";
import { silentLogger } from "../ports/index.js";
import { createScheduler } from "../scheduler/index.js";
import { createMemoryFileSystem, createSettings } from "../settings/index.js";
import { showsArea } from "../shows/index.js";
import { createFakeTime } from "../twitch-fake/index.js";
import { wheelPaidArea, wheelsArea } from "./area.js";
import { followWheelRename } from "./follow-rename.js";
import { alertsWaitOf, createWheels, type WheelRedemption, type WheelRefund } from "./wheels.js";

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

describe("viewers spin it", () => {
  it.each([
    { when: "turns", after: 1_000, landed: 0, back: ["x-erin"] },
    { when: "has landed and is still on show", after: WHEEL_TIMES.inMs + WHEEL_TIMES.spinMs + 500, landed: 1, back: [] },
  ])("closing doesn't wait for a wheel that $when", async ({ after, landed, back }) => {
    const h = await setup({ refund: () => Promise.resolve({ kind: "refunded" }) });
    h.change((w) => ({ ...w, reward: { on: true, id: "rw1", title: "Spin the wheel", cost: 2000 } }));
    h.redeem("erin");
    await h.time.advance(after);
    expect(h.landed).toHaveLength(landed);
    const closed = vi.fn();
    void h.wheels.stop().then(closed);
    await h.time.settle();
    expect(closed).toHaveBeenCalledOnce();
    expect(h.refunds.map((r) => r.redemptionId)).toEqual(back);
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
});

describe("tests and rehearsal", () => {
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

  it.each([
    { when: "turn", after: 1_000 },
    { when: "have landed and are still on show", after: WHEEL_TIMES.inMs + WHEEL_TIMES.spinMs + 500 },
    { when: "wait their turn", after: 1_000, held: true },
  ])("closing doesn't wait for a giveaway's names that $when, and says that it was closing", async ({ after, held }) => {
    const h = await setup();
    if (held) h.scheduler.hold("alerts");
    const spun = h.wheels.spinNames({ names: ["mossy_owl", "Rookwood"], landed: 1, title: "Key", test: false });
    if (!spun.ok) throw new Error(spun.reason);
    await h.time.advance(after);
    expect(h.spinProp() !== null).toBe(!held);
    const closed = vi.fn();
    const how = vi.fn();
    void h.wheels.stop().then(closed);
    void spun.done.then(how);
    await h.time.settle();
    expect(closed).toHaveBeenCalledOnce();
    expect(how).toHaveBeenCalledExactlyOnceWith("closing");
    expect(h.spinProp()).toBeNull();
  });
});

describe("what viewers see", () => {
  it("each choice as large as its chance, one spin at a time", async () => {
    const h = await setup();
    h.change((w) => ({ ...w, choices: w.choices.map((c, i) => ({ ...c, shares: i === 1 ? 3 : 1 })) }));
    h.wheels.spin(h.id, "dashboard");
    h.wheels.spin(h.id, "dashboard");
    await h.time.settle();
    expect(h.spinProp()).toMatchObject({ choices: [{ shares: 1 }, { shares: 3 }] });
    expect(h.wheels.state()).toMatchObject({ spinning: { wheel: h.id }, waiting: [{ wheel: h.id }] });
  });

  it("a test is marked as one; a pretend viewer starts no wait for a real one, and pretend names go with the rehearsal", async () => {
    const h = await setup();
    h.change((w) => ({ ...w, command: { ...w.command, on: true, waitSeconds: 600 } }));
    await h.command("tester", [], { test: true });
    expect(h.spinProp()).toMatchObject({ test: true });
    await h.time.advance(ALL_THE_WAY + 2_000);
    expect(h.landed[0]!.meta.test).toBe(true);
    h.setRehearsing(true);
    await h.command("pretend_viewer", [], { rehearsal: true });
    await h.time.advance(ALL_THE_WAY + 2_000);
    h.scheduler.hold("alerts");
    h.wheels.spinNames({ names: ["mossy_owl", "Rookwood"], landed: 1, title: "Key", test: true, rehearsal: true });
    await h.time.settle();
    expect(h.scheduler.endRehearsal()).toBe(1);
    h.setRehearsing(false);
    await h.command("tin_can_tom", []);
    expect(h.turns()).toHaveLength(1);
  });
});

describe("paid spins", () => {
  it("leave the five places a command has free, and give back nothing for a test; Activity says when Twitch refused", async () => {
    const h = await setup({ refund: () => Promise.resolve({ kind: "failed", reason: "Twitch said no." }) });
    h.change((w) => ({ ...w, reward: { on: true, id: "rw1", title: "Spin the wheel", cost: 2000 } }));
    for (let i = 1; i <= 7; i++) h.redeem(`viewer${i}`);
    await h.time.settle();
    expect(h.wheels.spin(h.id, "deck")).toMatchObject({ ok: true });
    h.wheels.setOn(h.id, false);
    h.redeem("tester", { test: true });
    await h.time.settle();
    expect(h.refunds).toEqual([]);
    h.redeem("bob");
    await h.time.settle();
    expect(h.refunds.map((r) => r.redemptionId)).toEqual(["x-bob"]);
    expect(h.notes.at(-1)).toMatchObject({ who: "bob", ok: false });
  });
});

describe("saving", () => {
  it("a window that started from an older wheel doesn't write over the newer one", async () => {
    const h = await setup();
    const { wheel, rev } = h.entry();
    h.wheels.save(rev, { ...wheel, name: "Dares" });
    expect(h.wheels.save(rev, { ...wheel, name: "Forfeits 2" })).toMatchObject({ ok: false, changedElsewhere: true });
    expect(h.entry().wheel.name).toBe("Dares");
  });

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
});

describe("rules", () => {
  const spinRule = (wheel: string, event = WHEEL_LANDED_EVENT) => ({
    name: `Then ${wheel}`,
    kind: "custom",
    triggers: [{ event }],
    conditions: [],
    actions: { type: "action", action: "wheel.spin", params: { wheel } },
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
