/** Twitch's channel point rewards: mine, made in ShowSteward or on Twitch, and whether my channel can have any. */
import { expect } from "vitest";
import { newAnimationStep } from "../../../../packages/core/src/rules-ipc/index.js";
import type { Reward, RewardFieldsInput, RewardHappensInput } from "../../../../packages/protocol/src/index.js";
import { changed, isOn, onOff, reads, type Field, type Fields } from "../../run/fields.js";
import { exampleCalled, htmlAnimation } from "../../run/my-animations.js";
import { personCalled } from "../../run/people.js";
import { Given, Then, type Under, word } from "../../run/steps.js";
import type { World } from "../../run/world.js";
import { redeems } from "./stream.js";
import { msOf } from "./words.js";

/** A reward as its page has it before "Save to Twitch". */
export interface RewardForm {
  madeOn: "ShowSteward" | "Twitch";
  reward: Required<RewardFieldsInput>;
  /** The animation by its name; null for none. */
  animation: string | null;
  chat: string | null;
}
const NEW: Omit<RewardForm, "reward"> = { madeOn: "ShowSteward", animation: null, chat: null };
const NEW_REWARD: Omit<RewardForm["reward"], "title"> = {
  ...{ cost: 100, prompt: "", colour: "#9147FF", userInput: false, enabled: true, paused: false },
  ...{ cooldownSeconds: null, maxPerStream: null, maxPerUserPerStream: null, skipQueue: true },
};

export const newReward = (title: string): RewardForm => ({ ...NEW, reward: { ...NEW_REWARD, title } });

type FieldOf = Field<RewardForm>;
const part = (get: (reward: RewardForm["reward"]) => string, set: (to: string) => Partial<RewardForm["reward"]>): FieldOf => ({
  get: ({ reward }) => get(reward),
  set: (form, to) => ({ ...form, reward: { ...form.reward, ...set(to) } }),
});
const limit = (of: "maxPerStream" | "maxPerUserPerStream"): FieldOf =>
  part(
    (reward) => String(reward[of] ?? "off"),
    (to) => ({ [of]: to === "off" ? null : Number(to) }),
  );
const cooldown = (seconds: number | null): string => (seconds === null ? "off" : `${seconds / 60} minute${seconds === 60 ? "" : "s"}`);
/** A reward's parts, by the words the scenarios have for them. */
export const REWARD: Fields<RewardForm> = {
  "Made on": {
    get: ({ madeOn }) => madeOn,
    set(form, to) {
      if (to !== "Twitch" && to !== "ShowSteward") throw new Error(`A reward is made on Twitch or in ShowSteward, and never "${to}"`);
      return { ...form, madeOn: to };
    },
  },
  Cost: part(
    ({ cost }) => String(cost),
    (to) => ({ cost: Number(to) }),
  ),
  Description: part(
    ({ prompt }) => prompt,
    (prompt) => ({ prompt }),
  ),
  Colour: part(
    ({ colour }) => colour,
    (colour) => ({ colour }),
  ),
  "Ask the viewer to type something": part(
    ({ userInput }) => onOff(userInput),
    (to) => ({ userInput: isOn(to) }),
  ),
  Cooldown: part(
    ({ cooldownSeconds }) => cooldown(cooldownSeconds),
    (to) => ({ cooldownSeconds: to === "off" ? null : msOf(to) / 1_000 }),
  ),
  "At most in a stream": limit("maxPerStream"),
  "At most for each viewer": limit("maxPerUserPerStream"),
  Paused: part(
    ({ paused }) => onOff(paused),
    (to) => ({ paused: isOn(to) }),
  ),
  "When redeemed": part(
    ({ skipQueue }) => (skipQueue ? "Mark as done automatically" : "I'll approve each one"),
    (to) => ({ skipQueue: to === "Mark as done automatically" }),
  ),
  Animation: { get: ({ animation }) => animation ?? "none", set: (form, to) => ({ ...form, animation: to === "none" ? null : to }) },
  "Chat message": { get: ({ chat }) => chat ?? "", set: (form, to) => ({ ...form, chat: to || null }) },
};

/** One of ShowSteward's own animations of that name, or else one of mine: an example, or one that shows those words. */
export async function animationCalled(world: World, name: string): Promise<string> {
  const client = await world.client();
  const { animations } = await client.request("animations.list", {});
  const found = animations.find((one) => one.name === name);
  if (found) return found.id;
  const document = exampleCalled(name) ?? htmlAnimation(name, name);
  return (await world.puts((core) => core.request("animations.save", { document }))).id;
}
export const happens = async (world: World, { animation, chat }: RewardForm): Promise<RewardHappensInput> => ({
  animation: animation === null ? null : await animationCalled(world, animation),
  chat,
});

export async function rewardCalled(world: World, title: string): Promise<Reward> {
  const { rewards } = await (await world.client()).request("rewards.list", {});
  const found = rewards.find((one) => one.title === title);
  if (!found) throw new Error(`I have no channel reward "${title}". There are: ${rewards.map((one) => one.title).join(" · ") || "none"}`);
  return found;
}
/** What it is now, as its page opens it. */
export const formOf = ({ happens: does, madeHere, ...reward }: Reward): RewardForm => ({
  madeOn: madeHere ? "ShowSteward" : "Twitch",
  reward,
  animation: does.animation?.name ?? null,
  chat: does.chat,
});

export async function haveReward(world: World, title: string, rows: Under["rows"] = []): Promise<void> {
  await world.core();
  const form = changed(REWARD, newReward(title), rows);
  const { reward } = form;
  if (form.madeOn === "ShowSteward") {
    await world.puts(async (client) => client.request("rewards.save", { reward, happens: await happens(world, form) }));
    return;
  }
  const { id } = world.rewards.addOther({
    ...{ title, cost: reward.cost, prompt: reward.prompt, background_color: reward.colour },
    ...{ is_user_input_required: reward.userInput, is_paused: reward.paused, should_redemptions_skip_request_queue: reward.skipQueue },
    max_per_stream_setting: { is_enabled: reward.maxPerStream !== null, max_per_stream: reward.maxPerStream ?? 0 },
    max_per_user_per_stream_setting: { is_enabled: reward.maxPerUserPerStream !== null, max_per_user_per_stream: reward.maxPerUserPerStream ?? 0 },
    global_cooldown_setting: { is_enabled: reward.cooldownSeconds !== null, global_cooldown_seconds: reward.cooldownSeconds ?? 0 },
  });
  if (form.animation === null) return;
  // What one made on Twitch does here is a rule of its own.
  const plays = newAnimationStep(await animationCalled(world, form.animation), "reward");
  await world.rules.have(title, { triggers: [{ event: "twitch.reward.redeemed", reward: { id } }], steps: [plays] }, "reward");
}
Given("I have the channel reward {string}", (world: World, title: string) => haveReward(world, title));
Given("I have the channel reward {string}, with:", (world: World, title: string, { rows }: Under) => haveReward(world, title, rows));
Then("the channel reward {string} has:", async (world: World, title: string, { rows }: Under) => {
  await world.time.settle();
  const reward = await rewardCalled(world, title);
  const parts: Fields<RewardForm> = { ...REWARD, "What plays": { get: () => reward.happens.summary, set: (form) => form } };
  reads(parts, formOf(reward), rows);
});
Then("there is no channel reward {string}", async (world: World, title: string) => {
  await world.time.settle();
  const { rewards } = await (await world.client()).request("rewards.list", {});
  expect(rewards.map((one) => one.title)).not.toContain(title);
  expect([...world.rewards.rewards.values()].map((one) => one.title)).not.toContain(title);
});

word("affiliate", { "is an Affiliate": true, "isn't an Affiliate": false });
/** Twitch gives channel points, polls and predictions to Affiliates and Partners only. */
Given("my channel {affiliate}", async (world: World, is: boolean) => {
  world.rewards.affiliate = is;
  world.onTwitch.type = is ? "affiliate" : "";
  if (!world.isRunning) return;
  // ShowSteward asks Twitch as it starts.
  await world.closeShowSteward();
  await world.startShowSteward();
  expect((await (await world.client()).request("rewards.list", {})).status).toBe(is ? "ready" : "not-affiliate");
});

// ------------------------------------------------------------ those that wait for me

export const waiting = async (world: World) => {
  await world.time.settle();
  const { requests, unavailable } = await (await world.client()).request("rewards.requests", {});
  if (unavailable !== null) throw new Error(`Reward requests can't be read: ${unavailable}`);
  return requests;
};
/** Each reward that isn't there yet is one that I approve. */
Given("these are waiting in Reward requests:", async (world: World, { rows }: Under) => {
  await world.onTwitch.isSignedIn();
  for (const { who = "", reward = "", words = "", cost, ...more } of rows) {
    if (Object.keys(more).length > 0) throw new Error(`Say what "${Object.keys(more).join(", ")}" is of a request, in steps/shared/rewards.ts`);
    if (![...world.rewards.rewards.values()].some((one) => one.title === reward))
      await haveReward(world, reward, [{ what: "When redeemed", is: "I'll approve each one" }, ...(cost ? [{ what: "Cost", is: cost }] : [])]);
    await redeems(world, personCalled(who), reward, words);
  }
  const now = (await waiting(world)).map(({ user, cost }) => ({ who: user.name, cost: String(cost) }));
  expect(now).toEqual(rows.map(({ who }, i) => ({ who, cost: rows[i]!.cost || now[i]?.cost })));
});
Then("these are waiting in Reward requests:", async (world: World, { rows }: Under) => {
  const now = (await waiting(world)).map(({ user, rewardTitle, input, cost }) => ({ who: user.name, reward: rewardTitle, words: input, cost: String(cost) }));
  const headings = Object.keys(rows[0] ?? {}) as (keyof (typeof now)[number])[];
  expect(now.map((one) => Object.fromEntries(headings.map((heading) => [heading, one[heading]])))).toEqual(rows);
});
Then("nobody is waiting in Reward requests", async (world: World) => expect(await waiting(world)).toEqual([]));
