/**
 * The engine end to end with fakes: bus -> rules -> conditions -> actions. The rules
 * here are V1's behaviours (commands.js, announce.js, the alerts in twitch.js) written as data.
 */
import { describe, expect, it } from "vitest";
import { silentLogger } from "../ports/index.js";
import { createMemoryFileSystem, createSettings } from "../settings/index.js";
import { createActionRegistry, showsTestTag } from "./actions.js";
import { createEventBus } from "./bus.js";
import { createEngine, RUN_RULE_ACTION, type EngineActivity, type EngineDeps } from "./engine.js";
import { createFakeTime, seededRandom } from "./fake-time.js";
import { createRuleStore, rulesArea } from "./rule-store.js";
import type { ActionNode, Rule, RuleInput } from "./rules.js";

const S = 1000;

async function setup(
  options: {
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
  it("the health check says what an action's failure was for five minutes", async () => {
    const { add, chat, user, say, engine, time } = await setup();
    expect(engine.health()).toEqual({ state: "ok" });
    await add({ name: "Hi", kind: "custom", triggers: [{ event: "chat.message" }], actions: say("x", { fail: true }) });
    chat(user("ann"), "hi");
    await time.advance(0);
    expect(engine.health()).toEqual({ state: "degraded", reason: "An action failed in the last five minutes. The latest: Twitch did not take the message." });
    await time.advance(5 * 60 * S + 1);
    expect(engine.health()).toEqual({ state: "ok" });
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
  it("gives a test of a rule that is off its turn, once asked to, and nothing else of that rule", async () => {
    const { time, store, engine, add, activity, user, actions } = await setup();
    actions.register({ name: "test.slow", label: "Slow", parse: () => null, run: (_p, ctx) => ctx.sleep(10 * S).then(() => undefined) });
    const rule = await add({ name: "Q", kind: "custom", triggers: [{ event: "twitch.follow" }], actions: { type: "action", action: "test.slow", params: {} } });
    await store.setEnabled(rule.id, false);
    const event = { type: "twitch.follow", source: "twitch", payload: { user: user("ann") }, id: "t", timestamp: 0 };
    expect(engine.runRule(rule.id, event, { test: true })).toMatchObject({ fired: false, reason: "Turned off." });
    expect(engine.runRule(rule.id, event, { test: true, evenOff: true }).fired).toBe(true);
    // Only a test may: a button that runs a rule for real doesn't get past its switch.
    expect(engine.runRule(rule.id, event, { evenOff: true })).toMatchObject({ fired: false });
    await time.advance(60 * S);
    expect(activity.filter((a) => a.type === "finished")).toHaveLength(1);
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
});

describe("engine: the rule editor's running options (S-17)", () => {
  const pal = { id: "9", login: "pal", displayName: "Pal" };
  const donation = (value: number) => ({
    type: "donation.received",
    source: "kofi",
    payload: { provider: "kofi", donorName: "Dee", amount: { value, currency: "GBP" }, message: "" },
  });

  it("starts a rule from any of its triggers", async () => {
    const { add, bus, said, say, user, settle } = await setup();
    await add({ name: "Hi", kind: "custom", triggers: [{ event: "twitch.raid" }, { event: "twitch.follow" }], actions: say("hi {user}") });
    bus.publish({ type: "twitch.follow", source: "twitch", payload: { user: user("ann") } });
    await settle();
    expect(said.map((s) => s.text)).toEqual(["hi ann"]);
  });

  it("runs the steps of a part of a show with its words, keeps what they set, and stops them with everything else", async () => {
    const { engine, said, say, time } = await setup();
    const owner = { id: "the-show", name: "The show", kind: "custom" as const };
    const event = { id: "e", type: "manual.fired", timestamp: 0, source: "manual" as const, payload: { ruleId: owner.id, from: "dashboard" } };
    const tree = (...steps: unknown[]) => ({ type: "sequence", stopOnError: false, steps }) as unknown as ActionNode;
    const first = engine.runTree(tree({ type: "set", name: "link", template: "clip 1" }, say("{link} {mine}")), { owner, event, variables: { mine: "yes" } });
    await first.done;
    expect([said.map((s) => s.text), first.set]).toEqual([["clip 1 yes"], { link: "clip 1" }]);
    const long = engine.runTree(tree({ type: "wait", ms: 5 * S }, say("never")), { owner, event });
    expect(engine.cancelAll()).toBe(1);
    await time.advance(10 * S);
    expect((await long.done).status).toBe("cancelled");
    expect(said).toHaveLength(1);
  });

  it("starts a rule only for the service its trigger names", async () => {
    const { add, bus, said, say, settle } = await setup();
    await add({ name: "Again", kind: "custom", triggers: [{ event: "donation.membership", paid: "again", from: "patreon" }], actions: say("again {service}") });
    for (const provider of ["patreon", "kofi"])
      bus.publish({
        type: "donation.membership",
        source: provider,
        payload: { provider, donorName: "Rook", amount: { value: 5, currency: "GBP" }, message: "", tier: "Gold", first: false },
      });
    await settle();
    expect(said.map((s) => s.text)).toEqual(["again Patreon"]);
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

  it("refuses a loop of rules that run each other", async () => {
    const { add, bus, store, said, say, activity, settle } = await setup();
    const a = await add({ name: "A", kind: "custom", triggers: [{ event: "twitch.follow" }], actions: say("a") });
    const b = await add({
      name: "B",
      kind: "custom",
      triggers: [{ event: "manual.fired" }],
      actions: { type: "action", action: RUN_RULE_ACTION, params: { rule: a.id } },
    });
    await store.update(a.id, { actions: { type: "action", action: RUN_RULE_ACTION, params: { rule: b.id } } });
    bus.publish({ type: "twitch.follow", source: "twitch", payload: { user: pal } });
    await settle();
    expect(said).toEqual([]);
    const lines = activity.flatMap((x) => (x.type === "finished" ? x.report.steps.map((st) => st.note ?? st.reason ?? "") : []));
    expect(lines).toContain('"A" is already running in this chain, so running it again would loop.');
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
});

describe("engine: while rehearsing (D-47)", () => {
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

  it("stops what a pretend viewer set off when the rehearsal ends, carries on with what a real event did, and a late one stays pretend (REH4-1)", async () => {
    const t = await rehearsing();
    const marker: ActionNode = { type: "action", action: "twitch.marker", params: {} };
    await t.add({
      name: "Thanks",
      kind: "custom",
      triggers: [{ event: "twitch.follow" }],
      conditions: [],
      actions: { type: "sequence", steps: [{ type: "wait", ms: 1500 }, t.say("Thanks {user} for the follow!"), marker] },
    });
    t.bus.publish({ type: "twitch.follow", source: "rehearsal", payload: { user: t.user("notreal_nia") } }, { rehearsal: true });
    t.bus.publish({ type: "twitch.follow", source: "twitch", payload: { user: t.user("real_rita") } }, { rehearsal: false });
    await t.time.advance(200);
    expect(t.engine.endRehearsal()).toBe(1);
    t.on.now = false;
    await t.time.advance(2 * S);
    // Real, and the rehearsal is over: the marker goes to Twitch.
    expect(t.said.map((s) => s.text)).toEqual(["Thanks real_rita for the follow!"]);
    expect(t.marked).toEqual(["marker"]);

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
