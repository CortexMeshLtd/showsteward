/**
 * "I undo "…"": by the words that say what was done, whoever did it. A list that has an Undo beside each line adds its own way
 * (`undoes`); anything else is the "Undo" of what I was told just now ("Goal bar removed from Main").
 */
import { press } from "../../run/by-name.js";
import { at } from "../../run/steps.js";
import type { World } from "../../run/world.js";

/** Gives nothing for words it has no line of. */
type Way = (world: World, words: string) => Promise<(() => Promise<unknown>) | null>;
const ways: Way[] = [];
export const undoes = (way: Way): void => void ways.push(way);

/** "Undo" beside the line that says this. False when no list has it. */
export async function undoesLine(world: World, words: string): Promise<boolean> {
  for (const way of ways) {
    const undo = await way(world, words);
    if (!undo) continue;
    await world.does(undo);
    return true;
  }
  return false;
}
at("core").When("I undo {string}", async (world: World, words: string) => {
  await world.time.settle();
  if (world.undo && world.answered.some((one) => one.includes(words))) return press(world, "Undo");
  if (await undoesLine(world, words)) return;
  throw new Error(`Nothing that can be undone says "${words}". I was told: ${world.answered.join(" · ") || "nothing"}`);
});
at("screen").When("I undo {string}", (world: World, words: string) => world.windows.front().press("Undo", words));
