/** The Quotes page: what it says to begin with, and the books of other channels. */
import { expect } from "vitest";
import { at, beforeWhen, Given } from "../../run/steps.js";
import type { World } from "../../run/world.js";

const Page = at("screen");
const here = (world: World) => world.windows.front();

/** Each has a quote book of its own: I was signed in to that one then, and still am until I sign in to another. */
Given("the channel {string} has the quote {string}", async (world: World, channel: string, text: string) => {
  await world.onTwitch.isSignedIn(channel);
  const answer = await world.puts((client) => client.request("quotes.add", { text, by: "", game: "", at: null }));
  if (!answer.ok) throw new Error(`The quote book doesn't take that: ${answer.reason}`);
});

/** Every box under "What it says". */
const REPLIES = ["Showing a quote", "A quote added", "No quote with that number", "Nothing found", "The book is empty"];
const replies = (world: World): Promise<string[]> =>
  REPLIES.reduce(async (all, name) => [...(await all), `${name}: ${await here(world).setting(name)}`], Promise.resolve([] as string[]));
const began = new WeakMap<World, string[]>();
beforeWhen(/^every reply on the page says what it said to begin with$/, async (world) => {
  if (!began.has(world)) began.set(world, await replies(world));
});
Page.Then("every reply on the page says what it said to begin with", async (world: World) =>
  expect((await replies(world)).join("\n")).toBe(began.get(world)!.join("\n")),
);
