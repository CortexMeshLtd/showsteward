/** The Viewers page as it stands in the Studio: its list, my roles on it, and somebody's card. */
import { expect } from "vitest";
import { ROLE_COLOUR_WORDS, type RoleColour } from "../../../../packages/protocol/src/index.js";
import { at, Given, type Under } from "../../run/steps.js";
import type { Screen } from "../../run/screen.js";
import type { World } from "../../run/world.js";
import { haveRole, roleId } from "../shared/roles.js";
import { wereHere } from "./people.js";

const { When, Then } = at("screen");
const here = (world: World): Screen => world.windows.front();

// ------------------------------------------------------------ the list

/** The first and the last of it, by the name each row begins with. */
export async function goesFrom(world: World, name: string, from: string, to: string): Promise<void> {
  const rows = (await here(world).lists(await here(world).listCalled(name))).flat();
  const begins = (row: string[] | undefined, name: string): string => (row?.some((words) => words === name) ? name : (row?.[0] ?? "nothing"));
  expect([begins(rows[0], from), begins(rows.at(-1), to)]).toEqual([from, to]);
}
Then("every date is on one line", async (world: World) => {
  const dates = await here(world).linesOf(".rg-date");
  expect(dates.length).toBeGreaterThan(0);
  expect(dates.filter(({ lines }) => lines !== 1)).toEqual([]);
});
When("I scroll down", (world: World) => here(world).scroll(600));
When("I press outside {string}", (world: World, box: string) => here(world).pressOutside(box));

// ------------------------------------------------------------ my roles

const wordOf = (colour: RoleColour): string => ROLE_COLOUR_WORDS[colour];
/** What uses it, as its question will name them: "the command !hug, the rule Friends wave, the built-in command !watchtime". */
const USES: [RegExp, (world: World, name: string, role: string) => Promise<void>][] = [
  [/^the command (!\w+)$/, (world, name, role) => world.commands.have(name, [{ what: "Or anyone with", is: role }])],
  [
    /^the built-in command (!\w+)$/,
    async (world, name, role) => {
      const { commands } = await (await world.client()).request("builtinCommands.list", {});
      const { id } = commands.find((one) => `!${one.name}` === name)!;
      const roles = [await roleId(world, role)];
      await world.puts((client) => client.request("builtinCommands.save", { id, roles }));
    },
  ],
  [/^the rule (.+)$/, async (world, name, role) => world.rules.have(name, await world.rules.read([{ what: "Check", is: `The viewer has ${role}` }]))],
];
Given("I have these roles:", async (world: World, { rows }: Under) => {
  await world.core();
  for (const { name = "", colour, people = "0" } of rows) {
    const odd = Object.keys(rows[0]!).find((heading) => !["name", "colour", "people", "used by"].includes(heading));
    if (odd !== undefined) throw new Error(`Say what "${odd}" of a role is, in steps/viewers/viewers-page.ts`);
    await haveRole(world, name, colour);
    if (people !== "0") await wereHere(world, Number(people), { roles: name });
  }
  for (const { name = "", "used by": uses } of rows)
    for (const use of uses ? uses.split(", ") : []) {
      const [is, has] = USES.find(([is]) => is.test(use)) ?? [];
      if (!is || !has) throw new Error(`Say what uses a role as "${use}" does, in steps/viewers/viewers-page.ts`);
      await has(world, is.exec(use)![1]!, name);
    }
});
Then("a colour that no role has is chosen", async (world: World) => {
  const { roles } = await (await world.client()).request("regulars.get", {});
  const chosen = await here(world).pressedIn("Colour");
  expect(chosen).toHaveLength(1);
  expect(roles.map(({ colour }) => wordOf(colour))).not.toContain(chosen[0]);
});
