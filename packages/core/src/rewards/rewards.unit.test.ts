/**
 * Channel point rewards (S-14, S-15, X-12) on the fake Twitch: a redemption is followed from its own event, and read again
 * after a missed one. The rest is in tests/features.
 */
import { appContract, eventCatalogue, type AppContract, type MethodName, type RewardFieldsInput } from "@showsteward/protocol";
import { describe, expect, it } from "vitest";
import { createEventBus, createRuleStore, rulesArea } from "../engine/index.js";
import { createHelixClient } from "../helix/index.js";
import { silentLogger, type HttpClient } from "../ports/index.js";
import { createMemoryFileSystem, createSettings } from "../settings/index.js";
import { createFakeRewards, createTwitchHarness, type FakeUser } from "../twitch-fake/index.js";
import { createRewardOrder, rewardOrderArea } from "./reward-order.js";
import { createRewards, REQUESTS_FRESH_MS } from "./rewards.js";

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
  const settings = createSettings({ root: "/s", clock: h.time.clock, logger: silentLogger, areas: [rulesArea, rewardOrderArea], fs: createMemoryFileSystem() });
  await settings.open();
  const rules = createRuleStore({ settings, clock: h.time.clock, logger: silentLogger });
  const rewards = createRewards({
    helix,
    broadcasterId: () => (h.auth.state().broadcaster.status === "signed-in" ? (h.auth.state().broadcaster.account?.userId ?? null) : null),
    rules,
    order: createRewardOrder({ settings, logger: silentLogger }),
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

describe("channel point rewards", () => {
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

  it("reads a reward's limits as Twitch has them, turns them off again, and won't change one made elsewhere", async () => {
    const t = await setup();
    const { id } = await t.call("rewards.save", { reward: hydrate });
    expect((await t.call("rewards.list", {})).rewards[0]).toMatchObject({ maxPerStream: null, maxPerUserPerStream: 2 });
    const off = await t.call("rewards.save", { id, reward: { ...hydrate, cooldownSeconds: null, maxPerUserPerStream: null } });
    expect(off).toMatchObject({ cooldownSeconds: null, maxPerUserPerStream: null });
    const other = t.fake.addOther({ title: "Posture check", cost: 200 });
    await expect(t.call("rewards.setEnabled", { id: other.id, enabled: false })).rejects.toThrow("only the rewards it made");
  });

  it("recreates a reward with its cooldown and what it played, and takes only the new one out of that rule when it goes", async () => {
    const t = await setup();
    const old = t.fake.addOther({ title: "Posture check", cost: 200, global_cooldown_setting: { is_enabled: true, global_cooldown_seconds: 30 } });
    await t.rules.add({
      name: "Posture check",
      kind: "reward",
      triggers: [{ event: "twitch.reward.redeemed", reward: { id: old.id } }],
      actions: { type: "sequence", steps: [{ type: "wait", ms: 1_000 }], stopOnError: false },
    });
    const playsFor = () => t.rules.list().flatMap((r) => r.triggers.map((x) => x.reward?.id));
    const copy = await t.call("rewards.recreate", { id: old.id, title: "Posture check (new)" });
    expect(copy).toMatchObject({ cooldownSeconds: 30 });
    expect(playsFor()).toEqual([old.id, copy.id]);
    await t.call("rewards.remove", { id: copy.id });
    expect(playsFor()).toEqual([old.id]);
  });

  it("shows what a viewer typed, and plays at once again when a reward no longer waits for approval", async () => {
    const t = await setup();
    const waits = { ...hydrate, userInput: true, skipQueue: false };
    const { id } = await t.call("rewards.save", { reward: waits, happens: { animation: "confetti-burst", chat: null } });
    t.fake.redeem(id, viewer, "Clucky");
    expect((await t.call("rewards.requests", {})).requests.map((r) => r.input)).toEqual(["Clucky"]);
    const runsOn = () => t.rules.list().flatMap((r) => r.triggers.map((x) => x.event));
    expect(runsOn()).toEqual(["twitch.reward.redeemed", "twitch.reward.updated"]);
    await t.call("rewards.save", { id, reward: { ...waits, skipQueue: true } });
    expect(runsOn()).toEqual(["twitch.reward.redeemed"]);
  });
});
