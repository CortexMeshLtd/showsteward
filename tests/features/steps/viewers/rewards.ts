/** Making and changing my channel rewards, and the requests that wait for me. What Twitch has of them is in on-twitch.ts. */
import { expect } from "vitest";
import { newAnimationStep } from "../../../../packages/core/src/rules-ipc/index.js";
import { EXPORT_PART_LABELS, EXPORT_PARTS, type Reward } from "../../../../packages/protocol/src/index.js";
import { changed } from "../../run/fields.js";
import { personCalled, type Person } from "../../run/people.js";
import { at, Given, Then, When, word, type Under } from "../../run/steps.js";
import type { World } from "../../run/world.js";
import { onAnotherComputer } from "../shared/command-groups.js";
import { animationCalled, formOf, happens, haveReward, newReward, REWARD, rewardCalled, type RewardForm, waiting } from "../shared/rewards.js";
import { redeems } from "../shared/stream.js";

const saves = async (world: World, form: RewardForm, id?: string): Promise<void> => {
  const does = await happens(world, form);
  const { title, cost, prompt, colour, userInput, enabled, paused, cooldownSeconds, maxPerStream, maxPerUserPerStream, skipQueue } = form.reward;
  const reward = { title, cost, prompt, colour, userInput, enabled, paused, cooldownSeconds, maxPerStream, maxPerUserPerStream, skipQueue };
  await world.does((client) => client.request("rewards.save", { ...(id === undefined ? {} : { id }), reward, happens: does }));
};
When("I make the channel reward {string}", (world: World, title: string) => saves(world, newReward(title)));
When("I make the channel reward {string}, with:", (world: World, title: string, { rows }: Under) => saves(world, changed(REWARD, newReward(title), rows)));
/** The rewards as the page last had them: it keeps showing them while Twitch can't be reached. */
const seen = new WeakMap<World, Reward[]>();
async function onPage(world: World, title: string): Promise<Reward> {
  const { status, rewards } = await (await world.client()).request("rewards.list", {});
  if (status === "ready") seen.set(world, rewards);
  return (status === "ready" ? null : seen.get(world)?.find((one) => one.title === title)) ?? rewardCalled(world, title);
}
When("I change the channel reward {string} to have:", async (world: World, title: string, { rows }: Under) => {
  const it = await onPage(world, title);
  // What its page still has in it is written over what is there now.
  await saves(world, changed(REWARD, formOf(it), rows), it.id);
});
When("I turn {switch} the channel reward {string}", async (world: World, enabled: boolean, title: string) => {
  const { id } = await rewardCalled(world, title);
  await world.does((client) => client.request("rewards.setEnabled", { id, enabled }));
});
When("I delete the channel reward {string}", async (world: World, title: string) => {
  const { id } = await rewardCalled(world, title);
  await world.does((client) => client.request("rewards.remove", { id }));
});
When("I recreate the channel reward {string} as {string}", async (world: World, title: string, as: string) => {
  const { id } = await rewardCalled(world, title);
  await world.does((client) => client.request("rewards.recreate", { id, title: as }));
});
/** As "Test" on its row does: it is a test of its rule. */
When("I test the channel reward {string}", async (world: World, title: string) => {
  const { rule, skipQueue, cost } = await rewardCalled(world, title);
  if (!rule) {
    // Then it is the alert that every reward has.
    const { alerts } = await (await world.client()).request("alerts.list", {});
    const { id } = alerts.find(({ type }) => type === "reward")!;
    return world.does((client) => client.request("alerts.test", { id, sample: { reward: title, amount: cost } }));
  }
  await world.does((client) => client.request("rules.test", { id: rule, sample: { trigger: skipQueue ? 0 : 1 } }));
});

/** What viewers can do with it, beside what its page says. */
const VIEWERS: Record<string, { enabled?: false; paused?: true; redeemed?: true }> = {
  "can redeem it": {},
  "can't see it": { enabled: false },
  "can see it, and it is paused": { paused: true },
  "can't see it, and it is paused": { enabled: false, paused: true },
  "have redeemed it 1 time": { redeemed: true },
};
async function isFor(world: World, title: string, viewers: string): Promise<void> {
  const is = VIEWERS[viewers];
  if (!is) throw new Error(`Say what it is that viewers "${viewers}", in steps/viewers/rewards.ts`);
  const { id } = await rewardCalled(world, title);
  if (is.enabled === false) await world.puts((client) => client.request("rewards.setEnabled", { id, enabled: false }));
  if (is.redeemed) await redeems(world, personCalled("Kettle_Kat"), title);
}
Given("I have these channel rewards:", async (world: World, { rows }: Under) => {
  const rules = new Map<string, { rewards: string[]; animation?: string }>();
  for (const { name = "", animation, "own rule": rule, viewers, ...rest } of rows) {
    await haveReward(world, name, [
      ...Object.entries(rest)
        .filter(([, is]) => is !== "")
        .map(([what, is]) => ({ what: what[0]!.toUpperCase() + what.slice(1), is })),
      ...(animation && !rule ? [{ what: "Animation", is: animation }] : []),
      ...(viewers?.includes("paused") ? [{ what: "Paused", is: "on" }] : []),
    ]);
    if (viewers) await isFor(world, name, viewers);
    if (!rule) continue;
    const { id } = await rewardCalled(world, name);
    const it = rules.get(rule) ?? { rewards: [] };
    rules.set(rule, { ...it, rewards: [...it.rewards, id], ...(animation ? { animation } : {}) });
  }
  for (const [name, { rewards, animation }] of rules)
    // As "Open as a rule" leaves it: still the reward's own.
    await world.rules.have(
      name,
      {
        triggers: rewards.map((id) => ({ event: "twitch.reward.redeemed", reward: { id } })),
        steps: animation === undefined ? [] : [newAnimationStep(await animationCalled(world, animation), "reward")],
      },
      "reward",
    );
});

// ------------------------------------------------------------ in my own order

Given("I have the channel rewards {string}", async (world: World, titles: string) => {
  for (const title of titles.split(", ")) await haveReward(world, title);
});
Given("these channel rewards were made on Twitch:", async (world: World, { rows }: Under) => {
  for (const { name = "", cost = "" } of rows)
    await haveReward(world, name, [
      { what: "Made on", is: "Twitch" },
      { what: "Cost", is: cost },
    ]);
});
at("core").When("I move {string} above {string}", async (world: World, title: string, above: string) => {
  const [{ id }, { id: before }] = [await rewardCalled(world, title), await rewardCalled(world, above)];
  await world.does((client) => client.request("rewards.move", { id, before }));
});
at("screen").When("I move {string} above {string}", async (world: World, title: string, above: string) => {
  const screen = world.windows.front();
  // By its grip: its name is a link, which a browser drags too.
  await screen.hold(`Move ${title}`, true);
  await screen.letGoAbove(above);
});
Then("my channel rewards are in the order {string}", async (world: World, titles: string) => {
  await world.time.settle();
  const { rewards } = await (await world.client()).request("rewards.list", {});
  expect(rewards.map(({ title }) => title).join(", ")).toBe(titles);
});
Then("the rewards a rule can wait for are in the order {string}", async (world: World, titles: string) => {
  const { rewards } = await (await world.client()).request("rules.channelRewards", {});
  expect(rewards.map(({ title }) => title).join(", ")).toBe(titles);
});

When("I bring in a set-up file of only {string} on another computer", async (world: World, ticked: string) => {
  const parts = EXPORT_PARTS.filter((part) => EXPORT_PART_LABELS[part] === ticked);
  expect(parts).toHaveLength(1);
  await onAnotherComputer(world, () => Promise.resolve(), parts);
});
Then("no reward can be moved", async (world: World) => {
  const names = (await world.windows.front().names(["button"])).filter((name) => name.startsWith("Move "));
  expect(names).toEqual([]);
});

// ------------------------------------------------------------ those that wait for me

const lastRedemption = (world: World, who: string, title: string) => {
  const found = world.rewards.redemptions.findLast(({ user, rewardId }) => user.displayName === who && world.rewards.rewards.get(rewardId)?.title === title);
  if (!found) throw new Error(`${who} hasn't redeemed "${title}"`);
  return found;
};
word("answer", { accept: "fulfilled", refund: "canceled" });
When("I {answer} {whose} {string}", async (world: World, status: "fulfilled" | "canceled", whose: string, title: string) => {
  const { id, rewardId } = lastRedemption(world, whose, title);
  await world.does((client) => client.request("rewards.resolve", { rewardId, ids: [id], status }));
});
/** Whether Twitch still tells ShowSteward of it, as the next line of the story may have it. */
When("{whose} {string} is marked {string} on Twitch's own page", async (world: World, whose: string, title: string, as: string) => {
  const it = lastRedemption(world, whose, title);
  // I have the panel open: it was in there until now, and Twitch isn't asked for the list again so soon.
  expect((await waiting(world)).map(({ id }) => id)).toContain(it.id);
  it.status = as === "done" ? "FULFILLED" : "CANCELED";
  if (world.next === "Twitch doesn't tell ShowSteward") return;
  await world.happens("channel.channel_points_custom_reward_redemption.update", world.onTwitch.redemption(it));
});
When("Twitch doesn't tell ShowSteward", () => undefined);
When("Twitch refuses to give back {who}'s points", (world: World, who: Person) => {
  const all = world.rewards.redemptions.filter(({ user }) => user.id === who.id);
  if (all.length === 0) throw new Error(`${who.name} has redeemed nothing`);
  for (const { id } of all) world.rewards.stuck.add(id);
});
