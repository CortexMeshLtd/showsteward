/** HTML that came in a set-up file or a backup from somebody else: it waits until I have looked at it. */
import { lookPlaceType, type LookContent, type SavedLook } from "../../../../packages/protocol/src/index.js";
import { hasHtml, htmlCalled, lookIn, meetsHtml, placeCalled } from "../../run/own-html.js";
import { Given, When } from "../../run/steps.js";
import type { World } from "../../run/world.js";
import { widgetsAreThere } from "../shared/own-html.js";
import { themeCalled, themeOfMine } from "../shared/themes.js";

const THE_FILES = "the file's HTML";
/** It is in the theme as such a file leaves it: there, and marked as not looked at yet (`held`). */
export async function came(world: World, on: string, name: string, content: LookContent, held = true): Promise<void> {
  const theme = await themeOfMine(world, on);
  await widgetsAreThere(world);
  const place = await placeCalled(world, name);
  const type = lookPlaceType(place);
  if (!(await lookIn(world, theme, place))) {
    meetsHtml(world, THE_FILES, type, await htmlCalled(world, "somebody's bar", type));
    await hasHtml(world, theme, name, THE_FILES);
  }
  const { id } = (await lookIn(world, theme, place))!;
  await world.keepInstead("widget-looks", (data) => ({
    ...data,
    looks: (data.looks as SavedLook[]).map((look) =>
      look.id === id
        ? { ...look, held, versions: look.versions.map((version, i, all) => (i === all.length - 1 ? { ...version, ...content } : version)) }
        : look,
    ),
  }));
}
Given("the HTML of {string} in {string} came in a file, and I haven't looked at it", async (world: World, name: string, on: string) => {
  const place = await placeCalledIn(world, on, name);
  await came(world, on, name, await htmlCalled(world, "somebody's bar", place));
});
async function placeCalledIn(world: World, on: string, name: string): Promise<ReturnType<typeof lookPlaceType>> {
  await themeOfMine(world, on);
  await widgetsAreThere(world);
  return lookPlaceType(await placeCalled(world, name));
}
Given("the HTML of {string} in {string} has {string} in it", async (world: World, name: string, on: string, what: string) => {
  await came(world, on, name, await htmlCalled(world, `${what} on line 4`, await placeCalledIn(world, on, name)));
});
/** Looked at, and "Keep it": what it was when I looked is what is kept. */
When("I keep the HTML of {string} in {string}", async (world: World, name: string, on: string) => {
  const look = await lookIn(world, await themeCalled(world, on), await placeCalled(world, name));
  if (!look?.held) throw new Error(`The HTML of "${name}" doesn't wait for anybody`);
  let wrong: string[] = [];
  await world.does(async (client) => {
    const answer = await client.request("widgetLooks.accept", { id: look.id, revision: look.revision, hash: look.check.hash });
    // The page lists what is wrong with it, under the "no".
    if (!answer.ok) wrong = (answer.problems ?? []).map(({ text }) => text);
    return answer;
  });
  world.answered.push(...wrong);
});
