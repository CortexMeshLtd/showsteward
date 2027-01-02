/** The pages of my music and the lists on them, as they are seen: folders, rows, ticks and columns. */
import { expect } from "vitest";
import { MUSIC_LABEL_WORDS } from "../../../../packages/protocol/src/index.js";
import { MusicLists } from "../../run/music-lists.js";
import { at, type Under } from "../../run/steps.js";
import type { Screen } from "../../run/screen.js";
import { both } from "../shared/where.js";
import type { World } from "../../run/world.js";
import { haveSongs } from "./songs.js";

const { Given, When, Then } = at("screen");
const here = (world: World): Screen => world.windows.front();
const lists = (world: World): MusicLists => new MusicLists(here(world));

// ------------------------------------------------------------ rows, headings and ticks

/** The songs in the order they are on the album. One with another label is on its second disc, as a label is a folder's. */
Given("I have the album {string}, with:", (world: World, album: string, { rows }: Under) =>
  haveSongs(
    world,
    rows.map((row, i) => ({
      ...row,
      album,
      number: String(i + 1),
      ...(row.label ? { folder: row.label === MUSIC_LABEL_WORDS["listen-only"] ? `${album}\\CD 2` : album } : {}),
    })),
  ),
);
Then("each song is on one line, under the headings {string}", async (world: World, headings: string) => {
  const table = await lists(world).asTable();
  expect(table.headings.join(", ")).toBe(headings);
  expect(table.wrong).toEqual([]);
  expect(table.rows).toBeGreaterThan(0);
});
Then("I {can} see where each song is from", async (world: World, can: boolean) => {
  const { from, rows } = await lists(world).asTable();
  expect(from).toBe(can ? rows : 0);
});
Then("the buttons for what I ticked are {string}", async (world: World, buttons: string) => expect((await lists(world).forTicked()).join(", ")).toBe(buttons));
When("I press {string} for what I ticked", (world: World, name: string) => here(world).press(name, "Ticked tracks"));
Then("only {string} shows a tick box", async (world: World, name: string) => expect(await lists(world).withTickBox()).toEqual([name]));
When("I point at {string} in the player", (world: World, name: string) =>
  here(world).pointAt(name, here(world).page.getByRole("contentinfo", { name: "Player" })),
);
When("I scroll down to {string}", (world: World, name: string) => lists(world).scrollTo(name));
Then("each row is {int} pixels tall", async (world: World, tall: number) => expect((await lists(world).heights()).heights).toEqual([tall]));
Then("there is no gap between the rows", async (world: World) => {
  const { gaps } = await lists(world).heights();
  expect(gaps.length).toBeGreaterThan(5);
  expect([...new Set(gaps)]).toEqual([0]);
});

// ------------------------------------------------------------ folders

When("I press the arrow in front of {string}", (world: World, name: string) => here(world).pressArrow(name));
When("I open the folder {string}", async (world: World, name: string) => {
  if (!world.windows.at("studio")?.page.url().includes("#music/folders")) await world.windows.goTo("Folders");
  await here(world).press(name);
});
Then("the folder {string} is shown by its own name, with the rest of its path dimmed and cut at the start", async (world: World, name: string) => {
  const paths = await here(world).paths(name);
  expect(paths.length).toBeGreaterThan(0);
  for (const { path, ...how } of paths) expect({ path, ...how }).toEqual({ path, name, dimmer: true, cut: "at the start" });
});
Then("these can each be labelled:", async (world: World, { rows }: Under) => {
  const now = [];
  for (const { folder = "" } of rows) {
    await here(world).press(`${folder}:`);
    now.push({ folder, choices: (await here(world).choices(`Label for ${folder}`)).join(", ") });
    await here(world).key("Escape");
  }
  expect(now).toEqual(rows);
});

// ------------------------------------------------------------ where things are

Then("both are as wide as the page", async (world: World) => {
  for (const name of both.get(world)!) expect({ name, takes: Math.round((await here(world).widthTaken(name)) * 100) }).toEqual({ name, takes: 100 });
});
Then("I see the whole of {string}", async (world: World, words: string) => {
  const disk = await world.disk();
  await here(world).seesWhole(words, (one) => disk.said(one));
});
