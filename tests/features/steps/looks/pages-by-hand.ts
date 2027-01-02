/** A theme page that somebody changed by hand, or that a newer ShowSteward made: what is in the file, and what I am shown of it. */
import { readFile } from "node:fs/promises";
import { expect } from "vitest";
import { at, Given, type Under } from "../../run/steps.js";
import { newerFile } from "../../run/theme-files.js";
import { has as hasFile } from "./files.js";
import type { World } from "../../run/world.js";

const Page = at("screen");

Given("I have these files:", async (world: World, { rows }: Under) => {
  for (const { name = "", "made by a newer ShowSteward": newer, ...more } of rows) {
    if (newer !== undefined) await newerFile(world, name, newer);
    // Each other heading is a row of what is in it.
    else
      await hasFile(
        world,
        name,
        Object.entries(more).map(([what, is]) => ({ what: what === "what is in it" ? "What is in it" : what, is })),
      );
  }
});

Page.Then("I see line {int} marked, with the lines around it", async (world: World, line: number) => {
  const { marked, lines } = await world.windows.front().numberedLines("The lines around the mistake");
  expect(marked).toEqual([line]);
  // And what heads the part of the file that they are in.
  expect(lines).toEqual(expect.arrayContaining([line - 1, line, line + 1]));
});
/** HTML in it that can't be used: its line in the file itself, by its number, and as it is written there. */
Page.Then("I see which line of {string} has the button", async (world: World, name: string) => {
  const lines = (await readFile(await (await world.disk()).find(name), "utf8")).split("\n");
  const at = lines.findIndex((line) => line.includes("onclick="));
  await world.windows.front().says(`Line ${at + 1}: onclick can't be used`);
  await world.windows.front().says(lines[at]!.trim());
});
