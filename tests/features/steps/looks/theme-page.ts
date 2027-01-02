/** The Themes page and a theme's own: opening them, the pictures of a theme on them, and files let go of there. */
import { existsSync, statSync } from "node:fs";
import path from "node:path";
import { expect } from "vitest";
import { opens } from "../../run/by-name.js";
import { previews } from "../../run/previews.js";
import type { Screen } from "../../run/screen.js";
import { at, type Under } from "../../run/steps.js";
import { cardRows, cardsUnder, drawnOn, hasStage, paintedOn, partsOn, pressPart, previewAndSettings, rgbOf } from "../../run/theme-screen.js";
import type { World } from "../../run/world.js";
import { choose } from "../shared/folders.js";
import { myThemes } from "../shared/my-themes.js";
import { fileOfMine } from "./files.js";

const { Given, When, Then } = at("screen");
const here = (world: World): Screen => world.windows.front();

// ------------------------------------------------------------ opening one

Given("I have no themes", async (world: World) => expect(await myThemes(world)).toEqual([]));

const newTheme = async (world: World): Promise<void> => {
  const open = world.windows.at("studio");
  if (!open || !(await open.offers("New theme"))) await world.windows.goTo("Themes");
  await here(world).press("New theme");
};
opens("New theme", newTheme);
opens("Start from one of these", async (world) => {
  await newTheme(world);
  await here(world).press("Start from one of these");
});
opens("Make a theme by hand", async (world) => {
  await newTheme(world);
  await here(world).press("Write it in a text editor instead");
});

// ------------------------------------------------------------ what its picture draws

/** What else a preview draws, for the files about alerts. Null: it isn't about that. */
export const previewDraws: ((world: World, part: string, what: string) => Promise<string | null>)[] = [];
async function drawnAs(world: World, part: string, what: string, like: string): Promise<string> {
  for (const draws of previewDraws) {
    const is = await draws(world, part, what);
    if (is !== null) return is;
  }
  return drawnOn(world, here(world), part, what, like);
}
Then("the preview draws:", async (world: World, { rows }: Under) => {
  const is = [];
  for (const { part = "", what = "", is: like = "" } of rows) is.push({ part, what, is: await drawnAs(world, part, what, like) });
  expect(is).toEqual(rows);
});
/** "the colour #ff5fa8" of anything in the picture; "the font Typewriter" and "Neon's own font" of a theme's alert card. */
previews.push(async (world, words) => {
  const [, what, is] = /^the (colour|font) (.+)$/.exec(words) ?? [];
  const [, theirs, own] = /^(.+'s) own (font)$/.exec(words) ?? [];
  // Another part of the Studio has a preview of its own.
  if ((what ?? own) === undefined || !(await hasStage(here(world)))) return false;
  if (what === "colour") {
    expect(await paintedOn(here(world))).toContain(rgbOf(is!));
    return true;
  }
  const like = is ?? theirs!;
  expect(await drawnOn(world, here(world), "Alert card", "Font", like)).toBe(like);
  return true;
});
/** The whole theme has a font and an accent too, above those of its parts. */
When("I choose {string} for {string} of {string}", (world: World, choice: string, name: string, part: string) =>
  here(world).set(name, choice, `${part} settings`),
);
previews.push(async (world, words) => {
  if (words !== "a small still picture of the page") return false;
  expect(world.windows.unseen.map((url) => url.replace(/^.*#/, "#"))).toEqual(["#still=1"]);
  const [picture, ...more] = await here(world).pictures();
  expect(more).toEqual([]);
  // Made twice as large as it is shown, or more; and it has the page on it, and not one plain colour.
  expect(picture!.width).toBeGreaterThanOrEqual(2 * picture!.shown);
  expect(picture!.colours).toBeGreaterThan(50);
  return true;
});
Then("the preview shows only {string}", async (world: World, part: string) => expect(await partsOn(here(world))).toEqual([part]));
When("I press {string} in the preview", (world: World, part: string) => pressPart(here(world), part));

// ------------------------------------------------------------ the cards

let shown: Awaited<ReturnType<typeof cardsUnder>> = [];
Then("the list {string} has {int} themes, from {string} to {string}", async (world: World, list: string, count: number, first: string, last: string) => {
  shown = await cardsUnder(here(world), list);
  expect({ themes: shown.length, first: shown[0]?.name, last: shown.at(-1)?.name }).toEqual({ themes: count, first, last });
});
Then("each of them shows a sample alert, chat, a goal and now playing in its own look", () => {
  for (const { name, kinds } of shown) expect({ name, kinds: [...kinds].sort() }).toEqual({ name, kinds: ["alert", "chat", "goal", "now-playing"] });
  expect(new Set(shown.map(({ look }) => look)).size).toBe(shown.length);
});
Then("only {string} is marked as on stream", async (world: World, name: string) =>
  expect((await cardsUnder(here(world), "Come with ShowSteward")).filter(({ onStream }) => onStream).map((one) => one.name)).toEqual([name]),
);
Then("every theme under {string} says {string}", async (world: World, list: string, words: string) => {
  const all = await cardsUnder(here(world), list);
  expect(all.length).toBeGreaterThan(0);
  expect(all.filter((card) => !card.words.split("\n").includes(words)).map(({ name }) => name)).toEqual([]);
});
Then("{string} is on the page 1 time, at the top", async (world: World, name: string) =>
  expect(await here(world).inHead(name)).toEqual({ there: 1, atTheTop: true }),
);
Then("the only thing I am told is {string}", async (world: World, words: string) =>
  expect(await here(world).allTold()).toEqual([expect.stringContaining(words)]),
);
/** The parts of its name that stay whole wherever the line breaks. */
Then("a long file name breaks only after a hyphen or before its dot", async (world: World) => {
  const parts = await here(world).fileNameParts();
  expect(parts.length).toBeGreaterThan(1);
  for (const [i, part] of parts.slice(0, -1).entries()) expect(part.endsWith("-") || parts[i + 1]!.startsWith(".")).toBe(true);
});

Then("the theme cards sit in level rows, with their buttons inside them", async (world: World) => {
  const rows = await cardRows(here(world));
  expect(rows.flat().length).toBeGreaterThan(10);
  expect(rows.some((row) => row.length > 1)).toBe(true);
  for (const row of rows)
    for (const { name, top, bottom, holds } of row)
      expect({ name, top, bottom, holds }).toEqual({ name, top: row[0]!.top, bottom: row[0]!.bottom, holds: true });
});
Then("the preview is above the settings", async (world: World) => {
  const { preview, settings } = await previewAndSettings(here(world));
  expect(preview.bottom, "the end of the preview, and where the settings begin").toBeLessThanOrEqual(settings.top);
});

// ------------------------------------------------------------ files

When("I drop the file {string}", async (world: World, name: string) => {
  await here(world).drop(await fileOfMine(world, name));
});
/** Where no window waits for a file, I have opened the one of "New theme". */
export async function importsTheme(world: World, name: string): Promise<void> {
  await fileOfMine(world, name);
  const isPicking = world.windows.isOpen() && (await here(world).page.locator("dialog.as-picker:modal").count()) > 0;
  if (!isPicking && (!world.windows.isOpen() || !world.windows.computer.isAsking)) {
    if (!world.windows.isOpen() || !(await here(world).offers("Choose a different file"))) {
      await newTheme(world);
      await here(world).press("Open a file");
    } else await here(world).press("Choose a different file");
  }
  await choose(world, name);
}
When("I choose the file {string}", importsTheme);
Then("the folder of {string} opens, with the file picked", (world: World, name: string) => {
  const [last] = world.windows.computer.shown.slice(-1);
  expect(last !== undefined && last.endsWith(name) && existsSync(last), `Shown in a folder: ${last ?? "nothing"}`).toBe(true);
});

/** Where Export puts it, with nothing asked. */
const isExported = (world: World, name: string): void => {
  const file = path.join(world.windows.computer.home, "Videos", "ShowSteward", "Exports", name);
  expect(existsSync(file) && statSync(file).size > 0, `${name} is in Videos\\ShowSteward\\Exports`).toBe(true);
};
Then("ShowSteward saves the file {string}", isExported);
Then("{string} is with my other exports", isExported);

// ------------------------------------------------------------ with the keyboard

/** What a scenario has one word for. */
const STOPS: Readonly<Record<string, readonly string[]>> = { "the pages": ["Themes", "Animations", "Your files"], "the kinds of game": ["All"] };
Then("the keyboard goes on to these, in this order:", async (world: World, { rows }: Under) => {
  for (const { what = "" } of rows) for (const stop of STOPS[what] ?? [what]) await here(world).tabTo(stop);
});
Then("the same three for every other theme", async (world: World) => {
  const [first, ...rest] = await cardsUnder(here(world), "Come with ShowSteward");
  expect(first!.name).toBe("Marquee");
  // Tab doesn't stop at a use for the one that is in use.
  for (const { name, onStream } of rest)
    for (const what of [`Open ${name}`, ...(onStream ? [] : [`Use ${name} on stream`]), `More for ${name}`]) await here(world).tabTo(what);
});
