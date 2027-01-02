/** The files in my music folders, on the disk, and the playlists as a whole. What ShowSteward has of the folders is in folders.ts. */
import path from "node:path";
import { expect } from "vitest";
import { usedPlaylist } from "../../../../apps/desktop/src/renderer/music/playlist-menu.js";
import { LONG } from "../../run/music-world.js";
import { listed, unasked } from "../../run/my-folders.js";
import { fileOfKind, songFile, songOfKind } from "../../run/song-file.js";
import { at, Given, Then, When, type Under } from "../../run/steps.js";
import type { World } from "../../run/world.js";
import { importPlaylist } from "./playlists.js";
import { songsOf } from "./songs.js";

const Core = at("core");
const Page = at("screen");

unasked.by = importPlaylist;

// ------------------------------------------------------------ on the disk

Given("the folder {string} has {int} songs", (world: World, folder: string, count: number) =>
  world.music.have(songsOf("Song", count).map((title) => ({ title, folder }))),
);
const into = async (world: World, name: string, folder: string): Promise<void> => {
  const disk = await world.disk();
  await disk.move(await disk.find(name), path.join(await disk.folder(folder), name));
};
When("I move the file {string} into the folder {string}", into);
When("I move the folder {string} into the folder {string}", into);
const toNewName = async (world: World, name: string, to: string): Promise<void> => {
  const disk = await world.disk();
  const place = await disk.find(name);
  await disk.move(place, path.join(path.dirname(place), to));
};
When("I rename the file {string} to {string}", toNewName);
When("I rename the folder {string} to {string}", toNewName);
const bin = async (world: World, name: string): Promise<void> => {
  const disk = await world.disk();
  await disk.delete(await disk.find(name));
};
When("I delete the file {string}", bin);
When("I delete the folder {string}", bin);
When("I delete the file of {string}", (world: World, song: string) => world.music.deleteFile(song));
When("I put the file {string} in the folder {string}", async (world: World, name: string, folder: string) => {
  await (await world.disk()).write(`${folder}\\${name}`, songFile(LONG));
});
const BIG = songOfKind("tagged.flac", 240);
When("half of the file {string} has been copied into the folder {string}", async (world: World, name: string, folder: string) => {
  const file = await (await world.disk()).write(`${folder}\\${name}`, BIG.subarray(0, BIG.length / 2));
  // The other half is on its way: whoever looks sees that it has grown since.
  (await world.disk()).under.copying.add(file);
});
When("all of the file {string} has been copied into the folder {string}", async (world: World, name: string, folder: string) => {
  const disk = await world.disk();
  const file = await disk.write(`${folder}\\${name}`, BIG);
  disk.under.copying.delete(file);
});
When("I change the title in the file of {string} to {string}", async (world: World, song: string, title: string) => {
  const file = world.music.files.get(song)!;
  await (await world.disk()).write(file, songFile(LONG, { title }));
  world.music.files.set(title, file);
});
When("these files are saved again somewhere else, and the old ones deleted:", async (world: World, { rows }: Under) => {
  const disk = await world.disk();
  for (const { song = "", "saved as": name = "", "in the folder": folder = "" } of rows) {
    // Another file with the same music in it: a program that saves one never makes it byte for byte the same.
    await disk.write(`${folder}\\${name}`, Buffer.concat([songFile(LONG), Buffer.alloc(100)]));
    await disk.delete(disk.real(world.music.files.get(song)!));
  }
});
Given("the folder {string} has these files:", async (world: World, folder: string, { rows }: Under) => {
  const disk = await world.disk();
  for (const { file = "", is = "MP3", length, "details inside it": inside = "none" } of rows) {
    if (inside !== "none") throw new Error(`Say what "${inside}" is in "${file}"`);
    await disk.write(`${folder}\\${file}`, fileOfKind(is, length));
  }
});
When("the file {string} is damaged", (world: World, name: string) => world.damageKept(name));
Then("no file on my computer is deleted", async (world: World) => {
  const { now, before } = await (await world.disk()).everything();
  expect(before.size).toBeGreaterThan(0);
  expect([...before.keys()].filter((file) => !now.has(file))).toEqual([]);
});

Then("no file is made", (world: World) => {
  expect(world.windows.isOpen() ? world.windows.computer.dialogs : []).toEqual([]);
  expect(world.sites.downloads.filter(({ stopped }) => !stopped)).toEqual([]);
  expect(world.asksForFile).toBeNull();
});

// ------------------------------------------------------------ playlists

const PLAYLIST_WORDS = new Set(["music added", "name", "songs", "starts with my stream", "on my deck"]);
Given("I have {int} playlists", async (world: World, count: number) => {
  for (let i = 1; i <= count; i++) await world.music.playlist(`Playlist ${i}`, []);
});
const DAYS_AGO: Record<string, number> = { today: 0, yesterday: 1, "last month": 30 };
/** The Studio remembers which playlists I last added music to from its menus. */
function musicAdded(world: World, added: { id: string; when: string }[]): void {
  const days = (when: string): number => DAYS_AGO[when] ?? Number(/^(\d+) days ago$/.exec(when)?.[1]);
  const oldestFirst = added.sort((one, other) => days(other.when) - days(one.when));
  if (oldestFirst.some(({ when }) => Number.isNaN(days(when)))) throw new Error('"music added" is today, yesterday, "2 days ago" or last month');
  world.windows.remembered.set(
    "showsteward.music.recent-playlists",
    JSON.stringify(oldestFirst.reduce<string[]>((kept, { id }) => usedPlaylist(kept, id), [])),
  );
}
Given("I have these playlists:", async (world: World, { rows }: Under) => {
  const added: { id: string; when: string }[] = [];
  for (const heading of Object.keys(rows[0] ?? {})) if (!PLAYLIST_WORDS.has(heading)) throw new Error(`"I have these playlists:" knows no "${heading}" yet`);
  const client = await world.client();
  for (const row of rows) {
    const id = await world.music.playlist(row.name!, /^\d+$/.test(row.songs ?? "") ? await numbered(world, row.name!, Number(row.songs)) : listed(row.songs));
    if (row["starts with my stream"] === "yes") {
      // It will play by itself: OBS is there for viewers to hear it.
      await world.music.ready();
      await client.request("music.setSettings", { startWithStream: true, startPlaylist: id });
    }
    if (row["on my deck"] === "yes") await world.decks.phone.has(row.name!);
    if (row["music added"]) added.push({ id, when: row["music added"] });
  }
  if (added.length > 0) musicAdded(world, added);
});
async function numbered(world: World, name: string, count: number): Promise<string[]> {
  await world.music.add(...songsOf(name, count));
  return songsOf(name, count);
}
Then("my playlists are:", async (world: World, { rows }: Under) => {
  await world.time.settle();
  const client = await world.client();
  const { playlists } = await client.request("music.getPlaylists", {});
  const now = [];
  for (const { id, name, count, startsWithStream } of playlists) {
    const { tracks } = await client.request("music.getPlaylist", { id });
    const all: Record<string, string> = {
      name,
      songs: /^\d+$/.test(rows[0]?.songs ?? "") ? String(count) : tracks.map(({ track }) => track.title).join(", "),
      "starts with my stream": startsWithStream ? "yes" : "",
    };
    now.push(Object.fromEntries(Object.keys(rows[0]!).map((heading) => [heading, all[heading] ?? `no code says "${heading}" yet`])));
  }
  expect(now).toEqual(rows);
});

// ------------------------------------------------------------ to the page of one of them

const ALBUM = (world: World, name: string) => world.windows.goTo("Albums", name);
const ARTIST = (world: World, name: string) => world.windows.goTo("Artists", name);
const PLAYLIST = (world: World, name: string) => world.windows.goTo("Playlists", name);
Page.When("I open the album {string}", ALBUM);
Page.Given("I have the album {string} open", ALBUM);
Page.When("I open the artist {string}", ARTIST);
Page.When("I open the playlist {string}", PLAYLIST);
Page.Given("I have the playlist {string} open", PLAYLIST);
Page.When("I search my music for {string}", async (world: World, words: string) => {
  await world.windows.goTo("Library");
  await world.windows.front().type(words, "Search your music");
  // It looks once the typing has stopped.
  await world.moment();
});
Core.When("I search my music for {string}", (world: World, words: string) => {
  world.music.searchedFor = words;
});
