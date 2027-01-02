/** Looking for something in my music: what the one search finds, with no page and on it. */
import { expect } from "vitest";

import { setting } from "../../run/by-name.js";
import { MusicLists } from "../../run/music-lists.js";
import { at, type Under } from "../../run/steps.js";
import { alsoTold } from "../../run/telling.js";
import type { World } from "../../run/world.js";
import { listSpokenOf } from "../shared/pages.js";
import { haveSongs, mySongs } from "./songs.js";

const Core = at("core");
/** The page keeps this for as long as it is open, and asks with it. */
const streamOnly = new WeakMap<World, boolean>();
setting("Only tracks that play on stream", {
  get: (world) => Promise.resolve(streamOnly.get(world) ? "on" : "off"),
  set: (world, to) => Promise.resolve(streamOnly.set(world, to === "on")),
});
Core.Then("I find:", async (world: World, { rows }: Under) => {
  await world.time.settle();
  const { tracks, artists, albums, playlists, totals } = await (
    await world.client()
  ).request("musicLibrary.search", { query: world.music.searchedFor, streamOnly: streamOnly.get(world) ?? false });
  const found = [
    ...tracks.map(({ title }) => ({ what: "song", name: title })),
    ...artists.map(({ name }) => ({ what: "artist", name })),
    ...albums.map(({ title }) => ({ what: "album", name: title })),
    ...playlists.map(({ name }) => ({ what: "playlist", name })),
  ];

  expect(found).toEqual(rows);
  expect(Object.values(totals).reduce((one, other) => one + other)).toBe(rows.length);
});

/** What the page says above what it found. */
alsoTold(async (world) => {
  if (!world.music.searchedFor) return [];
  return [(await (await world.client()).request("musicLibrary.search", { query: world.music.searchedFor })).note];
});

const { Given, Then } = at("screen");
const lists = (world: World): MusicLists => new MusicLists(world.windows.front());

Given(
  "I have {int} songs with {string} in their names, one of them {string}, and all on the album {string}",
  async (world: World, count: number, word: string, one: string, album: string) => {
    const Word = word[0]!.toUpperCase() + word.slice(1);
    const names = [one, ...Array.from({ length: count - 1 }, (_, i) => `Summer ${Word} ${i + 1}`)];
    await haveSongs(
      world,
      names.map((song) => ({ song, album })),
    );
  },
);
Then("{string} is under them", async (world: World, name: string) => expect(await lists(world).linkIsUnder(name, listSpokenOf(world))).toBe(true));
Then("{string} is in bold in {string}", async (world: World, words: string, name: string) => expect(await lists(world).boldIn(name)).toEqual([words]));
Then("every song is in the list again", async (world: World) => {
  const all = (await mySongs(world)).map(({ title }) => title);
  expect(all.length).toBeGreaterThan(1);
  expect(await lists(world).namesIn("Songs")).toEqual(all);
});
Given("the answer for {string} comes after the one for {string}", (world: World, late: string, other: string) => {
  const about = (words: string) => (args: unknown[]) => JSON.stringify(args).includes(`"query":${JSON.stringify(words)}`);
  world.windows.answersLate(about(late), about(other));
});
