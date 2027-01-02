/** A show's question, in each window that is open: what one answer does to the others. */
import { at } from "../../run/steps.js";
import type { Screen } from "../../run/screen.js";
import type { World } from "../../run/world.js";

const { When, Then } = at("journey");
type Window = "dashboard" | "studio";
const open = (world: World, name: Window): Screen => {
  const screen = world.windows.at(name);
  if (!screen) throw new Error(`The ${name} isn't open`);
  return screen;
};
Then("{string} opens over {window}", async (world: World, words: string, name: Window) => {
  await world.moment();
  await open(world, name).asked(words);
});
Then("{string} closes in {window}", async (world: World, words: string, name: Window) => {
  await world.moment();
  await open(world, name).saysNot(words);
});
When("I answer {string} in {window}", async (world: World, answer: string, name: Window) => {
  open(world, name);
  await (await world.windows.show(name)).press(answer);
});
