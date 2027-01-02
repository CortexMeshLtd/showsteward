/**
 * Music folders on a real disk (a temp folder), with the real index, the real tag reader in its own
 * thread and the system's own watching. Timings are shortened; nothing else is pretended, except a
 * drive that is pulled out, which is the folder being renamed away and back, and a drive slow to say
 * that a folder is there (`slowDrive`).
 */
import { mkdir, mkdtemp, readdir, rename, rm, symlink, utimes, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { appContract, IPC_MAX_MESSAGE_BYTES } from "@showsteward/protocol";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createArtwork, createMusicLibrary, musicLibraryArea, type MusicLibrary } from "../music-library/index.js";
import { silentLogger, systemClock } from "../ports/index.js";
import { pretendTime, realTime, until as untilSo, type PretendTime } from "../ports/testing.js";
import { createSettings, type Settings } from "../settings/index.js";
import { createMusicFolders, type MusicFolders, type MusicFoldersDeps, type Watch } from "./folders.js";
import { createTagReader, type TagReader } from "./reader.js";
import { mp3, PNG, sample, type SongTags } from "./songs.js";

/** One question "is this folder there?" held until let go, as a drive that is spinning up holds it. */
const slow = vi.hoisted(() => ({ folder: "", asked: () => {}, answer: Promise.resolve() }));
/** What asked the disk about anything in `folder`, while a folder is watched for that. */
const touched = vi.hoisted(() => ({ folder: "", by: [] as string[] }));
vi.mock("node:fs/promises", async (original) => {
  type Ask = (file: string, ...more: unknown[]) => Promise<unknown>;
  const fs = await original<Record<"stat" | "realpath" | "readdir" | "readFile" | "open", Ask>>();
  const noted =
    (name: "stat" | "realpath" | "readdir" | "readFile" | "open"): Ask =>
    (file, ...more) => {
      if (touched.folder !== "" && String(file).startsWith(touched.folder)) touched.by.push(name);
      return fs[name](file, ...more);
    };
  const stat = async (file: string, ...more: unknown[]): Promise<unknown> => {
    if (touched.folder !== "" && String(file).startsWith(touched.folder)) touched.by.push("stat");
    if (slow.folder !== "" && String(file) === slow.folder) {
      slow.folder = "";
      slow.asked();
      await slow.answer;
    }
    return fs.stat(file, ...more);
  };
  return { ...fs, stat, realpath: noted("realpath"), readdir: noted("readdir"), readFile: noted("readFile"), open: noted("open") };
});
/** The next time anything asks whether `folder` is there, it waits for the answer until `answer` is called. */
function slowDrive(folder: string): { asked: Promise<void>; answer: () => void } {
  let answer = (): void => {};
  slow.answer = new Promise((resolve) => (answer = resolve));
  const asked = new Promise<void>((resolve) => (slow.asked = resolve));
  slow.folder = folder;
  letGo = answer;
  return { asked, answer };
}
let letGo = (): void => {};

let dir: string;
let music: string;
let running: { library: MusicLibrary; folders: MusicFolders; settings: Settings; replaced: [string, string][] }[] = [];

beforeEach(async () => {
  dir = await mkdtemp(path.join(os.tmpdir(), "showsteward-music-"));
  music = path.join(dir, "Stream music");
  await mkdir(music);
});
afterEach(async () => {
  realTime();
  slow.folder = "";
  touched.folder = "";
  touched.by.length = 0;
  letGo();
  for (const one of running.splice(0)) await stop(one);
  await rm(dir, { recursive: true, force: true, maxRetries: 5 });
});

async function stop(one: (typeof running)[number]): Promise<void> {
  await one.folders.stop();
  one.library.close();
  await one.settings.flush();
  running = running.filter((x) => x !== one);
}

/** The files the real reader's thread is reading now. */
let reading = 0;
function reader(): TagReader {
  const real = createTagReader({ logger: silentLogger });
  return { ...real, read: (one) => (reading++, real.read(one).finally(() => reading--)) };
}

async function boot(options: { watch?: Watch; reader?: TagReader; timings?: MusicFoldersDeps["timings"] } = {}) {
  const data = path.join(dir, "data");
  const settings = createSettings({ root: path.join(data, "settings"), clock: systemClock, logger: silentLogger, areas: [musicLibraryArea] });
  await settings.open();
  const artwork = createArtwork({ dir: path.join(data, "artwork"), shrink: (bytes) => Promise.resolve(bytes), clock: systemClock, logger: silentLogger });
  const library = createMusicLibrary({ dir: data, settings, artwork, clock: systemClock, logger: silentLogger });
  await library.open();
  const replaced: [string, string][] = [];
  const folders = createMusicFolders({
    library,
    dataRoot: data,
    playlists: { count: () => new Map(), forget: () => undefined, replace: (moves) => replaced.push(...moves) },
    reader: options.reader ?? reader(),
    clock: systemClock,
    logger: silentLogger,
    ...(options.watch ? { watch: options.watch } : {}),
    timings: { startMs: 10, quietMs: 60, longestMs: 500, settleMs: 120, freshMs: 150, thereMs: 100, backMs: 60, retryMs: 100, ...options.timings },
  });
  folders.start();
  const one = { library, folders, settings, replaced };
  running.push(one);
  return one;
}

/** Writes a song, last changed a while ago. */
async function song(at: string, tags: SongTags | Buffer = {}, root = music): Promise<string> {
  const file = path.join(root, ...at.split("/"));
  await mkdir(path.dirname(file), { recursive: true });
  await writeFile(file, Buffer.isBuffer(tags) ? tags : mp3(tags));
  // Each its own time, as files people have are.
  const when = new Date(Date.UTC(2024, 1, 1) + ([...at].reduce((sum, c) => sum * 31 + c.charCodeAt(0), 7) % 1e9));
  await utimes(file, when, when);
  return file;
}

/** Looks until it is so. The system's own watching and the reader's thread decide when, so only the test's own limit ends it. */
async function until<T>(look: () => T | Promise<T>, ok: (value: T) => boolean = Boolean): Promise<T> {
  let value: T;
  await untilSo(async () => {
    value = await look();
    if (!ok(value)) throw new Error("not so yet; it was", { cause: value });
  });
  return value!;
}
const titles = (library: MusicLibrary): string[] =>
  library
    .all("local")
    .map((track) => track.metadata.title)
    .sort();
const ready = (library: MusicLibrary, tracks: number) =>
  until(
    () => library.sources(),
    (sources) => sources.every((x) => x.status.state === "ready" && x.status.checkedAt !== null) && sources.reduce((n, x) => n + x.tracks, 0) === tracks,
  );
/** The same on a pretend clock, which has to move for it, but not while the reader's thread has a file: it has only so long for each. */
const readyIn = (time: PretendTime, library: MusicLibrary, tracks: number) =>
  time.sees(async () => {
    await untilSo(() => reading === 0);
    expect(library.sources()).toMatchObject([{ status: { state: "ready", checkedAt: expect.any(Number) as number }, tracks }]);
  }, 50);
const idOf = (library: MusicLibrary, title: string): string => {
  const found = library.all("local").find((track) => track.metadata.title === title);
  if (!found) throw new Error(`no ${title}`);
  return found.id;
};
const rowOf = (library: MusicLibrary, id: string) => library.rows([{ provider: "local", id }])[0];

describe("reading a folder", () => {
  it("reads tags, length and pictures from every format it plays, and lists the ones it can't", async () => {
    await song("Evening/03.mp3", sample("tagged.mp3"));
    await song("Evening/01.flac", sample("tagged.flac"));
    await song("loose/Nora Vale - Low Tide.wav", sample("plain.wav"));
    await song("loose/boats.ogg", sample("tagged.ogg"));
    await song("loose/tide.opus", sample("tagged.opus"));
    await song("loose/glass.m4a", sample("aac.m4a"));
    await song("loose/raw.aac", sample("raw.aac"));
    await song("loose/lossless.m4a", sample("alac.m4a"));
    await song("loose/old.wma", Buffer.from("anything"));
    await song("loose/old.aiff", Buffer.from("anything"));
    await song("loose/broken.flac", Buffer.alloc(0));
    await song("loose/notes.txt", Buffer.from("not music"));
    await writeFile(path.join(music, "Evening", "cover.jpg"), PNG);
    const { library, folders } = await boot();
    expect(await folders.add(music)).toEqual({ ok: true, message: null });
    const [source] = await ready(library, 7);
    expect(source).toMatchObject({ name: music, label: "stream", tracks: 7, unplayable: 4, network: false });
    // W-12: how many albums, and what the ones it can't play are.
    expect(source?.albums).toBe(library.albums({ source: "all", sort: "title", offset: 0, limit: 10 }).total);
    expect([...(source?.unplayableFormats ?? [])].sort()).toEqual(["AIFF", "ALAC", "Can't be read", "WMA"]);

    expect(titles(library)).toEqual(["Café Lights", "Glasshouse", "Harbour", "Low Tide", "Paper Boats", "Slow Tide", "raw"]);
    const [album] = library.albums({ source: "all", sort: "title", offset: 0, limit: 10 }).albums;
    expect(album).toMatchObject({ title: "Evening", artist: "Nora Vale", count: 2, year: 2021 });
    expect(album?.artwork).toMatch(/^\/music-art\/art-/);
    const page = library.album(album?.id ?? "");
    expect(page.tracks.map((x) => [x.number, x.track.title])).toEqual([
      [1, "Harbour"],
      [3, "Café Lights"],
    ]);
    for (const { track } of page.tracks) expect(track.durationMs).toBeGreaterThan(300);
    // A name that says who it is by, and the folder for an album, when a file has no tags.
    expect(rowOf(library, idOf(library, "Low Tide"))).toMatchObject({ artist: "Nora Vale", album: "loose", available: true, label: "stream" });

    const folder = library.folder({ source: source?.id ?? "", path: "loose" });
    expect(folder.unplayable.map((x) => [x.file, x.format])).toEqual([
      ["broken.flac", "Can't be read"],
      ["lossless.m4a", "ALAC"],
      ["old.aiff", "AIFF"],
      ["old.wma", "WMA"],
    ]);
    expect(appContract.parseResult("musicLibrary.folder", folder).ok).toBe(true);
    const track = library.select({ kind: "tracks", tracks: [{ provider: "local", id: idOf(library, "Harbour") }] })[0];
    if (!track) throw new Error("no track");
    expect(await folders.provider.resolve(track)).toEqual({ url: `/music-files/${track.id}` });
    expect(folders.fileOf(track.id)).toBe(path.join(music, "Evening", "01.flac"));
    // An imported playlist's files: by their place, by a name only one file has, and neither.
    const files = [path.join(music, "Evening", "01.flac"), path.join(music, "EVENING", "01.FLAC"), "D:\\Old PC\\01.flac", "/home/x/nothing.mp3"];
    expect(folders.findFiles(files).map((t) => t?.id ?? null)).toEqual([track.id, track.id, track.id, null]);
    expect(folders.fileOf("../../secrets.txt")).toBeNull();
  });

  it("ends with links that go round, and reads a folder that is linked to once", async () => {
    const other = path.join(dir, "elsewhere");
    await song("one.mp3", { title: "One" });
    await song("two.mp3", { title: "Two" }, other);
    await mkdir(path.join(music, "deep"));
    await symlink(music, path.join(music, "deep", "round"), "junction");
    await symlink(dir, path.join(music, "up"), "junction");
    await symlink(other, path.join(music, "link"), "junction");
    await symlink(other, path.join(music, "again"), "junction");
    const { library, folders } = await boot();
    await folders.add(music);
    await ready(library, 2);
    expect(titles(library)).toEqual(["One", "Two"]);
  });

  it("leaves out a song that is a link to another file, which it wouldn't be allowed to play (REL-25)", async (context) => {
    const other = path.join(dir, "elsewhere");
    await song("one.mp3", { title: "One" });
    await song("two.mp3", { title: "Two" }, other);
    await song("three.mp3", { title: "Three" }, path.join(dir, "third"));
    // Windows lets only some accounts make a link to a file.
    const linked = await symlink(path.join(other, "two.mp3"), path.join(music, "two.mp3"), "file").then(
      () => true,
      () => false,
    );
    if (!linked) context.skip();
    await symlink(path.join(dir, "third"), path.join(music, "third"), "junction");
    const { library, folders } = await boot();
    await folders.add(music);
    await ready(library, 2);
    // A linked folder's songs do play: theirs is the folder they are served from.
    expect(titles(library)).toEqual(["One", "Three"]);
  });

  it("reads odd names and very long paths", async () => {
    const deep = Array.from({ length: 12 }, (_, i) => `a folder with a rather long name ${i}`).join("/");
    await song(`${deep}/long.mp3`, { title: "Long" });
    await song("100% [live] (ünïcødé) '名前' & more #1.mp3", { title: "Odd" });
    const { library, folders } = await boot();
    await folders.add(music);
    await ready(library, 2);
    const id = idOf(library, "Odd");
    expect((await readdir(path.dirname(folders.fileOf(id) ?? ""))).includes(path.basename(folders.fileOf(id) ?? "-"))).toBe(true);
    expect(folders.fileOf(idOf(library, "Long"))?.length).toBeGreaterThan(400);
  });
});

describe("keeping up", () => {
  it("a 'Do not stream' folder keeps its label into another watched folder, and is never 'Play on stream' on the way", async () => {
    const other = path.join(dir, "Other music");
    await song("Quiet/one.mp3", { title: "One" });
    await song("Quiet/deep/two.mp3", { title: "Two" });
    await song("there.mp3", { title: "There" }, other);
    await song("Loud/loud.mp3", { title: "Loud" }, other);
    const { library, folders } = await boot();
    await folders.add(music);
    await folders.add(other);
    await ready(library, 4);
    const [first] = library.sources();
    await library.setLabel({ source: first?.id ?? "", path: "Quiet", label: "listen-only" });
    const ids = [idOf(library, "One"), idOf(library, "Two")];
    const heard: string[] = [];
    library.onChange(() => {
      for (const id of ids) if (library.label({ provider: "local", id }) === "stream") heard.push(id);
    });
    await rename(path.join(music, "Quiet"), path.join(other, "Hushed"));
    await until(
      () => ids.map((id) => folders.fileOf(id)),
      (files) => files.every((file) => file?.includes("Hushed")),
    );
    await folders.settled();
    expect(heard).toEqual([]);
    expect(ids.map((id) => rowOf(library, id)?.label)).toEqual(["listen-only", "listen-only"]);
    // Moved by hand into a folder that was there, a song takes that folder's label.
    await rename(path.join(other, "Hushed", "one.mp3"), path.join(other, "Loud", "one.mp3"));
    await until(
      () => rowOf(library, ids[0] ?? "")?.label,
      (label) => label === "stream",
    );
    expect(rowOf(library, idOf(library, "Loud"))?.label).toBe("stream");
  });

  it("looks every half hour at a folder whose watch keeps failing, and not all the time (MUS2-11)", async () => {
    await song("one.mp3", { title: "One" });
    let started = 0;
    const time = pretendTime();
    const { library, folders } = await boot({
      watch: (_folder, _changed, failed) => {
        started++;
        const timer = setTimeout(() => failed(new Error("EIO")), 5);
        return () => clearTimeout(timer);
      },
      // As they are, not hurried: half an hour goes by here, with a look at whether the folder is there each time.
      timings: { thereMs: 30_000, backMs: 10_000 },
    });
    await folders.add(music);
    await readyIn(time, library, 1);
    await time.sees(() => expect(started).toBe(3));
    await time.advance(10_000);
    const { status } = library.sources()[0]!;
    await time.advance(25 * 60_000);
    expect(library.sources()[0]!.status).toEqual(status); // not looked at since
    await time.advance(10 * 60_000);
    expect(library.sources()[0]!.status).toEqual({ ...status, checkedAt: expect.any(Number) as number });
    expect(library.sources()[0]!.status).not.toEqual(status);
    expect(started).toBe(3);
  });

  it("names a song with no tags by the names beside it, and puts right one named before that, keeping its track", async () => {
    // The owner's names: "[number] [title] - [artist]".
    await song("Lofi/30 Lofi music 001 - Luisalvaz.mp3");
    await song("Lofi/31 Everything You Ever Dreamed - HoliznaCC0.mp3");
    await song("Lofi/32 Pretty Little Lies - HoliznaCC0.mp3");
    await song("Lofi/46 Cellar Door - HoliznaCC0.mp3", { title: "Cellar Door", artist: "HoliznaCC0" });
    const first = await boot();
    await first.folders.add(music);
    await ready(first.library, 4);
    const names = (library: MusicLibrary) =>
      library
        .all("local")
        .map((track) => [track.metadata.title, track.metadata.artist])
        .sort();
    expect(names(first.library)).toEqual([
      ["Cellar Door", "HoliznaCC0"],
      ["Everything You Ever Dreamed", "HoliznaCC0"],
      ["Lofi music 001", "Luisalvaz"],
      ["Pretty Little Lies", "HoliznaCC0"],
    ]);
    expect(first.library.track({ provider: "local", id: idOf(first.library, "Everything You Ever Dreamed") })).toMatchObject({ album: "Lofi", number: 31 });
    const id = idOf(first.library, "Everything You Ever Dreamed");
    first.library.setFavourite({ tracks: [{ provider: "local", id }], on: true });
    await stop(first);

    // As an older ShowSteward named two of them, which read every name alone.
    const db = new DatabaseSync(path.join(dir, "data", "library.db"));
    const old = db.prepare("UPDATE tracks SET title = ?, artist = ? WHERE title = ?");
    old.run("HoliznaCC0", "31 Everything You Ever Dreamed", "Everything You Ever Dreamed");
    old.run("HoliznaCC0", "32 Pretty Little Lies", "Pretty Little Lies");
    db.exec("DELETE FROM one_offs");
    db.close();

    const real = createTagReader({ logger: silentLogger });
    const read: string[] = [];
    const reader: TagReader = {
      read: (request) => {
        read.push(path.basename(request.file));
        return real.read(request);
      },
      stop: () => real.stop(),
    };
    const { library, folders } = await boot({ reader });
    await until(
      () => names(library),
      (all) => all.filter(([, artist]) => artist === "HoliznaCC0").length === 3,
    );
    await folders.settled();
    expect(names(library)).toEqual([
      ["Cellar Door", "HoliznaCC0"],
      ["Everything You Ever Dreamed", "HoliznaCC0"],
      ["Lofi music 001", "Luisalvaz"],
      ["Pretty Little Lies", "HoliznaCC0"],
    ]);
    // Only the two named otherwise were read again, as the same tracks.
    expect(read.sort()).toEqual(["31 Everything You Ever Dreamed - HoliznaCC0.mp3", "32 Pretty Little Lies - HoliznaCC0.mp3"]);
    expect(rowOf(library, id)).toMatchObject({ title: "Everything You Ever Dreamed", favourite: true });
    expect(library.done(`names from the folder ${library.sources()[0]?.id ?? ""}`)).toBe(true);
  });

  it("names a song read alone again when one by the same artist joins it", async () => {
    await song("Single/Everything You Ever Dreamed - HoliznaCC0.mp3");
    const { library, folders } = await boot();
    await folders.add(music);
    await ready(library, 1);
    // Alone, a name can't say which half is the artist.
    const id = idOf(library, "HoliznaCC0");
    await song("Single/Cellar Door - HoliznaCC0.mp3");
    await until(
      () => titles(library),
      (all) => all.join() === "Cellar Door,Everything You Ever Dreamed",
    );
    expect(rowOf(library, id)).toMatchObject({ title: "Everything You Ever Dreamed", artist: "HoliznaCC0" });
  });

  it("keeps favourites and play counts of a folder that the settings dropped, and forgets them when it is removed (MUS2-6)", async () => {
    await song("one.mp3", { title: "One" });
    await song("Inside/two.mp3", { title: "Two" });
    const { library, folders, settings } = await boot();
    await folders.add(music);
    await ready(library, 2);
    const two = idOf(library, "Two");
    // Its track keeps going by where the file was first.
    await rename(path.join(music, "Inside", "two.mp3"), path.join(music, "renamed.mp3"));
    await until(() => folders.fileOf(two) === path.join(music, "renamed.mp3"));
    library.setFavourite({ tracks: [{ provider: "local", id: two }], on: true });
    library.setFavourite({ tracks: [{ provider: "local", id: idOf(library, "One") }], on: true });
    library.played({ provider: "local", id: two }, Date.now());
    const before = settings.get(musicLibraryArea);
    const addedAt = library.track({ provider: "local", id: two })?.addedAt;

    for (const settle of [
      () => settings.set(musicLibraryArea, { sources: [], folderLabels: [], starterMusic: true }), // a set-up file from an older ShowSteward
      () => settings.resetToDefaults(["music-library"]), // "Start fresh"
    ]) {
      await settle();
      // Until the folders have heard of it too.
      await until(() => library.all("local").length === 0);
      await folders.settled();
      expect(library.all("local")).toEqual([]);
      expect(library.favourites({ offset: 0, limit: 10 }).total).toBe(0);
      expect(library.overview().recentlyPlayed).toEqual([]);
      expect(folders.missing().groups).toEqual([]);
      await settings.set(musicLibraryArea, before); // a backup put back
      await ready(library, 2);
      expect(rowOf(library, two)).toMatchObject({ title: "Two", favourite: true, available: true });
      expect(library.overview().recentlyPlayed.map((x) => x.id)).toEqual([two]);
      // Songs that were here before are not new.
      expect(library.track({ provider: "local", id: two })?.addedAt).toBeLessThanOrEqual(addedAt ?? 0);
    }

    const [source] = library.sources();
    await folders.remove(source?.id ?? "");
    await folders.add(music);
    await ready(library, 2);
    expect(library.favourites({ offset: 0, limit: 10 }).total).toBe(0);
    expect(library.overview().recentlyPlayed).toEqual([]);
  });
});

describe("missing files (S-M15)", () => {
  it.each([
    { names: "long names in another script", folders: 200, tracks: 12, long: "\\u6f22".repeat(300), each: 1 },
    { names: "short names", folders: 20, tracks: 150, long: "", each: 100 },
  ])("lists some of every folder and counts them all, in an answer that can be sent: $names", async ({ folders: many, tracks, long, each }) => {
    const { library, folders } = await boot();
    await folders.add(music);
    const [source] = await ready(library, 0);
    const id = source?.id ?? "";
    const writer = library.source({ id, provider: "local", name: music });
    for (let g = 0; g < many; g++) {
      const folder = `${g} ${long.slice(0, 200)}`;
      const songs = Array.from({ length: tracks }, (_, i) => ({ id: `${g}-${i}`, folder, file: `${i} ${long.slice(0, 240)}.mp3` }));
      const more = { albumArtist: null, album: null, year: null, disc: null, number: null, durationMs: 1, format: "MP3", artwork: null, addedAt: 1 };
      writer.upsert(songs.map((x) => ({ ...more, ...x, title: long || x.file, artist: long || "Someone" })));
      for (const x of songs)
        library.files.put(id, {
          ...{ path: `${folder}/${x.file}`, name: x.file, track: x.id, format: null, size: 1, mtime: 1, ino: null },
          ...{ missing: Date.now(), lastSeen: Date.now() },
        });
    }
    const answer = folders.missing();
    expect(Buffer.byteLength(JSON.stringify({ kind: "response", id: "x".repeat(64), result: answer }))).toBeLessThan(IPC_MAX_MESSAGE_BYTES);
    expect(appContract.parseResult("musicLibrary.missing", answer).ok).toBe(true);
    expect(answer.count).toBe(many * tracks);
    expect(answer.groups).toHaveLength(many);
    expect(answer.groups.every((group) => group.count === tracks && group.tracks.length >= each)).toBe(true);
    expect(answer.groups.reduce((sum, group) => sum + group.tracks.length, 0)).toBeLessThanOrEqual(2000);
  });

  it("says which track became which when the song it finds had a track of its own (FIXB3-2)", async () => {
    await song("Album/one.mp3", { title: "One", artist: "Nora Vale" });
    await song("Best of/one.mp3", { title: "One", artist: "Nora Vale", album: "Best of" });
    // Looked at when the test says, so that nothing else is looking when Find starts.
    const { library, folders, replaced } = await boot({ watch: () => () => undefined });
    await folders.add(music);
    await ready(library, 2);
    const at = (folder: string): string => library.files.list(library.sources()[0]!.id).find((x) => x.path.startsWith(folder))!.track!;
    const [lost, best] = [at("Album"), at("Best of")];
    await rm(path.join(music, "Album"), { recursive: true });
    folders.scan();
    const group = await until(
      () => folders.missing().groups[0],
      (found) => typeof found?.suggestion === "string",
    );
    expect(group?.suggestion).toBe(path.join(music, "Best of"));
    await folders.settled();
    const states: string[] = [];
    const setStatus = library.setStatus.bind(library);
    library.setStatus = (id, status, more) => {
      states.push(status?.state ?? "");
      setStatus(id, status, more);
    };
    // Find's look starts while the check every little while is still asking the drive whether the folder is
    // there. It once took the question for "not there" and called the folder gone (on a busy computer).
    const drive = slowDrive(music);
    await drive.asked;
    await folders.find(group?.id ?? "", group?.suggestion ?? "");
    expect(replaced).toEqual([[best, lost]]);
    expect(folders.fileOf(lost)).toBe(path.join(music, "Best of", "one.mp3"));
    expect(rowOf(library, best)).toBeNull();
    drive.answer();
    await folders.settled();
    library.setStatus = setStatus;
    expect(states).not.toContain("unreachable");
    expect(states.at(-1)).toBe("ready");

    // Moved and retagged in one go: the scan lists them as new songs, and Find joins the old ones to them.
    await song("Two/a.mp3", { title: "A", artist: "Kato" });
    await song("Two/b.mp3", { title: "B", artist: "Kato" });
    folders.scan();
    await ready(library, 3);
    const old = [idOf(library, "A"), idOf(library, "B")];
    await rm(path.join(music, "Two"), { recursive: true });
    await song("Three/a.mp3", { title: "A", artist: "Kato", album: "Three" });
    await song("Three/b.mp3", { title: "B", artist: "Kato", album: "Three" });
    folders.scan();
    const missing = await until(
      () => folders.missing().groups[0],
      (found) => found?.count === 2 && library.all("local").length === 5,
    );
    const fresh = [at("Three/a"), at("Three/b")];
    replaced.length = 0;
    await folders.find(missing?.id ?? "", path.join(music, "Three"));
    expect(replaced.sort()).toEqual(fresh.map((id, i) => [id, old[i]!] as [string, string]).sort());
  });

  it("opens each file once, however many missing songs have its name (FIXB3-8)", async () => {
    for (let i = 0; i < 12; i++) await song(`Shelf/CD ${i}/01.mp3`, { title: `Old ${i}`, artist: "Kato" });
    const away = path.join(dir, "Backup");
    for (let i = 0; i < 6; i++) await song(`Disc ${i}/01.mp3`, { title: `Other ${i}`, artist: "Someone else", album: "A longer name, so another size" }, away);
    const real = createTagReader({ logger: silentLogger });
    const opened: string[] = [];
    const reader: TagReader = { ...real, read: (one) => (opened.push(one.file), real.read(one)) };
    const { library, folders } = await boot({ reader });
    await folders.add(music);
    await ready(library, 12);
    await rm(path.join(music, "Shelf"), { recursive: true });
    const group = await until(
      () => folders.missing().groups[0],
      (found) => found?.count === 12,
    );
    opened.length = 0;
    await expect(folders.find(group!.id, away)).rejects.toThrow("None of these songs are in that folder.");
    expect(opened).toHaveLength(6);
  });

  it("finds a whole watched folder that moved, with its label, note and tracks", async () => {
    await song("one.mp3", { title: "One" });
    const { library, folders } = await boot();
    await folders.add(music);
    const [source] = await ready(library, 1);
    await library.setLabel({ source: source?.id ?? "", label: "listen-only" });
    await library.setNote({ source: source?.id ?? "", note: "Mine" });
    const id = idOf(library, "One");
    const now = path.join(dir, "Renamed music");
    await rename(music, now);
    const group = await until(
      () => folders.missing().groups[0],
      (found) => typeof found?.suggestion === "string",
    );
    expect(group).toMatchObject({ folder: music, folderGone: true, suggestion: now });
    expect(await folders.find(group?.id ?? "", now)).toEqual({ found: 1, stillMissing: 0 });
    await until(() => rowOf(library, id)?.available);
    expect(library.sources()).toMatchObject([{ id: source?.id, name: now, label: "listen-only", note: "Mine" }]);
    expect(folders.fileOf(id)).toBe(path.join(now, "one.mp3"));
  });
});
