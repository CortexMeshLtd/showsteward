/** The files I added to Your files, where any area's story has some. Adding them, and all that can go wrong: steps/media/files.ts. */
import { expect } from "vitest";
import { addedFile, likeRow, myFile, myFiles } from "../../run/my-files.js";
import { Given, Then, When, type Under } from "../../run/steps.js";
import type { World } from "../../run/world.js";

/** A long video is as long in being made smaller. */
export const patiently = (world: World, check: () => Promise<void>): Promise<void> => world.time.sees(check, 1_000, 30 * 60_000);

Given("I added these files:", async (world: World, { rows }: Under) => {
  for (const { name = "", ...row } of rows) await addedFile(world, name, likeRow(row));
});
Then("my files are:", (world: World, { rows }: Under) =>
  patiently(world, async () => expect((await myFiles(world)).map(({ name }) => ({ name }))).toEqual(rows)),
);
When("I rename my file {string} to {string}", async (world: World, name: string, to: string) => {
  const { id } = await myFile(world, name);
  await world.does((client) => client.request("assets.rename", { id, name: to }));
});
