/** The OBS page's own settings: the address OBS listens at, and its password. */
import { expect } from "vitest";
import { setting, button } from "../../run/by-name.js";
import { Given, at, type Under } from "../../run/steps.js";
import type { World } from "../../run/world.js";

const Core = at("core");
setting("Port", {
  get: async (world) => String((await (await world.client()).request("obs.getState", {})).connection?.port),
  set: async (world, to) => (await world.client()).request("obs.configure", { port: Number(to) }),
});
Given("OBS is open on port {int}", async (world: World, port: number) => {
  world.obs.port = port;
  // Nothing on this computer says which.
  world.obs.program.forgetsSettings();
  await world.core();
  world.obs.it.launch();
});

/** Made up for this one, as OBS makes its own. */
const PASSWORD = "a-made-up-one";
const PASSWORDS: Record<string, (world: World) => Promise<void> | void> = {
  "read from OBS's settings by ShowSteward": ({ obs }) => {
    obs.it.password = PASSWORD;
    obs.program.saves({ auth_required: true, server_password: PASSWORD });
  },
  "not asked for": ({ obs }) => obs.program.saves({ auth_required: false }),
  "typed into ShowSteward by me": async (world) => {
    world.obs.program.forgetsSettings();
    world.obs.it.password = PASSWORD;
    await (await world.client()).request("obs.configure", { password: PASSWORD });
  },
};
Given("OBS's password is {string}", async (world: World, password: string) => {
  if (!PASSWORDS[password]) throw new Error(`It is ${Object.keys(PASSWORDS).join(", ")}, and never "${password}"`);
  await PASSWORDS[password](world);
  // Asked for, or not: ShowSteward is let in.
  await world.obs.opens();
  expect((await (await world.client()).request("obs.getState", {})).status).toBe("connected");
});

Given("OBS {version} is closed, with the scenes:", async (world: World, version: string, { rows }: Under) => {
  world.obs.it.obsVersion = version;
  await world.obs.scenes(rows.map(({ scene = "" }) => ({ scene, sources: [] })));
  await world.overlay.isIn(rows.map(({ scene = "", layout = "" }) => ({ scene, layout })));
  await world.obs.closes();
  await world.time.advance(1_000);
});

// ------------------------------------------------------------ ShowSteward's own sources there

button("Repair", async (world) => (await world.client()).request("obs.ensureSources", { scenes: [] }));
const layoutThere = async (world: World, name: string) => {
  const found = (await (await world.client()).request("overlayLayouts.get", {})).layouts.find((one) => one.name === name);
  if (!found?.obs) throw new Error(`ShowSteward knows of no layout "${name}" in OBS`);
  return { id: found.id, obs: found.obs };
};
Core.Then("ShowSteward warns about the scene {string}, as {string}", async (world: World, scene: string, how: string) => {
  if (how !== "taken out") throw new Error(`A scene's overlay is "taken out", and never "${how}"`);
  const { layouts } = await (await world.client()).request("overlayLayouts.get", {});
  expect(layouts.flatMap(({ obs }) => obs?.takenOut.map(({ name }) => name) ?? [])).toEqual([scene]);
});
/** What the page offers beside a layout: only where there is something to put right. */
for (const [name, fix] of [
  ["Show it", "show"],
  ["Put it back", "put-back"],
] as const)
  button(`${name} on …`, async (world, layout = "") => {
    const { id, obs } = await layoutThere(world, layout);
    const [scene] = fix === "show" ? obs.scenes.filter(({ hidden }) => hidden) : obs.takenOut;
    if (!scene) throw new Error(`"${layout}" has no "${name}" now`);
    const client = await world.client();
    expect(await client.request("overlayLayouts.fix", { layout: id, scene: { name: scene.name, uuid: scene.uuid }, fix })).toMatchObject({ problem: null });
  });
