/** Two things that are never on stream at once: watched from the first thing that happens, every tenth of a second. */
import { beforeWhen, Then } from "../../run/steps.js";
import type { World } from "../../run/world.js";

const met = new WeakMap<World, string[]>();
beforeWhen(/^on stream, "(.*)" and "(.*)" were never there together$/, (world, one, other) => {
  if (met.has(world)) return Promise.resolve();
  const together: string[] = [];
  met.set(world, together);
  const looks = setInterval(() => {
    if ([one, other].every((name) => world.overlay.called(name).length > 0)) together.push(new Date(world.time.now()).toISOString());
  }, 100);
  world.after(() => clearInterval(looks));
  return Promise.resolve();
});
Then("on stream, {string} and {string} were never there together", (world: World, one: string, other: string) => {
  const { plays } = world.overlay;
  for (const name of [one, other])
    if (plays.every(({ card, document, animation }) => ![card?.alert, document?.name, animation].some((is) => nameIs(is, name))))
      throw new Error(`"${name}" was never there at all`);
  const [first] = met.get(world) ?? [];
  if (first) throw new Error(`Both were there at ${first}`);
});
const nameIs = (is: string | null | undefined, name: string): boolean => is?.toLowerCase().replaceAll("-", " ") === name.toLowerCase();
