/** The folders my music is in: on the disk, and as ShowSteward has them. What a story says of them is in steps/shared/folders.ts. */
import path from "node:path";
import { expect } from "vitest";
import { MUSIC_LABEL_WORDS, sameFolderPath, type MusicLabel, type MusicSource } from "../../../packages/protocol/src/index.js";
import { A_FEW, LONG, ONE_OF_MANY } from "./music-world.js";
import { songFile } from "./song-file.js";
import type { Client, World } from "./world.js";

export const labelOf = (words: string): MusicLabel => {
  const found = (Object.entries(MUSIC_LABEL_WORDS) as [MusicLabel, string][]).find(([, said]) => said === words);
  if (!found) throw new Error(`"${words}" is no label`);
  return found[0];
};

export const sourcesOf = async (world: World): Promise<MusicSource[]> => {
  await world.time.settle();
  return (await (await world.client()).request("musicLibrary.sources", {})).sources;
};
export const sourceOf = async (world: World, folder: string): Promise<MusicSource> => {
  const place = await placeOfFolder(world, folder);
  const source = (await sourcesOf(world)).find(({ name }) => sameFolderPath(name, place));
  if (!source) throw new Error(`ShowSteward doesn't watch "${folder}", only: ${(await sourcesOf(world)).map(({ name }) => name).join(" · ")}`);
  return source;
};
/** Every song in it has been read: it says so itself. */
export const read = (world: World, folder: string): Promise<void> =>
  world.time.sees(async () => expect((await sourceOf(world, folder)).status).toMatchObject({ state: "ready", checkedAt: expect.any(Number) as number }));

/** The two that every computer has, whatever disks the story has. */
export const placeOfFolder = async (world: World, folder: string): Promise<string> => {
  if (folder === "ShowSteward's own folder") return path.join(await world.dir(), "data");
  if (folder === "C:\\Windows") return process.env.SystemRoot ?? "/usr";
  return (await world.disk()).real(folder);
};

export interface Wanted {
  songs?: number;
  /** How many of those have been read: the rest are still being copied into the folder, so nobody can. */
  read?: number;
  missing?: number;
  album?: string;
  /** What the file of each says of itself, by its place among them. */
  tags?: (i: number) => { album?: string; artist?: string };
  inside?: string[];
}
const numbered = (count: number, from = 1): string[] => Array.from({ length: count }, (_, i) => `Song ${from + i}`);
export const listed = (said = ""): string[] =>
  said
    .split(",")
    .map((one) => one.trim())
    .filter(Boolean);
/** Puts it on the disk, and gives back which songs are in it. */
export async function onDisk(world: World, folder: string, { songs = 0, read = songs, missing = 0, album, tags, inside = [] }: Wanted): Promise<string[]> {
  const disk = await world.disk();
  await disk.folder(folder);
  // A folder is a music folder once there is music in it, so each has a song: one of those that are counted, when they are.
  for (const one of songs + missing === 0 ? inside : []) await disk.write(`${folder}\\${one}\\${one}'s song.mp3`, songFile(LONG));
  const titles = numbered(songs + missing);
  const content = (title: string, i: number): Buffer =>
    songFile(titles.length > 100 ? ONE_OF_MANY : LONG, album === undefined && !tags ? {} : { title, ...(album === undefined ? {} : { album }), ...tags?.(i) });
  const put = async (title: string, i: number): Promise<void> => {
    const file = `${folder}\\${inside[i] ? `${inside[i]}\\` : ""}${title}.mp3`;
    world.music.files.set(title, file);
    const place = await disk.write(file, content(title, i));
    if (i >= read && i < songs) disk.under.copying.add(place);
  };
  for (let from = 0; from < titles.length; from += A_FEW) await Promise.all(titles.slice(from, from + A_FEW).map((title, i) => put(title, from + i)));
  return titles;
}

/** A file chosen in a dialog where nothing has asked for one and there is no page: whose it is. The part's own steps say so. */
export const unasked: { by: ((world: World) => (client: Client, file: string) => Promise<unknown>) | null } = { by: null };
