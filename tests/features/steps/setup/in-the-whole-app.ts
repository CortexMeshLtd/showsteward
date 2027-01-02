/** What setup's last page does on stream. */
import { expect } from "vitest";
import type { AppWorld } from "../../run/app/app-world.js";
import { at } from "../../run/steps.js";
import type { World } from "../../run/world.js";
import { alertsIn } from "../shared/alerts.js";
import { alertOnStream } from "../shared/on-stream.js";

// ------------------------------------------------------------ a restore, and the start that finishes it

const Journey = at("journey");
/** It has begun again, once, since the scenario did. */
const beginsAgain = (app: AppWorld): Promise<void> =>
  app.time.sees(() => expect(app.doors.cores - app.coresBefore, "how many Cores have started since").toBe(1), 100, 60_000);
Journey.When("I answer {string}, and close every window before ShowSteward is back", async (world: World, answer: string) => {
  const app = world as AppWorld;
  const go = app.doors.holdsCore();
  await app.windows.front().page.locator("dialog:modal").getByRole("button", { name: answer, exact: true }).click();
  await beginsAgain(app);
  await app.appWindows.closeBoth();
  go();
});
Journey.Then("ShowSteward starts again by itself", async (world: World) => {
  const app = world as AppWorld;
  await beginsAgain(app);
  await app.time.sees(() => expect(app.doors.runs("core"), "ShowSteward's Core is there").toBe(true), 100, 60_000);
  await world.moment();
});

/** "The dashboard says …" would open it, as I would. */
Journey.Then("the dashboard opens by itself", (world: World) => {
  const { appWindows, time } = world as AppWorld;
  return time.sees(async () => expect(await appWindows.areOpen()).toEqual(["dashboard"]), 100, 10_000);
});

// ------------------------------------------------------------ setup's last page

const { Then } = at("screen");
/** The one that the button sent, drawn on the page that OBS has. */
Then("viewers see the test alert", async (world: World) => {
  await alertOnStream(world);
  expect(alertsIn(world)).toHaveLength(1);
});
