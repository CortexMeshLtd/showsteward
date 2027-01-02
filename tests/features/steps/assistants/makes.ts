/** What my assistant makes: an animation, a rule that plays one, and a channel point reward with all it plays. */
import { newAnimationStep } from "../../../../packages/core/src/rules-ipc/index.js";
import type { ActionNode, RuleKind, Trigger } from "../../../../packages/protocol/src/index.js";
import { asksTo, type Ask } from "../../run/assistant-asks.js";
import { stepOf } from "../../run/rules-world.js";
import type { World } from "../../run/world.js";
import { soundCalled } from "../shared/alerts.js";
import { only } from "../shared/assistant-asks.js";
import { animationCalled, rewardCalled } from "../shared/rewards.js";

asksTo("Create an animation", "create_animation", (world, rows) => {
  const { Name: name = "" } = only(rows, "Name");
  const words = { type: "text", id: "words", name: "Words", x: 100, y: 100, width: 800, height: 200, text: name };
  const document = {
    ...{ format: "showsteward-animation", version: 1, id: name.toLowerCase().replace(/\W+/g, "-"), name },
    ...{ stage: { width: 1920, height: 1080 }, durationMs: 4_000, layers: [words] },
  };
  const isDone = async (): Promise<boolean> =>
    (await (await world.client()).request("animations.list", {})).animations.some((animation) => animation.name === name);
  return { args: { document }, isDone };
});

/** "Fart cloud, with the sound Airhorn". */
async function plays(world: World, said: string, kind: RuleKind): Promise<ActionNode> {
  const [, animation = "", sound] = /^(.+?)(?:, with the sound (.+))?$/.exec(said) ?? [];
  const step = newAnimationStep(await animationCalled(world, animation), kind) as Extract<ActionNode, { type: "action" }>;
  return sound === undefined ? step : { ...step, params: { ...step.params, sound: { ...(await soundCalled(world, sound)), volume: 1 } } };
}
const savesARule = (name: string, triggers: Trigger[], step: ActionNode): Ask => ({
  tool: "save_rule",
  args: { rule: { name, enabled: true, triggers, conditions: [], actions: { type: "sequence", steps: [step] } } },
});
asksTo("Save a rule", "save_rule", async (world, rows) => {
  const { Name: name = "", When: when = "", Plays: said = "", Does: does } = only(rows, "Name", "When", "Plays", "Does");
  const { triggers = [] } = await world.rules.read([{ what: "Trigger", is: when }]);
  const { args } = savesARule(name, triggers, await (does === undefined ? plays(world, said, "custom") : stepOf(world, does)));
  return { args, isDone: async () => (await world.rules.named(name)) !== null };
});
asksTo("Create a channel point reward", "create_channel_reward", async (world, rows) => {
  const { Name: title = "", Cost: cost = "500", Plays: said } = only(rows, "Name", "Cost", "Plays");
  // A sound and an animation of mine are there before it asks for anything.
  const step = said === undefined ? null : await plays(world, said, "reward");
  return {
    args: { title, cost: Number(cost) },
    isDone: () => [...world.rewards.rewards.values()].some((reward) => reward.title === title),
    ...(step
      ? { next: async () => savesARule(title, [{ event: "twitch.reward.redeemed", reward: { id: (await rewardCalled(world, title)).id } }], step) }
      : {}),
  };
});
