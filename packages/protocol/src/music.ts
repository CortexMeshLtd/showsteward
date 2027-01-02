/**
 * Music (milestone M9, decision records 6, 16 and 50): what windows see of the player, the library,
 * Plex, the web player and "what another app is playing", and what they may ask for.
 * Mock-ups: S-M01 to S-M17, D-15, D-16, O-04.
 *
 * - One library. Folders and Plex libraries are both read into one index, so every list, search
 *   and playlist mixes them. A track is named by `provider` and `id` everywhere.
 * - Windows never send a track's details back, only a `MusicSelection` (these tracks, this album,
 *   this folder...), which the Core looks up.
 * - Two labels (decision record 50): "stream" is shown as "Play on stream", "listen-only" as
 *   "Do not stream". A folder, Plex library or site starts as "stream". "Do not stream" music is
 *   never sent to OBS, and the queue passes over it while live.
 * - `artwork` is a path on the overlay server ("/music-art/..."), never an outside address and never
 *   one with a Plex token in it.
 * - Positions: `positionSec` is where the track was at `at`. While `status` is "playing" a window
 *   counts on from there itself; the topic is not sent every second.
 */
import { z } from "zod";

const text = (max: number) => z.string().max(max);
const whole = z.number().int().nonnegative();

export const MUSIC_LIMITS = {
  /** Rows asked for at once. */
  page: 200,
  playlistName: 80,
  playlistTracks: 1000,
  playlists: 200,
  queue: 500,
  folders: 100,
  note: 120,
  search: 200,
  /** Tracks named one by one in a selection. */
  selection: 1000,
  /** The tracks played this stream that are remembered. */
  played: 500,
  path: 1000,
  sites: 20,
  followedApps: 20,
} as const;

// ---------------------------------------------------------------- the settings areas and OBS source

/** The source ShowSteward makes in OBS for music. */
export const MUSIC_SOURCE_NAME = "ShowSteward Music";
/** The overlay widget that shows what is playing (O-04). */
export const NOW_PLAYING_WIDGET = "now-playing";
/**
 * ShowSteward's own starter music (S-M10): CC0 lo-fi tracks that come with the app. Its tracks are "local" ones
 * from this source, which is the library's own: never one of the streamer's folders, never saved with them, and
 * always "Play on stream". The streamer can switch it off.
 */
export const STARTER_MUSIC_SOURCE = "local/starter";
export const STARTER_MUSIC_NAME = "ShowSteward starter music";

// ---------------------------------------------------------------- labels, tracks

export const MUSIC_LABELS = ["stream", "listen-only"] as const;
export const musicLabelSchema = z.enum(MUSIC_LABELS);
export type MusicLabel = z.output<typeof musicLabelSchema>;
/** The labels' words on every screen. */
export const MUSIC_LABEL_WORDS: Readonly<Record<MusicLabel, string>> = { stream: "Play on stream", "listen-only": "Do not stream" };

/** Where a track comes from. "web" (the web player) and "app" (another app) only ever show in what is playing. */
export const MUSIC_PROVIDERS = ["local", "plex", "web", "app"] as const;
export const musicProviderSchema = z.enum(MUSIC_PROVIDERS);
export type MusicProviderId = z.output<typeof musicProviderSchema>;
/** The words on the small source chip. */
export const MUSIC_PROVIDER_WORDS: Readonly<Record<MusicProviderId, string>> = { local: "Local", plex: "Plex", web: "Web", app: "App" };

const trackId = text(1000).min(1);
export const musicTrackKeySchema = z.object({ provider: musicProviderSchema, id: trackId });
export type MusicTrackKey = z.output<typeof musicTrackKeySchema>;

const artwork = z
  .string()
  .max(300)
  .regex(/^\/music-art\//)
  .nullable();

/** A track as a row on any list. */
export const musicTrackSchema = z.object({
  provider: musicProviderSchema,
  id: trackId,
  /** The folder or Plex library it is in (`MusicSource.id`); null when it has none. */
  source: text(200).nullable(),
  /** The folder it is in, inside its source, for "Show in its folder"; absent when not known. */
  folder: text(MUSIC_LIMITS.path).optional(),
  title: text(300),
  /** "" when not known. */
  artist: text(300),
  album: text(300).nullable(),
  /** To open its album or artist; null when it has none. */
  albumId: text(64).nullable(),
  artistId: text(64).nullable(),
  /** 0 when not known yet. */
  durationMs: whole,
  artwork,
  label: musicLabelSchema,
  /** false: it can't play now (file gone, Plex offline, signed out). `why` says it in plain words. */
  available: z.boolean(),
  why: text(300).nullable(),
  favourite: z.boolean(),
  /** The streamer excluded it (S-M18): it never plays by itself. Picked by hand, it plays that once. */
  excluded: z.boolean(),
});
export type MusicTrack = z.output<typeof musicTrackSchema>;

/** What a button on a list acts on. The Core looks the tracks up, in the order the streamer sees them. */
export const musicSelectionSchema = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("tracks"), tracks: z.array(musicTrackKeySchema).min(1).max(MUSIC_LIMITS.selection) }),
  z.object({ kind: z.literal("album"), id: text(64).min(1) }),
  z.object({ kind: z.literal("artist"), id: text(64).min(1) }),
  /** A folder and everything inside it. `path` "" is the whole source. */
  z.object({ kind: z.literal("folder"), source: text(200).min(1), path: text(MUSIC_LIMITS.path) }),
  z.object({ kind: z.literal("playlist"), id: text(100).min(1) }),
  z.object({ kind: z.literal("favourites") }),
]);
export type MusicSelection = z.output<typeof musicSelectionSchema>;

const pageParams = { offset: whole.default(0), limit: z.number().int().min(1).max(MUSIC_LIMITS.page).default(100) };

// ---------------------------------------------------------------- what is playing (D-15, the player bar, K-04)

export const musicStatusSchema = z.enum(["idle", "loading", "playing", "paused", "stopped"]);
export const musicRepeatSchema = z.enum(["off", "all", "one"]);
export const musicOutputSchema = z.enum(["stream", "listen"]);

export const musicStateSchema = z.object({
  status: musicStatusSchema,
  /** What is playing, or was last. null: nothing has played. */
  track: musicTrackSchema.nullable(),
  positionSec: z.number().nonnegative(),
  durationSec: z.number().nonnegative(),
  /** When `positionSec` was true, in milliseconds since the Unix epoch. */
  at: whole,
  /** Whether viewers hear it: it is labelled for stream, "Send music to stream" is on, and OBS plays the source. */
  onStream: z.boolean(),
  /** "queue": ShowSteward's own player. "web": the web player has the sound, and the queue waits. */
  playingFrom: z.enum(["queue", "web"]),
  /** Who asked for this track (a viewer's reward or command); null for the streamer's own choice. */
  requestedBy: text(100).nullable(),
  /** S-M01 "Send music to stream". */
  sendToStream: z.boolean(),
  /** 0 to 1. */
  streamVolume: z.number().min(0).max(1),
  listenVolume: z.number().min(0).max(1),
  shuffle: z.boolean(),
  repeat: musicRepeatSchema,
  /** Lowered for an alert, or by hand. */
  ducked: z.boolean(),
  /** The playlist being played; null when none. */
  playlist: z.object({ id: text(100), name: text(MUSIC_LIMITS.playlistName) }).nullable(),
  queueCount: whole,
  /** What "Save as playlist" saves besides what is up next. */
  saves: z.object({
    /** The queue's own track now. `playing`: the one the player shows; if not, it waits, as the music is stopped or a website has the sound. */
    current: z.object({ title: text(300), playing: z.boolean() }).nullable(),
    /** With repeat all: how many have played this time round, and come again. */
    again: whole,
  }),
  /** Whether there is any music at all (S-M14, D-25 "No music yet"). */
  hasMusic: z.boolean(),
  /** A plain sentence about something wrong, for example why the music stopped. */
  problem: text(300).nullable(),
});
export type MusicStateView = z.output<typeof musicStateSchema>;

export const musicControlParamsSchema = z.object({ action: z.enum(["play", "pause", "toggle", "stop", "next", "previous"]) });
export const musicPlayParamsSchema = z.object({
  selection: musicSelectionSchema,
  /** Start with this one of them. */
  startAt: musicTrackKeySchema.optional(),
  /** true: in a random order this time. Absent: as the shuffle button is set. */
  shuffle: z.boolean().optional(),
});
export const musicModeParamsSchema = z.object({ shuffle: z.boolean().optional(), repeat: musicRepeatSchema.optional(), sendToStream: z.boolean().optional() });

// ---------------------------------------------------------------- the queue (D-16, S-M06)

export const musicQueueItemSchema = z.object({ key: text(100), track: musicTrackSchema, /** "will be skipped because you're live" */ skipped: z.boolean() });
export const musicPlayedSchema = z.object({
  at: whole,
  track: musicTrackSchema,
  requestedBy: text(100).nullable(),
  /** "skipped, Plex was offline"; null when it played. */
  skippedWhy: text(200).nullable(),
});
export const musicQueueSchema = z.object({
  items: z.array(musicQueueItemSchema).max(MUSIC_LIMITS.queue),
  /** What the queue came from ("from Cosy building"); null when put together by hand. */
  from: text(MUSIC_LIMITS.playlistName).nullable(),
  /** What happens when it runs out, in a sentence. */
  afterwards: text(200),
  /** Played this stream (or since ShowSteward started, when not live), newest first. */
  played: z.array(musicPlayedSchema).max(MUSIC_LIMITS.played),
});
export type MusicQueue = z.output<typeof musicQueueSchema>;

export const musicQueueAddParamsSchema = z.object({ selection: musicSelectionSchema, next: z.boolean().default(false) });
export const musicQueueMoveParamsSchema = z.object({ key: text(100), toIndex: whole });
/** `track`: the one the place is in. Nothing happens once another is playing; absent: whatever plays. */
export const musicSeekParamsSchema = z.object({ positionSec: z.number().nonnegative(), track: musicTrackKeySchema.optional() });
/** One, or all those ticked, taken out or put back together. */
export const musicQueueKeysParamsSchema = z.object({ keys: z.array(text(100)).min(1).max(MUSIC_LIMITS.queue) });
/** How many tracks an action added; ones that were there already, or over the limit, are not counted. */
export const musicAddedSchema = z.object({ added: whole });

// ---------------------------------------------------------------- playlists (S-M05)

const playlistId = text(100).min(1);
const playlistName = z.string().trim().min(1).max(MUSIC_LIMITS.playlistName);
export const musicPlaylistSchema = z.object({
  id: playlistId,
  name: text(MUSIC_LIMITS.playlistName),
  /** "plex": a playlist on the Plex server; changes to it are saved there. */
  provider: z.enum(["local", "plex"]),
  count: whole,
  durationMs: whole,
  /** Where its tracks come from, and how many from each ("31 Local, 11 Plex"). */
  from: z.array(z.object({ provider: musicProviderSchema, count: whole })).max(4),
  /** Tracks labelled "Do not stream", which are passed over while live. */
  notForStream: whole,
  /** Tracks that can't be played now. */
  unavailable: whole,
  /** It starts by itself when the stream starts (S-M12). */
  startsWithStream: z.boolean(),
  artwork,
});
export type MusicPlaylist = z.output<typeof musicPlaylistSchema>;
export const musicPlaylistsSchema = z.object({ playlists: z.array(musicPlaylistSchema).max(MUSIC_LIMITS.playlists * 2) });
export const musicPlaylistTargetSchema = z.object({ id: playlistId });
export const musicPlaylistPageParamsSchema = z.object({ id: playlistId, ...pageParams });
export const musicPlaylistPageSchema = z.object({
  playlist: musicPlaylistSchema,
  tracks: z.array(z.object({ index: whole, track: musicTrackSchema })).max(MUSIC_LIMITS.page),
});
export const musicPlaylistCreateParamsSchema = z.object({ name: playlistName, selection: musicSelectionSchema.optional() });
export const musicPlaylistCreatedSchema = z.object({ id: playlistId, added: whole });
export const musicPlaylistRenameParamsSchema = z.object({ id: playlistId, name: playlistName });
export const musicPlaylistAddParamsSchema = z.object({ id: playlistId, selection: musicSelectionSchema });
/** `track` guards against the list having changed since it was drawn: the one at `index` must be it. */
export const musicPlaylistRemoveParamsSchema = z.object({
  id: playlistId,
  items: z
    .array(z.object({ index: whole, track: musicTrackKeySchema }))
    .min(1)
    .max(MUSIC_LIMITS.page),
});
export const musicPlaylistMoveParamsSchema = z.object({ id: playlistId, from: whole, to: whole, track: musicTrackKeySchema });
/** "Import": an M3U or M3U8 file the streamer chose in the window process's dialog. */
export const musicPlaylistImportParamsSchema = z.object({ path: text(MUSIC_LIMITS.path) });
export const musicPlaylistImportedSchema = z.object({
  id: playlistId,
  name: text(MUSIC_LIMITS.playlistName),
  added: whole,
  /** Lines whose file isn't in the library. */ notFound: whole,
});

/** "Export as M3U": the file the streamer chose in the window process's dialog. */
export const musicPlaylistExportParamsSchema = z.object({ id: playlistId, path: text(MUSIC_LIMITS.path) });
export const musicPlaylistExportedSchema = z.object({ written: whole, /** Tracks with no file on this computer. */ left: whole });

// ---------------------------------------------------------------- browsing (S-M01 to S-M04, S-M07)

export const musicAlbumSchema = z.object({
  id: text(64),
  title: text(300),
  artist: text(300),
  artistId: text(64).nullable(),
  year: z.number().int().nullable(),
  count: whole,
  durationMs: whole,
  provider: z.enum(["local", "plex"]),
  label: musicLabelSchema,
  artwork,
});
export type MusicAlbum = z.output<typeof musicAlbumSchema>;
export const musicArtistSchema = z.object({
  id: text(64),
  name: text(300),
  albums: whole,
  tracks: whole,
  providers: z.array(z.enum(["local", "plex"])).max(2),
  artwork,
});
export type MusicArtist = z.output<typeof musicArtistSchema>;

/** S-M01. */
export const musicOverviewSchema = z.object({
  tracks: whole,
  localTracks: whole,
  plexTracks: whole,
  folders: whole,
  plexLibraries: whole,
  /** Tracks labelled for stream, and in how many sources. */
  streamTracks: whole,
  streamSources: whole,
  notForStreamTracks: whole,
  missing: whole,
  excluded: whole,
  recentlyPlayed: z.array(musicTrackSchema).max(12),
  recentlyAdded: z.array(musicAlbumSchema).max(12),
});
export const musicSourceFilterSchema = z.enum(["all", "local", "plex"]);
/** "Filter artists" and "Filter albums": only those with these words in the name, the title or the artist. "": all. */
const filterText = text(MUSIC_LIMITS.search).default("");
export const musicArtistsParamsSchema = z.object({ source: musicSourceFilterSchema.default("all"), query: filterText, ...pageParams });
export const musicArtistsSchema = z.object({ total: whole, artists: z.array(musicArtistSchema).max(MUSIC_LIMITS.page) });
export const musicArtistParamsSchema = z.object({ id: text(64).min(1) });
export const musicArtistPageSchema = z.object({
  artist: musicArtistSchema,
  albums: z.array(musicAlbumSchema).max(500),
  tracks: z.array(musicTrackSchema).max(2000),
});
export const musicAlbumsParamsSchema = z.object({
  source: musicSourceFilterSchema.default("all"),
  sort: z.enum(["added", "title"]).default("added"),
  query: filterText,
  ...pageParams,
});
export const musicAlbumsSchema = z.object({ total: whole, albums: z.array(musicAlbumSchema).max(MUSIC_LIMITS.page) });
export const musicAlbumParamsSchema = z.object({ id: text(64).min(1) });
export const musicAlbumPageSchema = z.object({
  album: musicAlbumSchema,
  /** "D:\Music\Stream music" or "Attic · Music". */
  where: text(MUSIC_LIMITS.path),
  /** "FLAC"; null when mixed or not known. */
  format: text(20).nullable(),
  tracks: z.array(z.object({ number: z.number().int().nullable(), track: musicTrackSchema })).max(1000),
});
export const musicSearchParamsSchema = z.object({
  query: text(MUSIC_LIMITS.search),
  source: musicSourceFilterSchema.default("all"),
  /** "Play on stream only". */
  streamOnly: z.boolean().default(false),
});
export const musicSearchSchema = z.object({
  /** How many there are of each, which can be more than are listed. */
  totals: z.object({ tracks: whole, albums: whole, artists: whole, playlists: whole }),
  tracks: z.array(musicTrackSchema).max(100),
  albums: z.array(musicAlbumSchema).max(24),
  artists: z.array(musicArtistSchema).max(24),
  playlists: z.array(musicPlaylistSchema).max(24),
  /** "Attic is offline, so its music is shown from the last sync."; null when all is well. */
  note: text(300).nullable(),
});
export const musicFavouriteParamsSchema = z.object({ tracks: z.array(musicTrackKeySchema).min(1).max(MUSIC_LIMITS.selection), on: z.boolean() });
export const musicFavouritesParamsSchema = z.object(pageParams);
export const musicTracksPageSchema = z.object({ total: whole, tracks: z.array(musicTrackSchema).max(MUSIC_LIMITS.page) });
/** S-M01's Songs: every track, A to Z by its title. */
export const musicSongsParamsSchema = z.object({ source: musicSourceFilterSchema.default("all"), ...pageParams });

// S-M18: tracks that never play by themselves.
export const musicExcludedPageSchema = z.object({
  total: whole,
  /** The newest first, with when each was excluded. */
  tracks: z.array(z.object({ track: musicTrackSchema, at: whole })).max(MUSIC_LIMITS.page),
});
/** `track` is the one that was shown when the button was pressed: never "whatever plays now". */
export const musicExcludeParamsSchema = z.object({ track: musicTrackKeySchema, on: z.boolean() });
/** `changed`: false when it was so already. */
export const musicExcludedSchema = z.object({ changed: z.boolean() });

/** Sent when the library's contents change, so open lists ask again. `version` goes up by one each time. */
export const musicLibraryChangedSchema = z.object({ version: whole });

// ---------------------------------------------------------------- sources and folders (S-M02, S-M10)

/** A folder the streamer added, a Plex library they included, or a web player site. */
export const musicSourceSchema = z.object({
  /** "local/…", "plex/…" or "web/…": stable, and what labels are kept by. */
  id: text(200),
  provider: z.enum(["local", "plex", "web"]),
  /** The folder's path, the library's name, or the site's name. */
  name: text(MUSIC_LIMITS.path),
  label: musicLabelSchema,
  /** The streamer's own note: "My own music and CC BY tracks". */
  note: text(MUSIC_LIMITS.note),
  tracks: whole,
  status: z.discriminatedUnion("state", [
    z.object({ state: z.literal("ready"), checkedAt: whole.nullable(), addedToday: whole }),
    /** `total` null until it has been counted. */
    z.object({ state: z.literal("scanning"), done: whole, total: whole.nullable() }),
    /** `why`: "The drive isn't plugged in." */
    z.object({ state: z.literal("unreachable"), why: text(300) }),
  ]),
  /** A network folder is checked at start and every 30 minutes, as it can't say when it changes. */
  network: z.boolean(),
  /** Files in formats that can't be played (ALAC, WMA, AIFF). */
  unplayable: whole,
  /** A local folder: those formats, the most files first, as `musicLibrary.folder` names them. */
  unplayableFormats: z.array(text(20)).max(20).optional(),
  /** A local folder: how many albums its tracks are from. */
  albums: whole.optional(),
  /**
   * A local folder that came with a backup and is on another computer: nothing about it has been opened, and nothing is
   * until the streamer presses "Use this folder" (`musicLibrary.useFolder`). Its status is "unreachable" meanwhile.
   */
  held: z.boolean().optional(),
});
export type MusicSource = z.output<typeof musicSourceSchema>;
/** The starter music (S-M10): whether it is on, and how many tracks of it the library has now. */
export const musicStarterSchema = z.object({ on: z.boolean(), tracks: whole });
export type MusicStarter = z.output<typeof musicStarterSchema>;
export const musicSourcesSchema = z.object({
  sources: z.array(musicSourceSchema).max(300),
  /** Absent when this copy has no starter music. It is never one of `sources`, which are the streamer's own. */
  starter: musicStarterSchema.optional(),
});
export const musicStarterParamsSchema = z.object({ on: z.boolean() });

/** The label is kept with the folder from the start. Absent: the one it had, if ShowSteward knew it before, or else "Play on stream". */
export const musicFolderAddParamsSchema = z.object({ path: text(MUSIC_LIMITS.path).min(1), label: musicLabelSchema.optional() });
export const musicSourceTargetSchema = z.object({ id: text(200).min(1) });
export const musicLabelParamsSchema = z.object({
  source: text(200).min(1),
  /** A folder inside it with a label of its own (S-M02); absent for the whole source. */
  path: text(MUSIC_LIMITS.path).optional(),
  /** null: the same as the folder it is in. Only with a `path`. */
  label: musicLabelSchema.nullable(),
});
export const musicNoteParamsSchema = z.object({ source: text(200).min(1), note: z.string().trim().max(MUSIC_LIMITS.note) });
export const musicFolderParamsSchema = z.object({ source: text(200).min(1), path: text(MUSIC_LIMITS.path).default("") });
export const musicFolderPageSchema = z.object({
  source: musicSourceSchema,
  path: text(MUSIC_LIMITS.path),
  label: musicLabelSchema,
  folders: z
    .array(
      z.object({
        name: text(300),
        path: text(MUSIC_LIMITS.path),
        tracks: whole,
        label: musicLabelSchema,
        /** It has a label of its own. */ ownLabel: z.boolean(),
      }),
    )
    .max(2000),
  tracks: z.array(z.object({ file: text(300), track: musicTrackSchema })).max(2000),
  /** Files here, and not further in, that can't be played. */
  unplayable: z.array(z.object({ file: text(300), format: text(20) })).max(500),
});

// ---------------------------------------------------------------- missing files (S-M15)

export const musicMissingSchema = z.object({
  /** How many tracks there are in all, which can be more than the groups here hold. */
  count: whole.optional(),
  groups: z
    .array(
      z.object({
        id: text(64),
        /** The folder they were in. */
        folder: text(MUSIC_LIMITS.path),
        /** true: the folder itself has gone. */
        folderGone: z.boolean(),
        /** How many there are, which can be more than are listed. */
        count: whole.optional(),
        tracks: z
          .array(
            z.object({
              provider: z.literal("local"),
              id: trackId,
              title: text(300),
              artist: text(300),
              file: text(300),
              lastSeen: whole.nullable(),
              playlists: whole,
            }),
          )
          .max(500),
        /** A folder found with the same files in it: "Use that one". */
        suggestion: text(MUSIC_LIMITS.path).nullable(),
      }),
    )
    .max(200),
});
/** "Find the folder" and "Find the file", or "Use that one": where it is now, chosen in the window process's dialog. */
export const musicMissingFindParamsSchema = z.object({ group: text(64), path: text(MUSIC_LIMITS.path).min(1) });
export const musicMissingFoundSchema = z.object({ found: whole, stillMissing: whole });
export const musicMissingGroupParamsSchema = z.object({ group: text(64) });

// ---------------------------------------------------------------- settings (S-M11, S-M12, S-M13)

export const NOW_PLAYING_LIMITS = { minSeconds: 3, maxSeconds: 60, requestText: 60 } as const;
export const musicSettingsSchema = z.object({
  startWithStream: z.boolean(),
  /** What plays first; null: "Carry on where I left off". */
  startPlaylist: playlistId.nullable(),
  startShuffled: z.boolean(),
  pauseWhenStreamEnds: z.boolean(),
  /** 0 to 12; 0 is off. */
  crossfadeSec: z.number().min(0).max(12),
  levelling: z.boolean(),
  /** One setting, shown here only (decision record 50); Taking turns on Alerts links to it. */
  duck: z.boolean(),
  /** How much quieter, 0.1 to 1. */
  duckBy: z.number().min(0.1).max(1),
  duckFadeSec: z.number().min(0).max(3),
  /** "app": ShowSteward plays it to `listenDevice`. "obs": through OBS monitoring. "off": "Don't play it to me". */
  listenBy: z.enum(["app", "obs", "off"]),
  /** The device's id as the browser gives it, with its name to show while it is unplugged. null: the computer's default. */
  listenDevice: z.object({ id: text(300), name: text(200) }).nullable(),
  /** The now-playing widget's wording and behaviour, on every layout. A `theme` of its own, from before 2026-12-29, is dropped on reading. */
  card: z.object({
    artwork: z.boolean(),
    artist: z.boolean(),
    always: z.boolean(),
    seconds: z.number().int().min(NOW_PLAYING_LIMITS.minSeconds).max(NOW_PLAYING_LIMITS.maxSeconds),
    requestText: text(NOW_PLAYING_LIMITS.requestText),
  }),
});
export type MusicSettingsView = z.output<typeof musicSettingsSchema>;
export const MUSIC_SETTINGS_DEFAULTS: MusicSettingsView = {
  startWithStream: false,
  startPlaylist: null,
  startShuffled: true,
  pauseWhenStreamEnds: true,
  crossfadeSec: 0,
  levelling: false,
  duck: true,
  duckBy: 0.6,
  duckFadeSec: 0.3,
  listenBy: "app",
  listenDevice: null,
  card: { artwork: true, artist: true, always: false, seconds: 8, requestText: "Requested by {name}" },
};
export const musicSettingsChangeSchema = musicSettingsSchema.partial().extend({ card: musicSettingsSchema.shape.card.partial().optional() });

/** OBS's audio tracks (MAX_AUDIO_MIXES). */
export const MUSIC_AUDIO_TRACKS = 6;
/** S-M13: where the music goes. */
export const musicRoutingSchema = z.object({
  /** "ShowSteward Music" in OBS. "unknown" while OBS is not connected. */
  source: z.enum(["connected", "in-obs", "missing", "unknown"]),
  /** The scenes it is in. Music is heard only in those (OBS mixes a source only in scenes that have it). */
  scenes: z.array(text(256)).max(200),
  /** Scenes without it. */
  missingScenes: z.array(text(256)).max(200),
  /** Whether OBS's monitoring is on for it. */
  monitoring: z.boolean(),
  /** Whether the app's own player is connected. */
  listening: z.boolean(),
  problem: text(300).nullable(),
  // Optional, so a reader from before them sees none (S-05, X-05, D-18; gap fixes 2026-12-22).
  /** Scenes that have it with its eye off: OBS doesn't play it there. */
  hiddenScenes: z.array(text(256)).max(200).optional(),
  /** Scenes it was heard in and has gone from (X-05's "missing from the scene"). */
  takenOut: z.array(text(256)).max(200).optional(),
  /** Scenes made since, waiting for "Add" or "Not in this scene" (decision record 3). */
  newScenes: z.array(text(256)).max(200).optional(),
  /** Scenes the streamer said the music is not for. */
  leftOut: z.array(text(256)).max(200).optional(),
  /** Removed from OBS on S-05: not a fault until it is put back. */
  removed: z.boolean().optional(),
  /** Its slider in the OBS mixer in dB: now, or as it was when last in OBS. */
  volumeDb: z.number().min(-100).max(26).nullable().optional(),
  /** OBS's six audio tracks it feeds, Track 1 first. */
  tracks: z.array(z.boolean()).length(MUSIC_AUDIO_TRACKS).nullable().optional(),
  /** Twitch's VOD track in OBS's settings: a track, "off", or null when it could not be read. */
  vodTrack: z
    .union([z.number().int().min(1).max(MUSIC_AUDIO_TRACKS), z.literal("off")])
    .nullable()
    .optional(),
  /** "Exclude music from VODs" (decision 80); null while OBS's settings are not known. */
  vod: z
    .object({
      on: z.boolean(),
      /**
       * "working": the VOD is made without the music. "next-stream": from the next stream on, as it was changed during this one.
       * The rest is on without working: the music is on the VOD's track again, Twitch VOD Track was switched off in OBS, the VOD's
       * track is the stream's own, or OBS streams somewhere other than Twitch.
       */
      state: z.enum(["off", "working", "next-stream", "music-on-track", "switched-off", "same-track", "not-twitch"]),
      /** Sources viewers hear live that the VOD is made without. */
      others: z.array(z.object({ uuid: text(64), name: text(256) })).max(50),
    })
    .nullable()
    .optional(),
  /** The music page's address, for a browser source in another streaming app; null while the overlay server is off. */
  address: text(2048).nullable().optional(),
});
export type MusicRouting = z.output<typeof musicRoutingSchema>;
/** `page` holds this run's key for the Listen player (music-playback.ts), so it goes to the window process and nowhere else. */
export const musicListenPlayerSchema = z.object({ page: text(400).nullable() });
export type MusicListenPlayer = z.output<typeof musicListenPlayerSchema>;
/** "before": the scenes it was last heard in and those made since, for a source that has gone from OBS; every scene when none is known. */
export const musicRepairParamsSchema = z.object({ scenes: z.union([z.literal("all"), z.literal("before"), z.array(text(256)).max(200)]).default("all") });
/** `seconds`: how long the tone plays (X-05's Test plays five); two when left out. */
export const musicTestToneParamsSchema = z.object({ output: musicOutputSchema, seconds: z.number().int().min(1).max(10).optional() });
/** S-05 and D-18's "Not in this scene": the music is not for this scene. */
export const musicLeaveOutParamsSchema = z.object({ scene: text(256).min(1) });
/** S-M13: which of OBS's six tracks the music source feeds, Track 1 first. */
export const musicTracksParamsSchema = z.object({ tracks: z.array(z.boolean()).length(MUSIC_AUDIO_TRACKS) });
/** S-M13's "Exclude music from VODs": Twitch VOD Track in OBS, and the music off it. */
export const musicVodParamsSchema = z.object({ on: z.boolean() });
/** The streamer's answer to "Exclude music from VODs", and what OBS had before, to put back (Core's obs-sources settings). */
export const musicVodSettingsSchema = z.object({
  on: z.boolean(),
  /** The music was on the VOD's track before. */
  wasOnTrack: z.boolean(),
  /** The OBS profiles set so far, the last one first. `put`: each setting switched on, as "Category/Name", with what it was. */
  profiles: z
    .array(
      z.object({
        name: text(1024),
        // Only those ShowSteward switches on, so a changed file can't have it write any other setting into OBS.
        put: z
          .array(z.object({ at: z.enum(["AdvOut/VodTrackEnabled", "SimpleOutput/UseAdvanced", "SimpleOutput/VodTrackEnabled"]), was: text(64).nullable() }))
          .max(3),
      }),
    )
    .max(50),
  /** The music sources (one in each scene collection) taken off the track so far, by OBS UUID. */
  sources: z.array(text(64).min(1)).max(50),
});
export type MusicVodSettings = z.output<typeof musicVodSettingsSchema>;
/** One of `vod.others`, by its OBS UUID: on the VOD's track as well. */
export const musicVodSourceParamsSchema = z.object({ source: text(64).min(1) });
/** An action that can be refused without the call failing. `message` is for the streamer. */
export const musicOutcomeSchema = z.object({
  ok: z.boolean(),
  message: text(300).nullable(),
  /** The button the message names is on Music, Audio routing: said where it is shown anywhere else. */
  onRouting: z.boolean().optional(),
});
export type MusicOutcome = z.output<typeof musicOutcomeSchema>;

// ---------------------------------------------------------------- Plex (S-M08, S-M09)

export const plexLibrarySchema = z.object({
  /** Plex's own key for the library on that server. */
  key: text(64),
  name: text(200),
  included: z.boolean(),
  tracks: whole,
  artists: whole,
  /** W-13 "268 albums". */
  albums: whole,
  label: musicLabelSchema,
  sync: z.discriminatedUnion("state", [
    z.object({ state: z.literal("idle") }),
    z.object({ state: z.literal("synced"), at: whole }),
    z.object({ state: z.literal("syncing"), done: whole, total: whole }),
    z.object({ state: z.literal("stopped"), done: whole, total: whole, why: text(300) }),
  ]),
});
export const plexServerSchema = z.object({
  id: text(100),
  name: text(200),
  /** false: shared with the streamer by someone else. */
  owned: z.boolean(),
  /** On the same network as this computer. */
  local: z.boolean(),
  online: z.boolean(),
  lastSeenAt: whole.nullable(),
  /** null until asked. */
  musicLibraries: whole.nullable(),
});
export const plexStateSchema = z.object({
  account: z.discriminatedUnion("status", [
    z.object({ status: z.literal("signed-out") }),
    /** S-M09 step 2. `url` is plex.tv's own page. */
    z.object({
      status: z.literal("awaiting-approval"),
      /** 25 characters, as the trial found: to compare, not to type. */ code: text(64),
      url: text(500),
      expiresAt: whole,
    }),
    z.object({ status: z.literal("signed-in"), name: text(100) }),
    z.object({ status: z.literal("needs-sign-in"), name: text(100), reason: text(300) }),
  ]),
  /** The servers found, once signed in; null until asked. */
  servers: z.array(plexServerSchema).max(100).nullable(),
  /** The server in use. */
  server: plexServerSchema
    .extend({
      connection: z.enum(["connecting", "connected", "offline"]),
      nextAttemptAt: whole.nullable(),
      /** The way it is reached while connected. "relay": through Plex's own servers, which is slow. */
      route: z.enum(["home", "outside", "relay"]).nullable().optional(),
    })
    .nullable(),
  libraries: z.array(plexLibrarySchema).max(100),
  /** "Tell Plex what you played". */
  tellPlex: z.boolean(),
  showPlaylists: z.boolean(),
  problem: text(300).nullable(),
});
export type PlexState = z.output<typeof plexStateSchema>;
export const plexServerParamsSchema = z.object({ id: text(100).min(1) });
export const plexLibrariesParamsSchema = z.object({ libraries: z.array(z.object({ key: text(64), label: musicLabelSchema })).max(100) });
export const plexOptionsParamsSchema = z.object({ tellPlex: z.boolean().optional(), showPlaylists: z.boolean().optional() });

// ---------------------------------------------------------------- what another app is playing (S-M10, O-04)

export const otherAppSchema = z.object({
  /** The system's own name for the app. */
  id: text(300),
  name: text(100),
  /** Its program's file name, small letters ("spotify.exe"), as the mixer knows programs. Absent until Windows has said which it is. */
  exe: z
    .string()
    .max(120)
    .regex(/^[^\\/:*?"<>|]+\.exe$/)
    .refine((file) => file === file.toLowerCase(), "is written in small letters")
    .optional(),
});
export const otherAppsStateSchema = z.object({
  /** false where the computer doesn't offer it (a Mac); `why` says so. */
  available: z.boolean(),
  why: text(300).nullable(),
  on: z.boolean(),
  /** Only these are ever shown, and heard: they are part of the mixer's Music while it is on (decision 84). */
  follow: z.array(otherAppSchema).max(MUSIC_LIMITS.followedApps),
  /** Apps playing something now that could be added. Only filled while a window asks (`otherApps.look`). */
  found: z.array(otherAppSchema).max(50),
  now: z.object({ app: text(100), title: text(300), artist: text(300), playing: z.boolean() }).nullable(),
});
export type OtherAppsState = z.output<typeof otherAppsStateSchema>;
export const otherAppsChangeSchema = z.object({ on: z.boolean().optional(), follow: z.array(otherAppSchema).max(MUSIC_LIMITS.followedApps).optional() });

// ---------------------------------------------------------------- the web player (S-M17)

export const webPlayerSiteSchema = z.object({
  id: text(64),
  name: text(60),
  /** https only. */
  url: text(500),
  /** true: comes with ShowSteward (Epidemic Sound). It can't be removed, only switched off. */
  preset: z.boolean(),
  /** A preset the provider asked to have withdrawn: not offered, with this reason. */
  withdrawn: text(300).nullable(),
  label: musicLabelSchema,
  /** What the streamer needs to know: "needs your own subscription". */
  hint: text(200),
});
export type WebPlayerSite = z.output<typeof webPlayerSiteSchema>;
export const webPlayerStateSchema = z.object({
  /** The whole feature's switch. Off removes the panel and its sound. */
  on: z.boolean(),
  sites: z.array(webPlayerSiteSchema).max(MUSIC_LIMITS.sites),
  /** The saved sites could not be read, so some may be missing from `sites`: nothing of theirs is to be cleared. */
  sitesUnread: z.literal(true).optional(),
  /** The site open in the panel; null when none. */
  open: text(64).nullable(),
  /** Whether it is making sound now. */
  playing: z.boolean(),
  /** What the site tells the computer it is playing, when it does. */
  title: text(300).nullable(),
  artist: text(300).nullable(),
  /** Whether play, pause and skip reach the site on this computer. */
  controls: z.boolean(),
  /** Why they don't, in words the page puts after "Play, pause and skip, and the track title."; null when they do. */
  noControls: text(300).nullable(),
  /**
   * Where its sound goes while it plays. `stream`: "reaching" the music source in OBS; held back by the
   * site's "label" or by the "switch" (Send music to stream); or "no-source", nothing in OBS takes it.
   */
  sound: z.object({ stream: z.enum(["reaching", "label", "switch", "no-source"]), listen: z.boolean() }).optional(),
  problem: text(300).nullable(),
});
export type WebPlayerState = z.output<typeof webPlayerStateSchema>;
export const webPlayerSiteAddParamsSchema = z.object({ name: z.string().trim().min(1).max(60), url: text(500), label: musicLabelSchema });
export const webPlayerSiteParamsSchema = z.object({ id: text(64).min(1) });
/** The window process tells the Core about the panel it runs. Not offered to pages. */
export const webPlayerReportSchema = z.object({
  open: text(64).nullable(),
  audible: z.boolean(),
  problem: text(300).nullable(),
  /**
   * Whose the app's one media session in Windows is now: the panel's, another page's, or the panel's only if it
   * says "playing". Without it no key is sent and no title read.
   */
  session: z.enum(["panel", "unsure", "other"]).optional(),
  /** The page's own title. Windows is told it in place of a song's by a site that doesn't say what it plays. */
  pageTitle: text(300).optional(),
  /** Presets that were withdrawn, when the window process has just read the list; absent otherwise. */
  withdrawn: z
    .array(z.object({ id: text(64).min(1), why: text(300).min(1) }))
    .max(MUSIC_LIMITS.sites)
    .optional(),
});
export type WebPlayerReport = z.output<typeof webPlayerReportSchema>;
