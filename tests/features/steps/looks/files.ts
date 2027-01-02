/** Files on my PC that go into a theme, and what is in Your files of them. */
import { existsSync } from "node:fs";
import { readFile, stat, writeFile } from "node:fs/promises";
import path from "node:path";
import { expect } from "vitest";
import { OVERLAY_THEMES, LOOK_TYPES, LOOKS_ON_STAGES, widgetTypeOf } from "../../../../packages/protocol/src/index.js";
import { setting } from "../../run/by-name.js";
import { isOn, onOff } from "../../run/fields.js";
import { filesWith } from "../../run/its-files.js";
import { unasked } from "../../run/my-folders.js";
import { Given, Then, When, type Under } from "../../run/steps.js";
import { lineOf, onMyDisk, SOMEBODYS, themeInAFile } from "../../run/theme-files.js";
import type { World } from "../../run/world.js";
import { alsoInATheme, myTheme } from "../shared/my-themes.js";
import { choosesTheme, isLeftOut, leavesOut } from "../shared/theme-files.js";

/** What a file is, by the ending of its name; `rows`: what is in it. Another file of sentences adds its own. */
type Makes = (world: World, name: string, rows: Under["rows"]) => Promise<unknown>;
const kinds: { ending: RegExp; make: Makes }[] = [];
export const aFileOfMine = (ending: RegExp, make: Makes): void => void kinds.push({ ending, make });
aFileOfMine(/\.(?:png|jpe?g|ttf|otf|woff2)$/i, (world, name) => onMyDisk(world, name));
/** By its first bytes it is what its name says. ShowSteward looks no further into one it can't use. */
const BEGINS: Readonly<Record<string, string>> = {
  psd: "8BPS",
  gif: "GIF89a",
  svg: '<svg xmlns="http://www.w3.org/2000/svg"/>',
  heic: "\0\0\0\x18ftypheic",
  apng: "\x89PNG\r\n\x1a\n",
  woff: "wOFF",
  ttc: "ttcf",
};
aFileOfMine(/\.(?:psd|gif|svg|heic|apng|woff|ttc)$/i, async (world, name) =>
  (await world.disk()).write(`C:\\Users\\me\\Pictures\\${name}`, Buffer.from(BEGINS[name.split(".").at(-1)!]!, "latin1")),
);
aFileOfMine(/\.(?:showsteward-(?:theme|anim|game)|html)$/i, (world, name, rows) => themeInAFile(world, name, rows));

/** What the story said last of each, for one that is changed: the rest of it is as it was. */
const said = new WeakMap<World, Map<string, Under["rows"]>>();
const changedTo = (world: World, name: string, rows: Under["rows"]): Under["rows"] => {
  const before = said.get(world)?.get(name) ?? [];
  const now = (what: string | undefined): Record<string, string> | undefined => rows.find((row) => row.what === what);
  return [...before.map((row) => now(row.what) ?? row), ...rows.filter(({ what }) => !before.some((row) => row.what === what))];
};
export const has = async (world: World, name: string, rows: Under["rows"] = []): Promise<void> => {
  said.set(world, new Map(said.get(world)).set(name, rows));
  const kind = kinds.findLast(({ ending }) => ending.test(name));
  if (!kind) throw new Error(`Say how the file "${name}" is made, in steps/looks (aFileOfMine)`);
  await kind.make(world, name, rows);
};
/** Where it is on my disk: it is there though the story says nothing more of it. */
export async function fileOfMine(world: World, name: string): Promise<string> {
  const disk = await world.disk();
  if (!existsSync(await disk.at(name))) await has(world, name);
  return disk.find(name);
}
Given("I have the file {string}", (world: World, name: string) => has(world, name));
Given("I have the file {string}, with:", (world: World, name: string, { rows }: Under) => has(world, name, rows));
/** One that ShowSteward made for me to write in is changed line by line, as in a text editor. */
const toWriteIn = new WeakMap<World, Set<string>>();
export const isToWriteIn = (world: World, name: string): boolean => toWriteIn.get(world)?.has(name) ?? false;
When("I change the file {string} to have:", async (world: World, name: string, { rows }: Under) => {
  if (!isToWriteIn(world, name)) return has(world, name, changedTo(world, name, rows));
  const file = await (await world.disk()).find(name);
  let page = await readFile(file, "utf8");
  for (const { what = "", is = "" } of rows) page = lineOf(page, what, is);
  await writeFile(file, page);
});
When("I make the file {string}, with:", async (world: World, name: string, { rows }: Under) => {
  const { Made: made, Name: called = "", "Copy of": copy, Picture: picture, ...more } = Object.fromEntries(rows.map(({ what = "", is = "" }) => [what, is]));
  const unknown = Object.keys(more);
  if (made !== "by hand" || unknown.length > 0)
    throw new Error(`A page to write in has its name, what it is a copy of and a picture, and no ${unknown.join(" · ")}`);
  const theme = OVERLAY_THEMES.find((one) => one.name === copy);
  if (copy !== undefined && !theme) throw new Error(`ShowSteward has no theme "${copy}" to copy by hand`);
  const file = path.join(await (await world.disk()).folder("C:\\Users\\me\\Videos\\ShowSteward\\Exports"), name);
  const from = theme ? ({ kind: "built-in", id: theme.id } as const) : ({ kind: "scratch" } as const);
  const its = picture === undefined ? null : await onMyDisk(world, picture);
  await world.does((client) => client.request("overlayThemes.makePage", { name: called, from, picture: its, font: null, path: file }));
  toWriteIn.set(world, (toWriteIn.get(world) ?? new Set()).add(name));
});

/** "I choose the file …" (steps/shared/folders.ts), where no page has asked for one: on the Themes page. */
unasked.by = (world) => (client, file) => choosesTheme(world, client, file);

Given('{string} is in "Your files"', async (world: World, name: string) => {
  const path = await onMyDisk(world, name);
  await world.puts((client) => client.request("assets.import", { path }));
});
Then('{string} {is} in "Your files"', async (world: World, name: string, is: boolean) => {
  await world.time.settle();
  const { assets } = await (await world.client()).request("assets.list", {});
  const names = assets.map((one) => one.name);
  expect(
    names.some((one) => one === name || one.replace(/\.\w+$/, "") === name),
    `Your files: ${names.join(", ") || "none"}`,
  ).toBe(is);
});
Then("ShowSteward saves the file {string}", async (world: World, name: string) => {
  const { size } = await stat(await (await world.disk()).find(name));
  expect(size).toBeGreaterThan(0);
});
Given("the font {string} can't be saved on my PC", async (world: World, _name: string) => {
  const { under } = await world.disk();
  // Where ShowSteward keeps its files, under a name of its own: the only font there is.
  under.refuses = /[\\/]data[\\/].*\.ttf$/i;
});

Then("the script in it never runs", async (world: World) => {
  await world.overlay.ready();
  await world.time.settle();
  expect(SOMEBODYS in globalThis).toBe(false);
});
alsoInATheme({
  set: () => Promise.resolve(false),
  async get(world, theme, what, is) {
    if (what === "Script") return (await filesWith(world, SOMEBODYS)).length === 0 && !JSON.stringify(theme).includes(SOMEBODYS) ? "none" : "one of somebody's";
    if (what !== "Settings" || is !== "those in the page") return undefined;
    const { origin, parts } = await myTheme(world, theme.name);
    return JSON.stringify(parts) === JSON.stringify(origin) ? is : JSON.stringify(parts);
  },
});

// In the dialog of an export, each widget's HTML has a switch.
for (const type of LOOK_TYPES) {
  const label = widgetTypeOf(type)?.name ?? LOOKS_ON_STAGES[type as keyof typeof LOOKS_ON_STAGES];
  setting(label, {
    get: (world) => Promise.resolve(onOff(!isLeftOut(world, label))),
    set: (world, to) => Promise.resolve(leavesOut(world, label, !isOn(to))),
  });
}

/** I moved or deleted the one I added it from. */
When("the file {string} can't be found", async (world: World, name: string) => {
  const disk = await world.disk();
  await disk.delete(await disk.find(name));
});
/** In Your files. */
const uses = new WeakMap<World, readonly { where: string; name: string }[]>();
When("I delete the file {string}", async (world: World, name: string) => {
  const { assets } = await (await world.client()).request("assets.list", {});
  const it = assets.find((one) => one.name === name || one.name === name.replace(/\.\w+$/, ""));
  if (!it) throw new Error(`There is no "${name}" in Your files: ${assets.map((one) => one.name).join(", ")}`);
  await world.does(async (client) => {
    const result = await client.request("assets.remove", { id: it.id });
    uses.set(world, result.removed ? [] : result.usedBy);
    return result;
  });
});
Then("I am told that the theme {string} uses it", (world: World, name: string) =>
  expect((uses.get(world) ?? []).map((one) => `${one.where} ${one.name}`)).toEqual([`theme ${name}`]),
);
