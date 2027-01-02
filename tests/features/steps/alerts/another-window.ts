/** Something I have open is changed in another window of mine. Mine hears of it as it would there. */
import { STARTER_ALERT_IDS } from "../../../../packages/core/src/starter-rules/index.js";
import type { AlertInput } from "../../../../packages/protocol/src/index.js";
import { at } from "../../run/steps.js";
import type { World } from "../../run/world.js";
import { alertNow, amountOf, type Alert } from "../shared/alerts.js";

const { When } = at("screen");

const changes = async (world: World, alert: Alert, form: Partial<AlertInput>): Promise<void> => {
  await (await world.client()).request("alerts.save", { alert: { id: STARTER_ALERT_IDS[alert], ...form } });
  await world.moment();
};
/** The boxes of its page, by the words beside them. */
const BOXES: Record<string, (to: string) => Partial<AlertInput>> = {
  "First line": (mainLine) => ({ mainLine }),
  "Second line": (secondLine) => ({ secondLine }),
};
When("{string} of the {alert} alert is changed to {string} in another window", (world: World, box: string, alert: Alert, to: string) => {
  const form = BOXES[box];
  if (!form) throw new Error(`Say what "${box}" of an alert is, in steps/alerts/another-window.ts`);
  return changes(world, alert, form(to));
});
When("{string} of the sizes of the {alert} alert is changed to {string} in another window", async (world: World, box: string, alert: Alert, to: string) => {
  const [, line] = /^Line (\d+): amount$/.exec(box) ?? [];
  if (!line) throw new Error(`Say what "${box}" of an alert's sizes is, in steps/alerts/another-window.ts`);
  const { variations } = await alertNow(world, alert);
  await changes(world, alert, { variations: variations.map((one, i) => (i === Number(line) - 1 ? { ...one, min: amountOf(to) } : one)) });
});
/** The command stays open on its own page meanwhile. */
When("I add the check {string} to the command {string} in the rule editor", async (world: World, check: string, name: string) => {
  const { id } = await world.commands.now(name);
  const client = await world.client();
  const { rule } = await client.request("rules.get", { id });
  const { checks } = await world.rules.part("Check", check);
  await client.request("rules.save", { rule: { ...rule, conditions: [...checks!, ...rule.conditions] } });
  await world.moment();
});
When("{string} of the rule {string} is changed to {string} in another window", async (world: World, box: string, name: string, to: string) => {
  const { steps } = await world.rules.part(box, to);
  const rule = await world.rules.now(name);
  await (await world.client()).request("rules.save", { rule: { ...rule, actions: { type: "sequence", stopOnError: false, steps: steps! } } });
  await world.moment();
});
