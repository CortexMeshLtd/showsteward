/** The sizes of an alert for bigger amounts: which there are, and trying an amount. */
import { expect } from "vitest";
import { STARTER_ALERT_IDS } from "../../../../packages/core/src/starter-rules/index.js";
import { at, Given, Then, When, type Under } from "../../run/steps.js";
import type { World } from "../../run/world.js";
import { alertNow, sizesIn, type Alert } from "../shared/alerts.js";

/** One for each hundred, the highest first. */
Given("the {alert} alert has {int} sizes", async (world: World, alert: Alert, count: number) => {
  const variations = Array.from({ length: count }, (_, i) => ({ min: (count - i) * 100, max: i === 0 ? null : (count - i) * 100 + 99 }));
  await (await world.client()).request("alerts.saveVariations", { id: STARTER_ALERT_IDS[alert], variations });
  await world.overlay.ready();
});
/** Each with the sign of the money it is in. */
const SIGNS: Record<string, string> = { "£": "GBP", "€": "EUR", $: "USD" };
/** The menu that goes from one alert's sizes to another's, open. */
const inMenu = async (world: World): Promise<{ Alert: string; Sizes: string }[]> => {
  const lines = world.windows
    .front()
    .page.getByRole("menu")
    .filter({ visible: true })
    .getByRole("menuitemradio")
    .or(world.windows.front().page.getByRole("menuitemcheckbox"))
    .filter({ visible: true });
  return lines.evaluateAll((all) =>
    (all as unknown as { querySelector(selector: string): { innerText: string } | null }[]).map((line) => ({
      Alert: line.querySelector(".grow")?.innerText.trim() ?? "",
      Sizes: line.querySelector(".hint")?.innerText.trim() ?? "",
    })),
  );
};
/** With the mouse, by its grip. */
at("screen").When("I move {string} above {string}", async (world: World, size: string, other: string) => {
  const screen = world.windows.front();
  await screen.hold(size, true);
  await screen.letGoAbove(other);
});
const wasInMenu = new WeakMap<World, unknown>();
Then("the alert menu has:", async (world: World, { rows }: Under) => {
  expect(await inMenu(world)).toEqual(rows);
  wasInMenu.set(world, rows);
});
Then("the alert menu is as it was", async (world: World) => expect(await inMenu(world)).toEqual(wasInMenu.get(world)));
Then("the {alert} alert has the sizes {string}", async (world: World, alert: Alert, sizes: string) => {
  const { variations, currency } = await alertNow(world, alert);
  expect(variations.map(({ min, max }) => ({ min, max }))).toEqual(sizesIn(sizes));
  if (SIGNS[sizes[0]!]) expect(currency).toBe(SIGNS[sizes[0]!]);
});
When("I try {int} {word} on the {alert} alert", (world: World, amount: number, _of: string, alert: Alert) =>
  world.does((client) => client.request("alerts.tryAmount", { id: STARTER_ALERT_IDS[alert], amount })),
);
