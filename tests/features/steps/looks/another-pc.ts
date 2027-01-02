/** A file that goes to somebody else, or to my other PC. */
import { When } from "../../run/steps.js";
import type { World } from "../../run/world.js";
import { goesToAnotherPc } from "../shared/another-pc.js";
import { addsFrom } from "../shared/theme-files.js";

/** From here on, "the theme …" is what that one has. */
When("I add the file {string} on another PC", async (world: World, name: string) => {
  await goesToAnotherPc(world);
  const { themes } = await (await world.client()).request("overlayThemes.list", {});
  if (themes.length > 0) throw new Error(`The other PC has themes already: ${themes.map((one) => one.name).join(" · ")}`);
  await addsFrom(world, name);
});
