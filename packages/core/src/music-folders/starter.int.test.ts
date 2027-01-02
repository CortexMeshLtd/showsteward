/**
 * The starter music (S-M10): the 61 files that ship in built-in-assets/starter-music, checked against their manifest
 * (STARTER_MUSIC_TRACKS), and the library's own source that plays them, with the real index, the real tag reader and
 * the real files. Nothing is pretended.
 */
import { cp, mkdtemp, readdir, rm, stat } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { STARTER_MUSIC_ALBUM, STARTER_MUSIC_ALBUM_ARTIST, STARTER_MUSIC_SOURCE, STARTER_MUSIC_TRACKS } from "@showsteward/protocol";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { defaultBuiltInAssetsDir } from "../assets/index.js";
import { createArtwork, createMusicLibrary, musicLibraryArea, type MusicLibrary } from "../music-library/index.js";
import { silentLogger, systemClock } from "../ports/index.js";
import { pretendTime, realTime, until as untilSo } from "../ports/testing.js";
import { createSettings, type Settings } from "../settings/index.js";
import { createMusicFolders, type MusicFolders } from "./folders.js";
import { readTags } from "./read-tags.js";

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
