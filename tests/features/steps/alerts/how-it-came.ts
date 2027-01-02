/** An alert as ShowSteward set it up: changed in the rule editor, and put back. */
import { expect } from "vitest";
import type { Alert as AlertForm } from "../../../../packages/protocol/src/index.js";
import { STARTER_ALERT_IDS } from "../../../../packages/core/src/starter-rules/index.js";
import { actionStep } from "../../run/rules-world.js";
import { beforeWhen, Given, Then, When, word } from "../../run/steps.js";
import type { World } from "../../run/world.js";
import { addSteps, alertCalled, alertNow, asItCame, type Alert } from "../shared/alerts.js";

word("changed", { "was changed": true, "wasn't changed": false });
Given("the {alert} alert {changed} in the rule editor", async (world: World, alert: Alert, changed: boolean) => {
  if (changed) await addSteps(world, alert, [actionStep("chat.send", { text: "From the rule editor" })]);
  expect((await alertNow(world, alert)).editable).toBe(!changed);
});
/** "Reset to built-in" on its page. */
When("I put the {alert} alert back to how it came", (world: World, alert: Alert) =>
  world.does((client) => client.request("alerts.reset", { id: STARTER_ALERT_IDS[alert] })),
);
/** All but whether it is on, when it was changed, and the numbers its sizes had, which are never given to another. */
const itself = ({ enabled: _on, updated: _when, variationsMade: _numbers, ...form }: AlertForm): Partial<AlertForm> => form;
Then("the {alert} alert is as it came", async (world: World, alert: Alert) =>
  expect(itself(await alertNow(world, alert))).toEqual(itself(asItCame(world, alert))),
);
Then("its own page {can} change the {alert} alert", async (world: World, can: boolean, alert: Alert) =>
  expect((await alertNow(world, alert)).editable).toBe(can),
);

/** All of it, its rule with it, as it was before the first thing I did. */
const left = new WeakMap<World, Map<string, unknown>>();
const inIt = async (world: World, alert: Alert): Promise<unknown> => {
  const { rule } = await (await world.client()).request("rules.get", { id: STARTER_ALERT_IDS[alert] });
  const { enabled, triggers, conditions, actions } = rule;
  return { enabled, triggers, conditions, actions };
};
beforeWhen(/^the (.+) alert is as I left it$/, async (world, name) => {
  const all = left.get(world) ?? new Map<string, unknown>();
  left.set(world, all);
  const alert = alertCalled(name);
  if (!all.has(alert)) all.set(alert, await inIt(world, alert));
});
Then("the {alert} alert is as I left it", async (world: World, alert: Alert) => {
  await world.time.settle();
  expect(await inIt(world, alert)).toEqual(left.get(world)?.get(alert));
});
