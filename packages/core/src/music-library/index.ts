/** The music library: one index of every folder and Plex library, with its labels, favourites and play history (decision record 50). */
export { createArtwork, ART_SIDE, type ArtworkDeps, type ArtworkStore } from "./artwork.js";
export { musicLibraryArea, type MusicLibrarySettings, type MusicSourceProvider, type StoredSource } from "./area.js";
export { SAMPLE_COVER } from "./sample-cover.js";
export { createShrink, type ShrinkDeps } from "./shrink.js";
export {
  createMusicLibrary,
  LibraryError,
  MISSING_WHY,
  type FileIndex,
  type IndexedFile,
  type LibraryErrorCode,
  type MusicLibrary,
  type MusicLibraryDeps,
  type SourceStatus,
} from "./store.js";
export { arrivingDatabaseProblem, LIBRARY_DB_FILE, snapshotDatabase } from "./database.js";
export { clean, fold, shortHash, sortKey } from "./text.js";
export type { LibraryArtwork, LibraryChange, LibrarySource, LibraryStore, LibraryTrack, LibraryWriter } from "./types.js";
