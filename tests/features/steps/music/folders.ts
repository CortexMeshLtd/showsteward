/** My music folders as ShowSteward has them: adding one and taking it out, what is in it, what it says, and songs that are missing. */
import path from "node:path";
import { expect } from "vitest";
import { MUSIC_LABEL_WORDS, type MusicTrack } from "../../../../packages/protocol/src/index.js";
import { button } from "../../run/by-name.js";
import { LONG } from "../../run/music-world.js";
import { listed, onDisk, placeOfFolder, read, sourceOf, sourcesOf, type Wanted } from "../../run/my-folders.js";
import { fileOfKind, songFile } from "../../run/song-file.js";
import { at, Given, Then, When, type Under } from "../../run/steps.js";
import type { World } from "../../run/world.js";
import { inBackup, makeBackup, restoreBackup } from "../shared/backups.js";
import { label, mySongs } from "./songs.js";

const Core = at("core");
type Rows = Under["rows"];

/** How things are on my disk, for a story that only says it by a name. */
async function asItsNameSays(world: World, folder: string): Promise<void> {
  const disk = await world.disk();
  if (folder.endsWith(".mp3")) await disk.write(folder, songFile(LONG));
  if (folder.endsWith("\\Locked")) disk.goes(await disk.folder(folder), "locked");
}

// ------------------------------------------------------------ adding and removing

async function haveFolder(world: World, folder: string, wanted: Wanted): Promise<void> {
  const titles = await onDisk(world, folder, wanted);
  await world.music.watch(folder);
  const { songs = 0, read: done = songs, missing = 0 } = wanted;
  if (done < songs) {
    await world.time.sees(async () => expect((await sourceOf(world, folder)).status).toMatchObject({ state: "scanning", done, total: songs }));
    return;
  }
  await read(world, folder);
  if (missing === 0) return;
  for (const title of titles.slice(-missing)) await world.music.deleteFile(title);
  await world.time.sees(async () => expect((await missingSongs(world)).length).toBe(missing));
}
const WHAT = new Set(["songs", "missing songs", "album", "label", "folders inside"]);
function wantedOf(rows: Rows): Wanted & { label?: string } {
  const is = Object.fromEntries(rows.map(({ what = "", is = "" }) => [what, is]));
  for (const what of Object.keys(is)) if (!WHAT.has(what)) throw new Error(`Say what "${what}" of a folder is (steps/music/folders.ts)`);
  return {
    songs: Number(is.songs ?? 0),
    missing: Number(is["missing songs"] ?? 0),
    inside: listed(is["folders inside"]),
    ...(is.album ? { album: is.album } : {}),
    ...(is.label ? { label: is.label } : {}),
  };
}

/** As the box on the Sources page adds it, with the label chosen there. */
const add = (world: World, folder: string, words?: string): Promise<void> =>
  world.does(async (client) => {
    const place = await placeOfFolder(world, folder);
    const said = Object.entries(MUSIC_LABEL_WORDS).find(([, one]) => one === words)?.[0] as MusicTrack["label"] | undefined;
    const answer = await client.request("musicLibrary.addFolder", { path: place, ...(said ? { label: said } : {}) });
    if (answer.ok) world.music.watched(place);
    return answer;
  });
When("I add the folder {string}", async (world: World, folder: string) => {
  await asItsNameSays(world, folder);
  await add(world, folder);
});
When("I add the folder {string}, with:", async (world: World, folder: string, { rows }: Under) => {
  const { label: words, ...wanted } = wantedOf(rows);
  await onDisk(world, folder, wanted);
  await add(world, folder, words);
});
Given("I have the folder {string}, with:", async (world: World, folder: string, { rows }: Under) => {
  const { label: words, ...wanted } = wantedOf(rows);
  await haveFolder(world, folder, wanted);
  if (words) await label(world, folder, words);
});
When("the songs in {string} have been read", read);
const FOLDER_WORDS = new Set(["folder", "folders inside", "songs", "read", "from", "label", "note", "where"]);
const WHERE: Record<string, string> = { "on this PC": "", "on another computer": "\\\\NAS\\" };
Given("I have these folders:", async (world: World, { rows }: Under) => {
  for (const heading of Object.keys(rows[0] ?? {})) if (!FOLDER_WORDS.has(heading)) throw new Error(`"I have these folders:" knows no "${heading}" yet`);
  const old = rows.filter(({ from }) => from === "an old backup");
  // A backup takes the place of everything there is, so it comes first.
  if (old.length > 0) {
    for (const { folder = "", songs } of old) await onDisk(world, `\\\\OLD-PC\\${folder}`, { songs: Number(songs ?? 0) });
    await makeBackup(
      world,
      "An old backup",
      old.map(({ folder }) => `\\\\OLD-PC\\${folder}`),
    );
    await restoreBackup(world);
  }
  for (const row of rows.filter((one) => !old.includes(one))) {
    const songs = Number(row.songs ?? 0);
    const on = WHERE[row.where || "on this PC"];
    if (on === undefined) throw new Error(`Say where "${row.where}" is (steps/music/folders.ts)`);
    const folder = `${on}${row.folder}`;
    await haveFolder(world, folder, { songs, read: Number(row.read || songs), inside: listed(row["folders inside"]) });
    if (row.label) await label(world, folder, row.label);
    if (row.note) await (await world.client()).request("musicLibrary.setNote", { source: (await sourceOf(world, folder)).id, note: row.note });
  }
});
Given("Activity says that my Plex server {string} and the folder {string} can't be reached", async (world: World, server: string, folder: string) => {
  await world.plex.goesOffline(server);
  const disk = await world.disk();
  disk.goes(disk.real(folder), "unplugged");
  await world.time.sees(async () => expect((await sourceOf(world, folder)).status.state).toBe("unreachable"));
  // Its line is written a moment after.
  await world.moment();
});
at("screen").Then("the folder {string} opens on my computer", async (world: World, folder: string) =>
  expect(world.windows.computer.opened.at(-1)).toBe((await world.disk()).real(folder)),
);
Core.Then("the folder {string} says {string}", async (world: World, folder: string, why: string) =>
  expect((await sourceOf(world, folder)).status).toEqual({ state: "unreachable", why }),
);
button("Scan now", async (world) => (await world.client()).request("musicLibrary.scan", {}));
button("Use this folder on …", async (world, folder = "") =>
  (await world.client()).request("musicLibrary.useFolder", { id: (await sourceOf(world, folder)).id }),
);

// ------------------------------------------------------------ files that can't be played

Given("these files in {string} can't be played:", async (world: World, folder: string, { rows }: Under) => {
  const disk = await world.disk();
  for (const { file = "", "beside it": is = "" } of rows) await disk.write(`${folder}\\${file}`, fileOfKind(is));
  await world.music.watch(folder);
  await read(world, folder);
});
Then("these files in {string} can't be played:", async (world: World, folder: string, { rows }: Under) => {
  const { id } = await sourceOf(world, folder);
  const { unplayable } = await (await world.client()).request("musicLibrary.folder", { source: id });
  expect(unplayable.map(({ file, format }) => ({ file, "beside it": format }))).toEqual(rows);
});

// ------------------------------------------------------------ a song, and where its file is

const songCalled = async (world: World, name: string): Promise<MusicTrack> => {
  const found = (await mySongs(world)).find(({ title }) => title === name);
  if (!found) throw new Error(`"${name}" isn't in my library`);
  return found;
};
Then("the song {string} has:", async (world: World, name: string, { rows }: Under) => {
  const song = await songCalled(world, name);
  const source = (await sourcesOf(world)).find(({ id }) => id === song.source);
  const all: Record<string, string> = {
    "can be played": song.available ? "yes" : "no",
    why: song.why ?? "",
    folder: [source ? path.basename(source.name) : "", ...(song.folder ?? "").split("/")].filter(Boolean).join("\\"),
  };
  expect(rows.map(({ what = "" }) => ({ what, is: all[what] ?? `no code says "${what}" yet` }))).toEqual(rows);
});
Then("{string} can be played", async (world: World, name: string) => {
  const { available, why } = await songCalled(world, name);
  expect({ available, why }).toEqual({ available: true, why: null });
});
Then("no song is read again", async (world: World) => {
  // Its first look at every folder is over, whoever closed ShowSteward in between.
  await world.time.advance(5_000);
  await world.time.settle();
  const { read: all } = (await world.disk()).under;
  expect(all.length).toBeGreaterThan(0);
  expect(all.filter((file, i) => all.indexOf(file) !== i)).toEqual([]);
});

// ------------------------------------------------------------ missing songs

type Group = Awaited<ReturnType<typeof missingGroups>>[number];
const missingGroups = async (world: World) => {
  await world.time.settle();
  return (await (await world.client()).request("musicLibrary.missing", {})).groups;
};
const missingSongs = async (world: World): Promise<Record<string, string>[]> =>
  (await missingGroups(world))
    .flatMap(({ folder, tracks }) =>
      tracks.map(({ title, playlists }) => ({
        song: title,
        folder: path.basename(folder),
        "is in": playlists === 1 ? "1 playlist" : playlists === 0 ? "" : `${playlists} playlists`,
      })),
    )
    .sort((a, b) => a.song.localeCompare(b.song));
Then("these songs are missing:", async (world: World, { rows }: Under) => {
  const headings = Object.keys(rows[0]!);
  const now = (await missingSongs(world)).map((song) => Object.fromEntries(headings.map((one) => [one, song[one] ?? `no code says "${one}" yet`])));
  expect(now).toEqual([...rows].sort((a, b) => a.song!.localeCompare(b.song!)));
});
Then("no songs are missing", async (world: World) => expect(await missingSongs(world)).toEqual([]));

/** The part of the Missing files page about this folder. */
const groupOf = async (world: World, folder = ""): Promise<Group> => {
  const groups = await missingGroups(world);
  const found = groups.find((one) => path.basename(one.folder) === folder);
  if (!found) throw new Error(`Nothing is missing from "${folder}", only from: ${groups.map((one) => path.basename(one.folder)).join(" · ") || "nowhere"}`);
  return found;
};
/** The page has one of these two: a folder is looked for when it has gone, or when more than one song of it has. */
for (const [words, whole] of [
  ["Find the folder", true],
  ["Find the file", false],
] as const)
  button(`${words} on …`, async (world, folder) => {
    const { id, folderGone, tracks } = await groupOf(world, folder);
    if ((folderGone || tracks.length > 1) !== whole) throw new Error(`"${folder}" has no "${words}", but the other one`);
    world.asksForFile = (client, place) => client.request("musicLibrary.findMissing", { group: id, path: place });
  });
button("Use that one on …", async (world, folder) => {
  const { id, suggestion } = await groupOf(world, folder);
  if (!suggestion) throw new Error(`ShowSteward has found nothing like "${folder}", so there is no "Use that one"`);
  return (await world.client()).request("musicLibrary.findMissing", { group: id, path: suggestion });
});
button("Remove from library on …", async (world, folder) => {
  const { id, tracks } = await groupOf(world, folder);
  const one = tracks.length === 1;
  const client = await world.client();
  world.question = {
    asks: one ? "Remove this track from your library?" : "Remove these tracks from your library?",
    answers: { Remove: () => client.request("musicLibrary.removeMissing", { group: id }), [one ? "Keep it" : "Keep them"]: () => Promise.resolve(null) },
  };
});

// ------------------------------------------------------------ a backup from another computer, with its music folders

Given("the backup {string} has the music folder {string}, with {int} songs", async (world: World, name: string, folder: string, count: number) => {
  const all = inBackup.get(world) ?? new Map<string, string[]>();
  inBackup.set(world, all.set(name, [...(all.get(name) ?? []), folder]));
  const disk = await world.disk();
  // Named after the folder, so that no two folders have the same song.
  for (let n = 1; n <= count; n++) await disk.write(`${folder}\\${path.win32.basename(folder)} ${n}.mp3`, songFile(LONG));
});
Then("ShowSteward hasn't opened either folder", async (world: World) => {
  await world.time.settle();
  expect((await world.disk()).under.asked).toEqual([]);
});
