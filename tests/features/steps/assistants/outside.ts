/** What my assistant puts in a rule: another rule, a file in OBS, and what leaves ShowSteward for a site, my home or my Discord. */
import { expect } from "vitest";
import { WEB_REQUEST_ACTION, defaultWebRequestStep, haStepSchema, HA_ACTION } from "../../../../packages/protocol/src/index.js";
import { asksTo, type Ask } from "../../run/assistant-asks.js";
import { outsideOf } from "../../run/outside.js";
import { actionStep, aStep } from "../../run/rules-world.js";
import { Then, When } from "../../run/steps.js";
import type { World } from "../../run/world.js";

asksTo(/^Switch on the rule "(.+)"$/, "set_rule_enabled", async (world, _rows, name) => ({ args: { id: (await world.rules.now(name)).id, enabled: true } }));
const saves = (step: ReturnType<typeof actionStep>): Omit<Ask, "tool"> => ({
  args: { rule: { name: "Another way", kind: "custom", triggers: [{ event: "twitch.follow" }], actions: { type: "sequence", steps: [step] } } },
});
asksTo(/^Save a rule that runs the rule "(.+)"$/, "save_rule", async (world, _rows, name) =>
  saves(actionStep("rule.run", { rule: (await world.rules.now(name)).id })),
);
asksTo(/^Save a rule that shows the file "(.+)" in OBS$/, "save_rule", (_world, _rows, file) =>
  saves(actionStep("obs.set-file", { source: "Logo", file: `C:\\${file}` })),
);

// ------------------------------------------------------------ what leaves ShowSteward

/** Each could do what it says at once: the site answers, and my home and my Discord are connected. */
aStep(/^Send a web request to (https:\/\/\S+)$/, async (world, address) => {
  const { origin, pathname } = new URL(address);
  const url = new URL(pathname, await outsideOf(world).site(origin)).href;
  return actionStep(WEB_REQUEST_ACTION, { ...defaultWebRequestStep(), url });
});
aStep(/^Run the Home Assistant script "(.+)"$/, async (world, name) => {
  await world.lights.signsIn();
  return actionStep(HA_ACTION, haStepSchema.parse({ what: "script", script: { id: `script.${name.toLowerCase()}`, name } }));
});
aStep(/^Post "(.+)" to Discord$/, async (world, words) => {
  await world.discord.isConnected();
  return actionStep("discord.post", { words });
});
const left = async (world: World): Promise<string[]> => {
  // Longer than any of them takes to be sent.
  await world.time.advance(1_000);
  return [
    ...outsideOf(world).requests.map(({ site }) => `a web request to ${site}`),
    ...(world.lights.home?.calls() ?? []).map((call) => `to Home Assistant: ${JSON.stringify(call)}`),
    ...world.discord.posts().map(({ body }) => `a post to Discord: ${body.content}`),
  ];
};
Then("nothing is sent out of ShowSteward", async (world: World) => expect(await left(world)).toEqual([]));
Then("it is sent out of ShowSteward once", async (world: World) => expect(await left(world)).toHaveLength(1));
/** Its step is opened in the rule editor and saved, as "I have checked it" does. */
When("I check the rule {string} in the rule editor and save it", async (world: World, name: string) => {
  const rule = await world.rules.now(name);
  const steps = (rule.actions as { steps: { params: Record<string, unknown> }[] }).steps.map(({ params: { needsLook: _, ...params }, ...step }) => ({
    ...step,
    params,
  }));
  await world.does((client) => client.request("rules.save", { rule: { ...rule, actions: { ...rule.actions, steps } }, readAt: rule.meta.updatedAt }));
});
