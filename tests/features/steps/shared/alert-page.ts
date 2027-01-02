/** An alert's own page: its form, and the way from there to the rule editor. */
import { ALERT_TYPES } from "../../../../packages/protocol/src/index.js";
import { STARTER_ALERT_IDS } from "../../../../packages/core/src/starter-rules/index.js";
import { at } from "../../run/steps.js";
import type { World } from "../../run/world.js";

const { Given, Then } = at("screen");

Given("I have the alert {string} open", async (world: World, name: string) => {
  const alert = ALERT_TYPES.find(({ label }) => label === name);
  if (!alert) throw new Error(`There is no alert "${name}". There are: ${ALERT_TYPES.map(({ label }) => label).join(" · ")}`);
  await world.windows.show("studio", `#alerts/${encodeURIComponent(STARTER_ALERT_IDS[alert.key])}`);
});
Then("the rule editor opens on {string}", async (world: World, name: string) => {
  const page = world.windows.front();
  // The rule of an alert is headed with whose it is, and any other with its name.
  await page.isAt(ALERT_TYPES.some(({ label }) => label === name) ? `${name} alert` : name);
  const { hash } = new URL(page.page.url());
  if (!hash.startsWith("#automation/rule/")) throw new Error(`"${name}" is open, and not in the rule editor: ${hash}`);
});
/** What it says is the first thing its form is for. */
Then("I {can} change {string} in its form", async (world: World, can: boolean, name: string) => {
  const page = world.windows.front();
  await page.isAt(`${name} alert`);
  if ((await page.canChange("First line")) !== can) throw new Error(`"First line" of "${name}" can${can ? "'t" : ""} be changed`);
});
