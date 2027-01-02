/** What sets off a message of ShowSteward's own: alerts held for me, raids beside other alerts, and donations from while it was closed. */
import { PEOPLE, type Person } from "../../run/people.js";
import type { Money } from "../../run/donations-world.js";
import { settingCalled } from "../../run/by-name.js";
import { Given, When } from "../../run/steps.js";
import type { World } from "../../run/world.js";
import { setOff, type Alert } from "../shared/alerts.js";

/** "Approve each alert", on Taking turns. */
const approving = (world: World): Promise<unknown> => settingCalled("Approve each alert").set(world, "on");
When("{who}'s {alert} alert is held for my approval", async (world: World, who: Person, alert: Alert) => {
  await approving(world);
  await setOff(world, who, alert);
});
When("{int} alerts are held for my approval at once", async (world: World, count: number) => {
  await world.overlay.ready();
  await approving(world);
  await Promise.all(["Kettle_Kat", "Rookwood", "SubSam"].slice(0, count).map((who) => setOff(world, PEOPLE[who]!, "follow")));
});

for (const [words, put] of [
  ["no alert is playing", () => Promise.resolve()],
  ["the raid alert waits for my approval first", approving],
] as const)
  Given(words, async (world: World) => {
    await world.overlay.ready();
    await put(world);
  });

// ------------------------------------------------------------ a donation from while ShowSteward was closed

Given("ShowSteward was closed when {who} donated {money} on Ko-fi", async (world: World, { name }: Person, money: Money) => {
  await world.donations.connect("kofi");
  await world.closeShowSteward();
  await world.donations.pays("kofi", { name, money });
});
When("{who}'s donation arrives", async (world: World, _who: Person) => {
  // The relay kept it, and gives it as soon as ShowSteward is there again.
  if (!world.isRunning) await world.startShowSteward();
  await world.time.sees(async () => {
    if ((await world.donations.recent("kofi")).length === 0) throw new Error("It hasn't arrived");
  });
});
