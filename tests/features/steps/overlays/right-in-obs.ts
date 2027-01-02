/** The layouts' sources in OBS: put right from ShowSteward, one press for one thing, and swapped for the old one that every scene shared. */
import { expect } from "vitest";
import { sourceProblems, type FixPress } from "../../../../apps/desktop/src/renderer/overlays/layout-obs-format.js";
import { layoutProblems } from "../../../../apps/desktop/src/renderer/states/layout-overlay-format.js";
import { at, Given, ownWay, When } from "../../run/steps.js";
import type { World } from "../../run/world.js";

const Page = at("screen");

/** What a layout's own row can be pressed for, and what is asked of a scene that has two layouts in it. */
async function pressFor(world: World, press: string, name: string): Promise<({ layout: string } & Omit<FixPress, "label">) | null> {
  const state = await (await world.client()).request("overlayLayouts.get", {});
  const layout = state.layouts.find((one) => one.name === name);
  if (layout) {
    const all = sourceProblems(state, layout.id).map((one) => one.press);
    const it = all.find(({ label }) => label === press);
    if (!it) throw new Error(`"${name}" has no "${press}" now. It has: ${all.map(({ label }) => label).join(" · ") || "nothing to put right"}`);
    return { layout: layout.id, fix: it.fix, scene: it.scene };
  }
  const two = layoutProblems(state).find((one) => one.kind === "two-layouts" && one.scene.name === name);
  if (two?.kind !== "two-layouts") throw new Error(`"${name}" is no layout, and no scene with two layouts in it`);
  const scene = { name, uuid: two.scene.uuid };
  if (press === "Keep both") return { layout: two.extra.id, fix: "keep-both", scene };
  const [, out] = /^Take (.+?)(?:'s|') out$/.exec(press) ?? [];
  const its = [two.own, two.extra].find((one) => one.name === out);
  if (!its) throw new Error(`"${name}" has ${two.own.name} and ${two.extra.name} in it, and no "${press}"`);
  return { layout: its.id, fix: "take-out", scene };
}
/** Of a layout or a scene; anything else is a setting. */
ownWay(
  "When",
  "I choose/chose {string} for {string}",
  async (world: World, press: string, name: string) => {
    const { layouts } = await (await world.client()).request("overlayLayouts.get", {});
    if (!layouts.some((one) => one.name === name) && !world.obs.it.scenes.some((one) => one.name === name)) return false;
    // ShowSteward looks at OBS a little later, once for all of what changed.
    await world.time.advance(3_000);
    const asked = await pressFor(world, press, name);
    if (!asked) return false;
    await world.does(async (client) => ({ reason: (await client.request("overlayLayouts.fix", asked)).problem ?? undefined }));
  },
  "core",
);

/** What of the overlay's own changes something in OBS. */
const CHANGES_OBS = /^(?:overlayLayouts\.(?:fix|swapSources|setScenes|setSceneLayout)|obs\.(?:ensureSources|set\w+))$/;
Page.Then("ShowSteward isn't asked to change OBS", async (world: World) => {
  expect(world.windows.asked.filter((method) => CHANGES_OBS.test(method))).toEqual([]);
  await world.time.advance(5_000);
  expect(world.obs.changes).toEqual([]);
});

/** With its key: the one its own source in OBS has. */
Page.Then("I have copied the address of the layout {string}", async (world: World, name: string) =>
  expect(await world.windows.front().copied()).toBe(world.obs.source(`ShowSteward Overlay: ${name}`).settings?.url),
);

// ------------------------------------------------------------ the old one

Given("the source {string} is my own, at the old overlay's address", async (world: World, name: string) => {
  await world.obs.does(() => world.obs.hasOldOverlay(name));
  // OBS says nothing of a source that has always been there: it is read as it opens.
  await world.obs.closes();
  await world.obs.opens();
});
When("I swap my old sources", (world: World) =>
  world.does(async (client) => {
    const { problem, failed } = await client.request("overlayLayouts.swapSources", {});
    return { reason: problem ?? failed[0]?.problem };
  }),
);
Given("OBS refuses to change the scene {string}", (world: World, name: string) => {
  const { uuid } = world.obs.scene(name);
  world.obs.unsaid = ({ requestType, requestData }) => /^(?:Create|Remove|Set)/.test(requestType) && requestData?.sceneUuid === uuid;
});
