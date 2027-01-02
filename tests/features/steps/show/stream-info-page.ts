/** The Stream info window: its box for the title, which shows all of it. */
import { expect } from "vitest";
import type { Screen } from "../../run/screen.js";
import { at, justBefore } from "../../run/steps.js";
import { refusedAs } from "../../run/twitch-world.js";
import type { World } from "../../run/world.js";

const { When, Then } = at("screen");
const here = (world: World): Screen => world.windows.front();

refusedAs("Twitch is not letting you change branded content right now. Try again later.", 409, "The branded content flag was changed too recently.");
/** What it answers to that is said after it. */
justBefore(/^I press "Save"$/, async (world) => {
  const [, why] = /^Twitch refuses, as "(.+)"$/.exec(world.next) ?? [];
  if (why) await world.onTwitch.refuses(why);
});

const highIs = async (world: World, box: string, least: number, most: number): Promise<void> => {
  const { lines, hides } = await here(world).linesHigh(box);
  expect({ box, lines: lines >= least && lines <= most ? "as said" : lines, hides }).toEqual({ box, lines: "as said", hides: false });
};
Then("{string} is {int} lines high, with all of it to read", (world: World, box: string, lines: number) => highIs(world, box, lines, lines));
Then("{string} is {int} to {int} lines high, with all of it to read", highIs);
When("I type a title of {int} characters in {string}", (world: World, length: number, box: string) =>
  here(world).type("Building the nether hub with all of you ".repeat(Math.ceil(length / 40)).slice(0, length - 1) + "!", box),
);
/** Where the keyboard is, after what stands there. */
When("I paste a line break and {string} after it", async (world: World, words: string) => {
  await here(world).key("Ctrl + End");
  await here(world).page.keyboard.insertText(`\n${words}`);
  await world.moment();
});
