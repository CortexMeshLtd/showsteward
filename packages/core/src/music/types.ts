/**
 * Music types: tracks, providers, labels, the playback client port, now-playing state and events.
 * No logic here. What the ShowSteward Music page and the Listen player are sent and send back
 * (PlaybackCommand, PlaybackReport) is in the protocol's music-playback.ts.
 */
import type { MusicLabel, MusicSettingsView as MusicPreferences, PlaybackClientKind, PlaybackCommand, PlaybackReport } from "@showsteward/protocol";
import type { HealthStatus } from "../diagnostics/index.js";

export type { CardMode, IdleReason, PlaybackClientKind, PlaybackCommand, PlaybackReport, PlaybackSound, PlaybackTrackInfo } from "@showsteward/protocol";

// ---- Tracks ----

/** What a track looks like, as far as the provider knows. */
export interface TrackMetadata {
  title: string;
  artist: string;
  album: string | null;
  /** 0 when unknown. The playing page reports the real length. */
  durationMs: number;
  /** A reference the UI and the page can show: an https address or an overlay-server path. null: none. */
  artwork: string | null;
}

/**
 * One track, from any provider (architecture section 6: `{ provider, id, metadata }`). This is all
 * that is stored in the queue and playlists; it never holds a playable address, which may expire.
 */
export interface TrackRef {
  /** The provider's id, e.g. "local" or "plex". */
  provider: string;
  /** The provider's own stable id for the track. */
  id: string;
  /**
   * Which part of the provider it came from (a folder, a Plex library: `MusicSource.id`), or null.
   * Labels are set per source.
   */
  source: string | null;
  metadata: TrackMetadata;
}

/** Something a playback page can load. Resolved just before a track plays, never stored. */
export interface Playable {
  /** An overlay-server path (e.g. `/music-files/...`) or an https address. */
  url: string;
  /** When the address stops working, in milliseconds since the Unix epoch. Absent: it does not expire. */
  expiresAt?: number;
  /** How far it is from -18 LUFS (ReplayGain 2), for loudness levelling, when the provider knows: a file's tag, or Plex's analysis. */
  gainDb?: number | null;
}

// ---- Providers ----

/**
 * What a provider can do (architecture section 6). The UI uses these to stay honest: a
 * metadata-only source never shows a play button.
 */
export interface MusicProviderCapabilities {
  /** full: ShowSteward plays it. control-only: the provider plays it and ShowSteward sends play, pause, next (web player, 9.9). metadata-only: display only (system now-playing, 9.6). */
  playback: "full" | "control-only" | "metadata-only";
  search: boolean;
  browse: boolean;
  playlists: "none" | "read" | "read-write";
  artwork: boolean;
  /** Resolved addresses run out (signed links). The core then re-resolves when needed. */
  urlsExpire: boolean;
}

/** A folder, artist, album or playlist in a provider's own tree, for browsing. */
export interface BrowseNode {
  kind: "folder" | "artist" | "album" | "playlist" | "track";
  /** Pass back to `browse` to open it. */
  path: string;
  name: string;
  track?: TrackRef;
}

/**
 * Any music source. Errors thrown from these methods must carry a message in plain words for the
 * streamer (it is shown as the reason a track was skipped) and never a token or a signed address.
 */
export interface MusicProvider {
  /** Lower-case, stable, e.g. "local". Stored in queues and playlists. */
  readonly id: string;
  /** Shown to the streamer, e.g. "Music folders". */
  readonly displayName: string;
  readonly capabilities: MusicProviderCapabilities;
  /** Turns a track into something playable. Called just before it plays. */
  resolve(track: TrackRef): Promise<Playable>;
  search?(query: string, options?: { limit?: number }): Promise<TrackRef[]>;
  /** `path` null: the top level. */
  browse?(path: string | null): Promise<BrowseNode[]>;
  /** Cheap and synchronous: whether the track can be played now (e.g. its file is still there). Default: yes. */
  available?(track: TrackRef): boolean;
  /** Synchronous; reports state the provider already holds. */
  health(): HealthStatus;
}

// ---- Labels (decision record 50) ----

/**
 * "stream" ("Play on stream"): may be sent to OBS. Where every source starts.
 * "listen-only" ("Do not stream"): never sent to OBS, and the queue passes over it while live.
 */
export type RightsLabel = MusicLabel;

/** Where one library track stands: its label, and why it can't play now, in plain words (null: it can). */
export interface LibraryStanding {
  provider: string;
  id: string;
  label: RightsLabel;
  why: string | null;
  /** The streamer excluded it: never by itself, live or not. */
  excluded: boolean;
}

// ---- Settings values ----

export type RepeatMode = "off" | "all" | "one";
/**
 * What plays when the queue runs out: carry on through the library, or stop. V1's "radio" (similar tracks)
 * needed its Epidemic Sound connection, which V2 does not have (decision record 50); the music area's
 * version 2 turned a saved "radio" into "library".
 */
export type AfterQueue = "library" | "stop";
export type VolumeOutput = "stream" | "listen";

// ---- Playback clients (the page in OBS and the in-app Listen player) ----

/** A connected player. The core sends it commands; it never decides what plays. */
export interface PlaybackClient {
  /** Stable per player (e.g. per browser source). Attaching the same id again replaces the old connection. */
  readonly id: string;
  readonly kind: PlaybackClientKind;
  send(command: PlaybackCommand): void;
}

/** Returned by `attachClient`. Reports from a replaced or detached connection are ignored. */
export interface PlaybackConnection {
  report(report: PlaybackReport): void;
  detach(): void;
}

// ---- Another player that takes the sound (the web player, S-M17) ----

export type MusicControl = "play" | "pause" | "toggle" | "stop" | "next" | "previous";

export interface OutsideState {
  playing: boolean;
  /** What it says it is playing; null when it doesn't say. */
  title: string | null;
  artist: string | null;
  /** The site's name, shown as where the music is from. */
  name: string;
  label: RightsLabel;
}

/**
 * A player ShowSteward controls but does not play itself. While it has the sound
 * (`Music.takeOver`), the queue waits and the controls go to it.
 */
export interface OutsidePlayer {
  readonly id: "web";
  /** A string: it can't be done, and this is why, in words for the streamer. */
  control(action: MusicControl): string | null | void | Promise<void>;
  /** Cheap: what it already knows. Call `Music.outsideChanged()` when it changes. */
  state(): OutsideState;
}

// ---- State for other modules ----

export type PlayerStatus = "idle" | "loading" | "playing" | "paused" | "stopped";

/** Where the current track came from, which decides what happens to it next. */
export type TrackOrigin = "queue" | "direct" | "library";

export interface NowPlaying {
  status: PlayerStatus;
  /** The current track, or the last one after the music stopped. null when nothing has played. */
  track: TrackRef | null;
  /** The provider's display name for `track`. */
  sourceName: string | null;
  positionSec: number;
  durationSec: number;
  /** Whether this track goes to the stream: labelled for it, with "Send music to stream" on. false: it plays in Listen only. */
  onStream: boolean;
  /** The viewer who asked for it; null for the streamer's own choice. */
  requestedBy: string | null;
}

export interface QueueItem {
  /** Stable for as long as the entry is in the queue; use it to move or remove. */
  key: string;
  track: TrackRef;
  /** false: its source is not connected or the track has gone. It is passed over, not removed. */
  available: boolean;
  /** It will be passed over, because the stream is live and it is labelled "Do not stream". */
  skipped: boolean;
  requestedBy: string | null;
}

export interface PlaylistTrackView {
  index: number;
  track: TrackRef;
  available: boolean;
}

export interface PlaylistView {
  id: string;
  name: string;
  tracks: PlaylistTrackView[];
}

export interface ProviderView {
  id: string;
  displayName: string;
  capabilities: MusicProviderCapabilities;
  health: HealthStatus;
}

/** The player's own settings, with everything S-M11 to S-M13 sets. */
export interface MusicSettingsView extends MusicPreferences {
  /** S-M01 "Send music to stream". */
  sendToStream: boolean;
  streamVolume: number;
  listenVolume: number;
  shuffle: boolean;
  repeat: RepeatMode;
  afterQueue: AfterQueue;
}

/** `queue`, `played`, `playlists` and `providers` are worked out when they are read, so asking for the state is cheap. */
export interface MusicState {
  nowPlaying: NowPlaying;
  /** "web": the web player has the sound, and the queue waits. */
  playingFrom: "queue" | "web";
  /** What the web player says about itself while it has the sound; null otherwise. */
  outside: OutsideState | null;
  /** How many are up next. */
  queueCount: number;
  /** Up next, in the order it will play. */
  queue: QueueItem[];
  /** With repeat all: tracks already played this time round. They come back, reshuffled if shuffle is on, when the queue runs out. */
  played: QueueItem[];
  /** The saved playlist being played, if any. */
  playlist: { id: string; name: string } | null;
  /** What the queue was filled from: the name of a playlist, album or folder. null: put together by hand. */
  from: string | null;
  playlists: PlaylistView[];
  settings: MusicSettingsView;
  providers: ProviderView[];
  clients: { stream: number; listen: number };
  /** Lowered for an alert, by hand, or by a rule. */
  ducked: boolean;
  /** A plain-words problem to show, e.g. why the music stopped. null when all is well. */
  problem: string | null;
}

/** What changed, for those who show only part of the state. "position": only where the track is. */
export type MusicChange = "position" | "now" | "queue" | "playlists" | "settings";

export type TrackEndHow = "finished" | "skipped" | "failed" | "stopped";

/** Events other modules can react to (the engine, overlays, chat commands). `requestedBy`: only when a viewer asked for it. */
export type MusicEvent =
  | { type: "track-started"; track: TrackRef; onStream: boolean; requestedBy?: string }
  /** The web player began a track it has a title for (`OutsidePlayer`), with its site's label then. For what has played. */
  | { type: "outside-started"; track: TrackRef; label: RightsLabel }
  /** `startedAt`: when it began, in milliseconds since the Unix epoch. */
  | { type: "track-ended"; track: TrackRef; how: TrackEndHow; startedAt: number; requestedBy?: string }
  | { type: "track-failed"; track: TrackRef; reason: string; requestedBy?: string }
  /** The queue passed over it. Once for each time round. */
  | { type: "track-passed"; track: TrackRef; why: string; requestedBy?: string }
  /** Each was another track of the same song, by its provider and id (`trackKey`). */
  | { type: "tracks-replaced"; moves: ReadonlyMap<string, TrackRef> }
  | { type: "queue-changed" }
  | { type: "stopped"; reason: string | null };
