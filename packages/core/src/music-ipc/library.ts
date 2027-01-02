/** The music library's methods (S-M01 to S-M04, S-M07, S-M10, S-M15): the index, the folders, and the playlists a search finds. */
import type { AppMethodHandlers, MusicPlaylist, MusicSource, MusicStarter } from "@showsteward/protocol";
import { IpcMethodError } from "../ipc/index.js";
import type { MusicFolders } from "../music-folders/index.js";
import { fold, LibraryError, type MusicLibrary } from "../music-library/index.js";

type LibraryMethods = Extract<keyof AppMethodHandlers, `musicLibrary.${string}`>;

export interface MusicLibraryHandlersDeps {
  library: MusicLibrary;
  folders: MusicFolders;
  /** The player's playlists, for the search. */
  playlists: () => Promise<readonly MusicPlaylist[]>;
}

/** What went wrong in the library, in its own plain words. */
function plainly<A extends unknown[], R>(run: (...args: A) => R | Promise<R>): (...args: A) => Promise<R> {
  return async (...args) => {
    try {
      return await run(...args);
    } catch (err) {
      if (err instanceof LibraryError) throw new IpcMethodError(err.code === "unavailable" ? "unavailable" : "bad_request", err.message);
      throw err;
    }
  };
}

/** The sources list, with the starter music beside it when this copy has some (`musicLibrary.sources`, `music.sources`). */
export function sourcesView(library: Pick<MusicLibrary, "sources" | "starter">): { sources: MusicSource[]; starter?: MusicStarter } {
  const starter = library.starter();
  return { sources: library.sources(), ...(starter ? { starter } : {}) };
}

export function createMusicLibraryHandlers({ library, folders, playlists }: MusicLibraryHandlersDeps): Pick<AppMethodHandlers, LibraryMethods> {
  return {
    "musicLibrary.overview": plainly(() => library.overview()),
    "musicLibrary.songs": plainly((params) => library.songs(params)),
    "musicLibrary.artists": plainly((params) => library.artists(params)),
    "musicLibrary.artist": plainly(({ id }) => library.artist(id)),
    "musicLibrary.albums": plainly((params) => library.albums(params)),
    "musicLibrary.album": plainly(({ id }) => library.album(id)),
    "musicLibrary.search": plainly(async (params) => {
      const found = library.search(params);
      const look = fold(params.query).split(" ").filter(Boolean);
      if (look.length === 0) return { ...found, playlists: [] };
      // The playlists are the player's: without them the rest of the search still answers.
      const all = await playlists().catch(() => []);
      const named = all.filter(
        (one) =>
          look.every((word) => fold(one.name).includes(word)) &&
          (params.source === "all" || one.provider === params.source || one.from.some((f) => f.provider === params.source)) &&
          (!params.streamOnly || one.notForStream < one.count),
      );
      return { ...found, totals: { ...found.totals, playlists: named.length }, playlists: named.slice(0, 24) };
    }),
    "musicLibrary.favourites": plainly((params) => library.favourites(params)),
    "musicLibrary.setFavourite": plainly((params) => {
      library.setFavourite(params);
      return null;
    }),
    "musicLibrary.excluded": plainly((params) => library.excludedTracks(params)),
    "musicLibrary.sources": plainly(() => sourcesView(library)),
    "musicLibrary.setStarter": plainly(async ({ on }) => {
      await folders.setStarter(on);
      return null;
    }),
    "musicLibrary.addFolder": plainly(({ path, label }) => folders.add(path, label)),
    "musicLibrary.useFolder": plainly(async ({ id }) => {
      await folders.use(id);
      return null;
    }),
    "musicLibrary.removeFolder": plainly(async ({ id }) => {
      await folders.remove(id);
      return null;
    }),
    "musicLibrary.folder": plainly((params) => library.folder(params)),
    "musicLibrary.scan": plainly(({ id }) => {
      folders.scan(id);
      return null;
    }),
    "musicLibrary.setLabel": plainly(async (params) => {
      await library.setLabel(params);
      return null;
    }),
    "musicLibrary.setNote": plainly(async (params) => {
      await library.setNote(params);
      return null;
    }),
    "musicLibrary.missing": plainly(() => folders.missing()),
    "musicLibrary.lookAgain": plainly(async () => {
      await folders.lookAgain();
      return null;
    }),
    "musicLibrary.findMissing": plainly(({ group, path }) => folders.find(group, path)),
    "musicLibrary.removeMissing": plainly(({ group }) => {
      folders.removeMissing(group);
      return null;
    }),
  };
}
