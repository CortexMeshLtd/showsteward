/**
 * Channel point rewards (S-14, S-15, X-12) on the fake Twitch's Channel Points endpoints, with real
 * sign-in, the real Helix client, rule store and engine. Each result is checked against the app
 * contract as the IPC server would.
 */
import { appContract, eventCatalogue, type AppContract, type MethodName, type RewardFieldsInput, type StreamEvent } from "@showsteward/protocol";
import { describe, expect, it } from "vitest";
import { createActionRegistry, createEngine, createEventBus, createRuleStore, rulesArea } from "../engine/index.js";
import { createHelixClient } from "../helix/index.js";
import { IpcMethodError } from "../ipc/index.js";
import { silentLogger, type HttpClient } from "../ports/index.js";
import { createMemoryFileSystem, createSettings } from "../settings/index.js";
import { createFakeRewards, createTwitchHarness, type FakeUser } from "../twitch-fake/index.js";
import { createRewards, REQUESTS_FRESH_MS, REWARDS_FRESH_MS } from "./rewards.js";

const streamer: FakeUser = { id: "1001", login: "comedymonkey", displayName: "comedymonkey" };
const viewer: FakeUser = { id: "2002", login: "rookwood", displayName: "Rookwood" };

const hydrate: RewardFieldsInput = {
  title: "Hydrate!",
  cost: 300,
  prompt: "Make the streamer take a drink of water.",
  colour: "#3bb3e0",
  cooldownSeconds: 300,
  maxPerUserPerStream: 2,
};

async function setup(options: { features?: ("rewards" | "alerts")[]; signedIn?: boolean } = {}) {
  const h = await createTwitchHarness();
  let asked = 0;
  const fake = createFakeRewards(h.twitch);
  if (options.signedIn !== false) await h.signIn(streamer, options.features ?? ["rewards"]);
  const http: HttpClient = { request: (request) => (asked++, h.twitch.request(request)) };
  const helix = createHelixClient({ tokens: h.auth, http, clock: h.time.clock, logger: silentLogger, schedule: h.time.schedule });
  const settings = createSettings({ root: "/s", clock: h.time.clock, logger: silentLogger, areas: [rulesArea], fs: createMemoryFileSystem() });
  await settings.open();
  const rules = createRuleStore({ settings, clock: h.time.clock, logger: silentLogger });
  const rewards = createRewards({
    helix,
    broadcasterId: () => (h.auth.state().broadcaster.status === "signed-in" ? (h.auth.state().broadcaster.account?.userId ?? null) : null),
    rules,
    lookups: {},
    clock: h.time.clock,
    logger: silentLogger,
  });
  let changes = 0;
  rewards.subscribe(() => changes++);
  /** Calls a method as the IPC server would: params parsed, result checked against the contract. */
  async function call<M extends MethodName<AppContract> & keyof typeof rewards.handlers>(method: M, params: unknown) {
    const spec = appContract.spec.methods[method];
    const parsed = spec.params.parse(params) as never;
    const result = await (rewards.handlers[method] as (p: never) => Promise<unknown>)(parsed);
    return spec.result.parse(result) as Awaited<ReturnType<(typeof rewards.handlers)[M]>>;
  }
  return { h, fake, rules, rewards, call, changes: () => changes, asked: () => asked };
}

const refusal = async (promise: Promise<unknown>): Promise<string> => {
  const err = await promise.then(
    () => null,
    (e: unknown) => e,
  );
  expect(err).toBeInstanceOf(IpcMethodError);
  return (err as IpcMethodError).message;
};

describe("channel point rewards", () => {
  it("lists rewards made here first, says why when Twitch cannot list them, and spots a channel without channel points (X-12)", async () => {
    const t = await setup();
    t.fake.addOther({ title: "Posture check", cost: 200 });
    await t.call("rewards.save", { reward: hydrate });
    const page = await t.call("rewards.list", {});
    expect(page.status).toBe("ready");
    expect(page.rewards.map((r) => [r.title, r.madeHere])).toEqual([
      ["Hydrate!", true],
      ["Posture check", false],
    ]);
    expect(page.rewards[0]).toMatchObject({ cost: 300, colour: "#3BB3E0", cooldownSeconds: 300, maxPerStream: null, maxPerUserPerStream: 2, skipQueue: true });
    expect(page.rewards[1]?.happens.summary).toBe("The Channel reward alert");

    t.fake.affiliate = false;
    await t.h.time.advance(REWARDS_FRESH_MS);
    expect(await t.call("rewards.list", {})).toMatchObject({ status: "not-affiliate", rewards: [] });

    const out = await setup({ signedIn: false });
    expect(await out.call("rewards.list", {})).toMatchObject({ status: "not-signed-in", rewards: [] });
  });

  it("makes and changes a reward with every S-15 field, and refuses a name in use, a reward made elsewhere and a missing permission", async () => {
    const t = await setup();
    const made = await t.call("rewards.save", {
      reward: { ...hydrate, userInput: true, maxPerStream: 10, paused: true, skipQueue: false },
      happens: { animation: "marquee-reward", chat: "Drink up, {user}!" },
    });
    const onTwitch = t.fake.rewards.get(made.id);
    expect(onTwitch).toMatchObject({
      title: "Hydrate!",
      cost: 300,
      is_user_input_required: true,
      is_paused: true,
      should_redemptions_skip_request_queue: false,
      max_per_stream_setting: { is_enabled: true, max_per_stream: 10 },
      max_per_user_per_stream_setting: { is_enabled: true, max_per_user_per_stream: 2 },
      global_cooldown_setting: { is_enabled: true, global_cooldown_seconds: 300 },
    });
    expect(made.happens).toMatchObject({ editable: true, animation: { id: "marquee-reward" }, chat: "Drink up, {user}!" });
    // UX-064: what plays only; "you approve" is the list's Done column, from skipQueue.
    expect(made.happens.summary).toBe("Marquee · Reward, and a chat message");

    // A message the rule editor made longer than S-15 keeps belongs to the rule editor; the list still loads.
    const rule = t.rules.list().find((r) => r.kind === "reward")!;
    await t.rules.update(rule.id, { actions: JSON.parse(JSON.stringify(rule.actions).replace("Drink up, {user}!", "x".repeat(501))) as typeof rule.actions });
    expect((await t.call("rewards.list", {})).rewards.find((r) => r.id === made.id)?.happens).toMatchObject({ editable: false, chat: null });
    await t.rules.update(rule.id, { actions: rule.actions });

    // Turning a limit off sends the pair, so Twitch switches it off.
    const changed = await t.call("rewards.save", { id: made.id, reward: { ...hydrate, cost: 450, cooldownSeconds: null, maxPerUserPerStream: null } });
    expect(changed).toMatchObject({ cost: 450, cooldownSeconds: null, maxPerUserPerStream: null, skipQueue: true });
    expect(t.fake.rewards.get(made.id)?.global_cooldown_setting.is_enabled).toBe(false);
    expect(t.changes()).toBe(2);

    expect(await refusal(t.call("rewards.save", { reward: { ...hydrate, title: "HYDRATE!" } }))).toBe(
      'You already have a reward called "Hydrate!". Twitch needs each reward to have its own name.',
    );
    const other = t.fake.addOther({ title: "Posture check", cost: 200 });
    expect(await refusal(t.call("rewards.setEnabled", { id: other.id, enabled: false }))).toContain("only the rewards it made");
    expect(await refusal(t.call("rewards.remove", { id: other.id }))).toContain("only the rewards it made");
    expect(() => appContract.spec.methods["rewards.save"].params.parse({ reward: { ...hydrate, title: "x".repeat(46) } })).toThrow(/at most 45/);

    const readOnly = await setup({ features: ["alerts"] });
    expect(await refusal(readOnly.call("rewards.save", { reward: hydrate }))).toContain("Allow on Twitch");
  });

  it("plays a reward's own animation instead of the Channel reward alert, and with approval only once it is accepted", async () => {
    const t = await setup();
    const played: string[] = [];
    const actions = createActionRegistry();
    actions.register({ name: "overlay.animation", label: "Play", parse: (p) => p, run: (p) => void played.push(String(p.animation)) });
    actions.register({ name: "chat.send", label: "Chat", parse: (p) => p, run: () => void played.push("chat") });
    actions.register({ name: "test.alert", label: "Alert", parse: (p) => p, run: () => void played.push("alert") });
    await t.rules.add({
      name: "Channel reward alert",
      kind: "alert",
      triggers: [{ event: "twitch.reward.redeemed", reward: { id: null } }],
      actions: { type: "action", action: "test.alert", params: {} },
    });
    const bus = createEventBus({ clock: t.h.time.clock, logger: silentLogger, catalogue: eventCatalogue });
    const engine = createEngine({ bus, rules: t.rules, actions, clock: t.h.time.clock, logger: silentLogger });
    const event = (type: string, rewardId: string, status?: string): StreamEvent => ({
      id: `e-${Math.random()}`,
      type,
      source: "twitch",
      timestamp: 0,
      payload: {
        user: { id: viewer.id, login: viewer.login, displayName: viewer.displayName },
        redemptionId: "r1",
        reward: { id: rewardId, title: "x", cost: 1 },
        input: "",
        ...(status ? { status } : {}),
      },
    });
    const run = async (e: StreamEvent): Promise<string[]> => {
      played.length = 0;
      engine.handle(e);
      await engine.settled();
      return [...played];
    };

    const instant = await t.call("rewards.save", { reward: hydrate, happens: { animation: "confetti-burst", chat: null } });
    expect(await run(event("twitch.reward.redeemed", instant.id))).toEqual(["confetti-burst"]);
    // No animation of its own: the alert plays (and the chat message with it).
    await t.call("rewards.save", { id: instant.id, reward: hydrate, happens: { animation: null, chat: "Cheers!" } });
    expect((await run(event("twitch.reward.redeemed", instant.id))).sort()).toEqual(["alert", "chat"]);

    const approved = await t.call("rewards.save", {
      reward: { ...hydrate, title: "Name a chicken", skipQueue: false },
      happens: { animation: "confetti-burst", chat: null },
    });
    expect(await run(event("twitch.reward.redeemed", approved.id))).toEqual([]);
    expect(await run(event("twitch.reward.updated", approved.id, "canceled"))).toEqual([]);
    expect(await run(event("twitch.reward.updated", approved.id, "fulfilled"))).toEqual(["confetti-burst"]);
    // Switching the mode alone keeps the animation and moves it back to "when redeemed".
    await t.call("rewards.save", { id: approved.id, reward: { ...hydrate, title: "Name a chicken", skipQueue: true } });
    expect(await run(event("twitch.reward.redeemed", approved.id))).toEqual(["confetti-burst"]);
  });

  it("recreates a reward made on Twitch under a new name, keeping what it played, and deletes one it made with its rule", async () => {
    const t = await setup();
    const old = t.fake.addOther({
      title: "Posture check",
      cost: 200,
      background_color: "#5FD38D",
      global_cooldown_setting: { is_enabled: true, global_cooldown_seconds: 30 },
    });
    await t.rules.add({
      name: "Posture check",
      kind: "reward",
      triggers: [{ event: "twitch.reward.redeemed", reward: { id: old.id } }],
      actions: { type: "sequence", steps: [], stopOnError: false },
    });
    expect(await refusal(t.call("rewards.recreate", { id: old.id, title: "posture CHECK" }))).toContain("its own name");
    const copy = await t.call("rewards.recreate", { id: old.id, title: "Posture check (new)" });
    expect(copy).toMatchObject({ madeHere: true, cost: 200, colour: "#5FD38D", cooldownSeconds: 30 });
    const rule = t.rules.list().find((r) => r.name === "Posture check");
    expect(rule?.triggers.map((x) => x.reward?.id)).toEqual([old.id, copy.id]);

    const mine = await t.call("rewards.save", { reward: hydrate, happens: { animation: "confetti-burst", chat: null } });
    const waiting = t.fake.redeem(copy.id, viewer);
    await t.call("rewards.remove", { id: mine.id });
    expect(t.fake.rewards.has(mine.id)).toBe(false);
    expect(t.rules.list().some((r) => r.triggers.some((x) => x.reward?.id === mine.id))).toBe(false);
    await t.call("rewards.remove", { id: copy.id });
    // The shared rule keeps the old reward; Twitch marks the copy's waiting redemption as done.
    expect(
      t.rules
        .list()
        .find((r) => r.name === "Posture check")
        ?.triggers.map((x) => x.reward?.id),
    ).toEqual([old.id]);
    expect(waiting.status).toBe("FULFILLED");
  });

  it("lists the waiting redemptions of rewards it made, and accepts or refunds them once", async () => {
    const t = await setup();
    const chicken = await t.call("rewards.save", { reward: { ...hydrate, title: "Name a chicken", userInput: true, skipQueue: false } });
    const instant = await t.call("rewards.save", { reward: hydrate });
    const first = t.fake.redeem(chicken.id, viewer, "Clucky");
    const second = t.fake.redeem(chicken.id, streamer, "Nugget");
    t.fake.redeem(instant.id, viewer);
    const waiting = await t.call("rewards.requests", {});
    expect(waiting.unavailable).toBeNull();
    expect(waiting.requests.map((r) => [r.rewardTitle, r.user.name, r.input])).toEqual([
      ["Name a chicken", "Rookwood", "Clucky"],
      ["Name a chicken", "comedymonkey", "Nugget"],
    ]);
    expect(await t.call("rewards.resolve", { rewardId: chicken.id, ids: [first.id], status: "fulfilled" })).toEqual({ done: 1 });
    expect(await t.call("rewards.resolve", { rewardId: chicken.id, ids: [second.id], status: "canceled" })).toEqual({ done: 1 });
    expect([first.status, second.status]).toEqual(["FULFILLED", "CANCELED"]);
    // Already finished: nothing changes, and it is not an error.
    expect(await t.call("rewards.resolve", { rewardId: chicken.id, ids: [first.id], status: "canceled" })).toEqual({ done: 0 });
    expect((await t.call("rewards.requests", {})).requests).toEqual([]);
  });

  it("follows each redemption from its own event without asking Twitch, reads again after a missed one, and shows nothing of another channel", async () => {
    const t = await setup();
    const rewards = [];
    for (let i = 1; i <= 15; i++) rewards.push(await t.call("rewards.save", { reward: { ...hydrate, title: `Reward ${i}`, skipQueue: false } }));
    const bus = createEventBus({ clock: t.h.time.clock, logger: silentLogger, catalogue: eventCatalogue });
    t.rewards.watch(bus);
    const ids = async () => (await t.call("rewards.requests", {})).requests.map((r) => r.id);
    const tell = (type: "redeemed" | "updated", r: ReturnType<typeof t.fake.redeem>) =>
      bus.publish({
        type: `twitch.reward.${type}`,
        source: "twitch",
        payload: {
          user: { id: r.user.id, login: r.user.login, displayName: r.user.displayName },
          redemptionId: r.id,
          reward: { id: r.rewardId, title: "Reward", cost: 300 },
          input: r.input,
          ...(type === "updated" ? { status: "fulfilled" } : {}),
        },
      });
    for (let i = 0; i < 60; i++) t.fake.redeem(rewards[0]!.id, viewer);
    expect(await ids()).toHaveLength(60); // past Twitch's 50 a page

    const before = t.asked();
    const made = t.fake.redeem(rewards[1]!.id, viewer, "hello");
    tell("redeemed", made);
    expect(await ids()).toHaveLength(61);
    await t.call("rewards.resolve", { rewardId: made.rewardId, ids: [made.id], status: "fulfilled" });
    tell("updated", made);
    tell("redeemed", made); // late: it is finished for good
    expect(await ids()).not.toContain(made.id);
    expect(t.asked() - before).toBe(1); // accepting it, and nothing else

    // Accepted on Twitch while its answer to a read was on its way.
    const raced = t.fake.redemptions[0]!;
    await t.h.time.advance(REQUESTS_FRESH_MS);
    const reading = ids();
    tell("updated", raced);
    expect(await reading).not.toContain(raced.id);

    const missed = t.fake.redeem(rewards[2]!.id, viewer);
    expect(await ids()).not.toContain(missed.id);
    t.rewards.reread(); // the connection to Twitch came back
    expect(await ids()).toContain(missed.id);

    t.fake.rewards.clear(); // the other channel has none
    await t.h.signIn({ id: "3003", login: "other", displayName: "Other" }, [], undefined, true);
    expect(await ids()).toEqual([]);
  });
});
