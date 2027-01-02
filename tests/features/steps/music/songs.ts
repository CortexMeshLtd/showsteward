/** What music I have: songs in my folders, playlists, labels, favourites and what I excluded. All of it through the Core. */
import path from "node:path";
import { expect } from "vitest";
import type { MusicTrack } from "../../../../packages/protocol/src/index.js";
import { MUSIC_LABEL_WORDS, STARTER_MUSIC_ALBUM } from "../../../../packages/protocol/src/index.js";
import { LONG, MY_FOLDER, type SongWanted } from "../../run/music-world.js";
import { settingCalled } from "../../run/by-name.js";
import { placeOf, secondsOf, songFile } from "../../run/song-file.js";
import { at, Given, Then, When, type Under } from "../../run/steps.js";
import type { World } from "../../run/world.js";

import { labelOf } from "../../run/my-folders.js";
import { withStarterSongs } from "./by-name.js";
import { cover, haveSongsWithPictures } from "./library.js";
import { songsOf } from "../shared/playing.js";

type Row = Record<string, string>;
const KNOWN = new Set(["song", "artist", "album", "number", "length", "label", "from", "folder", "file", "excluded", "also in", "cover"]);

/** The folder a row says, as a scenario writes it: "my folder", `the folder "My music"`, or its name alone. */
function folderOf(row: Row): string | undefined {
  const said = row.folder || row.from;
  if (!said || said === "my folder") return undefined;
  return /^the folder "(.*)"$/.exec(said)?.[1] ?? said;
}
/** "Plex", or `my Plex server "Attic"`. */
const isFromPlex = ({ from = "" }: Row): boolean => /^(Plex|my Plex server ".*")$/.test(from);
/** What a row says of a song whose file isn't there any more. */
const GONE = "gone";
const AS_AROUND_IT = "The same as the folder it is in";

/** Labels a folder: a song has no label of its own. */
export async function label(world: World, folder: string, words: string): Promise<void> {
  const client = await world.client();
  if (world.sites.isSite(folder)) {
    const { id } = await world.sites.have(folder);
    return void (await client.request("musicLibrary.setLabel", { source: `web/${id}`, label: labelOf(words) }));
  }
  const place = (await world.disk()).real(folder);
  const { sources } = await client.request("musicLibrary.sources", {});
  // The folder itself, or one inside a folder that is watched.
  // The whole of what another computer shares has a "\" at its end.
  const source = sources.filter(({ name }) => place === name || `${place}\\`.startsWith(name)).sort((a, b) => b.name.length - a.name.length)[0];
  // A song has no label: its folder does. That says something of the others in it, so there may be none.
  const file = source ? undefined : world.music.files.get(folder);
  if (file) return label(world, file.slice(0, file.lastIndexOf("\\")), words);
  // One inside another, by its name alone.
  if (!source && !folder.includes("\\")) return label(world, (await world.disk()).said(await (await world.disk()).find(folder)), words);
  if (!source) throw new Error(`ShowSteward doesn't watch "${folder}"`);
  const inside = place.slice(source.name.length).split(/[\\/]/).filter(Boolean).join("/");
  await client.request("musicLibrary.setLabel", {
    source: source.id,
    ...(inside ? { path: inside } : {}),
    label: words === AS_AROUND_IT ? null : labelOf(words),
  });
}

/** Songs that come with ShowSteward: they are there once the starter music is on and has been read. */
async function haveStarterSongs(world: World, songs: string[]): Promise<void> {
  if (!world.isRunning) await withStarterSongs(world, songs);
  await settingCalled("Starter music").set(world, "on");
  await world.time.sees(async () => {
    for (const song of songs) expect(await world.music.track(song), `"${song}" in the starter music`).toBeDefined();
  });
}
export async function haveSongs(world: World, every: Row[]): Promise<void> {
  for (const heading of Object.keys(every[0] ?? {})) if (!KNOWN.has(heading)) throw new Error(`"I have these songs:" knows no "${heading}" yet`);
  const starters = every.filter(({ from }) => from === "Starter music");
  if (starters.length > 0)
    await haveStarterSongs(
      world,
      starters.map(({ song = "" }) => song),
    );
  const rows = every.filter((row) => !starters.includes(row));
  // Songs of one folder with different labels: each label has a folder of its own, as that is where a label is kept.
  const wanted: (SongWanted & { label?: string })[] = rows
    .filter((row) => !isFromPlex(row))
    .map((row) => {
      const listenOnly = row.label !== undefined && labelOf(row.label) === "listen-only";
      const folder = folderOf(row) ?? (listenOnly ? "Only for me" : MY_FOLDER);
      // An album in more than one folder is one album only when its files say whose it is.
      const apart = row.album && new Set(rows.filter((one) => one.album === row.album && !isFromPlex(one)).map(folderOf)).size > 1;
      const tags = {
        artist: row.artist || undefined,
        album: row.album || undefined,
        albumArtist: apart ? "Various artists" : undefined,
        track: Number(row.number) || undefined,
      };
      // A place in the scenario's own words ("D:\\Stream music\\Lofi\\Track 01.mp3"): ShowSteward watches the first folder of it.
      const [, place, file = row.file] = /^([A-Z]:\\[^\\]+)\\(.+)$/.exec(row.file ?? "") ?? [];
      const named = file && file !== GONE ? file : undefined;
      return {
        title: row.song!,
        folder: place ?? folder,
        // A file called something else says inside what the song is.
        ...(tags.artist || tags.album || (named && path.win32.parse(named).name !== row.song) ? { tags } : {}),
        ...(row.cover === "yes" ? { content: songFile(row.length ? secondsOf(row.length) : LONG, { title: row.song, ...tags, picture: cover() }) } : {}),
        ...(named ? { file: named } : {}),
        ...(row.length ? { seconds: secondsOf(row.length) } : {}),
        ...(row.label ? { label: row.label } : {}),
      };
    });
  if (wanted.length > 0) await world.music.have(wanted);
  const onPlex = rows.filter(isFromPlex);
  if (onPlex.length > 0)
    await world.plex.have(
      onPlex.map((row) => ({
        title: row.song!,
        artist: row.artist || undefined,
        album: row.album || undefined,
        seconds: row.length ? secondsOf(row.length) : LONG,
        ...(row.label ? { label: labelOf(row.label) } : {}),
        server: /"(.*)"/.exec(row.from!)?.[1],
      })),
    );
  const only = new Set(wanted.filter((one) => one.label && labelOf(one.label) === "listen-only").map((one) => one.folder!));
  for (const folder of only) await label(world, folder, MUSIC_LABEL_WORDS["listen-only"]);
  // One inside a folder that is only for me has its own label, or it would have that one's.
  const inside = wanted.filter(({ folder }) => !only.has(folder!) && [...only].some((one) => folder!.startsWith(`${one}\\`)));
  for (const { folder, label: words } of inside) if (words) await label(world, folder!, words);
  const client = await world.client();
  for (const row of rows) {
    if (row.file === GONE) await deleted(world, row.song!);
    if (row.excluded === "yes") await client.request("music.exclude", { track: await world.music.key(row.song!), on: true });
    for (const name of (row["also in"] ?? "")
      .split(/,| and /)
      .map((one) => one.trim())
      .filter(Boolean)) {
      const song = await world.music.key(row.song!);
      if (name === "Favourites" || name === "my favourites") await client.request("musicLibrary.setFavourite", { tracks: [song], on: true });
      else if (name === "the queue") await client.request("music.queueAdd", { selection: { kind: "tracks", tracks: [song] } });
      else if (name === "my excluded songs") await client.request("music.exclude", { track: song, on: true });
      else await inPlaylist(world, name, [row.song!]);
    }
  }
  await world.time.settle();
  for (const { song = "" } of rows) world.music.asLeft.set(song, await world.music.track(song));
}
export async function deleted(world: World, song: string): Promise<void> {
  await world.music.deleteFile(song);
  await world.time.sees(async () => expect((await world.music.track(song))?.available ?? false).toBe(false));
}
/** Puts songs in a playlist, and makes it when there is none of that name. */
async function inPlaylist(world: World, name: string, songs: string[]): Promise<void> {
  const client = await world.client();
  const { playlists } = await client.request("music.getPlaylists", {});
  const id = playlists.find((one) => one.name === name)?.id;
  if (id === undefined) return void (await world.music.playlist(name, songs));
  await client.request("music.playlistAdd", { id, selection: { kind: "tracks", tracks: await Promise.all(songs.map((song) => world.music.key(song))) } });
}

Given("I have these songs:", (world: World, { rows }: Under) =>
  "picture in its file" in (rows[0] ?? {}) ? haveSongsWithPictures(world, rows) : haveSongs(world, rows),
);
When("I add the song {string}", async (world: World, song: string) => void (await world.music.add(song)));
Given("I have no music of my own", async (world: World) =>
  // The web player's sites are there from the start, and are nobody's own.
  expect((await (await world.client()).request("musicLibrary.sources", {})).sources.filter(({ provider }) => provider !== "web")).toEqual([]),
);

// ------------------------------------------------------------ playlists

Given("I have the playlist {string}, with:", async (world: World, name: string, { rows }: Under) => {
  if (rows[0] && "what" in rows[0]) {
    // So many from each place, called after it.
    const from: Record<string, string> = { "songs from my folders": "my folder", "songs from Plex": "Plex" };
    rows = rows.flatMap(({ what = "", is }) => {
      if (!from[what]) throw new Error(`"I have the playlist, with:" knows no "${what}"`);
      return songsOf(what === "songs from Plex" ? "From Plex" : "Mine", Number(is)).map((song) => ({ song, from: from[what]! }));
    });
  }
  if (!rows[0] || !("song" in rows[0])) throw new Error(`"I have the playlist, with:" knows only songs here`);
  const fresh = Object.keys(rows[0]).length > 1 ? rows : [];
  if (fresh.length > 0) await haveSongs(world, fresh);
  await world.music.playlist(
    name,
    rows.map(({ song = "" }) => song),
  );
});
/** "I have a playlist … with 10 songs": songs called after it, so that a story can speak of them. */
export { songsOf };
Given("I have no playlists", async (world: World) => expect((await (await world.client()).request("music.getPlaylists", {})).playlists).toEqual([]));
Then("I have no playlists", async (world: World) => expect((await (await world.client()).request("music.getPlaylists", {})).playlists).toEqual([]));

/** What is in a playlist, whichever sort it is. */
export async function inThePlaylist(world: World, name: string): Promise<MusicTrack[]> {
  const client = await world.client();
  const { tracks } =
    name === "Favourites"
      ? { tracks: (await client.request("musicLibrary.favourites", {})).tracks }
      : { tracks: (await client.request("music.getPlaylist", { id: await world.music.playlistCalled(name) })).tracks.map(({ track }) => track) };
  return tracks;
}
Then("the playlist {string} has:", async (world: World, name: string, { rows }: Under) => {
  await world.time.settle();
  expect((await inThePlaylist(world, name)).map(({ title }) => ({ song: title }))).toEqual(rows);
});
When("I make the playlist {string}, with:", async (world: World, name: string, { rows }: Under) => {
  await world.music.playlist(
    name,
    rows.map(({ song = "" }) => song),
  );
  await world.time.settle();
});
When("I save the queue as the playlist {string}", (world: World, name: string) => world.does((client) => client.request("music.queueSave", { name })));

// ------------------------------------------------------------ what is said about a song

const track = async (world: World, name: string): Promise<MusicTrack> => {
  const found = await world.music.track(name);
  if (!found) throw new Error(`"${name}" isn't in my library`);
  return found;
};
Given("{string} is excluded", async (world: World, name: string) => {
  await (await world.client()).request("music.exclude", { track: await world.music.key(name), on: true });
});
Then("{string} is excluded", async (world: World, name: string) => expect((await track(world, name)).excluded).toBe(true));
Then("{string} isn't excluded", async (world: World, name: string) => expect((await track(world, name)).excluded).toBe(false));
Then("{string} is a favourite", async (world: World, name: string) => expect((await track(world, name)).favourite).toBe(true));
Then("{string} isn't a favourite", async (world: World, name: string) => expect((await track(world, name)).favourite).toBe(false));

/** The label of a song, or of a folder, a Plex library or a site by its name. */
async function labelled(world: World, name: string): Promise<string> {
  const song = await world.music.track(name);
  if (song) return MUSIC_LABEL_WORDS[song.label];
  const client = await world.client();
  if (name === "Starter music") {
    // No folder of mine: what each of its songs is labelled.
    const { tracks } = await client.request("musicLibrary.search", { query: STARTER_MUSIC_ALBUM });
    expect(new Set(tracks.map((track) => track.label)).size).toBe(1);
    return MUSIC_LABEL_WORDS[tracks[0]!.label];
  }
  const { sources } = await client.request("musicLibrary.sources", {});
  const place = (await world.disk()).real(name);
  const source = sources.find((one) => one.name === name || one.name === place);
  if (source) return MUSIC_LABEL_WORDS[source.label];
  // One inside a folder that is watched.
  const around = sources.find((one) => place.startsWith(one.name + path.sep));
  if (!around) throw new Error(`Nothing in my music is called "${name}"`);
  const inside = place
    .slice(around.name.length + 1)
    .split(path.sep)
    .join("/");
  return MUSIC_LABEL_WORDS[(await (await world.client()).request("musicLibrary.folder", { source: around.id, path: inside })).label];
}
Then("{string} is labelled {string}", async (world: World, name: string, words: string) => expect(await labelled(world, name)).toBe(words));

const { When: Doing } = at("core");
Doing("I label {string} {string}", async (world: World, folder: string, words: string) => {
  await world.does(() => label(world, folder, words));
  // The library gathers what changes in it, and tells the player within 0.4 seconds.
  await world.moment();
});
Given("I label/labelled {string} {string}", (world: World, folder: string, words: string) => label(world, folder, words));
Given("{string} is labelled {string}", async (world: World, name: string, words: string) => {
  const { sources } = await (await world.client()).request("musicLibrary.sources", {});
  const place = (await world.disk()).real(name);
  // A song the story hasn't spoken of yet, and no folder of mine: it comes with its label.
  if (!world.sites.isSite(name) && !world.music.files.has(name) && !sources.some((one) => one.name === name || place.startsWith(one.name)))
    return haveSongs(world, [{ song: name, label: words }]);
  return label(world, name, words);
});

const inMyLibrary = async (world: World): Promise<number> => (await (await world.client()).request("musicLibrary.songs", {})).total;
/** Every song I have, A to Z, as the Songs page lists them. */
export async function mySongs(world: World): Promise<MusicTrack[]> {
  await world.time.settle();
  const client = await world.client();
  const all: MusicTrack[] = [];
  for (;;) {
    const { total, tracks } = await client.request("musicLibrary.songs", { offset: all.length, limit: 200 });
    all.push(...tracks);
    if (all.length >= total || tracks.length === 0) return all;
  }
}
/** What a scenario may say of a song, by the heading over it. */
const OF_A_SONG: Record<string, (track: MusicTrack) => string> = {
  song: ({ title }) => title,
  artist: ({ artist }) => artist,
  album: ({ album }) => album ?? "",
  length: ({ durationMs }) => placeOf(Math.round(durationMs / 1000)),
  label: ({ label }) => MUSIC_LABEL_WORDS[label],
};
Then("my songs are:", async (world: World, { rows }: Under) => {
  const say = Object.keys(rows[0]!).map((heading) => [heading, OF_A_SONG[heading] ?? (() => `no code says "${heading}" yet`)] as const);
  expect((await mySongs(world)).map((track) => Object.fromEntries(say.map(([heading, of]) => [heading, of(track)])))).toEqual(rows);
});
Then("there is a song {string}", async (world: World, name: string) => expect((await mySongs(world)).map(({ title }) => title)).toContain(name));
Then("there is no song {string}", async (world: World, name: string) => expect((await mySongs(world)).map(({ title }) => title)).not.toContain(name));
Then("the song {string} is as I left it", async (world: World, name: string) => {
  await world.time.settle();
  const before = world.music.asLeft.get(name);
  expect(before).toBeDefined();
  expect(await track(world, name)).toEqual(before);
});
Then("my library has {int} songs", async (world: World, count: number) => {
  await world.time.settle();
  // Files are read one after another, many at a time.
  await world.time.sees(async () => expect(await inMyLibrary(world)).toBe(count), 100, 5_000);
});
// ------------------------------------------------------------ files that aren't as they should be

Given("the file of the song {string} is damaged", async (world: World, song: string) => {
  await world.music.add(song);
  world.music.damage(song);
});
Given("the file of the song {string} has been deleted", async (world: World, song: string) => {
  await world.music.add(song);
  await deleted(world, song);
});
Given("OBS can't load the song {string}", async (world: World, song: string) => {
  await world.music.add(song);
  world.music.viewers.trouble.refuses.add(song);
});
