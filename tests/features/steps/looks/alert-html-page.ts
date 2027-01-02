/** The page the HTML of alerts is changed on, and what every alert gives it. */
import { expect } from "vitest";
import { ALERT_TYPES } from "../../../../packages/protocol/src/index.js";
import { button } from "../../run/by-name.js";
import { at, type Under } from "../../run/steps.js";
import type { World } from "../../run/world.js";
import { everyLineHas, isThemesAlerts } from "./theme-alerts.js";

const page = at("screen");

// ------------------------------------------------------------ how it comes in and out

/** On its tab beside the code. */
button("By its own CSS", async (world) => {
  const screen = world.windows.front();
  await screen.choose("Movement");
  await screen.choose("By its own CSS");
});

// ------------------------------------------------------------ what every alert gives

interface Gives {
  alert: string;
  class: string;
  values: string;
}
const listed = (world: World): Promise<Gives[]> =>
  world.windows
    .front()
    .page.getByRole("region", { name: "The list of alerts" })
    .locator("tbody tr")
    .evaluateAll((rows) =>
      (rows as unknown as { cells: Iterable<{ innerText: string }> }[]).map((row) => {
        const [alert = "", kind = "", values = ""] = [...row.cells].map(({ innerText }) => innerText.trim());
        return { alert, class: kind, values };
      }),
    );
page.Then("every alert is in the list, with its:", async (world: World, under: Under) => {
  if (await isThemesAlerts(world)) return everyLineHas(world, under);
  const { rows } = under;
  const all = await listed(world);
  expect(all.map(({ alert }) => alert).sort()).toEqual(ALERT_TYPES.map(({ label }) => label).sort());
  for (const { what = "" } of rows) {
    const without = all.filter((one) => one[what as keyof Gives] === "");
    // A few have nothing but what every alert has.
    if (what === "class") expect(without, "alerts with no class").toEqual([]);
    else expect(all.length - without.length, `alerts with ${what} of their own`).toBeGreaterThan(all.length / 2);
  }
});
page.Then("{string} is among the alerts", async (world: World, name: string) => {
  await world.time.sees(async () => expect((await listed(world)).map(({ alert }) => alert)).toContain(name), 250, 5_000);
});
