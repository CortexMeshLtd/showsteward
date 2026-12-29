/**
 * The engine end to end with fakes: bus -> rules -> conditions -> actions. The rules
 * here are V1's behaviours (commands.js, announce.js, the alerts in twitch.js) written as data.
 */
import { describe, expect, it } from "vitest";
import { silentLogger } from "../ports/index.js";
import { createMemoryFileSystem, createSettings } from "../settings/index.js";
import { createActionRegistry, showsTestTag } from "./actions.js";
import { createEventBus } from "./bus.js";
import { createEngine, MAX_RULE_CHAIN, RUN_RULE_ACTION, type EngineActivity, type EngineDeps, type RuleStatsPort } from "./engine.js";
import { createFakeTime, seededRandom } from "./fake-time.js";
import { createRuleStore, rulesArea } from "./rule-store.js";
import type { ActionNode, Rule, RuleInput } from "./rules.js";

const S = 1000;

async function setup(
  options: {
    stats?: RuleStatsPort;
    obsScene?: () => string | null;
    testMode?: () => boolean;
    showsAlert?: (rule: Rule) => boolean;
    rehearsal?: EngineDeps["rehearsal"];
  } = {},
) {
  const time = createFakeTime();
  const settings = createSettings({ root: "/s", clock: time.clock, logger: silentLogger, areas: [rulesArea], fs: createMemoryFileSystem() });
  await settings.open();
  let n = 0;
  const store = createRuleStore({ settings, clock: time.clock, logger: silentLogger, newId: () => `r${++n}` });
  const bus = createEventBus({ clock: time.clock, logger: silentLogger });
  const said: { text: string; test: boolean; at: number }[] = [];
  const actions = createActionRegistry();
  actions.register<{ template: string; fail: boolean }>({
    name: "chat.say",
    label: "Send a chat message",
    outsideEffects: true,
    parse: (p) => ({ template: String(p.template), fail: p.fail === true }),
    run(p, ctx) {
      if (p.fail) throw new Error("Twitch did not take the message.");
      said.push({ text: ctx.render(p.template), test: ctx.test, at: time.now() });
    },
  });
  const engine = createEngine({
    bus,
    rules: store,
    actions,
    clock: time.clock,
    schedule: time.schedule,
    logger: silentLogger,
    random: seededRandom(1),
    ...(options.stats ? { stats: options.stats } : {}),
    ...(options.obsScene ? { obsScene: options.obsScene } : {}),
    ...(options.testMode ? { testMode: options.testMode } : {}),
    ...(options.showsAlert ? { showsAlert: options.showsAlert } : {}),
    ...(options.rehearsal ? { rehearsal: options.rehearsal } : {}),
  });
  const activity: EngineActivity[] = [];
  engine.subscribe((a) => void activity.push(a));
  engine.start();

  const say = (template: string, more: Record<string, unknown> = {}) => ({ type: "action", action: "chat.say", params: { template, ...more } });
  const add = (rule: object) => store.add(rule as RuleInput);
  const user = (name: string, roles: string[] = []) => ({ id: `id-${name}`, login: name, displayName: name, roles });
  const chat = (who: ReturnType<typeof user>, text: string, publish: { test?: boolean; fromShowSteward?: boolean } = {}) =>
    bus.publish(
      { type: "chat.message", source: "twitch", payload: { messageId: `m${++n}`, user: who, text, fromShowSteward: publish.fromShowSteward === true } },
      { test: publish.test },
    );
  const skips = () => activity.filter((a) => a.type === "skipped").map((a) => (a.type === "skipped" ? `${a.rule.name}: ${a.reason}` : ""));
  const settle = () => time.advance(0);
  return { time, store, bus, actions, engine, said, activity, say, add, user, chat, skips, settle };
}

/** V1 commands.js defaults: a 15 s cooldown between any two commands, 60 s per viewer, mods skip both. */
const v1Command = (name: string, say: (t: string) => unknown) => ({
  name,
  kind: "command",
  triggers: [{ event: "chat.command", command: { name, aliases: [] } }],
  conditions: [
    { kind: "cooldown", per: "rule", seconds: 15, key: "commands", bypass: ["moderator", "broadcaster"] },
    { kind: "cooldown", per: "user", seconds: 60, key: "commands", bypass: ["moderator", "broadcaster"] },
  ],
  actions: say(`${name} by {user}`),
});

describe("engine: V1 chat commands as rules", () => {
  it("shares the cooldown across commands, keeps one per viewer, lets mods skip but still start it, and reads only the first word", async () => {
    const { time, add, chat, user, said, skips, say, settle } = await setup();
    await add(v1Command("party", say));
    await add(v1Command("rip", say));
    const [ann, bob, mo] = [user("ann"), user("bob"), user("mo", ["moderator"])];
    const t0 = time.now();

    chat(ann, "!party time"); // only the first word counts
    chat(ann, "great !party"); // not a command
    await time.advance(5 * S);
    chat(bob, "!rip");
    await time.advance(1 * S);
    chat(mo, "!RIP"); // mods skip the wait and restart it
    await time.advance(14 * S);
    chat(bob, "!party");
    await time.advance(2 * S);
    chat(bob, "!party");
    await time.advance(18 * S);
    chat(ann, "!rip");
    await settle();

    expect(said.map((s) => `${(s.at - t0) / S}s ${s.text}`)).toEqual(["0s party by ann", "6s rip by mo", "22s party by bob"]);
    expect(skips()).toEqual([
      "rip: On cooldown for 10 more seconds.",
      "party: On cooldown for 1 more second.",
      "rip: This viewer is on cooldown for 20 more seconds.",
    ]);
  });

  it("honours who may use a command, switched-off commands, aliases, and the !commands list", async () => {
    const { add, chat, user, said, skips, say, store, settle } = await setup();
    // V1 "who: subs" means subscribers, VIPs and mods.
    await add({
      ...v1Command("hype", say),
      triggers: [{ event: "chat.command", command: { name: "hype", aliases: ["hyped"] } }],
      conditions: [{ kind: "role", anyOf: ["subscriber", "vip", "moderator"] }],
    });
    const off = await add(v1Command("lurk", say));
    await store.setEnabled(off.id, false);
    await add({
      name: "commands",
      kind: "command",
      triggers: [{ event: "chat.command", command: { name: "commands" } }],
      conditions: [{ kind: "cooldown", per: "rule", seconds: 30 }],
      actions: say("Trade Bot commands: {commands}"),
    });

    chat(user("ann"), "!hype");
    chat(user("vee", ["vip"]), "!hyped");
    chat(user("ann"), "!lurk");
    chat(user("ann"), "!commands");
    chat(user("bob"), "!commands"); // V1: 30 s between list replies
    await settle();

    expect(said.map((s) => s.text)).toEqual(["hype by vee", "Trade Bot commands: !hype"]);
    expect(skips()).toEqual(["hype: Only for subscribers, VIPs or moderators.", "lurk: Turned off.", "commands: On cooldown for 30 more seconds."]);
  });
});

describe("engine: V1 announcers as timer rules", () => {
  it("posts only while live and never into an empty chat; its own posts do not count; 'post now' skips both checks", async () => {
    const { add, bus, chat, user, said, skips, say, engine, time } = await setup();
    const reminder = await add({
      name: "Commands reminder",
      kind: "timer",
      triggers: [{ event: "timer.fired", timer: { intervalSeconds: 900, atStreamStart: true } }],
      conditions: [
        { kind: "live", when: "live" },
        { kind: "chatActivity", minMessages: 10 },
      ],
      actions: say("type !commands for a list of commands"),
    });
    const tick = () => bus.publish({ type: "timer.fired", source: "timer", payload: { timerId: reminder.id, atStreamStart: false } });

    engine.setLive(false);
    tick();
    bus.publish({ type: "stream.started", source: "twitch", payload: { startedAt: 0 } });
    for (let i = 0; i < 9; i++) chat(user(`v${i}`), "hello");
    for (let i = 0; i < 3; i++) chat(user("showsteward"), "automatic post", { fromShowSteward: true });
    await time.advance(60 * S);
    tick();
    chat(user("v9"), "one more");
    await time.advance(60 * S);
    tick(); // posts
    await time.advance(900 * S);
    tick(); // chat has been quiet since
    expect(engine.fire(reminder.id).ok).toBe(true); // "Post it now"
    await time.advance(0);

    expect(said).toHaveLength(2);
    expect(skips()).toEqual([
      "Commands reminder: Only while you are live.",
      "Commands reminder: Chat is too quiet: 9 messages since it last ran, needs 10.",
      "Commands reminder: Chat is too quiet: 0 messages since it last ran, needs 10.",
    ]);
  });
});

describe("engine: ShowSteward's own chat messages", () => {
  it("never trigger a rule, so a reply rule cannot answer its own reply", async () => {
    const { add, chat, user, said, say, engine, settle } = await setup();
    await add({
      name: "Greet",
      kind: "custom",
      triggers: [{ event: "chat.message" }],
      conditions: [{ kind: "text", field: "message", mode: "contains", value: "hello" }],
      actions: say("hello {user}, welcome!"),
    });

    chat(user("ann"), "hello everyone");
    await settle();
    // The latest reply comes back from chat, marked as ShowSteward's own by the chat reader.
    for (let i = 0; i < 3; i++) {
      chat(user("showsteward"), said.at(-1)!.text, { fromShowSteward: true });
      await settle();
    }

    expect(said.map((s) => s.text)).toEqual(["hello ann, welcome!"]);
    expect(engine.snapshot().recentChatMessages).toBe(1); // its own line still does not count as chat activity
  });
});

describe("engine: first-time chatters and the OBS scene", () => {
  it("welcomes each viewer's first message once a stream, again after the next go-live, and asks OBS for the scene at the time", async () => {
    let scene: string | null = "Gaming";
    const { add, bus, chat, user, said, say, settle } = await setup({ obsScene: () => scene });
    await add({ name: "Welcome", triggers: [{ event: "chat.message" }], conditions: [{ kind: "firstChat" }], actions: say("Welcome in, {user}!") });
    await add({
      name: "On Gaming",
      triggers: [{ event: "twitch.follow" }],
      conditions: [{ kind: "obsScene", scenes: ["Gaming"], is: true }],
      actions: say("gaming"),
    });
    const ann = user("ann");
    chat(ann, "hi");
    chat(ann, "hi again");
    chat(user("bob"), "yo");
    // A test message from someone who has chatted is not a first message, and changes nothing.
    chat(ann, "test", { test: true });
    chat(user("cat"), "test", { test: true });
    await settle();
    bus.publish({ type: "stream.started", source: "twitch", payload: { startedAt: 0 } });
    chat(ann, "new stream");
    chat(user("cat"), "first real one");
    await settle();
    // The same stream, back after a drop: nobody is new.
    bus.publish({ type: "stream.ended", source: "twitch", payload: {} });
    bus.publish({ type: "stream.started", source: "twitch", payload: { startedAt: 1, newStream: false } });
    chat(ann, "still here");
    await settle();
    expect(said.filter((s) => !s.test).map((s) => s.text)).toEqual(["Welcome in, ann!", "Welcome in, bob!", "Welcome in, ann!", "Welcome in, cat!"]);
    expect(said.filter((s) => s.test).map((s) => s.text)).toEqual(["Welcome in, cat!"]);

    const fire = () => bus.publish({ type: "twitch.follow", source: "twitch", payload: { user: user("dee") } });
    fire();
    scene = "BRB";
    fire();
    scene = null;
    fire();
    await settle();
    expect(said.filter((s) => s.text === "gaming")).toHaveLength(1);
  });
});

describe("engine: alerts", () => {
  it("skips gifted subs on the sub alert and picks the cheer variation by amount", async () => {
    const { add, bus, said, say, settle } = await setup();
    await add({
      name: "Sub",
      kind: "alert",
      triggers: [{ event: "twitch.sub" }],
      conditions: [{ kind: "field", field: "isGift", equals: false }],
      actions: say("{user} subscribed at {tier}"),
    });
    await add({
      name: "Small cheer",
      kind: "alert",
      triggers: [{ event: "twitch.cheer" }],
      conditions: [{ kind: "amount", field: "bits", max: 999 }],
      actions: say("{user} cheered {bits}"),
    });
    await add({
      name: "Big cheer",
      kind: "alert",
      triggers: [{ event: "twitch.cheer" }],
      conditions: [{ kind: "amount", field: "bits", min: 1000 }],
      actions: say("HUGE: {user} cheered {bits}"),
    });
    const sam = { id: "1", login: "sam", displayName: "Sam" };
    bus.publish({ type: "twitch.sub", source: "twitch", payload: { user: sam, tier: 2, isGift: false } });
    bus.publish({ type: "twitch.sub", source: "twitch", payload: { user: sam, tier: 1, isGift: true } });
    bus.publish({ type: "twitch.cheer", source: "twitch", payload: { user: sam, bits: 1500, message: "" } });
    bus.publish({ type: "twitch.cheer", source: "twitch", payload: { user: null, bits: 50, message: "" } });
    await settle();
    expect(said.map((s) => s.text)).toEqual(["Sam subscribed at Tier 2", "HUGE: Sam cheered 1500", "Anonymous cheered 50"]);
  });
});

describe("engine: test runs, activity and health", () => {
  it("marks test runs for every action and leaves cooldowns and chat activity alone", async () => {
    const { add, chat, user, said, say, engine, settle } = await setup();
    await add(v1Command("party", say));
    chat(user("ann"), "!party", { test: true });
    chat(user("ann"), "!party");
    await settle();
    expect(said.map((s) => s.test)).toEqual([true, false]);
    expect(engine.snapshot().recentChatMessages).toBe(1);
  });

  it("runs every rule as a test while test mode (D-21) is on", async () => {
    let on = true;
    const { add, chat, user, said, say, settle, time } = await setup({ testMode: () => on });
    await add(v1Command("party", say));
    chat(user("ann"), "!party");
    await settle();
    on = false;
    await time.advance(61 * S);
    chat(user("ann"), "!party");
    await settle();
    expect(said.map((s) => s.test)).toEqual([true, false]);
  });

  it("reports fired and finished runs, keeps the report for whenDone, and goes degraded after a failure", async () => {
    const { add, bus, say, activity, engine, settle } = await setup();
    expect(engine.health()).toEqual({ state: "ok" });
    await add({
      name: "Raid",
      kind: "alert",
      triggers: [{ event: "twitch.raid" }],
      actions: { type: "sequence", steps: [say("x", { fail: true }), say("Welcome raiders from {user}")] },
    });
    bus.publish({ type: "twitch.raid", source: "twitch", payload: { user: { id: "9", login: "pal", displayName: "Pal" }, viewers: 12 } });
    await settle();
    const fired = activity.find((a) => a.type === "fired");
    const report = await engine.whenDone(fired?.type === "fired" ? fired.runId : "");
    expect(report).toMatchObject({ status: "completed-with-failures", actionsRun: 2, failures: [{ reason: "Twitch did not take the message." }] });
    expect(report?.steps.map((s) => s.status)).toEqual(["failed", "done"]);
    expect(activity.map((a) => a.type)).toEqual(["fired", "finished"]);
    expect(engine.health()).toEqual({ state: "degraded", reason: "An action failed in the last five minutes. The latest: Twitch did not take the message." });
    engine.stop();
    expect(engine.health().state).toBe("degraded");
  });
  it("settles a stopped engine only once a cancelled run has finished putting things back", async () => {
    const { add, bus, actions, engine, time, settle } = await setup();
    let release = (): void => undefined;
    const putBack = new Promise<void>((resolve) => (release = resolve));
    const restored: boolean[] = [];
    // Like a timed OBS show/hide: wait, then put the source back, even when cancelled.
    actions.register({
      name: "test.flash",
      label: "Flash",
      outsideEffects: true,
      parse: () => ({}),
      async run(_p, ctx) {
        const finished = await ctx.sleep(10 * S);
        await putBack;
        restored.push(finished);
      },
    });
    await add({ name: "Flash", kind: "alert", triggers: [{ event: "twitch.raid" }], actions: { type: "action", action: "test.flash", params: {} } });
    bus.publish({ type: "twitch.raid", source: "twitch", payload: { user: { id: "9", login: "pal", displayName: "Pal" }, viewers: 12 } });
    await time.advance(S);

    engine.stop();
    let settled = false;
    void engine.settled().then(() => (settled = true));
    await settle();
    expect(settled).toBe(false);
    release();
    await settle();
    expect(restored).toEqual([false]);
    expect(settled).toBe(true);
  });
});

describe("engine: rules that set each other off", () => {
  async function scenes() {
    const h = await setup();
    const switched: string[] = [];
    const publish = (scene: string) =>
      h.bus.publish({ type: "obs.scene.changed", source: "obs", payload: { scene, sceneUuid: `u-${scene}`, previousScene: null } });
    const register = (causes: boolean) =>
      h.actions.register<{ scene: string }>({
        name: "obs.switch",
        label: "Switch",
        parse: (p) => ({ scene: String(p.scene) }),
        ...(causes ? { causes: (p) => ({ type: "obs.scene.changed", matches: (e) => e.scene === p.scene }) } : {}),
        async run(p, ctx) {
          await ctx.sleep(100);
          switched.push(p.scene);
          publish(p.scene);
        },
      });
    const when = (scene: string, to: string) =>
      h.add({
        name: `${scene} to ${to}`,
        kind: "custom",
        triggers: [{ event: "obs.scene.changed" }],
        conditions: [{ kind: "field", field: "scene", equals: scene }],
        actions: { type: "action", action: "obs.switch", params: { scene: to } },
      });
    return { ...h, switched, publish, register, when };
  }

  it("stop after one time round, and one the streamer switches to again still runs", async () => {
    const { time, switched, publish, register, when, skips } = await scenes();
    register(true);
    await when("A", "B");
    await when("B", "A");
    publish("A");
    await time.advance(60 * S);
    expect(switched).toEqual(["B", "A"]);
    expect(skips().filter((s) => s.includes("led to this"))).toEqual(["A to B: Its own actions led to this, so it was not started again."]);
    publish("A");
    await time.advance(60 * S);
    expect(switched).toEqual(["B", "A", "B", "A"]);
  });

  it("are switched off for a minute when they run away another way, which Activity is told; viewers' events never count", async () => {
    const { time, switched, publish, register, when, activity, add, bus, user, said, say } = await scenes();
    register(false); // an action ShowSteward cannot tell comes back as an event
    await when("A", "A");
    publish("A");
    await time.advance(30 * S);
    expect(switched).toHaveLength(20);
    expect(activity.filter((a) => a.type === "switched-off")).toMatchObject([{ rule: { name: "A to A" }, until: time.now() + 32 * S }]);
    publish("A");
    await time.advance(10 * S);
    expect(switched).toHaveLength(20);
    await time.advance(60 * S);
    publish("A");
    await time.advance(150);
    expect(switched).toHaveLength(21);

    await add({ name: "Follow", kind: "alert", whileRunning: "parallel", triggers: [{ event: "twitch.follow" }], actions: say("hi") });
    for (let i = 0; i < 100; i++) bus.publish({ type: "twitch.follow", source: "twitch", payload: { user: user(`v${i}`) } });
    await time.advance(1);
    expect(said).toHaveLength(100);
  });

  /** An action that makes "x.done" happen, after waiting `turnMs` for a turn (as a wheel waits behind an alert) and 1 more second. */
  async function makesDone(turnMs: number) {
    const h = await setup();
    let runs = 0;
    h.actions.register<null>({
      name: "x.make",
      label: "Make x",
      parse: () => null,
      causes: () => ({ type: "x.done", matches: () => true }),
      async run(_p, ctx) {
        runs++;
        const turn = new Promise<void>((resolve) => h.time.schedule(resolve, turnMs));
        await (ctx.whileQueued ? ctx.whileQueued(turn) : turn);
        await ctx.sleep(S);
        h.bus.publish({ type: "x.done", source: "showsteward", payload: {} });
      },
    });
    await h.add({ name: "Again", kind: "custom", triggers: [{ event: "x.done" }], actions: { type: "action", action: "x.make", params: {} } });
    return { ...h, runs: () => runs };
  }

  it("a rule whose action makes the event that started it runs once, not twice (the note is used up once per event)", async () => {
    const { time, bus, runs, skips } = await makesDone(0);
    bus.publish({ type: "x.done", source: "twitch", payload: {} });
    await time.advance(60 * S);
    expect(runs()).toBe(1);
    expect(skips()).toEqual(["Again: Its own actions led to this, so it was not started again."]);
  });

  it("knows its own doing when the action waited longer for its turn than the 15 seconds the note is kept", async () => {
    const { time, bus, runs, skips } = await makesDone(40 * S);
    bus.publish({ type: "x.done", source: "twitch", payload: {} });
    // Another event comes and goes while it waits, as alerts do.
    await time.advance(20 * S);
    bus.publish({ type: "twitch.follow", source: "twitch", payload: {} });
    await time.advance(120 * S);
    expect(runs()).toBe(1);
    expect(skips()).toEqual(["Again: Its own actions led to this, so it was not started again."]);
  });
});

describe("engine: what waits its turn", () => {
  it("runs the rule as it is when its turn comes, and not at all once it is off or gone", async () => {
    const { time, store, bus, add, said, activity, user, actions } = await setup();
    actions.register({ name: "test.slow", label: "Slow", parse: () => null, run: (_p, ctx) => ctx.sleep(10 * S).then(() => undefined) });
    const steps = (text: string) => ({
      type: "sequence",
      steps: [
        { type: "action", action: "chat.say", params: { template: text } },
        { type: "action", action: "test.slow", params: {} },
      ],
    });
    const rule = await add({ name: "Q", kind: "custom", triggers: [{ event: "twitch.follow" }], actions: steps("old") });
    const follow = () => bus.publish({ type: "twitch.follow", source: "twitch", payload: { user: user("ann") } });
    for (let i = 0; i < 4; i++) follow();
    await time.advance(S);
    await store.update(rule.id, { actions: steps("new") } as never);
    await time.advance(10 * S);
    expect(said.map((s) => s.text)).toEqual(["old", "new"]);
    await store.setEnabled(rule.id, false);
    await time.advance(60 * S);
    expect(said).toHaveLength(2);
    expect(activity.filter((a) => a.type === "dropped").map((a) => a.type === "dropped" && a.reason)).toEqual([
      "The rule was turned off before its turn came.",
      "The rule was turned off before its turn came.",
    ]);
    await store.setEnabled(rule.id, true);
    follow();
    await time.advance(S);
    expect(said).toHaveLength(3); // not stuck
  });

  it("gives a test of a rule that is off its turn, once asked to, and nothing else of that rule", async () => {
    const { time, store, engine, bus, add, said, activity, user, actions } = await setup();
    actions.register({ name: "test.slow", label: "Slow", parse: () => null, run: (_p, ctx) => ctx.sleep(10 * S).then(() => undefined) });
    const rule = await add({ name: "Q", kind: "custom", triggers: [{ event: "twitch.follow" }], actions: { type: "action", action: "test.slow", params: {} } });
    const event = { type: "twitch.follow", source: "twitch", payload: { user: user("ann") } } as const;
    bus.publish(event);
    bus.publish(event);
    await store.setEnabled(rule.id, false);
    const test = (options: object) => engine.runRule(rule.id, { ...event, id: "t", timestamp: 0 }, { test: true, ...options });
    expect(test({})).toMatchObject({ fired: false, reason: "Turned off." });
    expect(test({ evenOff: true }).fired).toBe(true);
    // Only a test may: a button that runs a rule for real doesn't get past its switch.
    expect(engine.runRule(rule.id, { ...event, id: "t", timestamp: 0 }, { evenOff: true })).toMatchObject({ fired: false });
    await time.advance(60 * S);
    expect(said).toEqual([]);
    expect(activity.filter((a) => a.type === "dropped")).toHaveLength(1);
    expect(activity.filter((a) => a.type === "finished")).toHaveLength(2);
    expect(store.get(rule.id)?.enabled).toBe(false);
  });
});

describe("engine: replays, deleted rules, long lists and a clock set back", () => {
  it("runs a replay as a test that shows no tag, except in test mode", async () => {
    let testMode = false;
    const { engine, actions, add, settle, activity } = await setup({ testMode: () => testMode });
    const seen: unknown[] = [];
    actions.register({ name: "test.seen", label: "Seen", parse: () => null, run: (_p, ctx) => void seen.push([ctx.test, showsTestTag(ctx)]) });
    const inner = await add({
      name: "Inner",
      kind: "custom",
      triggers: [{ event: "manual.fired" }],
      actions: { type: "action", action: "test.seen", params: {} },
    });
    const outer = await add({
      name: "Outer",
      kind: "custom",
      triggers: [{ event: "manual.fired" }],
      actions: { type: "action", action: RUN_RULE_ACTION, params: { rule: inner.id } },
    });
    const event = { id: "e", type: "twitch.follow", timestamp: 0, source: "twitch", payload: {} };
    engine.runRule(outer.id, event, { replay: true });
    await settle();
    testMode = true;
    engine.runRule(inner.id, event, { replay: true });
    await settle();
    expect(seen).toEqual([
      [true, false],
      [true, true],
    ]);
    expect(activity.filter((a) => a.type === "fired").map((a) => [a.test, a.replay === true])).toEqual([
      [true, true],
      [true, true],
      [true, false],
    ]);
  });

  it("tells the rule editor when the rule a step runs has been deleted", async () => {
    const { store, actions, add, say } = await setup();
    const target = await add({ name: "T", kind: "custom", triggers: [{ event: "manual.fired" }], actions: say("t") });
    const caller = await add({
      name: "C",
      kind: "custom",
      triggers: [{ event: "manual.fired" }],
      actions: { type: "action", action: RUN_RULE_ACTION, params: { rule: target.id } },
    });
    expect(actions.check(caller.actions)).toEqual([]);
    await store.remove(target.id);
    expect(actions.check(caller.actions)).toEqual([
      { path: "actions", action: RUN_RULE_ACTION, reason: "The rule it runs has been deleted. Choose another rule to run." },
    ]);
  });

  it("lists far more commands than one message holds, and says how many are left out", async () => {
    const { chat, user, said, say, add, settle } = await setup();
    for (let i = 100; i < 280; i++) await add({ ...v1Command(`command${i}`, say), conditions: [] });
    await add({ ...v1Command("commands", say), conditions: [], actions: say("{commands}") });
    chat(user("ann"), "!commands");
    await settle();
    const text = said[0]?.text ?? "";
    const shown = text.split(" and ")[0]?.split(" ") ?? [];
    expect(text.length).toBeGreaterThan(1200);
    expect(text.length).toBeLessThanOrEqual(1300);
    expect(shown.every((c) => /^!command\d{3}$/.test(c))).toBe(true);
    expect(text.endsWith(` and ${180 - shown.length} more`)).toBe(true);
  });

  it("does not make a cooldown longer when the computer's clock is set back", async () => {
    const { time, chat, user, said, say, add } = await setup();
    await add({ ...v1Command("party", say), conditions: [{ kind: "cooldown", per: "rule", seconds: 15 }] });
    chat(user("ann"), "!party");
    await time.advance(S);
    time.clock.now = () => new Date(time.now() - 3600 * S);
    chat(user("ann"), "!party"); // still waiting
    await time.advance(16 * S);
    chat(user("ann"), "!party");
    await time.advance(S);
    expect(said).toHaveLength(2);
  });
});

describe("engine: the rule editor's running options (S-17)", () => {
  const pal = { id: "9", login: "pal", displayName: "Pal" };
  const donation = (value: number) => ({
    type: "donation.received",
    source: "kofi",
    payload: { provider: "kofi", donorName: "Dee", amount: { value, currency: "GBP" }, message: "" },
  });

  it("waits its turn, runs alongside or ignores a new start while running, and any of several triggers starts it", async () => {
    const { actions, add, bus, time, skips } = await setup();
    const t0 = time.now();
    const started: string[] = [];
    actions.register<{ label: string }>({
      name: "test.slow",
      label: "Slow",
      parse: (p) => ({ label: String(p.label) }),
      async run(p, ctx) {
        started.push(`${(time.now() - t0) / S}s ${ctx.render(p.label)}`);
        await ctx.sleep(10 * S);
      },
    });
    const node = (label: string) => ({ type: "action", action: "test.slow", params: { label } });
    await add({ name: "Queue", kind: "custom", triggers: [{ event: "twitch.raid" }, { event: "twitch.follow" }], actions: node("queue {user}") });
    await add({ name: "Parallel", kind: "custom", whileRunning: "parallel", triggers: [{ event: "twitch.raid" }], actions: node("parallel") });
    await add({ name: "Ignore", kind: "custom", whileRunning: "ignore", triggers: [{ event: "twitch.raid" }], actions: node("ignore") });
    bus.publish({ type: "twitch.raid", source: "twitch", payload: { user: pal, viewers: 3 } });
    bus.publish({ type: "twitch.follow", source: "twitch", payload: { user: { ...pal, displayName: "Fen" } } });
    bus.publish({ type: "twitch.raid", source: "twitch", payload: { user: pal, viewers: 3 } });
    await time.advance(25 * S);
    expect(started).toEqual(["0s queue Pal", "0s parallel", "0s ignore", "0s parallel", "10s queue Fen", "20s queue Pal"]);
    expect(skips()).toEqual(["Ignore: Still running, and this rule ignores a new start until it has finished."]);
  });

  it("lets a rule replace the normal alert ('Also play the normal alert' off) only when it runs", async () => {
    const { add, bus, said, say, settle } = await setup();
    await add({ name: "Donation alert", kind: "alert", triggers: [{ event: "donation.received" }], actions: say("alert {amount}") });
    await add({
      name: "Big donation",
      kind: "custom",
      alsoPlayAlert: false,
      triggers: [{ event: "donation.received" }],
      conditions: [{ kind: "amount", field: "amount", min: 10, currency: "GBP" }],
      actions: say("big {amount}"),
    });
    bus.publish(donation(15));
    bus.publish(donation(5));
    await settle();
    expect(said.map((s) => s.text)).toEqual(["big £15.00", "alert £5.00"]);
  });

  it("plays no alert for an event that came in quietly, runs no rule at all for one from while it was closed, and a trigger may name its service", async () => {
    const { add, bus, said, say, settle, skips } = await setup();
    await add({ name: "Donation alert", kind: "alert", triggers: [{ event: "donation.received" }], actions: say("alert {amount}") });
    await add({ name: "Thanks", kind: "custom", triggers: [{ event: "donation.received" }], actions: say("thanks for {amount} on {service}") });
    await add({ name: "Tiltify only", kind: "custom", triggers: [{ event: "donation.received", from: "tiltify" }], actions: say("for {charity}") });
    bus.publish(donation(1), { quiet: "alerts" });
    bus.publish(donation(2), { quiet: "everything" });
    await settle();
    expect(said.map((s) => s.text)).toEqual(["thanks for £1.00 on Ko-fi"]);
    expect(skips()).toEqual(["Donation alert: This one is only listed, so its alert did not play."]);
    const tiltify = donation(3);
    bus.publish({ ...tiltify, source: "tiltify", payload: { ...tiltify.payload, provider: "tiltify", charity: "SpecialEffect" } });
    await settle();
    expect(said.slice(1).map((s) => s.text)).toEqual(["thanks for £3.00 on Tiltify", "for SpecialEffect", "alert £3.00"]);
  });

  it("tells new members from payments again, and names the service on supporters' events (decision record 65)", async () => {
    const { add, bus, said, say, settle } = await setup();
    const member = (provider: string, first: boolean) => ({
      type: "donation.membership",
      source: provider,
      payload: { provider, donorName: "Rook", amount: { value: 5, currency: "GBP" }, message: "", tier: "Gold", first },
    });
    await add({ name: "New", kind: "custom", triggers: [{ event: "donation.membership", paid: "new" }], actions: say("new {tier}") });
    await add({ name: "Again", kind: "custom", triggers: [{ event: "donation.membership", paid: "again", from: "patreon" }], actions: say("again {service}") });
    bus.publish(member("patreon", true));
    bus.publish(member("patreon", false), { quiet: "alerts" });
    bus.publish(member("kofi", false));
    await settle();
    expect(said.map((s) => s.text)).toEqual(["new Gold", "again Patreon"]);

    await add({
      name: "Ends",
      kind: "custom",
      triggers: [{ event: "supporter.membership_ended", from: "fourthwall" }],
      actions: say("{user} {why} {tier} on {service}"),
    });
    await add({ name: "Moves", kind: "custom", triggers: [{ event: "supporter.membership_changed" }], actions: say("{user} {change} to {tier}, {amount}") });
    const ended = (provider: string) => ({
      type: "supporter.membership_ended",
      source: provider,
      payload: { provider, donorName: "Rook", tier: "Gold", why: "expired" },
    });
    bus.publish(ended("patreon"));
    bus.publish(ended("fourthwall"));
    bus.publish({
      type: "supporter.membership_changed",
      source: "patreon",
      payload: { provider: "patreon", donorName: "Someone", tier: "", amount: { value: 3, currency: "GBP" }, change: "down" },
    });
    await settle();
    expect(said.slice(2).map((s) => s.text)).toEqual(["Rook expired Gold on Fourthwall", "Someone moved down to Member, £3.00"]);
  });

  it("runs the rules that show an alert when the turn of an event that came late has come, and the others at once", async () => {
    const { add, bus, engine, said, say, settle, skips } = await setup({ showsAlert: (rule) => rule.name === "Own alert" });
    const on = { kind: "custom", triggers: [{ event: "donation.received" }] };
    await add({ ...on, name: "Donation alert", kind: "alert", actions: say("alert {amount}") });
    await add({ ...on, name: "Thanks", actions: say("thanks for {amount}") });
    await add({ ...on, name: "Own alert", actions: say("own alert {amount}") });
    const replaces = { ...on, name: "Big donation", alsoPlayAlert: false, conditions: [{ kind: "amount", field: "amount", min: 10, currency: "GBP" }] };
    await add({ ...replaces, actions: say("big {amount}") });
    const texts = async () => {
      await settle();
      return said.splice(0).map((s) => s.text);
    };
    const publish = (amount: number) => {
      const sent = bus.publish(donation(amount), { quiet: "later" });
      if (!sent.ok) throw new Error(sent.error);
      return sent.value;
    };
    const [small, big, quiet] = [publish(5), publish(15), publish(6)];
    expect(await texts()).toEqual(["thanks for £5.00", "big £15.00", "thanks for £15.00", "thanks for £6.00"]);
    expect(skips().filter((s) => !s.startsWith("Big"))).toEqual([]);
    engine.handleAlerts(small);
    engine.handleAlerts(big);
    engine.handleAlerts(quiet, { quiet: "alerts" });
    expect(await texts()).toEqual(["own alert £5.00", "alert £5.00", "own alert £15.00", "own alert £6.00"]);
    expect(skips().filter((s) => !s.startsWith("Big"))).toEqual([
      'Donation alert: The rule "Big donation" plays instead of this alert.',
      "Donation alert: This one is only listed, so its alert did not play.",
    ]);
  });

  it("starts a rule at its own time before an ad, which may run a command only mods can type (decision 48)", async () => {
    const { add, bus, said, say, settle, chat, user } = await setup();
    const hide = await add({
      name: "hide",
      kind: "command",
      triggers: [{ event: "chat.command", command: { name: "hide", aliases: [] } }],
      conditions: [
        { kind: "role", anyOf: ["moderator"], minTier: null, ifFollowerUnknown: "deny" },
        { kind: "cooldown", per: "rule", seconds: 15, key: "commands", bypass: ["moderator"] },
      ],
      actions: say("hidden, ads in {ad_in} for {ad_length}"),
    });
    const run = { type: "action" as const, action: RUN_RULE_ACTION, params: { rule: hide.id } };
    await add({ name: "Ads", kind: "custom", triggers: [{ event: "twitch.ad_break.soon", before: 120 }], actions: run });
    await add({ name: "Donation", kind: "custom", triggers: [{ event: "donation.received" }], actions: run });
    await add({ name: "Cheer", kind: "custom", triggers: [{ event: "twitch.cheer" }], actions: run });
    // A viewer's command a moment before starts the cooldown every command shares, and does not hold this up.
    await add(v1Command("hi", say));
    chat(user("Pal"), "!hi");
    await settle();
    for (const before of [60, 120]) bus.publish({ type: "twitch.ad_break.soon", source: "ad-breaks", payload: { before, durationSeconds: 90 } });
    // Somebody did these, so "mods only" still holds.
    bus.publish({
      type: "donation.received",
      source: "kofi",
      payload: { provider: "kofi", donorName: "Pal", amount: { value: 5, currency: "GBP" }, message: "" },
    });
    bus.publish({ type: "twitch.cheer", source: "twitch", payload: { user: null, bits: 5, message: "" } });
    await settle();
    expect(said.map((s) => s.text)).toEqual(["hi by Pal", "hidden, ads in 2 minutes for 90 seconds"]);
  });

  it("runs another rule (checking its conditions), and refuses a loop", async () => {
    const { add, bus, store, said, say, activity, settle } = await setup();
    const thanks = await add({
      name: "Thanks",
      kind: "custom",
      triggers: [{ event: "manual.fired" }],
      conditions: [{ kind: "amount", field: "viewers", min: 10 }],
      actions: say("thanks {user}"),
    });
    await add({
      name: "Raid",
      kind: "custom",
      triggers: [{ event: "twitch.raid" }],
      actions: { type: "action", action: RUN_RULE_ACTION, params: { rule: thanks.id } },
    });
    const a = await add({ name: "A", kind: "custom", triggers: [{ event: "twitch.follow" }], actions: say("a") });
    const b = await add({
      name: "B",
      kind: "custom",
      triggers: [{ event: "manual.fired" }],
      actions: { type: "action", action: RUN_RULE_ACTION, params: { rule: a.id } },
    });
    await store.update(a.id, { actions: { type: "action", action: RUN_RULE_ACTION, params: { rule: b.id } } });
    bus.publish({ type: "twitch.raid", source: "twitch", payload: { user: pal, viewers: 12 } });
    bus.publish({ type: "twitch.raid", source: "twitch", payload: { user: pal, viewers: 2 } });
    bus.publish({ type: "twitch.follow", source: "twitch", payload: { user: pal } });
    await settle();
    expect(said.map((s) => s.text)).toEqual(["thanks Pal"]);
    const lines = activity.flatMap((a) => (a.type === "finished" ? a.report.steps.map((st) => st.note ?? st.reason ?? "") : []));
    expect(lines).toContain('Ran "Thanks".');
    expect(lines.some((l) => l.startsWith('Did not run "Thanks":'))).toBe(true);
    expect(lines).toContain('"A" is already running in this chain, so running it again would loop.');
    expect(MAX_RULE_CHAIN).toBe(8);
  });

  it("never lets two rules that run each other wait for each other for good (REL-17)", async () => {
    const { add, store, bus, engine, activity, say, time } = await setup();
    const runs = (rule: string): ActionNode => ({
      type: "sequence",
      stopOnError: false,
      steps: [
        { type: "wait", ms: S },
        { type: "action", action: RUN_RULE_ACTION, params: { rule } },
      ],
    });
    const a = await add({ name: "A", kind: "custom", triggers: [{ event: "twitch.follow" }], actions: say("a"), whileRunning: "queue" });
    const b = await add({ name: "B", kind: "custom", triggers: [{ event: "twitch.raid" }], actions: runs(a.id), whileRunning: "queue" });
    await store.update(a.id, { actions: runs(b.id) });
    // Both have started before either asks for the other.
    bus.publish({ type: "twitch.follow", source: "twitch", payload: { user: pal } });
    bus.publish({ type: "twitch.raid", source: "twitch", payload: { user: pal, viewers: 12 } });
    await time.advance(60 * S);
    expect(engine.snapshot().activeRuns).toBe(0);
    const said = activity.flatMap((x) => (x.type === "finished" ? x.report.failures.map((f) => f.reason) : []));
    expect(said.some((reason) => reason.endsWith("is waiting for this rule to finish, so waiting for it as well would never end."))).toBe(true);
    // And both still run afterwards.
    const before = activity.length;
    bus.publish({ type: "twitch.follow", source: "twitch", payload: { user: pal } });
    await time.advance(60 * S);
    expect(activity.slice(before).some((x) => x.type === "fired")).toBe(true);
    expect(engine.snapshot().activeRuns).toBe(0);
  });

  it("runs a tree that is no rule's: with variables, stopped with everything else, and never set off again by a rule it ran", async () => {
    const { add, engine, said, say, settle } = await setup();
    const owner = { id: "the-show", name: "The show", kind: "custom" as const };
    const event = { id: "e", type: "manual.fired", timestamp: 0, source: "manual" as const, payload: { ruleId: owner.id, from: "dashboard" } };
    const tree = (...steps: unknown[]) => ({ type: "sequence", stopOnError: false, steps }) as unknown as ActionNode;
    const first = engine.runTree(tree({ type: "set", name: "link", template: "clip 1" }, say("{link} {mine}")), { owner, event, variables: { mine: "yes" } });
    expect(await first.done).toMatchObject({ status: "completed", failures: [] });
    expect(first.set).toEqual({ link: "clip 1" });
    const thanks = await add({ name: "Thanks", kind: "custom", triggers: [{ event: "manual.fired" }], actions: say("thanks") });
    await engine.runTree(tree({ type: "action", action: RUN_RULE_ACTION, params: { rule: thanks.id } }), { owner, event }).done;
    await settle();
    expect(said.map((s) => s.text)).toEqual(["clip 1 yes", "thanks"]);
    const long = engine.runTree(tree({ type: "wait", ms: 5 * S }, say("never")), { owner, event });
    expect(engine.snapshot().activeRuns).toBe(1);
    expect(engine.cancelAll()).toBe(1);
    expect((await long.done).status).toBe("cancelled");
    expect(said).toHaveLength(2);
  });

  it("counts uses for {count}, fills {input}, and explains each check for a test", async () => {
    let runs = 0;
    const stats: RuleStatsPort = { runs: () => runs, started: () => void runs++, finished: () => undefined };
    const { add, chat, user, said, say, engine, settle } = await setup({ stats });
    const party = await add({ ...v1Command("party", say), actions: say("party number {count} {input}") });
    chat(user("ann"), "!party hard");
    await settle();
    expect(said.map((s) => s.text)).toEqual(["party number 1 hard"]);
    const event = {
      id: "e1",
      type: "chat.command",
      timestamp: 0,
      source: "test",
      payload: { messageId: "m", user: user("bob"), command: "party", args: [], argsText: "" },
    };
    expect(engine.explain(party.id, event)).toEqual([{ index: 0, pass: false, reason: "On cooldown for 15 more seconds." }]);
  });
});

describe("engine: while rehearsing (D-47)", () => {
  it("runs commands from the pretend audience, lists what would reach Twitch, and counts nothing", async () => {
    let on = true;
    let started = 0;
    const listed: string[] = [];
    const stats: RuleStatsPort = { runs: () => started, started: () => void started++, finished: () => undefined };
    const rehearsal: EngineDeps["rehearsal"] = {
      active: () => on,
      listInstead: (definition) => (definition.name === "twitch.marker" ? (listed.push(definition.label), "Rehearsal: listed, not sent.") : null),
    };
    const { add, bus, actions, said, say, user, settle, time } = await setup({ stats, rehearsal });
    const marked: string[] = [];
    actions.register({ name: "twitch.marker", label: "Add a stream marker", outsideEffects: true, parse: (p) => p, run: () => void marked.push("marker") });
    await add({
      ...v1Command("hype", say),
      actions: { type: "sequence", steps: [say("hype {user}"), { type: "action", action: "twitch.marker", params: {} }] },
    });
    const commands: boolean[] = [];
    bus.subscribe((_event, meta) => void commands.push(meta.rehearsal === true), { types: ["chat.command"] });

    bus.publish(
      { type: "chat.message", source: "rehearsal", payload: { messageId: "p1", user: user("pretend_penny"), text: "!hype", fromShowSteward: false } },
      { rehearsal: true },
    );
    await settle();
    expect(said.map((s) => s.text)).toEqual(["hype pretend_penny"]);
    expect(commands).toEqual([true]);
    expect(listed).toEqual(["Add a stream marker"]);
    expect(marked).toEqual([]);
    expect(started).toBe(0);

    // Once it ends, the same command counts and the marker goes (after the cooldown).
    await time.advance(20 * S);
    on = false;
    bus.publish({ type: "chat.message", source: "twitch", payload: { messageId: "r1", user: user("real_rita"), text: "!hype", fromShowSteward: false } });
    await settle();
    expect(started).toBe(1);
    expect(marked).toEqual(["marker"]);
  });

  /** A rehearsal switch, with the listing core.ts gives the engine, and a Twitch step that records whether it ran. */
  async function rehearsing() {
    const on = { now: true };
    const listed: string[] = [];
    const rehearsal: EngineDeps["rehearsal"] = {
      active: () => on.now,
      listInstead: (definition) => (definition.name.startsWith("twitch.") ? (listed.push(definition.label), "Rehearsal: listed, not sent.") : null),
    };
    const t = await setup({ rehearsal });
    const marked: string[] = [];
    t.actions.register({ name: "twitch.marker", label: "Add a stream marker", outsideEffects: true, parse: (p) => p, run: () => void marked.push("marker") });
    const pretendChat = (name: string, text: string, id: string) =>
      t.bus.publish(
        { type: "chat.message", source: "rehearsal", payload: { messageId: id, user: t.user(name), text, fromShowSteward: false } },
        { rehearsal: true },
      );
    return { ...t, on, listed, marked, pretendChat };
  }

  it("keeps a run pretend by what started it, and stops it when the rehearsal ends; a real event's run carries on, for real (REH4-1)", async () => {
    const t = await rehearsing();
    const marker: ActionNode = { type: "action", action: "twitch.marker", params: {} };
    await t.add({
      name: "Thanks",
      kind: "custom",
      triggers: [{ event: "twitch.follow" }],
      conditions: [],
      actions: { type: "sequence", steps: [{ type: "wait", ms: 1500 }, t.say("Thanks {user} for the follow!"), marker] },
    });
    const follow = (name: string, rehearsal: boolean) =>
      t.bus.publish({ type: "twitch.follow", source: rehearsal ? "rehearsal" : "twitch", payload: { user: t.user(name) } }, { rehearsal });
    follow("notreal_nia", true);
    follow("real_rita", false);
    await t.time.advance(200);
    // The rehearsal ends (run.ts calls this before the switch goes off): only the pretend run stops.
    expect(t.engine.endRehearsal()).toBe(1);
    t.on.now = false;
    await t.time.advance(2 * S);
    expect(t.said.map((s) => s.text)).toEqual(["Thanks real_rita for the follow!"]);
    // Real, and the rehearsal is over: the marker goes to Twitch.
    expect(t.marked).toEqual(["marker"]);
    expect(t.listed).toEqual([]);
    const finished = t.activity.filter((a) => a.type === "finished");
    expect(finished.map((a) => [a.rehearsal === true, a.type === "finished" && a.report.status])).toEqual([
      [true, "cancelled"],
      [false, "completed"],
    ]);

    // A run a rehearsal set going that gets past its end is still pretend: its Twitch step is listed, not run.
    const late = t.engine.runTree(
      { type: "sequence", stopOnError: false, steps: [marker] },
      {
        owner: { id: "show", name: "Show", kind: "custom" },
        event: { id: "e", type: "manual.fired", timestamp: 0, source: "manual", payload: {} },
        rehearsal: true,
      },
    );
    await late.done;
    expect(t.marked).toEqual(["marker"]);
    expect(t.listed).toEqual(["Add a stream marker"]);
  });

  it("keeps the rehearsal's cooldowns apart, and drops them when it ends (REH4-8)", async () => {
    const t = await rehearsing();
    await t.add({
      name: "discord",
      kind: "command",
      triggers: [{ event: "chat.command", command: { name: "discord", aliases: [] } }],
      conditions: [{ kind: "cooldown", per: "rule", seconds: 300, bypass: [] }],
      actions: t.say("discord by {user}"),
    });
    t.pretendChat("pretend_penny", "!discord", "p1");
    await t.settle();
    t.pretendChat("madeup_max", "!discord", "p2");
    await t.settle();
    expect(t.said.map((s) => s.text)).toEqual(["discord by pretend_penny"]);
    // A real viewer during the rehearsal is not held back by the pretend audience's cooldown.
    t.chat(t.user("real_rita"), "!discord");
    await t.settle();
    expect(t.said.map((s) => s.text)).toEqual(["discord by pretend_penny", "discord by real_rita"]);
    t.engine.endRehearsal();
    t.on.now = false;
    // The real one's cooldown is the real stream's.
    t.chat(t.user("real_sam"), "!discord");
    await t.settle();
    expect(t.said).toHaveLength(2);
    await t.time.advance(301 * S);
    t.chat(t.user("real_sam"), "!discord");
    await t.settle();
    expect(t.said.at(-1)?.text).toBe("discord by real_sam");
  });

  it("makes each pretend viewer a first-time chatter once in each rehearsal (REH4-9)", async () => {
    const t = await rehearsing();
    for (const kind of ["firstChat", "firstTimeChatter"])
      await t.add({
        name: kind,
        kind: "custom",
        triggers: [{ event: "chat.message" }],
        conditions: [{ kind }],
        actions: t.say(`${kind} {user}`),
      });
    t.pretendChat("pretend_penny", "hello", "p1");
    t.pretendChat("pretend_penny", "again", "p2");
    await t.settle();
    expect(t.said.map((s) => s.text)).toEqual(["firstChat pretend_penny", "firstTimeChatter pretend_penny"]);
    // The Chat panel marks the same line "first message" (D-05, gap fixes 2026-12-22).
    expect([t.engine.firstTimeChat("p1"), t.engine.firstTimeChat("p2")]).toEqual([true, false]);
    t.engine.endRehearsal();
    expect(t.engine.firstTimeChat("p1")).toBe(false);
    // The next rehearsal: new to the channel again.
    t.pretendChat("pretend_penny", "back", "p3");
    t.pretendChat("pretend_penny", "still here", "p4");
    await t.settle();
    expect(t.said.map((s) => s.text)).toEqual([
      "firstChat pretend_penny",
      "firstTimeChatter pretend_penny",
      "firstChat pretend_penny",
      "firstTimeChatter pretend_penny",
    ]);
    // A real viewer during a rehearsal is noted as having chatted this stream, as ever (no record of who chatted ever here).
    t.chat(t.user("real_rita"), "hi");
    t.chat(t.user("real_rita"), "hi again");
    await t.settle();
    expect(t.said.filter((s) => s.text.startsWith("firstChat real_rita")).map((s) => s.text)).toEqual(["firstChat real_rita"]);
  });
});
