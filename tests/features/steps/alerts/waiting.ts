/** "these alerts are waiting:", each by what a viewer or I did for it, and exactly these. */
import { expect } from "vitest";
import type { Buys } from "../../run/donations-world.js";
import { STARTER_ALERT_IDS } from "../../../../packages/core/src/starter-rules/index.js";
import { PEOPLE, type Person } from "../../run/people.js";
import { actionStep } from "../../run/rules-world.js";
import { Given, Then, type Under } from "../../run/steps.js";
import type { World } from "../../run/world.js";
import { allPlayed, lane, tests } from "../shared/alerts.js";
import { haveReward } from "../shared/rewards.js";
import { redeems } from "../shared/stream.js";
import { chatNotice, cheers, gifts, raids, resubscribes, usesPowerUp } from "../shared/support.js";

const { Kettle_Kat, SubSam, VipVera, Rookwood } = PEOPLE as Record<"Kettle_Kat" | "SubSam" | "VipVera" | "Rookwood", Person>;
const account = (who: Person): Record<string, string> => ({ user_id: who.id, user_login: who.login, user_name: who.name });
const follows = (world: World, who: Person): Promise<void> =>
  world.happens("channel.follow", { ...account(who), followed_at: new Date(world.time.now()).toISOString() });
const pays = (world: World, buys: Buys): Promise<void> =>
  world.donations.pays(buys.kind === "chat-gift" ? "fourthwall" : buys.kind === "wishlist-gift" ? "throne" : "kofi", {
    name: "Mossy Owl",
    money: { value: 5, currency: "GBP" },
    buys,
  });
/** A step of a rule or a command that waits its turn with the alerts. */
const asAnAlert = actionStep("overlay.animation", { animation: "theme:cheer", lane: "alerts", sound: { source: "none" }, wait: false });

const inOne = async (world: World, happens: () => Promise<void>): Promise<void> => {
  const client = await world.client();
  await client.request("queues.hold", { lane: "alerts" });
  await happens();
  await world.time.settle();
  expect((await client.request("queues.release", { lane: "alerts", mode: "summary" })).note).toBeNull();
};
/** A catch-up takes in all that is held, so it is made before the others. */
const FIRST: Record<string, (world: World) => Promise<void>> = {
  "a catch-up of 3 follows": (world) =>
    inOne(world, async () => {
      for (const who of [Kettle_Kat, SubSam, VipVera]) await follows(world, who);
    }),
  "a catch-up of a follow and a cheer": (world) =>
    inOne(world, async () => {
      await follows(world, Rookwood);
      await cheers(world, Rookwood, 100);
    }),
};
/** How each comes to wait: what happens on Twitch or Ko-fi, or what I press. */
const COMES: Record<string, (world: World) => Promise<unknown>> = {
  "a cheer from Kettle_Kat": (world) => cheers(world, Kettle_Kat, 100),
  "a follow": (world) => follows(world, Rookwood),
  "a raid": (world) => raids(world, Rookwood, 42),
  "a channel point reward": async (world) => {
    await haveReward(world, "Hydrate");
    await redeems(world, Rookwood, "Hydrate");
  },
  "something bought in Coins": async (world) => {
    const client = await world.client();
    const { currencies } = await client.request("points.get", {});
    const { id, login, name } = SubSam;
    await world.puts((core) => core.request("points.change", { currency: currencies[0]!.id, who: { id, login, name }, how: "set", amount: 100 }));
    await world.commands.have("!confetti", [{ costs: "50" }]);
    const command = (await world.commands.now("!confetti")).id;
    const { rule } = await client.request("rules.get", { id: command });
    await client.request("rules.save", { rule: { ...rule, actions: { type: "sequence", stopOnError: false, steps: [asAnAlert] } } });
    await world.says(SubSam, "!confetti");
  },
  "a test cheer": (world) => tests(world, "cheer"),
  "a cheer I replayed": async (world) => {
    const { recent } = await lane(world);
    const played = recent.find(({ outcome, label }) => outcome === "played" && label.includes(VipVera.name));
    await world.puts((client) => client.request("queues.replay", { jobId: played!.jobId }));
  },
  "a Power-up": (world) => usesPowerUp(world, SubSam, "On-screen celebration", 50),
  "a sub": (world) => world.happens("channel.subscribe", { ...account(SubSam), tier: "1000", is_gift: false, is_free_trial: false }),
  "a resub": (world) => resubscribes(world, Kettle_Kat, 6),
  "gifted subs": (world) => gifts(world, VipVera, 5),
  "a sub upgrade": (world) => chatNotice(world, SubSam, "prime_paid_upgrade", { prime_paid_upgrade: { sub_tier: "1000" } }),
  "a sub paid forward": async (world) => {
    // Its alert is off as it comes, as the gift before it has one.
    await world.puts((client) => client.request("alerts.setEnabled", { id: STARTER_ALERT_IDS["pay-it-forward"], enabled: true }));
    await chatNotice(world, SubSam, "pay_it_forward", { pay_it_forward: { gifter_is_anonymous: true } });
  },
  "a donation": (world) => pays(world, { kind: "donation" }),
  "a membership": (world) => pays(world, { kind: "membership", first: true, tier: "Gold" }),
  "a shop order": (world) => pays(world, { kind: "shop-order", count: 2 }),
  "a commission": (world) => pays(world, { kind: "commission" }),
  "a gift to chat": (world) => pays(world, { kind: "chat-gift", count: 1 }),
  "a wishlist gift": (world) => pays(world, { kind: "wishlist-gift", item: "Mug" }),
};

/** Which is which, by what the queue calls it. */
const waiting = new WeakMap<World, Map<string, string>>();
Given("these alerts are waiting:", async (world: World, { rows }: Under) => {
  const said = rows.map(({ alert = "" }) => alert);
  const unknown = said.filter((one) => !(one in FIRST) && !(one in COMES));
  if (unknown.length > 0) throw new Error(`Say how these come to wait, in steps/alerts/waiting.ts: ${unknown.join(" · ")}`);
  await world.overlay.ready();
  const { paused, queued } = await lane(world);
  // Or they would play, one after another.
  expect(paused, "alerts are paused").toBe(true);
  expect(queued).toEqual([]);
  const client = await world.client();
  // What has played before: a cheer to replay, and the test each service sends as I connect it.
  await client.request("queues.resume", { lane: "alerts" });
  if (said.includes("a cheer I replayed")) await cheers(world, VipVera, 100);
  if (said.some((one) => /donation|membership|order|commission/.test(one))) await world.donations.connect("kofi");
  if (said.includes("a gift to chat")) await world.donations.connect("fourthwall");
  if (said.includes("a wishlist gift")) await world.donations.connect("throne");
  await allPlayed(world);
  await client.request("queues.pause", { lane: "alerts" });
  const called = new Map<string, string>();
  waiting.set(world, called);
  const all = { ...FIRST, ...COMES };
  for (const one of [...said.filter((name) => name in FIRST), ...said.filter((name) => name in COMES)]) {
    await all[one]!(world);
    await world.time.settle();
    const fresh = (await lane(world)).queued.filter(({ jobId }) => !called.has(jobId));
    if (fresh.length !== 1) throw new Error(`After ${one}, these wait besides those before it: ${fresh.map(({ label }) => label).join(", ") || "none"}`);
    called.set(fresh[0]!.jobId, one);
  }
});
Then("these alerts are waiting:", async (world: World, { rows }: Under) => {
  await world.time.settle();
  const { queued } = await lane(world);
  const called = waiting.get(world);
  if (!called) throw new Error("Say first which alerts are waiting");
  const now = queued.map(({ jobId, label }) => called.get(jobId) ?? label);
  const wanted = rows.map(({ alert = "" }) => alert);
  expect({
    "waits, and shouldn't": now.filter((one) => !wanted.includes(one)),
    "doesn't wait": wanted.filter((one) => !now.includes(one)),
  }).toEqual({ "waits, and shouldn't": [], "doesn't wait": [] });
});
