/** A game on its way out: what is in the file, what must never be in it, and a file that can't be made. */
import { readdir, rm, truncate } from "node:fs/promises";
import { basename, dirname } from "node:path";
import { expect } from "vitest";
import { GAME_FILE_LIST, GAME_FILE_THEME, isBuiltInOverlayTheme } from "../../../../packages/protocol/src/index.js";
import { asksTo } from "../../run/assistant-asks.js";
import { MB } from "../../run/media-files.js";
import { addedFile, keptAt, myFile } from "../../run/my-files.js";
import { PEOPLE } from "../../run/people.js";
import { previews } from "../../run/previews.js";
import { at, Given, Then, When, type Under } from "../../run/steps.js";
import type { World } from "../../run/world.js";
import { inAFile, standsFor, wordsIn } from "../shared/a-file.js";
import { gameCalled, gamesNow } from "../shared/games.js";
import { layoutsNow } from "../shared/layouts.js";
import { themeCalled } from "../shared/themes.js";
import { sets, widgetCalled } from "../shared/widgets.js";

const GAME = ".showsteward-game";
const DOWNLOADS = "D:\\Downloads";
const saved = async (world: World): Promise<string[]> => (await readdir(await (await world.disk()).folder(DOWNLOADS))).filter((name) => name.includes(GAME));

const left = new WeakMap<World, Map<string, string>>();
const words = async (world: World, name: string): Promise<string> => JSON.stringify([...(await wordsIn(world, name))]);
Then("ShowSteward saves the file {string}", async (world: World, name: string) => {
  await world.time.settle();
  expect(await saved(world)).toContain(name);
  const all = left.get(world) ?? left.set(world, new Map()).get(world)!;
  all.set(name, await words(world, name));
});
Then("the file {string} is as I left it", async (world: World, name: string) => {
  const was = left.get(world)?.get(name);
  if (was === undefined) throw new Error(`Nothing has said that ShowSteward saved "${name}"`);
  expect(await words(world, name)).toBe(was);
});
Then("no file is made", async (world: World) => {
  await world.time.settle();
  expect(await saved(world)).toEqual([]);
});
/** Beside what went wrong: which of my things it is about, and what else I can do. */
Then("I am told what to do about it", (world: World) => {
  const said = world.answered.join(" ");
  if (!/(Choose another|Use smaller) .+ export (it again|the game without its theme)\./.test(said)) throw new Error(`I was told: ${said}`);
});

/** A game's list, and whether its theme is beside it. */
inAFile(GAME, async (world, name, rows) => {
  const texts = await wordsIn(world, name);
  const list = texts.get(GAME_FILE_LIST) ?? "";
  const has = (what: string): boolean => {
    if (/^the theme "/.test(what)) return texts.has(GAME_FILE_THEME);
    const [, pounds] = /^£(\d+)\.00$/.exec(what) ?? [];
    return pounds ? new RegExp(`"target":\\s*${pounds}\\b`).test(list) : list.includes(JSON.stringify(what));
  };
  return rows.map(({ what = "" }) => (has(what) ? { what } : { what: `not there: ${what}` }));
});
/** As the file would have it: a number of its own, and not a part of another. */
const number = (value: number) => () => [`:${value},`, `:${value}}`, `: ${value},`, `: ${value}\n`];
standsFor("27", number(27));
standsFor("£40.00", number(40));
standsFor('the theme "Creeper Cosy"', () => [GAME_FILE_THEME, "Creeper Cosy"]);
standsFor("any other viewer", () => Object.values(PEOPLE).flatMap(({ name, id }) => (name === "Kettle_Kat" ? [id] : [name, id])));
standsFor("a sign-in", (world) => [...world.passwords.entries.values()].filter((kept) => kept.length > 8));

Given("the goal {string} has:", async (world: World, name: string, { rows }: Under) => {
  const as: Record<string, string> = { Raised: "So far", Target: "Target" };
  const client = await world.client();
  for (const { id } of [{ id: null }, ...(await gamesNow(world)).groups])
    for (const layout of (await layoutsNow(world, id)).layouts) {
      const { widgets } = (await client.request("overlayLayout.get", { layout: layout.id })).layout;
      const it = await widgetCalled(world, widgets, `Goal bar: ${name}`);
      if (!it) continue;
      const settings = rows.map(({ what = "", is = "" }) => ({ what: as[what] ?? what, is }));
      return sets(world, { layout: layout.id, id: it.id }, "Goal bar", settings);
    }
  throw new Error(`No layout has the goal "${name}"`);
});

// ------------------------------------------------------------ what is wrong with it

const CASTLE = "Castle.png";
Given("the file {string} can't be found", async (world: World, name: string) => rm(await keptAt(world, (await myFile(world, name)).id)));
Given("the picture {string} is more than {int} MB", async (world: World, name: string, size: number) =>
  truncate(await keptAt(world, (await myFile(world, name)).id), (size + 1) * MB),
);
Given("the theme {string} is too big for a file", async (world: World, name: string) => {
  const client = await world.client();
  const id = await themeCalled(world, name);
  const { themes } = await client.request("overlayThemes.list", {});
  const { parts, font, updated } = themes.find((one) => one.id === id)!;
  const { id: asset, format, bytes, width, height } = await addedFile(world, "Wall.png");
  if (format !== "png") throw new Error("A theme takes a still picture");
  const picture = { asset, name: "Wall.png", format, bytes, width, height, added: updated };
  await world.puts((there) => there.request("overlayThemes.save", { id, name, parts, font, picture }));
  // Its picture and its font together can be more than there is room for.
  await truncate(await keptAt(world, asset), 102 * MB);
});
/** ShowSteward doesn't let one go that something uses. It is out of its list all the same, as after a list that was put back. */
Given("I deleted the picture {string}", (world: World, name: string) =>
  world.keepInstead("assets", (data) => ({ ...data, items: (data as { items: { name: string }[] }).items.filter((one) => one.name !== name) })),
);
/** There is on the other drives. */
Given("there is no room where ShowSteward puts its exports", async (world: World) => {
  await world.client();
  (await world.disk()).under.refuses = /[\\/]Exports[\\/]/;
});
Given("I changed the theme {string} to have:", async (world: World, name: string, { rows }: Under) => {
  const theme = await themeCalled(world, name);
  if (!isBuiltInOverlayTheme(theme)) throw new Error(`"${name}" is one of my own: say how that is changed`);
  for (const { what, is = "" } of rows) {
    if (what !== "Colour" || is !== "pink") throw new Error(`Say what "${what}" of a theme is, and "${is}", in steps/overlays/games-out.ts`);
    await world.puts((client) => client.request("overlayTheme.tweak", { theme, accent: "#ff69b4" }));
  }
});
/** In the dialog of an export: a small picture of each layout, with its name under it. */
previews.push(async (world, words) => {
  if (!world.windows.isOpen()) return false;
  const all = world.windows.front().page.locator("dialog:modal .gf-pictures figure").filter({ visible: true });
  if ((await all.count()) === 0) return false;
  const named = (await all.allInnerTexts()).map((one) => one.trim());
  const drawn = all.getByRole("img", { name: `${words}, drawn small`, exact: true }).locator(".ss-drawn");
  if (!named.includes(words) || (await drawn.count()) === 0) throw new Error(`There is no picture of "${words}". There are: ${named.join(" · ")}`);
  return true;
});
at("screen").Then("the Exports folder opens with {string} chosen", async (world: World, name: string) => {
  await world.moment();
  expect(world.windows.computer.opened.map((place) => [basename(dirname(place)), basename(place)])).toEqual([["Exports", name]]);
});

// ------------------------------------------------------------ my assistant, and my games

When("my assistant asks what it can do", async (world: World) => void (await world.assistant.canDo()));
asksTo("Add a game", "add_game_layout", async (world, rows) => {
  const said = Object.fromEntries(rows.map(({ what = "", is = "" }) => [what, is]));
  const theme = said.Theme ? await themeCalled(world, said.Theme) : (await (await world.client()).request("overlayTheme.get", {})).theme;
  return { args: { name: said.Name, group: "default", theme } };
});
Then("I have the game {string}", (world: World, name: string) => gameCalled(world, name));
/** A layout of a game that isn't on stream has it. */
Then("the picture is in the file {string}", async (world: World, name: string) => {
  const texts = await wordsIn(world, name);
  const { id } = await myFile(world, CASTLE);
  expect(
    [...texts].some(([entry, text]) => !entry.startsWith("files/") && text.includes(id)),
    "the file names it",
  ).toBe(true);
  expect([...texts.keys()].filter((entry) => entry.startsWith("files/")).join(" "), "and holds it").toContain(id);
});
