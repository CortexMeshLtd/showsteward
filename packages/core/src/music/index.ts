/**
 * Music player core (task 9.1): V1's player generalised to providers. Queue, history, repeat,
 * fair shuffle, playlists, failure back-off, separate Stream and Listen volumes, ducking, labels
 * enforced before anything reaches the stream, and persistence through the settings module.
 *
 * It plays no audio. Playback clients (the ShowSteward Music source and the Listen player) attach
 * with `attachClient`, receive commands and report back. Providers (music folders, Plex) implement
 * `MusicProvider` and are passed in or registered later; playlists kept on a server come through
 * `PlaylistSource`; the web player takes the sound with `takeOver` (`OutsidePlayer`).
 * `live.ts` joins it to the stream starting and ending, and keeps what has played.
 */
export {
  BACKOFF_MAX_MS,
  backoffDelayMs,
  createMusic,
  EXPIRY_MARGIN_MS,
  MusicError,
  onlyYouHear,
  PREVIOUS_RESTARTS_AFTER_SEC,
  REASONS as MUSIC_REASONS,
  trackKey,
  type Music,
  type MusicDeps,
  type MusicErrorCode,
  type PlayOptions,
} from "./player.js";
export { MUSIC_DEFAULTS, musicArea, musicSessionArea, type MusicSession, type MusicSettings, type StoredPlaylist } from "./area.js";
export { createMusicLive, musicHistoryArea, type MusicLive, type PlayedTrack } from "./live.js";
export { createMemoryLibrary, type MemoryLibrary } from "./memory-library.js";
export { MAX_M3U_BYTES, readM3u, writeM3u, type M3uEntry, type M3uPlaylist } from "./m3u.js";
export { NOTHING_PLAYED, playsNow } from "./plays-now.js";
export type { PlaylistSource, SourcePlaylist } from "./playlist-source.js";
export { seededRandom, type Random } from "./shuffle.js";
export type {
  AfterQueue,
  CardMode,
  IdleReason,
  LibraryStanding,
  MusicChange,
  MusicControl,
  MusicEvent,
  MusicProvider,
  MusicProviderCapabilities,
  MusicSettingsView,
  MusicState,
  NowPlaying,
  OutsidePlayer,
  OutsideState,
  Playable,
  PlaybackClient,
  PlaybackClientKind,
  PlaybackCommand,
  PlaybackConnection,
  PlaybackReport,
  PlaybackSound,
  PlaybackTrackInfo,
  PlayerStatus,
  PlaylistTrackView,
  PlaylistView,
  ProviderView,
  QueueItem,
  RepeatMode,
  RightsLabel,
  TrackEndHow,
  TrackMetadata,
  TrackOrigin,
  TrackRef,
  VolumeOutput,
} from "./types.js";
