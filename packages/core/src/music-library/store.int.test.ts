/** The index on a real SQLite file: lists, search, labels, and a file that is damaged or from another version. */
import { mkdir, mkdtemp, open, readdir, readFile, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { appContract, EXPORT_PARTS, exportPartAreas } from "@showsteward/protocol";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { silentLogger, systemClock } from "../ports/index.js";
import { pretendTime, realTime } from "../ports/testing.js";
import { createSettings, type Settings } from "../settings/index.js";
import { musicLibraryArea } from "./area.js";
import { createArtwork } from "./artwork.js";
import { SCHEMA_VERSION } from "./database.js";
import { createMusicLibrary, type MusicLibrary } from "./store.js";
import type { LibraryTrack } from "./types.js";

let dir: string;
let open_: { library: MusicLibrary; settings: Settings }[] = [];
beforeEach(async () => {
  dir = await mkdtemp(path.join(os.tmpdir(), "showsteward-library-"));
});
afterEach(async () => {
  realTime();
  for (const one of open_.splice(0)) await close(one);
  await rm(dir, { recursive: true, force: true, maxRetries: 5 });
});
async function close(one: (typeof open_)[number]): Promise<void> {
  one.library.close();
  await one.settings.flush();
  open_ = open_.filter((x) => x !== one);
}
async function boot() {
  const settings = createSettings({ root: path.join(dir, "settings"), clock: systemClock, logger: silentLogger, areas: [musicLibraryArea] });
  await settings.open();
  const artwork = createArtwork({ dir: path.join(dir, "art"), shrink: () => Promise.resolve(null), clock: systemClock, logger: silentLogger });
  const library = createMusicLibrary({ dir, settings, artwork, clock: systemClock, logger: silentLogger });
  await library.open();
  const one = { library, settings };
  open_.push(one);
  return one;
}

const FOLDER = { id: "local/a", provider: "local" as const, name: "D:\\Music" };
const PLEX = { id: "plex/1", provider: "plex" as const, name: "Attic · Music" };
let serial = 0;
const track = (title: string, artist: string, more: Partial<LibraryTrack> = {}): LibraryTrack => ({
  id: `t${++serial}`,
  folder: "",
  file: `${title}.mp3`,
  title,
  artist,
  albumArtist: null,
  album: null,
  year: null,
  disc: null,
  number: null,
  durationMs: 60_000,
  format: "MP3",
  artwork: null,
  addedAt: 1000 + serial,
  ...more,
});
const search = (library: MusicLibrary, query: string, more: { source?: "all" | "local" | "plex"; streamOnly?: boolean } = {}) =>
  library.search({ query, source: "all", streamOnly: false, ...more });

function fill(library: MusicLibrary) {
  const local = library.source(FOLDER);
  const plex = library.source(PLEX);
  const tracks = {
    tide: track("Low Tide", "Björk", { album: "Shore", folder: "Shore", number: 2, year: 2020 }),
    sea: track("Sea", "björk", { album: "Shore", folder: "Shore", number: 1, year: 2020 }),
    loud: track("Tideline", "Loud Band", { folder: "Loud" }),
    plexTide: track("Tide", "Björk feat. Wren", { album: "Elsewhere", year: 2022 }),
    plexOther: track("Rain", "Otto", { album: "Low" }),
  };
  local.upsert([tracks.tide, tracks.sea, tracks.loud]);
  plex.upsert([tracks.plexTide, tracks.plexOther]);
  return { local, plex, ...tracks };
}
const key = (provider: "local" | "plex", t: LibraryTrack) => ({ provider, id: t.id });

describe("the library's lists", () => {
  it("shows an artist in a folder and on Plex once, with both, and an album with its tracks in order", async () => {
    const { library } = await boot();
    fill(library);
    const { artists, total } = library.artists({ source: "all", offset: 0, limit: 10 });
    expect(total).toBe(3);
    expect(artists[0]).toMatchObject({ tracks: 3, albums: 2, providers: ["local", "plex"] });
    expect(library.artists({ source: "plex", offset: 0, limit: 10 }).artists[0]).toMatchObject({ tracks: 1, albums: 1 });
    const page = library.artist(artists[0]?.id ?? "");
    expect(page.albums.map((x) => x.title)).toEqual(["Elsewhere", "Shore"]);
    expect(page.tracks.map((x) => x.title)).toEqual(["Tide", "Sea", "Low Tide"]);
    expect(appContract.parseResult("musicLibrary.artist", page).ok).toBe(true);
    const album = library.album(page.albums[1]?.id ?? "");
    expect(album).toMatchObject({ where: "D:\\Music", format: "MP3", album: { year: 2020, count: 2, durationMs: 120_000 } });
    expect(appContract.parseResult("musicLibrary.album", album).ok).toBe(true);
    expect(appContract.parseResult("musicLibrary.overview", library.overview()).ok).toBe(true);
    expect(library.overview()).toMatchObject({ tracks: 5, localTracks: 3, plexTracks: 2, folders: 1, plexLibraries: 1, streamTracks: 5 });
    expect(() => library.album("nothing")).toThrow();
  });

  it("lists every song A to Z, a page at a time, from everywhere or from one place", async () => {
    const { library } = await boot();
    fill(library);
    const page = library.songs({ source: "all", offset: 0, limit: 3 });
    expect([page.total, page.tracks.map((x) => x.title)]).toEqual([5, ["Low Tide", "Rain", "Sea"]]);
    expect(appContract.parseResult("musicLibrary.songs", page).ok).toBe(true);
    expect(library.songs({ source: "all", offset: 3, limit: 3 }).tracks.map((x) => x.title)).toEqual(["Tide", "Tideline"]);
    expect(library.songs({ source: "plex", offset: 0, limit: 3 })).toMatchObject({ total: 2, tracks: [{ title: "Rain" }, { title: "Tide" }] });
  });

  it("says whether there is any music, from Plex or a folder, as its sources come and go", async () => {
    const { library } = await boot();
    expect(library.any()).toBe(false);
    const { local, loud, tide, sea } = fill(library);
    library.removeSource(PLEX.id);
    expect(library.any()).toBe(true);
    local.remove([loud.id, tide.id, sea.id]);
    expect(library.any()).toBe(false);
    library.source(PLEX).upsert([track("Rain", "Otto")]);
    expect(library.any()).toBe(true);
  });

  it("filters artists and albums by every word of what is typed, pages through them, and says which folder a track is in", async () => {
    const { library } = await boot();
    fill(library);
    const all = { source: "all", offset: 0, limit: 10 } as const;
    expect(library.artists({ ...all, query: "BJORK" })).toMatchObject({ total: 1, artists: [{ albums: 2 }] });
    expect(library.artists({ ...all, query: "otto", source: "local" })).toEqual({ total: 0, artists: [] });
    const titles = (query: string, more = {}) => library.albums({ ...all, sort: "title", query, ...more }).albums.map((x) => x.title);
    expect(titles("björk")).toEqual(["Elsewhere", "Shore"]);
    expect(titles("björk sho")).toEqual(["Shore"]);
    expect(titles("björk", { source: "plex" })).toEqual(["Elsewhere"]);
    expect(titles("%")).toEqual([]);
    expect(library.albums({ ...all, sort: "title", query: "björk", offset: 1, limit: 1 })).toMatchObject({ total: 2, albums: [{ title: "Shore" }] });
    expect(search(library, "low tide").tracks[0]).toMatchObject({ folder: "Shore" });
  });

  it("finds every word anywhere, accents and capitals aside, best first, with true totals", async () => {
    const { library } = await boot();
    fill(library);
    expect(search(library, "tide").tracks.map((x) => x.title)).toEqual(["Tide", "Tideline", "Low Tide"]);
    expect(search(library, "BJÖRK low").tracks.map((x) => x.title)).toEqual(["Low Tide"]);
    expect(search(library, "bjork").totals).toMatchObject({ tracks: 3, albums: 2, artists: 1 });
    expect(search(library, "bjork", { source: "plex" }).totals).toMatchObject({ tracks: 1, albums: 1, artists: 1 });
    expect(search(library, "nothing like it").totals).toMatchObject({ tracks: 0, albums: 0, artists: 0 });
    expect(search(library, "50%_").tracks).toEqual([]);
    expect(search(library, "  ").tracks).toEqual([]);
    library.source(FOLDER).upsert(Array.from({ length: 150 }, (_, i) => track(`Many ${i}`, "Crowd")));
    const many = search(library, "many");
    expect(many.tracks).toHaveLength(100);
    expect(many.totals.tracks).toBe(150);
  });

  it("gives a folder's own label to everything in it, and leaves it out of 'Play on stream only'", async () => {
    const { library, settings } = await boot();
    const { loud, tide } = fill(library);
    await library.setLabel({ source: FOLDER.id, path: "Loud", label: "listen-only" });
    expect(library.label(key("local", loud))).toBe("listen-only");
    expect(library.label(key("local", tide))).toBe("stream");
    expect(search(library, "tide", { streamOnly: true }).tracks.map((x) => x.title)).toEqual(["Tide", "Low Tide"]);
    const page = library.folder({ source: FOLDER.id, path: "" });
    expect(page.folders).toEqual([
      { name: "Loud", path: "Loud", tracks: 1, label: "listen-only", ownLabel: true },
      { name: "Shore", path: "Shore", tracks: 2, label: "stream", ownLabel: false },
    ]);
    await library.setLabel({ source: FOLDER.id, label: "listen-only" });
    await library.setLabel({ source: FOLDER.id, path: "Loud", label: null });
    expect(library.label(key("local", tide))).toBe("listen-only");
    expect(library.overview()).toMatchObject({ streamTracks: 2, notForStreamTracks: 3, streamSources: 1 });
    await expect(library.setLabel({ source: "local/none", label: "stream" })).rejects.toThrow("no longer");
    // A site has a label and a note, and no tracks. A track nobody knows gives nothing away.
    library.registerSource({ id: "web/one", provider: "web", name: "One" });
    expect(library.label({ provider: "web", id: "one" })).toBe("stream");
    expect(library.label({ provider: "local", id: "unknown" })).toBe("listen-only");
    expect(settings.get(musicLibraryArea).sources.map((x) => x.id)).toEqual([FOLDER.id, PLEX.id, "web/one"]);
  });

  it("selects an album, an artist, a folder with what is inside it, and favourites, newest first", async () => {
    const { library } = await boot();
    const { tide, sea, loud } = fill(library);
    const of = (selection: Parameters<MusicLibrary["select"]>[0]) => library.select(selection).map((x) => x.metadata.title);
    expect(of({ kind: "folder", source: FOLDER.id, path: "Shore" })).toEqual(["Low Tide", "Sea"]);
    expect(of({ kind: "folder", source: FOLDER.id, path: "" })).toEqual(["Tideline", "Low Tide", "Sea"]);
    expect(of({ kind: "album", id: library.rows([key("local", tide)])[0]?.albumId ?? "" })).toEqual(["Sea", "Low Tide"]);
    library.setFavourite({ tracks: [key("local", sea), key("local", loud), { provider: "local", id: "gone" }], on: true });
    expect(library.favourites({ offset: 0, limit: 10 }).total).toBe(2);
    library.setFavourite({ tracks: [key("local", sea)], on: false });
    expect(of({ kind: "favourites" })).toEqual(["Tideline"]);
    expect(library.rows([{ provider: "plex", id: "gone" }, key("local", loud)]).map((x) => x?.title)).toEqual([undefined, "Tideline"]);
  });

  it("a source that is taken out takes its tracks and nothing else, and a late write does not bring them back", async () => {
    const { library } = await boot();
    const { plex, plexOther } = fill(library);
    library.removeSource(PLEX.id);
    expect(library.overview()).toMatchObject({ tracks: 3, plexTracks: 0 });
    plex.upsert([plexOther]);
    expect(library.all("plex")).toEqual([]);
    expect(library.artists({ source: "all", offset: 0, limit: 10 }).total).toBe(2);
  });

  it("has the label it had when it comes back by itself, and starts afresh after Remove", async () => {
    const { library } = await boot();
    fill(library);
    library.setSourceLabel(PLEX.id, "listen-only");
    library.removeSource(PLEX.id);
    library.source(PLEX);
    expect(library.sourceLabel(PLEX.id)).toBe("listen-only");
    library.removeSource(PLEX.id, { forget: true });
    library.source(PLEX);
    expect(library.sourceLabel(PLEX.id)).toBe("stream");
  });

  it("keeps folders, labels and favourites through a set-up file from an older ShowSteward (SEC2-2)", async () => {
    const { library, settings } = await boot();
    const { tide } = fill(library);
    await library.setLabel({ source: FOLDER.id, label: "listen-only" });
    library.setFavourite({ tracks: [key("local", tide)], on: true });
    const before = settings.get(musicLibraryArea);
    const theirs = { sources: [{ id: "local/b", provider: "local", name: "\\\\\\\\somebody.example\\\\music", label: "stream", note: "" }], folderLabels: [] };
    const text = JSON.stringify({
      format: "showsteward-profile",
      formatVersion: 1,
      exportedAt: "",
      areas: { "music-library": { schemaVersion: 1, data: theirs } },
    });
    expect(await settings.importProfile(text)).toEqual({ imported: [], skipped: ["music-library"] });
    expect(settings.get(musicLibraryArea)).toEqual(before);
    expect(library.rows([key("local", tide)])[0]).toMatchObject({ favourite: true, label: "listen-only" });
    // A set-up file made here has the areas its parts name, and this PC's folders are in none of them.
    const folder = JSON.stringify(FOLDER.name);
    const shared = EXPORT_PARTS.flatMap((part) => exportPartAreas(part, settings.areaNames()));
    expect(JSON.stringify(settings.exportProfile())).toContain(folder);
    expect(JSON.stringify(settings.exportProfile(shared))).not.toContain(folder);
  });

  it("starting fresh and putting a backup back change the folders, not what Plex and the web player use (MUS2-6)", async () => {
    const { library, settings } = await boot();
    const { tide, plexTide } = fill(library);
    const site = { id: "web/site-abcd", provider: "web" as const, name: "My label" };
    library.registerSource(site);
    await library.setLabel({ source: FOLDER.id, label: "listen-only" });
    library.setSourceLabel(PLEX.id, "listen-only");
    library.setFavourite({ tracks: [key("local", tide), key("plex", plexTide)], on: true });
    library.played(key("local", tide), 5000);
    const labels = () => library.sources().map((x) => [x.name, x.label]);

    await settings.resetToDefaults(["music-library"]);
    await settings.flush();
    expect(labels()).toEqual([
      [PLEX.name, "listen-only"],
      [site.name, "stream"],
    ]);
    expect(library.rows([key("plex", plexTide)])[0]).toMatchObject({ favourite: true, available: true });
    expect(library.all("local")).toEqual([]);

    const [backup] = (await settings.listBackups()).filter((x) => x.reason === "pre-reset");
    library.setSourceLabel(PLEX.id, "stream");
    await settings.restoreBackups([backup!.name]);
    // The labels are the backup's.
    expect(labels()).toEqual([
      [FOLDER.name, "listen-only"],
      [PLEX.name, "listen-only"],
      [site.name, "stream"],
    ]);
    library.source(FOLDER).upsert([tide]);
    expect(library.rows([key("local", tide)])[0]).toMatchObject({ favourite: true, label: "listen-only" });
    expect(library.overview().recentlyPlayed.map((x) => x.title)).toEqual(["Low Tide"]);
  });

  it("keeps a Plex library's label and why its tracks can't play, whatever is read about them", async () => {
    const time = pretendTime();
    const { library } = await boot();
    const { plex, plexTide } = fill(library);
    let told = 0;
    expect(library.sourceLabel(PLEX.id)).toBe("stream");
    expect(library.sourceLabel("plex/not/there")).toBe("stream");
    await time.advance(10_000);
    library.onChange(() => told++);
    library.setSourceLabel(PLEX.id, "listen-only");
    expect(library.sourceLabel(PLEX.id)).toBe("listen-only");
    expect(library.label(key("plex", plexTide))).toBe("listen-only");
    expect(library.sources().find((x) => x.id === PLEX.id)?.label).toBe("listen-only");
    await time.advance(10_000);
    expect(told).toBe(1);
    expect(() => library.setSourceLabel("plex/not/there", "listen-only")).toThrow("no longer");

    plex.setUnavailable("all", "Attic can't be reached.");
    plex.upsert([{ ...plexTide, title: "Tide (remastered)" }, track("Fresh", "Otto")]);
    expect(library.rows([key("plex", plexTide)])[0]).toMatchObject({ title: "Tide (remastered)", available: false, why: "Attic can't be reached." });
    plex.setUnavailable("all", null);
    expect(library.rows([key("plex", plexTide)])[0]?.available).toBe(true);
  });

  describe("labels when the settings file is damaged or locked (FIXB3-1)", () => {
    const main = (): string => path.join(dir, "settings", "music-library.json");
    /** One start to make the backup's labels, one to change them: a backup holds what was there before. */
    async function labelled(change: (library: MusicLibrary) => Promise<unknown>) {
      const first = await boot();
      const { tide, loud, plexTide } = fill(first.library);
      await first.settings.flush();
      await first.settings.backupNow();
      await change(first.library);
      await close(first);
      return { tide: key("local", tide), loud: key("local", loud), plexTide: key("plex", plexTide) };
    }
    const reads = (library: MusicLibrary, songs: Awaited<ReturnType<typeof labelled>>) => [songs.tide, songs.loud, songs.plexTide].map((x) => library.label(x));

    it.each([
      ["a whole folder", { source: FOLDER.id, label: "listen-only" as const }, ["listen-only", "listen-only", "stream"]],
      ["a folder inside it", { source: FOLDER.id, path: "Loud", label: "listen-only" as const }, ["stream", "listen-only", "stream"]],
      ["a Plex library", { source: PLEX.id, label: "listen-only" as const }, ["stream", "stream", "listen-only"]],
    ])("damaged: %s stays Do not stream, and that is saved again", async (_, label, expected) => {
      const songs = await labelled((library) => library.setLabel(label));
      await writeFile(main(), "{ not json");
      const second = await boot();
      expect(second.settings.status(musicLibraryArea).state).toBe("restored");
      expect(reads(second.library, songs)).toEqual(expected);
      await close(second);
      const third = await boot();
      expect(third.settings.status(musicLibraryArea).state).toBe("loaded");
      expect(reads(third.library, songs)).toEqual(expected);
      // The streamer's own choice later counts as ever, also in the same run as the damage.
      await third.library.setLabel({ ...label, label: "stream" });
      expect(reads(third.library, songs)).toEqual(["stream", "stream", "stream"]);
      await third.settings.flush();
      await third.settings.backupNow();
      await writeFile(main(), "{ not json");
      await close(third);
      expect(reads((await boot()).library, songs)).toEqual(["stream", "stream", "stream"]);
    });

    it("damaged, with a folder's Do not stream and a newer Play on stream inside it: both are kept, and a new folder is Do not stream", async () => {
      const songs = await labelled(async (library) => {
        await library.setLabel({ source: FOLDER.id, label: "listen-only" });
        await library.setLabel({ source: FOLDER.id, path: "Shore", label: "stream" });
      });
      await writeFile(main(), "{ not json");
      const { library, settings } = await boot();
      expect(reads(library, songs)).toEqual(["stream", "listen-only", "stream"]);
      expect(library.folderLabel(FOLDER.id, "A new folder")).toBe("listen-only");
      await library.setLabel({ source: FOLDER.id, path: "Loud", label: "stream" });
      expect(settings.status(musicLibraryArea).state).toBe("restored");
      expect(library.label(songs.loud)).toBe("stream");
    });

    it("damaged, with an index from before it kept a folder's own label, made again since: a new folder is Do not stream too", async () => {
      const songs = await labelled(async (library) => {
        await library.setLabel({ source: FOLDER.id, label: "listen-only" });
        await library.setLabel({ source: FOLDER.id, path: "Shore", label: "stream" });
      });
      const index = (sql: string): void => {
        const db = new DatabaseSync(path.join(dir, "library.db"));
        db.exec(sql);
        db.close();
      };
      // It had a row only for the folders with music directly in them.
      index(`DELETE FROM folders WHERE source = '${FOLDER.id}' AND path = ''`);
      const second = await boot();
      expect(reads(second.library, songs)).toEqual(["stream", "listen-only", "stream"]);
      await close(second);
      index(`PRAGMA user_version = ${SCHEMA_VERSION + 1}`);
      await writeFile(main(), "{ not json");
      const { library } = await boot();
      expect(reads(library, songs)).toEqual(["stream", "listen-only", "stream"]);
      expect(library.folderLabel(FOLDER.id, "A new folder")).toBe("listen-only");
    });

    it("locked: stays Do not stream while it can't be read, and the file's own labels count once it can", async () => {
      const songs = await labelled((library) => library.setLabel({ source: FOLDER.id, label: "listen-only" }));
      const text = await readFile(main(), "utf8");
      // A folder in its place can't be read as a file.
      await rm(main());
      await mkdir(main());
      const { library, settings } = await boot();
      expect(settings.status(musicLibraryArea).state).toBe("unreadable");
      expect(reads(library, songs)).toEqual(["listen-only", "listen-only", "stream"]);
      expect(library.sources().map((x) => x.label)).toEqual(["listen-only", "stream"]);
      expect(library.folderLabel(FOLDER.id, "A new folder")).toBe("listen-only");
      await rm(main(), { recursive: true });
      await writeFile(main(), text.replace('"listen-only"', '"stream"'));
      await settings.restoreBackups([(await settings.listBackups())[0]!.name]).catch(() => undefined);
      expect(settings.status(musicLibraryArea).state).toBe("loaded");
      expect(reads(library, songs)).toEqual(["stream", "stream", "stream"]);
    });
  });

  it("keeps the tracks the streamer excluded, with when, and forgets them only with the track", async () => {
    const time = pretendTime();
    const { library } = await boot();
    const { local, plex, tide, sea, loud, plexTide } = fill(library);
    const page = () => library.excludedTracks({ offset: 0, limit: 10 });
    expect(library.setExcluded({ tracks: [key("local", tide), { provider: "local", id: "gone" }], on: true })).toBe(1);
    const at = page().tracks[0]!.at;
    await time.advance(5);
    expect(library.setExcluded({ tracks: [key("local", tide)], on: true })).toBe(0);
    library.setExcluded({ tracks: [key("plex", plexTide)], on: true });
    expect(page().tracks.map((x) => x.track.title)).toEqual(["Tide", "Low Tide"]);
    expect(page().tracks[1]!.at).toBe(at);
    expect(appContract.parseResult("musicLibrary.excluded", page()).ok).toBe(true);
    expect(library.rows([key("local", tide), key("local", sea)]).map((x) => x?.excluded)).toEqual([true, false]);
    expect(library.standing().filter((x) => x.excluded)).toHaveLength(2);
    expect(library.overview().excluded).toBe(2);
    expect(library.excluded(key("local", tide))).toBe(true);

    // Gone and back by itself: still excluded. Not shown or counted meanwhile.
    plex.remove([plexTide.id]);
    expect([page().total, library.overview().excluded]).toEqual([1, 1]);
    plex.upsert([plexTide]);
    expect(page().total).toBe(2);
    library.removeSource(PLEX.id);
    library.source(PLEX).upsert([plexTide]);
    expect(library.excluded(key("plex", plexTide))).toBe(true);
    // Removed by the streamer: it starts afresh.
    library.removeSource(PLEX.id, { forget: true });
    library.source(PLEX).upsert([plexTide]);
    local.remove([tide.id], { forget: true });
    local.upsert([tide]);
    expect(page().total).toBe(0);

    // A moved file that the index already had as another track: one of the two was excluded, so the song is.
    const file = (t: LibraryTrack, at_: string) => ({
      ...{ path: at_, name: t.file, track: t.id, format: null, size: 1, mtime: 1, ino: null },
      missing: null,
      lastSeen: null,
    });
    library.files.put(FOLDER.id, file(sea, "Shore/Sea.mp3"));
    library.files.put(FOLDER.id, file(loud, "Loud/Tideline.mp3"));
    library.setExcluded({ tracks: [key("local", loud)], on: true });
    expect(library.files.move(sea.id, { source: FOLDER.id, file: file(loud, "Loud/Tideline.mp3") })).toBe(loud.id);
    expect(page().tracks.map((x) => x.track.id)).toEqual([sea.id]);
    expect(library.files.move(sea.id, { source: FOLDER.id, file: file(sea, "Sea.mp3") })).toBeNull();
    expect(library.setExcluded({ tracks: [key("local", sea)], on: false })).toBe(1);
    expect(page()).toEqual({ total: 0, tracks: [] });
  });

  it("tells of changes soon, once for many", async () => {
    const time = pretendTime();
    const { library } = await boot();
    let told = 0;
    library.onChange(() => told++);
    for (let i = 0; i < 20; i++) library.source(FOLDER).upsert([track(`x${i}`, "y")]);
    await time.advance(300);
    expect(told).toBe(1);
    await time.advance(60_000);
    expect(told).toBe(1);
  });
});

describe("the library's file", () => {
  const file = (): string => path.join(dir, "library.db");
  const asides = async (): Promise<string[]> => (await readdir(dir)).filter((name) => name.startsWith("library.old-") && name.endsWith(".db"));

  it("is made again when its version is another, with ids, favourites and play history", async () => {
    const first = await boot();
    const { tide, plexTide } = fill(first.library);
    first.library.setFavourite({ tracks: [key("local", tide)], on: true });
    first.library.setExcluded({ tracks: [key("plex", plexTide)], on: true });
    first.library.played(key("plex", plexTide), 5000);
    await close(first);
    const db = new DatabaseSync(file());
    db.exec(`PRAGMA user_version = ${SCHEMA_VERSION + 1}`);
    db.close();
    const { library } = await boot();
    expect(library.health()).toEqual({ state: "ok" });
    expect(library.rows([key("local", tide)])[0]).toMatchObject({ title: "Low Tide", favourite: true, album: "Shore" });
    expect(library.overview().recentlyPlayed.map((x) => x.title)).toEqual(["Tide"]);
    expect(library.excluded(key("plex", plexTide))).toBe(true);
    // Its file's details were not in the index: they are read again, for the same track.
    expect(library.files.of(tide.id)).toMatchObject({ source: FOLDER.id, file: { path: "Shore/Low Tide.mp3", size: -1 } });
    expect(await asides()).toEqual([]);
  });

  it("is moved aside when damaged, and what can be read is kept", async () => {
    const first = await boot();
    const writer = first.library.source(FOLDER);
    const tracks = Array.from({ length: 3000 }, (_, i) => track(`Song ${i}`, `Artist ${i % 50}`, { album: `Album ${i % 100}` }));
    writer.upsert(tracks);
    first.library.setFavourite({ tracks: tracks.slice(0, 20).map((t) => key("local", t)), on: true });
    first.library.setExcluded({ tracks: tracks.slice(20, 25).map((t) => key("local", t)), on: true });
    await close(first);
    // A page in the middle of it becomes rubbish.
    const handle = await open(file(), "r+");
    const { size } = await handle.stat();
    await handle.write(Buffer.alloc(8192, 0x5a), 0, 8192, Math.floor(size / 2 / 4096) * 4096);
    await handle.close();
    const { library } = await boot();
    expect(library.health()).toEqual({ state: "ok" });
    expect(library.all("local").length).toBeGreaterThan(2000);
    expect(library.favourites({ offset: 0, limit: 50 }).total).toBe(20);
    expect(library.excludedTracks({ offset: 0, limit: 50 }).total).toBe(5);
    expect(await asides()).toHaveLength(1);
  });

  it("is opened as it is when it is from before tracks could be excluded, and can exclude from then on", async () => {
    const first = await boot();
    const { tide } = fill(first.library);
    first.library.setFavourite({ tracks: [key("local", tide)], on: true });
    await close(first);
    const db = new DatabaseSync(file());
    db.exec("DROP TABLE exclusions");
    db.close();
    const second = await boot();
    expect(second.library.rows([key("local", tide)])[0]).toMatchObject({ favourite: true, excluded: false });
    second.library.setExcluded({ tracks: [key("local", tide)], on: true });
    await close(second);
    expect((await boot()).library.excluded(key("local", tide))).toBe(true);
    expect(await asides()).toEqual([]);

    // The old file is from another version, or damaged: it has no such table to read either.
    const old = new DatabaseSync(file());
    old.exec(`DROP TABLE exclusions; PRAGMA user_version = ${SCHEMA_VERSION + 1}`);
    old.close();
    for (const one of [...open_]) await close(one);
    const { library } = await boot();
    expect(library.rows([key("local", tide)])[0]).toMatchObject({ favourite: true, excluded: false });
  });

  it("says a source's new label at once, so a page opened straight after is not given the old one", async () => {
    const { library } = await boot();
    fill(library);
    const heard: string[][] = [];
    library.onSources(() => heard.push(library.sources().map((x) => x.label)));
    const saved = library.setLabel({ source: PLEX.id, label: "listen-only" });
    expect(heard).toEqual([["stream", "listen-only"]]);
    await saved;
  });

  it("starts empty when the file is no database at all, and still has the sources and labels", async () => {
    const first = await boot();
    fill(first.library);
    await first.library.setLabel({ source: PLEX.id, label: "listen-only" });
    await close(first);
    await writeFile(file(), "this is not a database, whatever its name says. ".repeat(200));
    const { library } = await boot();
    expect(library.health()).toEqual({ state: "ok" });
    expect(library.sources().map((x) => [x.name, x.label, x.tracks])).toEqual([
      [FOLDER.name, "stream", 0],
      [PLEX.name, "listen-only", 0],
    ]);
  });
});
