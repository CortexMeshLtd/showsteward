/** The library as a whole: how much music I have, its albums and artists, and the pictures they show. */

import { expect } from "vitest";
import { PNG } from "../../../../packages/core/src/music-folders/songs.js";
import { MusicLists } from "../../run/music-lists.js";
import type { SongWanted } from "../../run/music-world.js";
import { LONG } from "../../run/music-world.js";
import { songFile } from "../../run/song-file.js";
import { at, Given, Then, When, type Under } from "../../run/steps.js";
import type { World } from "../../run/world.js";
import { labelOf } from "../../run/my-folders.js";
import { label } from "./songs.js";

const Page = at("screen");
const lists = (world: World): MusicLists => new MusicLists(world.windows.front());

// ------------------------------------------------------------ how much there is

const PLAYED = "Tidewater";
Given("I have this music:", async (world: World, { rows }: Under) => {
  for (const { songs = "", from = "", label: words } of rows) {
    if (from === "Plex") {
      // One by one, as a library with only a number of songs would have another "Tidewater".
      await world.plex.have(Array.from({ length: Number(songs) }, (_, i) => ({ title: `${from} ${i + 1}`, label: labelOf(words!) })));
      continue;
    }
    const first = from === rows[0]!.from ? [PLAYED] : [];
    const names = [...first, ...Array.from({ length: Number(songs) - first.length }, (_, i) => `${from} ${i + 1}`)];
    await world.music.have(names.map((title) => ({ title, folder: from })));
    if (words) await label(world, from, words);
  }
});
Page.Then("the list has {int} rows", async (world: World, count: number) => expect(await lists(world).rowsOf()).toBe(count));

const onAlbum = (album: string): SongWanted => ({ title: `${album}, the song`, tags: { album, artist: "Nora Vale" } });
Given("I have {int} albums", async (world: World, count: number) => {
  await world.music.have(Array.from({ length: count }, (_, i) => onAlbum(`Album ${i + 1}`)));
});
When("I add the album {string}", async (world: World, album: string) => {
  await world.music.have([onAlbum(album)]);
  await world.moment();
});
Page.Then("the page counts {int} albums", (world: World, count: number) => world.windows.front().says(`${count} albums`));

Page.Then("the page has the tabs:", async (world: World, { rows }: Under) => {
  const tabs = world.windows.front().page.getByRole("navigation", { name: "Music", exact: true }).getByRole("link");
  expect((await tabs.allInnerTexts()).map((tab) => ({ tab: tab.trim() }))).toEqual(rows);
});

// ------------------------------------------------------------ albums and artists

Then("my artists are:", async (world: World, { rows }: Under) => {
  await world.time.settle();
  const client = await world.client();
  const { artists } = await client.request("musicLibrary.artists", {});
  const now = [];
  for (const { id, name } of artists) {
    const { albums, tracks } = await client.request("musicLibrary.artist", { id });
    now.push({ artist: name, albums: albums.map(({ title }) => title).join(", "), songs: tracks.map(({ title }) => title).join(", ") });
  }
  // What is on a page of its own is in an order of its own there.
  const sorted = (all: Record<string, string>[]): Record<string, string>[] =>
    all.map((one) => Object.fromEntries(Object.entries(one).map(([key, words]) => [key, words.split(", ").sort().join(", ")])));
  expect(sorted(now)).toEqual(sorted(rows));
});

Page.Then("each cover is about {int} pixels wide", async (world: World, wide: number) => {
  const covers = await lists(world).covers();
  expect(covers.length).toBeGreaterThan(0);
  for (const { width } of covers) expect(Math.abs(width - wide)).toBeLessThanOrEqual(wide / 10);
});
Page.Then("under it are the album's name, on 2 lines at most, its artist and its source", async (world: World) => {
  const { albums } = await (await world.client()).request("musicLibrary.albums", {});
  const covers = await lists(world).covers();
  expect(covers.map(({ name, line }) => ({ name, line }))).toEqual(
    albums.map(({ title, artist, provider }) => ({ name: title, line: `${artist} · ${provider === "plex" ? "Plex" : "Local"}` })),
  );
  for (const { name, lines, under } of covers) expect({ name, two: lines <= 2, under }).toEqual({ name, two: true, under: true });
});

// ------------------------------------------------------------ pictures

/** Each picture is another: what is after the end of one is no part of what it shows. */
const picture = (of: string): Buffer => Buffer.concat([PNG, Buffer.from(of)]);
const IN_FILE = "the one in its songs";
export const cover = (): Buffer => picture(IN_FILE);
const BESIDE = "the one beside its songs";
const NEW = "the new one";

/** Songs with pictures: each album in a folder of its own, as a picture beside the songs is for all of them. */
export async function haveSongsWithPictures(world: World, rows: Record<string, string>[]): Promise<void> {
  const disk = await world.disk();
  for (const { album = "", "picture beside it": beside } of rows) if (beside) await disk.write(`Pictures\\${album}\\${beside}`, picture(BESIDE));
  await world.music.have(
    rows.map(({ song: title = "", album = "", "picture in its file": own }) => ({
      title,
      folder: `Pictures\\${album}`,
      content: songFile(LONG, { title, album, ...(own === "yes" ? { picture: picture(IN_FILE) } : {}) }),
    })),
  );
}
When("I put another picture in place of every {string}", async (world: World, name: string) => {
  const disk = await world.disk();
  const all = await disk.every(name);
  expect(all.length).toBeGreaterThan(0);
  for (const file of all) await disk.write(disk.said(file), picture(NEW));
});
/** Which of the pictures a scenario has is shown there, as the pages load it. */
async function shown(world: World, artwork: string | null): Promise<string> {
  if (!artwork) return "none";
  const { overlay } = await (await world.client()).request("app.getStatus", {});
  const body = Buffer.from(await (await fetch(`http://127.0.0.1:${overlay!.port}${artwork}`)).arrayBuffer());
  return [IN_FILE, BESIDE, NEW].find((one) => picture(one).equals(body)) ?? "another";
}
const albumsNow = async (world: World): Promise<{ album: string; cover: string }[]> => {
  await world.time.settle();
  const { albums } = await (await world.client()).request("musicLibrary.albums", { sort: "title" });
  return Promise.all(albums.map(async ({ title, artwork }) => ({ album: title, cover: await shown(world, artwork) })));
};
const ofSong = async (world: World, song: string): Promise<string> => {
  await world.time.settle();
  return shown(world, (await world.music.track(song))?.artwork ?? null);
};
Then("my albums are:", async (world: World, { rows }: Under) => expect(await albumsNow(world)).toEqual(rows));
Then("these songs have the new picture:", async (world: World, { rows }: Under) => {
  for (const { song = "" } of rows) expect({ song, picture: await ofSong(world, song) }).toEqual({ song, picture: NEW });
});
Then("the album {string} has the new picture", async (world: World, album: string) => expect(await albumsNow(world)).toContainEqual({ album, cover: NEW }));
Then("{string} keeps its own picture", async (world: World, song: string) => expect(await ofSong(world, song)).toBe(IN_FILE));
