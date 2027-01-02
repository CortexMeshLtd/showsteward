/** Playlists of my own: made, changed, put in files and taken out of them. What is in one is in songs.ts. */
import { chmod, mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { expect } from "vitest";
import type { MusicTrackKey } from "../../../../packages/protocol/src/index.js";
import { button } from "../../run/by-name.js";
import { placeOf } from "../../run/song-file.js";
import { at, Given, Then, When, type Under } from "../../run/steps.js";
import type { Client, World } from "../../run/world.js";
import { asOpened, inAFile } from "../shared/a-file.js";
import { inThePlaylist, songsOf } from "./songs.js";

const Core = at("core");

Core.When("I make the playlist {string}", (world: World, name: string) => world.does((client) => client.request("music.playlistCreate", { name })));
Core.When("I add {string} to the playlist {string}", async (world: World, song: string, name: string) => {
  const selection = { kind: "tracks" as const, tracks: [await world.music.key(song)] };
  const id = await world.music.playlistCalled(name);
  await world.does((client) => client.request("music.playlistAdd", { id, selection }));
});
/** As its page names the copy. */
button("Duplicate on …", async (world, name = "") =>
  (await world.client()).request("music.playlistCreate", {
    name: `${name} (copy)`,
    selection: { kind: "playlist", id: await world.music.playlistCalled(name) },
  }),
);
When("I delete the playlist {string}", async (world: World, name: string) => {
  const id = await world.music.playlistCalled(name);
  await world.does((client) => client.request("music.playlistDelete", { id }));
  world.undo = (client) => client.request("music.playlistRestore", { id });
});
Then("there is no playlist {string}", async (world: World, name: string) => {
  await world.time.settle();
  const { playlists } = await (await world.client()).request("music.getPlaylists", {});
  expect(playlists.map((one) => one.name)).not.toContain(name);
});

// ------------------------------------------------------------ taking songs out

/** What a window that hasn't followed the last change still shows. */
const stale = new WeakMap<World, { id: string; tracks: MusicTrackKey[]; titles: string[] }>();
/** Takes it out of its place in the list as it is shown. */
const takeOut = (world: World, shown: { id: string; tracks: MusicTrackKey[]; titles: string[] }, song: string): Promise<void> => {
  const index = shown.titles.indexOf(song);
  if (index < 0) throw new Error(`"${song}" isn't in the list. It shows: ${shown.titles.join(" · ") || "nothing"}`);
  return world.does((client) => client.request("music.playlistRemove", { id: shown.id, items: [{ index, track: shown.tracks[index]! }] }));
};
const takeOutOf = async (world: World, song: string, name: string): Promise<void> => {
  const tracks = await inThePlaylist(world, name);
  const shown = {
    id: await world.music.playlistCalled(name),
    tracks: tracks.map(({ provider, id }) => ({ provider, id })),
    titles: tracks.map(({ title }) => title),
  };
  stale.set(world, shown);
  await takeOut(world, shown, song);
};
Core.When("I take {string} out of the playlist {string}", takeOutOf);
at("screen").When("{string} is taken out of the playlist {string} in another window", takeOutOf);
Core.When("I take {string} out of it in a window that still shows {string}", async (world: World, song: string, gone: string) => {
  const shown = stale.get(world);
  if (!shown?.titles.includes(gone)) throw new Error(`No window shows "${gone}" in a list`);
  await takeOut(world, shown, song);
});

// ------------------------------------------------------------ in files

/** Lines of the last file that made no song of the playlist, or songs of it that made no line. */
const leftOut = new WeakMap<World, number>();
export const importPlaylist =
  (world: World) =>
  async (client: Client, file: string): Promise<unknown> => {
    leftOut.delete(world);
    const answer = await client.request("music.playlistImport", { path: file });
    leftOut.set(world, answer.notFound);
    return answer;
  };
Core.When("I save the playlist {string} as the file {string}", async (world: World, name: string, said: string) => {
  const id = await world.music.playlistCalled(name);
  const file = (await world.disk()).real(said);
  await mkdir(path.dirname(file), { recursive: true });
  if (said.startsWith("D:\\Locked\\")) {
    // Nothing can be written there: a file that only lets itself be read is what every system refuses alike.
    await writeFile(file, "");
    await chmod(file, 0o444);
    world.after(() => chmod(file, 0o666));
  }
  await world.does(async (client) => {
    leftOut.delete(world);
    const answer = await client.request("music.playlistExport", { id, path: file });
    leftOut.set(world, answer.left);
    return answer;
  });
});
Core.Then("{int} song(s) is/are left out", (world: World, count: number) => expect(leftOut.get(world)).toBe(count));

/** The playlist file's songs, read as another player would. */
inAFile(".m3u", async (world, name) => {
  const disk = await world.disk();
  const content = await readFile(await disk.find(name));
  const lines = asOpened(content, content.includes("#EXTENC:UTF-8")).split(/\r?\n/);
  return lines.flatMap((line, i) => {
    const [, seconds, artist, song] = /^#EXTINF:(\d+),(?:(.*?) - )?(.*)$/.exec(line) ?? [];
    return song === undefined ? [] : [{ song, artist: artist ?? "", length: placeOf(Number(seconds)), where: disk.said(lines[i + 1] ?? "") }];
  });
});

const NOT_MINE = (count: number): string[] => Array.from({ length: count }, (_, i) => `C:\\Old computer\\Not mine ${i + 1}.mp3`);
const playlistOf = (files: string[]): string => ["#EXTM3U", ...files, ""].join("\r\n");
/** A PNG's first bytes: all of it that says what it is. */
const PICTURE = Buffer.from("89504e470d0a1a0a0000000d49484452", "hex");
/** What a file can be that is no playlist of my songs. */
const KINDS: Record<string, () => Buffer | string> = {
  "a playlist of 4 songs that aren't mine": () => playlistOf(NOT_MINE(4)),
  "a playlist of 1 song that isn't mine": () => playlistOf(NOT_MINE(1)),
  "a playlist with nothing in it": () => playlistOf([]),
  "a picture": () => PICTURE,
  "far too big for a playlist": () => Buffer.alloc(6 * 1024 * 1024, "#\n"),
};
Given("I have the file {string}, with:", async (world: World, name: string, { rows }: Under) => {
  const disk = await world.disk();
  if (rows[0] && "line" in rows[0]) return disk.write(name, playlistOf(rows.map(({ line = "" }) => line)));
  const is: Record<string, string | undefined> = Object.fromEntries(rows.map((row) => [row.what!, row.is]));
  if (is["what it is"] !== undefined) {
    const kind = KINDS[is["what it is"]];
    if (!kind) throw new Error(`Say what "${is["what it is"]}" has in it, in steps/music/playlists.ts`);
    return disk.write(name, kind());
  }
  const mine = songsOf("Mine", Number(is["songs I have"]));
  await world.music.add(...mine);
  return disk.write(name, playlistOf([...mine.map((song) => disk.real(world.music.files.get(song)!)), ...NOT_MINE(Number(is["songs I don't have"]))]));
});
