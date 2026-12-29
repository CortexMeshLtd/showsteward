/**
 * The starter music (S-M10): the 61 files that ship in built-in-assets/starter-music, checked against their manifest
 * (STARTER_MUSIC_TRACKS), and the library's own source that plays them, with the real index, the real tag reader and
 * the real files. Nothing is pretended.
 */
import { cp, mkdir, mkdtemp, readdir, rm, stat, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import {
  appContract,
  STARTER_MUSIC_ALBUM,
  STARTER_MUSIC_ALBUM_ARTIST,
  STARTER_MUSIC_NAME,
  STARTER_MUSIC_SOURCE,
  STARTER_MUSIC_TRACKS,
} from "@showsteward/protocol";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { defaultBuiltInAssetsDir } from "../assets/index.js";
import { sourcesView } from "../music-ipc/index.js";
import { createArtwork, createMusicLibrary, musicLibraryArea, type MusicLibrary } from "../music-library/index.js";
import { silentLogger, systemClock } from "../ports/index.js";
import { pretendTime, realTime, until as untilSo } from "../ports/testing.js";
import { createSettings, type Settings } from "../settings/index.js";
import { createMusicFolders, type MusicFolders } from "./folders.js";
import { readTags } from "./read-tags.js";
import { mp3 } from "./songs.js";

const STARTER_DIR = path.join(defaultBuiltInAssetsDir(), "starter-music");
/** GitHub refuses a file over this; none of ours comes near it. */
const MOST_BYTES = 50 * 1024 * 1024;

describe("the starter music's files", () => {
  it("are exactly the manifest: 61 tracks numbered 1 to 61, each file there at its size, with a page and CC0, and nothing else in the folder", async () => {
    expect(STARTER_MUSIC_TRACKS).toHaveLength(61);
    expect(STARTER_MUSIC_TRACKS.map((t) => t.n)).toEqual(Array.from({ length: 61 }, (_, i) => i + 1));
    expect(new Set(STARTER_MUSIC_TRACKS.map((t) => t.file)).size).toBe(61);
    for (const track of STARTER_MUSIC_TRACKS) {
      const found = await stat(path.join(STARTER_DIR, track.file));
      expect(found.size, track.file).toBe(track.bytes);
      expect(found.size, track.file).toBeLessThan(MOST_BYTES);
      expect(track.file, track.file).toMatch(new RegExp(`^${String(track.n).padStart(2, "0")}-[a-z0-9-]+\\.opus$`));
      expect(new URL(track.page).protocol, track.file).toBe("https:");
      expect(track.licence).toBe("CC0 1.0");
      expect(track.title.trim(), track.file).not.toBe("");
      expect(track.artist.trim(), track.file).not.toBe("");
      expect(track.durationMs, track.file).toBeGreaterThan(60_000);
    }
    expect((await readdir(STARTER_DIR)).sort()).toEqual(STARTER_MUSIC_TRACKS.map((t) => t.file).sort());
    // About 3 hours, in about 146 MB.
    const total = STARTER_MUSIC_TRACKS.reduce((sum, t) => sum + t.bytes, 0);
    expect(total).toBeLessThan(160 * 1024 * 1024);
  });

  it("carry the right tags: title and artist from the manifest (not the wrong ones some of the files came with), one album, its number, and Opus", async () => {
    for (const track of STARTER_MUSIC_TRACKS) {
      const read = await readTags({ file: path.join(STARTER_DIR, track.file), folderName: "starter-music" });
      expect(read, track.file).toMatchObject({
        result: "track",
        title: track.title,
        artist: track.artist,
        album: STARTER_MUSIC_ALBUM,
        albumArtist: STARTER_MUSIC_ALBUM_ARTIST,
        number: track.n,
        format: "Opus",
      });
      if (read.result !== "track") continue;
      expect(Math.abs(read.durationMs - track.durationMs), track.file).toBeLessThan(1_000);
    }
  });
});

let dir: string;
let running: { library: MusicLibrary; folders: MusicFolders; settings: Settings }[] = [];

beforeEach(async () => {
  dir = await mkdtemp(path.join(os.tmpdir(), "showsteward-starter-"));
});
afterEach(async () => {
  realTime();
  for (const one of running.splice(0)) {
    await one.folders.stop();
    one.library.close();
    await one.settings.flush();
  }
  await rm(dir, { recursive: true, force: true, maxRetries: 5 });
});

/** A library with the starter music, from `starterDir` (the real folder unless a test gives a copy). */
async function boot(starterDir = STARTER_DIR) {
  const data = path.join(dir, "data");
  const settings = createSettings({ root: path.join(data, "settings"), clock: systemClock, logger: silentLogger, areas: [musicLibraryArea] });
  await settings.open();
  const artwork = createArtwork({ dir: path.join(data, "artwork"), shrink: (bytes) => Promise.resolve(bytes), clock: systemClock, logger: silentLogger });
  const library = createMusicLibrary({ dir: data, settings, artwork, clock: systemClock, logger: silentLogger, starter: true });
  await library.open();
  const folders = createMusicFolders({
    library,
    dataRoot: data,
    playlists: { count: () => new Map(), forget: () => undefined, replace: () => undefined },
    clock: systemClock,
    logger: silentLogger,
    starterDir,
    timings: { startMs: 10, quietMs: 60, longestMs: 500, settleMs: 120, freshMs: 150, thereMs: 100, backMs: 60, retryMs: 100 },
  });
  folders.start();
  const one = { library, folders, settings };
  running.push(one);
  return one;
}

/** Looks until it is so. The reader's thread decides when, so only the test's own limit ends it. */
async function until<T>(look: () => T | Promise<T>, ok: (value: T) => boolean = Boolean): Promise<T> {
  let value: T;
  await untilSo(async () => {
    value = await look();
    if (!ok(value)) throw new Error("not so yet; it was", { cause: value });
  });
  return value!;
}

const starterTracks = (library: MusicLibrary) => library.all("local").filter((t) => t.source === STARTER_MUSIC_SOURCE);

describe("the starter music in the library", () => {
  it("is on at first: all 61 tracks, one album, cleared for stream, and never one of the streamer's sources", async () => {
    const { library } = await boot();
    const tracks = await until(
      () => starterTracks(library),
      (t) => t.length === 61,
    );
    expect(tracks.map((t) => t.metadata.title).sort()).toEqual(STARTER_MUSIC_TRACKS.map((t) => t.title).sort());
    expect(library.starter()).toEqual({ on: true, tracks: 61 });
    expect(library.sources()).toEqual([]);
    const albums = library.albums({ source: "all", sort: "title", offset: 0, limit: 10 });
    expect(albums.albums).toHaveLength(1);
    expect(albums.albums[0]).toMatchObject({ title: STARTER_MUSIC_NAME, count: 61, label: "stream", provider: "local" });
    const album = library.album(albums.albums[0]!.id);
    expect(album.where).toBe(STARTER_MUSIC_NAME);
    // In the album's order, by track number.
    expect(album.tracks.map((t) => t.track.title)).toEqual(STARTER_MUSIC_TRACKS.map((t) => t.title));
    expect(library.standing().every((s) => s.label === "stream" && s.why === null)).toBe(true);
    // Nothing of it is written with the streamer's sources.
    expect(running[0]!.settings.get(musicLibraryArea)).toEqual({ sources: [], folderLabels: [], starterMusic: true });
    expect(appContract.parseResult("musicLibrary.sources", sourcesView(library)).ok).toBe(true);
  });

  it("switched off takes its tracks out and keeps the streamer's favourites for when it is switched on again at once, with the same tracks", async () => {
    const { library, folders } = await boot();
    const tracks = await until(
      () => starterTracks(library),
      (t) => t.length === 61,
    );
    const first = tracks[0]!;
    library.setFavourite({ tracks: [{ provider: "local", id: first.id }], on: true });
    library.setExcluded({ tracks: [{ provider: "local", id: tracks[1]!.id }], on: true });

    await folders.setStarter(false);
    expect(starterTracks(library)).toEqual([]);
    expect(library.starter()).toEqual({ on: false, tracks: 0 });
    expect(library.storedSource(STARTER_MUSIC_SOURCE)).toBeNull();
    expect(library.label({ provider: "local", id: first.id })).toBe("listen-only"); // not in the library: nobody said it may play
    expect(running[0]!.settings.get(musicLibraryArea).starterMusic).toBe(false);

    await folders.setStarter(true);
    const back = await until(
      () => starterTracks(library),
      (t) => t.length === 61,
    );
    expect(back.map((t) => t.id).sort()).toEqual(tracks.map((t) => t.id).sort());
    expect(library.rows([{ provider: "local", id: first.id }])[0]).toMatchObject({ favourite: true, label: "stream" });
    expect(library.excluded({ provider: "local", id: tracks[1]!.id })).toBe(true);
  });

  it("stays off after a restart, and its label, note and folder can't be changed or removed", async () => {
    const one = await boot();
    await until(
      () => starterTracks(one.library),
      (t) => t.length === 61,
    );
    await expect(one.library.setLabel({ source: STARTER_MUSIC_SOURCE, label: "listen-only" })).rejects.toThrow(/always plays on stream/);
    await expect(one.library.setLabel({ source: STARTER_MUSIC_SOURCE, path: "x", label: "listen-only" })).rejects.toThrow(/always plays on stream/);
    await expect(one.library.setNote({ source: STARTER_MUSIC_SOURCE, note: "mine" })).rejects.toThrow(/always plays on stream/);
    await expect(one.folders.remove(STARTER_MUSIC_SOURCE)).rejects.toThrow(/can't be removed/);
    await one.folders.setStarter(false);
    await one.folders.stop();
    one.library.close();
    await one.settings.flush();
    running = [];

    const time = pretendTime();
    const again = await boot();
    await time.advance(60_000);
    expect(starterTracks(again.library)).toEqual([]);
    expect(again.library.starter()).toEqual({ on: false, tracks: 0 });
  });

  it("is kept apart from the streamer's own folder: their folder's tracks, labels and missing files are theirs alone", async () => {
    const own = path.join(dir, "Mine");
    await mkdir(own);
    await writeFile(path.join(own, "mine.mp3"), mp3({ title: "Mine", artist: "Me" }));
    const { library, folders } = await boot();
    // Added once the starter music is in the library: saving the new folder must not take it out.
    await until(
      () => starterTracks(library).length,
      (n) => n === 61,
    );
    expect(await folders.add(own, "listen-only")).toEqual({ ok: true, message: null });
    await until(
      () => library.all("local").length,
      (n) => n === 62,
    );
    const [source] = library.sources();
    expect(library.sources()).toHaveLength(1);
    expect(source).toMatchObject({ provider: "local", label: "listen-only", tracks: 1 });
    expect(starterTracks(library)).toHaveLength(61);
    expect(library.standing().filter((s) => s.label === "listen-only")).toHaveLength(1);
    // Turning the starter music off leaves the streamer's folder as it was.
    await folders.setStarter(false);
    expect(library.all("local").map((t) => t.source)).toEqual([source!.id]);
  });

  it("is never in Missing files, even when its folder can't be read", async () => {
    const copy = path.join(dir, "starter-copy");
    await cp(STARTER_DIR, copy, { recursive: true, filter: (from) => !from.endsWith(".opus") || path.basename(from) === STARTER_MUSIC_TRACKS[0]!.file });
    const { library, folders } = await boot(copy);
    await until(
      () => starterTracks(library).length,
      (n) => n === 1,
    );
    await rm(copy, { recursive: true, force: true });
    folders.scan();
    await until(
      () => library.rows([{ provider: "local", id: starterTracks(library)[0]!.id }])[0]?.available,
      (available) => available === false,
    );
    expect(folders.missing()).toEqual({ count: 0, groups: [] });
  });
});
