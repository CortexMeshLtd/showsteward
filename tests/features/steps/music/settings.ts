/** The Music settings, and what is kept with them. */
import { expect } from "vitest";
import { MUSIC_LABEL_WORDS } from "../../../../packages/protocol/src/index.js";
import { at, Given, Then, type Under } from "../../run/steps.js";
import type { World } from "../../run/world.js";
import { label } from "./songs.js";

at("screen").When("I drag {string} through every step to {string}", (world: World, name: string, to: string) => world.windows.front().dragSlider(name, to));

/** What a command ShowSteward has already can be changed to, by the words on its page. */
const PARTS: Record<string, string> = { Reply: "reply" };
Given("I changed the command {string} to have:", async (world: World, name: string, { rows }: Under) => {
  const client = await world.client();
  const { commands } = await client.request("builtinCommands.list", {});
  const command = commands.find((one) => `!${one.name}` === name);
  if (!command) throw new Error(`ShowSteward has no command "${name}" of its own`);
  const change = Object.fromEntries(
    rows.map(({ what = "", is = "" }) => {
      if (!PARTS[what]) throw new Error(`No code changes "${what}" of a command yet`);
      return [PARTS[what], is];
    }),
  );
  await client.request("builtinCommands.save", { id: command.id, ...change });
});

const folder = async (world: World, name: string) => {
  const place = (await world.disk()).real(name);
  const { sources } = await (await world.client()).request("musicLibrary.sources", {});
  const found = sources.find((one) => one.name === place);
  if (!found) throw new Error(`ShowSteward doesn't watch "${name}"`);
  return found;
};
Given("the folder {string} is labelled {string}, with the note {string}", async (world: World, name: string, words: string, note: string) => {
  await world.music.watch(name);
  await label(world, name, words);
  await (await world.client()).request("musicLibrary.setNote", { source: (await folder(world, name)).id, note });
});
Then("the folder {string} is labelled {string}, with the note {string}", async (world: World, name: string, words: string, note: string) => {
  const kept = await folder(world, name);
  expect({ label: MUSIC_LABEL_WORDS[kept.label], note: kept.note }).toEqual({ label: words, note });
});
