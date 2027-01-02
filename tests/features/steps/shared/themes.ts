/** Themes: which one is on stream. */
import { OVERLAY_THEMES } from "../../../../packages/protocol/src/index.js";
import { Given, When } from "../../run/steps.js";
import type { World } from "../../run/world.js";

/** One of ShowSteward's, or else one of mine, by its name. */
export async function themeCalled(world: World, name: string): Promise<string> {
  const { themes } = await (await world.client()).request("overlayThemes.list", {});
  const found = [...OVERLAY_THEMES, ...themes].find((one) => one.name === name);
  if (!found) throw new Error(`There is no theme "${name}". There are: ${[...OVERLAY_THEMES, ...themes].map((one) => one.name).join(" · ")}`);
  return found.id;
}
/**
 * The same, and one of mine that the story takes for granted ("My Marquee", "Creeper Cosy") is made: a copy of the built-in one
 * in its name, or else of Marquee.
 */
export async function themeOfMine(world: World, name: string): Promise<string> {
  const client = await world.client();
  const { themes } = await client.request("overlayThemes.list", {});
  const found = [...OVERLAY_THEMES, ...themes].find((one) => one.name === name);
  if (found) return found.id;
  const from = OVERLAY_THEMES.find((one) => name.includes(one.name)) ?? OVERLAY_THEMES[0]!;
  await world.puts(() => client.request("overlayThemes.create", { name, from: { kind: "built-in", id: from.id } }));
  return themeCalled(world, name);
}
Given("the theme {string} is on stream", async (world: World, name: string) => {
  const theme = await themeOfMine(world, name);
  await world.puts((client) => client.request("overlayTheme.use", { theme }));
  await world.overlay.ready();
});
const puts = async (world: World, name: string): Promise<void> => {
  const theme = await themeOfMine(world, name);
  await world.does((client) => client.request("overlayTheme.use", { theme }));
};
When("I put the theme {string} on stream", puts);
When("I choose the theme {string}", puts);
