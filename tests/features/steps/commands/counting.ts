/** The buttons beside a counter, and pretend viewers who count. */
import { at, Given, When } from "../../run/steps.js";
import type { World } from "../../run/world.js";
import { its } from "./counters-on-stream.js";

const Core = at("core");
/** "+", "−" or "Reset to 1". */
async function press(world: World, button: string, name: string): Promise<void> {
  const { id, min } = await world.counters.now(name);
  const op = ({ "+": "add", "−": "subtract", [`Reset to ${min}`]: "reset" } as const)[button];
  if (!op) throw new Error(`There is no "${button}" on the counter "${name}". There are: + · − · Reset to ${min}`);
  await (await world.client()).request("counters.change", { id, op });
}
Given("I pressed {string} on the counter {string}", (world: World, button: string, name: string) => world.puts(() => press(world, button, name)));
/** On whichever page has it: each button says which counter it is for. */
at("screen").When("I press {string} on the counter {string}", async (world: World, button: string, name: string) => {
  const { step } = await world.counters.now(name);
  const label = ({ "+": `Add ${step} to ${name}`, "−": `Take ${step} away from ${name}` } as const)[button];
  its.set(world, { name, since: world.time.now() });
  await world.windows.front().press(label ?? button, label ? undefined : name);
});
Core.When("I press {string} on the counter {string}", (world: World, button: string, name: string) => world.does(() => press(world, button, name)));
Core.When("I press {string} on the counter {string} {int} times", (world: World, button: string, name: string, times: number) =>
  // One after another, with no wait for the first to be kept.
  world.does(() => Promise.all(Array.from({ length: times }, () => press(world, button, name)))),
);
When("I press the deck button {string}", (world: World, name: string) => world.decks.phone.press(name));
