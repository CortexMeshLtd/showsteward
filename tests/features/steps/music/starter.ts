/** The music that comes with ShowSteward: its album, who made it, and the notices that name it. Also what a search doesn't find. */
import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { expect } from "vitest";
import { STARTER_MUSIC_TRACKS } from "../../../../packages/protocol/src/index.js";
import { at, Then, When } from "../../run/steps.js";
import type { World } from "../../run/world.js";
import { albumCalled, albumsCalled } from "./albums.js";

const Core = at("core");
const Page = at("screen");

Then("the album {string} has all {int} songs in order, each with the name of who made it", async (world: World, name: string, count: number) => {
  const { tracks } = await (await world.client()).request("musicLibrary.album", { id: await albumCalled(world, name) });
  expect(tracks).toHaveLength(count);
  expect(tracks.map(({ number, track }) => ({ n: number, title: track.title, artist: track.artist }))).toEqual(
    STARTER_MUSIC_TRACKS.map(({ n, title, artist }) => ({ n, title, artist })),
  );
});
Then("there is no album {string}", async (world: World, name: string) => {
  await world.time.settle();
  expect(await albumsCalled(world, name)).toEqual([]);
});
Then("each of its {int} songs is played or up next once, and not in the album's order", async (world: World, count: number) => {
  await world.time.settle();
  const now = [(await world.music.state()).track!.title, ...(await world.music.upNext())];
  const album = STARTER_MUSIC_TRACKS.map(({ title }) => title);
  expect(album).toHaveLength(count);
  expect([...now].sort()).toEqual([...album].sort());
  expect(now).not.toEqual(album);
});
Then("{string} is the newest under {string}", async (world: World, song: string, list: string) => {
  expect(list).toBe("Played lately");
  await world.time.settle();
  expect((await (await world.client()).request("musicLibrary.overview", {})).recentlyPlayed[0]?.title).toBe(song);
});
Core.Then("I find nothing", async (world: World) => {
  const { totals } = await (await world.client()).request("musicLibrary.search", { query: world.music.searchedFor });
  expect(totals).toEqual({ tracks: 0, albums: 0, artists: 0, playlists: 0 });
});
Then("{string} can't be played", async (world: World, song: string) => {
  // It is in no library now, only in a playlist of mine: pressed there.
  const client = await world.client();
  const { playlists } = await client.request("music.getPlaylists", {});
  const lists = await Promise.all(playlists.map(({ id }) => client.request("music.getPlaylist", { id })));
  const [found] = lists.flatMap(({ tracks }) => tracks.filter(({ track }) => track.title === song));
  if (!found) throw new Error(`"${song}" is in none of my playlists`);
  const { provider, id } = found.track;
  await world.does((client) => client.request("music.play", { selection: { kind: "tracks", tracks: [{ provider, id }] } }));
  expect(world.answered).not.toEqual([]);
  await world.time.advance(5_000);
  expect((await world.music.state()).status).not.toBe("playing");
  expect(world.music.songsHeard()).not.toContain(song);
});

// ------------------------------------------------------------ who made it

/** What the installer puts beside the app (apps/desktop/electron-builder.yml). */
const NOTICES = fileURLToPath(new URL("../../../../apps/desktop/packaging/THIRD-PARTY-NOTICES.md", import.meta.url));
const read = new WeakMap<World, string[]>();
When("I look in the notices that are installed with ShowSteward", async (world: World) => void read.set(world, (await readFile(NOTICES, "utf8")).split("\n")));
Core.Then("all {int} starter songs are listed, each with the page it came from", (world: World, count: number) => {
  const lines = read.get(world)!;
  expect(STARTER_MUSIC_TRACKS).toHaveLength(count);
  expect(STARTER_MUSIC_TRACKS.filter(({ title, page }) => !lines.some((line) => line.includes(`| ${title} |`) && line.includes(`<${page}>`)))).toEqual([]);
});
Page.Then("all {int} starter songs are listed, each with who made it and {string}", async (world: World, count: number, licence: string) => {
  expect(STARTER_MUSIC_TRACKS).toHaveLength(count);
  const page = world.windows.front();
  const rows = (await page.lists()).flat().map((row) => row.join(" "));
  expect(STARTER_MUSIC_TRACKS.filter(({ title, artist }) => !rows.some((row) => [title, artist, licence].every((words) => row.includes(words))))).toEqual([]);
});
