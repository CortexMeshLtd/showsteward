/** What Twitch knows of somebody, and of my rewards and those who redeemed them, as Twitch itself has it (run/twitch-world.ts). */
import { expect } from "vitest";
import type { Person } from "../../run/people.js";
import { Given, shape, Then, When, type Under } from "../../run/steps.js";
import type { World } from "../../run/world.js";
import { REWARD, type RewardForm } from "../shared/rewards.js";

const DAY = 86_400_000;

// ------------------------------------------------------------ somebody

Given("{who} doesn't follow me", (world: World, who: Person) => void (world.onTwitch.of(who).follows = false));
Given("{who} followed me {int} day(s) ago", (world: World, who: Person, days: number) => {
  Object.assign(world.onTwitch.of(who), { follows: true, followedAt: world.time.now() - days * DAY });
});
Given("{who} followed me {int} month(s) ago", (world: World, who: Person, months: number) => {
  // As long as a month is on average, and a day over.
  Object.assign(world.onTwitch.of(who), { follows: true, followedAt: world.time.now() - (months * 30.44 + 1) * DAY });
});
When("my channel becomes an Affiliate", (world: World) => {
  world.rewards.affiliate = true;
  world.onTwitch.type = "affiliate";
});
Given("Twitch doesn't answer whether {who} follows me", (world: World, who: Person) => void world.onTwitch.unsaid.add(who.id));
Given("{who}'s account is {int} days old", (world: World, who: Person, days: number) => {
  world.onTwitch.of(who).joinedAt = world.time.now() - days * DAY;
});
Given("{who} is a VIP", (world: World, who: Person) => void world.onTwitch.of(who).badges.add("vip"));
/** On Twitch's list of who is there, without a word. */
When("{who} is watching", (world: World, who: Person) => void (world.onTwitch.of(who).here = true));
for (const words of ["{who} leaves my chat", "{who} isn't in my chat"])
  When(words, async (world: World, who: Person) => {
    world.onTwitch.of(who).here = false;
    await world.time.settle();
  });
When("Twitch doesn't answer who somebody is", (world: World) => void (world.onTwitch.namesUnsaid = true));
When("Twitch doesn't answer who is in my chat", (world: World) => void (world.onTwitch.chattersUnsaid = true));
Given("I share my chat with {who}", (world: World, who: Person) => world.onTwitch.shares([...world.onTwitch.sharedWith, who]));

/** Looked at every so often by a clock of ShowSteward's own, which began with my stream: as much later as it is late. */
When("{int} minutes of my stream are counted", (world: World, minutes: number) => world.time.advance((minutes + 1) * 60_000));
Given("{who} has watched for {int} minutes", async (world: World, who: Person, minutes: number) => {
  await world.core();
  world.onTwitch.of(who).here = true;
  await world.time.advance((minutes + 1) * 60_000);
  const { person } = await (await world.client()).request("regulars.person", { id: who.id });
  expect(person?.streamMinutes).toBe(minutes);
});

// ------------------------------------------------------------ my rewards, and who redeemed them

type Reward = World["rewards"] extends { rewards: ReadonlyMap<string, infer R> } ? R : never;
const rewardOnTwitch = (world: World, title: string): Reward => {
  const all = [...world.rewards.rewards.values()];
  const found = all.find((one) => one.title === title);
  if (!found) throw new Error(`There is no "${title}" on Twitch. There are: ${all.map((one) => one.title).join(" · ") || "none"}`);
  return found;
};
When("{string} is deleted on Twitch", (world: World, title: string) => {
  const all = world.rewards.rewards;
  all.delete(rewardOnTwitch(world, title).id);
  // As long as an answer of Twitch's is used again.
  return world.time.advance(3_000);
});
/** What has the title there. Polls and predictions add theirs. */
const looks: ((world: World, title: string) => string | null)[] = [];
export const alsoOnTwitch = (look: (typeof looks)[number]): void => void looks.push(look);
alsoOnTwitch((world, title) => {
  if (![...world.rewards.rewards.values()].some((one) => one.title === title)) return null;
  const { is_enabled: on, is_paused: paused } = rewardOnTwitch(world, title);
  return on ? (paused ? "paused" : "there to redeem") : "hidden";
});
Then("on Twitch, {string} is {string}", async (world: World, title: string, is: string) => {
  await world.time.settle();
  const states = looks.flatMap((look) => look(world, title) ?? []);
  if (states.length === 0) rewardOnTwitch(world, title);
  expect(states).toEqual([is]);
});

const REDEEMED = { UNFULFILLED: "waiting", FULFILLED: "done", CANCELED: "refunded" } as const;
shape("whose", /\w+'s/, (said) => said.slice(0, -2));
Then("on Twitch, {whose} {string} is {string}", async (world: World, whose: string, title: string, is: string) => {
  await world.time.settle();
  const { id } = rewardOnTwitch(world, title);
  // The one they did last.
  const last = world.rewards.redemptions.findLast(({ rewardId, user }) => rewardId === id && user.displayName === whose);
  if (!last) throw new Error(`${whose} hasn't redeemed "${title}"`);
  expect(REDEEMED[last.status]).toBe(is);
});

/** A reward as Twitch has it, in the form of ShowSteward's own page of it. */
const asForm = (it: Reward): RewardForm => ({
  ...{ madeOn: it.ours ? "ShowSteward" : "Twitch", animation: null, chat: null },
  reward: {
    ...{ title: it.title, cost: it.cost, prompt: it.prompt, colour: it.background_color, userInput: it.is_user_input_required },
    ...{ enabled: it.is_enabled, paused: it.is_paused, skipQueue: it.should_redemptions_skip_request_queue },
    cooldownSeconds: it.global_cooldown_setting.is_enabled ? it.global_cooldown_setting.global_cooldown_seconds : null,
    maxPerStream: it.max_per_stream_setting.is_enabled ? it.max_per_stream_setting.max_per_stream : null,
    maxPerUserPerStream: it.max_per_user_per_stream_setting.is_enabled ? it.max_per_user_per_stream_setting.max_per_user_per_stream : null,
  },
});
/** What else has parts to look at there: gives the check, or nothing for a title it doesn't know. */
const checks: ((world: World, title: string, rows: Under["rows"]) => (() => void) | null)[] = [];
export const alsoHasOnTwitch = (check: (typeof checks)[number]): void => void checks.push(check);
Then("on Twitch, {string} has:", async (world: World, title: string, { rows }: Under) => {
  await world.time.settle();
  const [other] = checks.flatMap((check) => check(world, title, rows) ?? []);
  if (other) return other();
  const it = rewardOnTwitch(world, title);
  const form = asForm(it);
  const seen: Record<string, boolean> = { "Viewers can see it": it.is_enabled, "Viewers can redeem it": it.is_enabled && !it.is_paused };
  expect(
    rows.map(({ what = "" }) => {
      if (what in seen) return { what, is: seen[what] ? "yes" : "no" };
      const field = REWARD[what];
      if (!field || ["Animation", "Chat message"].includes(what)) throw new Error(`A reward on Twitch has no "${what}"`);
      return { what, is: field.get(form) };
    }),
  ).toEqual(rows);
});
Then("on Twitch, my channel rewards are:", async (world: World, { rows }: Under) => {
  await world.time.settle();
  const headings = Object.keys(rows[0] ?? {});
  const all = [...world.rewards.rewards.values()].map((one) => {
    const form = asForm(one);
    return Object.fromEntries(
      headings.map((heading) => [heading, /^(name|title|reward)$/i.test(heading) ? one.title : (REWARD[heading]?.get(form) ?? "no such part")]),
    );
  });
  expect(all).toEqual(rows);
});
