/** Which layout each scene has, as the Overlay layouts page lists them. */
import { expect } from "vitest";
import { at, type Under } from "../../run/steps.js";
import type { World } from "../../run/world.js";

at("core").Then("Overlay layouts says:", async (world: World, { rows }: Under) => {
  await world.time.settle();
  const { scenes, layouts } = await (await world.client()).request("overlayLayouts.get", {});
  // One of another scene collection keeps its layout until that is open again.
  const says = (layout: string | null, inObs: boolean): string => `${layouts.find(({ id }) => id === layout)?.name ?? ""}${inObs ? "" : ", not in OBS now"}`;
  expect(scenes.map(({ name, layout, inObs }) => ({ scene: name, layout: says(layout, inObs) }))).toEqual(rows);
});
