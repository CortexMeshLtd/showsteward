/** My quotes in files that leave my computer: for a spreadsheet, in a set-up file, and never in a support bundle. */
import { readFile } from "node:fs/promises";
import { expect } from "vitest";
import { looksLikeZip, openZipFile } from "../../../../packages/core/src/zip/index.js";
import { EXPORT_PARTS } from "../../../../packages/protocol/src/index.js";
import { Then, When } from "../../run/steps.js";
import type { World } from "../../run/world.js";

/** A spreadsheet works out a cell that begins with one of these, and takes one with ' before it as words. */
Then("a spreadsheet shows {string} as words, and never works it out", async (world: World, words: string) => {
  const disk = await world.disk();
  const cells = (await readFile(await disk.find("quotes.csv"), "utf8")).split(/\r\n|,/).filter((cell) => cell.includes(words));
  expect(cells).toHaveLength(1);
  expect(cells[0]).not.toMatch(/^"?[=+\-@]/);
});

const TICKS: Record<string, (typeof EXPORT_PARTS)[number]> = { "Quotes and viewer points": "viewers" };
async function setUpFile(world: World, name: string, tick: string, only: boolean): Promise<void> {
  const part = TICKS[tick];
  if (!part) throw new Error(`Say what the tick "${tick}" puts in a set-up file. There are: ${Object.keys(TICKS).join(" · ")}`);
  const disk = await world.disk();
  const path = `${await disk.folder("My files")}/${name}`;
  const parts = EXPORT_PARTS.filter((one) => (one === part) === only);
  const saved = await world.puts((client) => client.request("settings.exportProfile", { path, parts, files: true }));
  disk.called.set(name, saved.path);
}
When("I make the set-up file {string} with {string} ticked", (world: World, name: string, tick: string) => setUpFile(world, name, tick, true));
When("I make the set-up file {string} with all but {string} ticked", (world: World, name: string, tick: string) => setUpFile(world, name, tick, false));
When("I make the support bundle {string}", async (world: World, name: string) => {
  const path = `${await (await world.disk()).folder("My files")}/${name}`;
  await world.puts((client) => client.request("diagnostics.saveBundle", { path }));
});

/** All that is written in it, whatever kind of file it is. */
async function textIn(world: World, name: string): Promise<string> {
  const file = await (await world.disk()).find(name);
  const whole = await readFile(file);
  if (!looksLikeZip(whole)) return whole.toString("utf8");
  const zip = await openZipFile(file, { maxFileBytes: 1e9, maxEntryBytes: () => 1e9 });
  try {
    let all = "";
    for (const entry of zip.entries.keys()) all += (await zip.read(entry)).toString("utf8");
    return all;
  } finally {
    await zip.close();
  }
}
Then("{string} is in the file {string}", async (world: World, words: string, name: string) => {
  if (!(await textIn(world, name)).includes(words)) throw new Error(`"${words}" is nowhere in ${name}`);
});
Then("{string} isn't in the file {string}", async (world: World, words: string, name: string) => {
  const text = await textIn(world, name);
  if (text === "") throw new Error(`There is nothing in ${name}`);
  if (text.includes(words)) throw new Error(`"${words}" is in ${name}: …${text.slice(Math.max(0, text.indexOf(words) - 80), text.indexOf(words) + 80)}…`);
});
