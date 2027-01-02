/**
 * The player, its queue, the playlists and the music settings, as windows see and ask for them
 * (music.ts in the protocol; D-15, D-16, S-M05, S-M06, S-M11 to S-M13).
 *
 * The player knows tracks; the library knows their label, favourite and whether they can play now.
 * This joins the two into rows, works out what a `MusicSelection` means, and publishes the topics:
 * `music.state` when something about it changes (never just because time passed), and the queue,
 * playlists and settings when they do.
 */
import { open, writeFile } from "node:fs/promises";
import path from "node:path";
import {
  createPlaces,
  MUSIC_LIMITS,
  musicSettingsSchema,
  placeBack,
  type AppMethodHandlers,
  type MusicPlaylist,
  type MusicLabel,
  type MusicProviderId,
  type MusicQueue,
  type MusicSelection,
  type MusicSettingsView,
  type MusicStateView,
  type MusicTrack,
  type MusicTrackKey,
} from "@showsteward/protocol";
import { IpcMethodError } from "../ipc/index.js";
import {
  MAX_M3U_BYTES,
  MusicError,
  onlyYouHear,
  readM3u,
  trackKey as keyOf,
  writeM3u,
  type M3uEntry,
  type Music,
  type MusicLive,
  type MusicState,
  type PlaylistSource,
  type PlayOptions,
  type SourcePlaylist,
  type TrackRef,
} from "../music/index.js";
import type { LibraryStore } from "../music-library/index.js";
import { systemSchedule, type Clock, type Logger, type Schedule } from "../ports/index.js";

export type PlaybackMethods = Pick<
  AppMethodHandlers,
  | "music.get"
  | "music.control"
  | "music.seek"
  | "music.setVolume"
  | "music.setMode"
  | "music.play"
  | "music.getQueue"
  | "music.queueAdd"
  | "music.queueMove"
  | "music.queueRemove"
  | "music.queueRestore"
  | "music.queueClear"
  | "music.queueSave"
  | "music.getPlaylists"
  | "music.getPlaylist"
  | "music.playlistCreate"
  | "music.playlistRename"
  | "music.playlistDelete"
  | "music.playlistRestore"
  | "music.playlistAdd"
  | "music.playlistRemove"
  | "music.playlistMove"
  | "music.playlistImport"
  | "music.playlistExport"
  | "music.exclude"
  | "music.getSettings"
  | "music.setSettings"
>;

export interface PlaybackTopics {
  "music.state": MusicStateView;
  "music.queue": MusicQueue;
  "music.playlists": { playlists: MusicPlaylist[] };
  "music.settings": MusicSettingsView;
}

export interface MusicPlaybackDeps {
  music: Music;
  library: LibraryStore;
  /** The library's tracks for these files, in order, for importing a playlist; null for one it doesn't have. */
  findFiles(files: readonly string[]): (TrackRef | null)[];
  /** A folder track's file on this computer, for exporting a playlist; null when it isn't there now. */
  fileOf(trackId: string): string | null;
  live: () => Pick<MusicLive, "history" | "problem" | "subscribe">;
  publish<T extends keyof PlaybackTopics>(topic: T, payload: PlaybackTopics[T]): void;
  /** Reads a playlist file the streamer chose; rejects when it can't. Tests pass their own. */
  readFile?: (file: string) => Promise<Uint8Array>;
  /** Writes a playlist where the streamer chose; rejects when it can't. Tests pass their own. */
  writeFile?: (file: string, text: string) => Promise<void>;
  clock: Clock;
  logger: Logger;
  schedule?: Schedule;
}

export interface MusicPlayback {
  readonly handlers: PlaybackMethods;
  /** After the player has started. Returns a function that stops publishing. */
  start(): () => void;
  /**
   * What is playing, as windows have it, and all the now-playing card (O-04) needs: the track with its
   * label and artwork (a "/music-art/" path or null), who asked for it, and whether viewers hear it.
   */
  state(): MusicStateView;
  queue(): MusicQueue;
  playlists(): { playlists: MusicPlaylist[] };
  settings(): MusicSettingsView;
  /** Called with the settings after each change to them, the card's included. Returns a function that stops it. */
  onSettingsChange(listener: (settings: MusicSettingsView) => void): () => void;
  /** Plex's playlists join the list (S-M05). Returns a function that takes them out. */
  addPlaylistSource(source: PlaylistSource): () => void;
  /** Every playlist by name, for rules, hotkeys and decks. Cheap. */
  playlistNames(): { id: string; name: string }[];
  /** Any playlist, a Plex one too. Returns why it would not play, or null. Throws `MusicError` when it can't. */
  playPlaylist(id: string, options?: PlayOptions): Promise<string | null>;
  /** Every track of a playlist, a Plex one too. Rejects with the reason when it can't be read. */
  playlistTracks(id: string): Promise<TrackRef[]>;
  /** How many of the streamer's own playlists a track is in (S-M15 "in 2 playlists"). */
  playlistsWith(track: MusicTrackKey): number;
  /**
   * Excludes a track, or puts it back (S-M18). It gives way to the next when it is the one playing.
   * Returns false when it was so already.
   */
  exclude(track: MusicTrackKey, on: boolean): boolean;
  /** For those who can't say which track they saw (a key, a deck, a rule): the one playing. Returns it, or why not in plain words. */
  excludeCurrent(): { track: MusicTrack } | { why: string };
  /** Files that turned out to be one song: where a playlist or the queue has the first track, it has the second now. By their ids. */
  replaceTracks(moves: ReadonlyMap<string, string>): void;
  /** Whether the streamer excluded it, for the player. */
  excluded(track: TrackRef): boolean;
  /** Why the library says a track can't play now, for the player; null when it can. */
  whyNot(track: TrackRef): string | null;
  /** The library's label for a track; null for one it no longer has. For the player. */
  label(track: TrackRef): MusicLabel | null;
}

/** A state is sent again when the track is this far from where windows think it is. */
const POSITION_SLACK_SEC = 1;
/** While a folder is being read the library changes several times a second; the playlists' counts wait for it. */
const PLAYLISTS_PAUSE_MS = 1000;
const GONE = "It is no longer in your library.";
/** The player's own words for it, so that a page, a deck and a rule all say the same. */
const EMPTY_PLAYLIST = "That playlist has no playable tracks yet.";
const NOT_YET = "The track has only just changed, so nothing was excluded. Press again to exclude the one playing now.";
/** A track this new, or still fading in, was not what a nameless press was about. */
const JUST_STARTED_MS = 2000;
const CHANGED = "That playlist has changed since you opened it. Try again.";
const TOO_LATE = "It was removed too long ago to put back.";
/** Deleted playlists that can still be put back. Of the queue it is as many as it holds, so all of it can be taken out at once. */
const UNDO_KEPT = 20;
const NO_PLAYLIST = "That playlist no longer exists.";

const inLibrary = (t: { provider: string }): boolean => t.provider === "local" || t.provider === "plex";
const plain = (err: unknown, fallback: string): string => (err instanceof Error && err.message ? err.message : fallback).slice(0, 300);

async function readPlaylistFile(file: string): Promise<Uint8Array> {
  const handle = await open(file, "r");
  try {
    if ((await handle.stat()).size > MAX_M3U_BYTES) throw new IpcMethodError("bad_request", "That file is too big to be a playlist.");
    return await handle.readFile();
  } finally {
    await handle.close();
  }
}

export function createMusicPlayback(deps: MusicPlaybackDeps): MusicPlayback {
  const { music, library, clock } = deps;
  const log = deps.logger.child("music-windows");
  const schedule = deps.schedule ?? systemSchedule;
  const readFile = deps.readFile ?? readPlaylistFile;
  const writeText = deps.writeFile ?? ((file: string, text: string) => writeFile(file, text, "utf8"));
  const sources = new Set<PlaylistSource>();
  /** The tracks of playlists kept elsewhere that have been read to the end, for counting; forgotten when they change. */
  const readThrough = new Map<string, TrackRef[]>();
  const reading = new Set<string>();

  // ---------------------------------------------------------------- rows

  /** A track the library doesn't have (any more): what the player remembers of it. */
  const fromMemory = (t: TrackRef, label: MusicTrack["label"], why: string | null): MusicTrack => ({
    provider: t.provider as MusicProviderId,
    id: t.id,
    source: t.source,
    title: t.metadata.title,
    artist: t.metadata.artist,
    album: t.metadata.album,
    albumId: null,
    artistId: null,
    durationMs: t.metadata.durationMs,
    artwork: t.metadata.artwork?.startsWith("/music-art/") && t.metadata.artwork.length <= 300 ? t.metadata.artwork : null,
    label,
    available: why === null,
    why,
    favourite: false,
    excluded: excluded(t),
  });

  function rows(tracks: readonly TrackRef[]): MusicTrack[] {
    const asked = tracks.filter(inLibrary);
    const found = new Map(library.rows(asked.map((t) => ({ provider: t.provider as MusicProviderId, id: t.id }))).map((row, i) => [keyOf(asked[i]!), row]));
    return tracks.map((t) => found.get(keyOf(t)) ?? fromMemory(t, "stream", GONE));
  }

  const excluded = (t: TrackRef): boolean => inLibrary(t) && library.excluded({ provider: t.provider as MusicProviderId, id: t.id });

  function whyNot(t: TrackRef): string | null {
    if (!inLibrary(t)) return null;
    const [row] = library.rows([{ provider: t.provider as MusicProviderId, id: t.id }]);
    return !row ? GONE : row.available ? null : (row.why ?? "It can't be played right now.");
  }

  /** Asked of the library for every track, Plex's included: each folder and Plex library has its own. */
  function label(t: TrackRef): MusicLabel | null {
    if (!inLibrary(t)) return "stream";
    const key = { provider: t.provider as MusicProviderId, id: t.id };
    // The library answers "stream" for a track it doesn't have, whatever it was labelled before it went.
    return library.rows([key])[0] ? library.label(key) : null;
  }

  // ---------------------------------------------------------------- what is playing

  /** The track playing, as a row. Asked of the library again only when the track or the library changes. */
  let currentRow: { key: string; row: MusicTrack } | null = null;
  /** The label it had when the library last knew it: it keeps it if its folder or library is taken out while it plays. */
  let currentLabel: { key: string; label: MusicLabel } | null = null;
  /** Whether the library has any music. Asked again only when the library changes. */
  let anyMusic: boolean | null = null;
  const hasMusic = (): boolean => (anyMusic ??= library.any());

  function currentTrack(s: MusicState): MusicTrack | null {
    const t = s.nowPlaying.track;
    if (!t) return null;
    if (s.outside) return fromMemory(t, s.outside.label, null);
    const key = keyOf(t);
    if (currentRow?.key !== key) {
      const known = label(t);
      if (known !== null) currentLabel = { key, label: known };
      const row = rows([t])[0]!;
      currentRow = { key, row: known === null && currentLabel?.key === key ? { ...row, label: currentLabel.label } : row };
    }
    return currentRow.row;
  }

  function state(): MusicStateView {
    const s = music.state();
    const now = s.nowPlaying;
    const { current } = s.saves;
    return {
      status: now.status,
      track: currentTrack(s),
      positionSec: Math.max(0, now.positionSec),
      durationSec: Math.max(0, now.durationSec),
      // One that follows on is named a little before it is heard: its first second is when it begins.
      at: Math.max(clock.now().getTime(), Math.round(now.startsAt ?? 0)),
      onStream: now.onStream && (s.playingFrom === "web" || s.clients.stream > 0),
      playingFrom: s.playingFrom,
      requestedBy: now.requestedBy,
      sendToStream: s.settings.sendToStream,
      streamVolume: s.settings.streamVolume,
      listenVolume: s.settings.listenVolume,
      shuffle: s.settings.shuffle,
      repeat: s.settings.repeat,
      ducked: s.ducked,
      playlist: s.playlist,
      queueCount: s.queueCount,
      saves: { current: current && { title: current.track.metadata.title.slice(0, 300), playing: current.playing }, again: s.saves.again },
      hasMusic: hasMusic(),
      problem: s.problem ?? deps.live().problem(),
    };
  }

  /** What happens when the queue runs out, in a sentence (S-M06). */
  function afterwards(s: MusicState): string {
    const t = s.nowPlaying.track;
    if (s.settings.repeat === "one" && !(t && excluded(t))) return "The track that's playing repeats until you turn repeat off.";
    if (s.settings.repeat === "all") return `When the queue runs out, ${s.from ?? "it"} starts again.`;
    switch (s.settings.afterQueue) {
      case "library":
        return "When the queue runs out, music carries on from your library.";
      case "stop":
        return "When the queue runs out, the music stops.";
    }
  }

  function queue(): MusicQueue {
    const s = music.state();
    const items = s.queue;
    const played = deps.live().history();
    const all = rows([...items.map((i) => i.track), ...played.map((p) => p.track)]);
    return {
      items: items.map((item, i) => ({ key: item.key, track: all[i]!, skipped: item.skipped })),
      from: s.from,
      afterwards: afterwards(s),
      played: played.map((p, i) => ({
        at: p.at,
        // The web player's tracks are not the library's: as they were heard, with the site's label then ("Do not stream" when it is not known).
        track: inLibrary(p.track) ? all[items.length + i]! : fromMemory(p.track, p.label ?? "listen-only", null),
        requestedBy: p.requestedBy,
        skippedWhy: p.skippedWhy,
      })),
    };
  }

  function settingsView(): MusicSettingsView {
    const s = music.state().settings;
    const own = Object.fromEntries(Object.keys(musicSettingsSchema.shape).map((key) => [key, s[key as keyof MusicSettingsView]]));
    return own as MusicSettingsView;
  }

  // ---------------------------------------------------------------- playlists

  const ownPlaylists = (): { id: string; name: string; tracks: TrackRef[] }[] =>
    music.state().playlists.map((p) => ({ id: p.id, name: p.name, tracks: p.tracks.map((t) => t.track) }));
  const own = (id: string) => music.state().playlists.find((p) => p.id === id);

  function elsewhere(id: string): { source: PlaylistSource; playlist: SourcePlaylist } | null {
    for (const source of sources) {
      if (!source.has(id)) continue;
      const playlist = source.list().find((p) => p.id === id);
      if (playlist) return { source, playlist };
    }
    return null;
  }

  const startsWithStream = (id: string): boolean => {
    const s = music.state().settings;
    return s.startWithStream && s.startPlaylist === id;
  };

  function playlistView(p: { id: string; name: string }, tracks: readonly TrackRef[], row: (t: TrackRef) => MusicTrack): MusicPlaylist {
    const found = tracks.map(row);
    return {
      id: p.id,
      name: p.name,
      provider: "local",
      count: found.length,
      durationMs: found.reduce((sum, t) => sum + t.durationMs, 0),
      from: [...new Set(found.map((t) => t.provider))]
        .slice(0, 4)
        .map((provider) => ({ provider, count: found.filter((t) => t.provider === provider).length })),
      notForStream: found.filter((t) => t.label === "listen-only").length,
      unavailable: found.filter((t) => !t.available).length,
      startsWithStream: startsWithStream(p.id),
      artwork: found.find((t) => t.artwork !== null)?.artwork ?? null,
    };
  }

  const sourceView = (source: PlaylistSource, p: SourcePlaylist, row: (t: TrackRef) => MusicTrack): MusicPlaylist => {
    return {
      // Counted once the playlist has been read: listing them does not say what is in them.
      ...playlistView(p, readThrough.get(p.id) ?? [], row),
      name: p.name.slice(0, MUSIC_LIMITS.playlistName),
      provider: source.provider,
      count: p.count,
      durationMs: p.durationMs,
      from: p.count > 0 ? [{ provider: source.provider, count: p.count }] : [],
    };
  };

  /** Rows for many lists at once: each track is asked for once. */
  function lookUp(lists: readonly (readonly TrackRef[])[]): (t: TrackRef) => MusicTrack {
    const each = new Map(lists.flat().map((t) => [keyOf(t), t]));
    const found = rows([...each.values()]);
    const byKey = new Map([...each.keys()].map((key, i) => [key, found[i]!]));
    return (t) => byKey.get(keyOf(t))!;
  }

  function playlists(): { playlists: MusicPlaylist[] } {
    const mine = ownPlaylists();
    const theirs = [...sources].flatMap((source) => source.list().map((p) => ({ source, p })));
    const row = lookUp([...mine.map((p) => p.tracks), ...theirs.map(({ p }) => readThrough.get(p.id) ?? [])]);
    return {
      playlists: [...mine.map((p) => playlistView(p, p.tracks, row)), ...theirs.map(({ source, p }) => sourceView(source, p, row))].slice(
        0,
        MUSIC_LIMITS.playlists * 2,
      ),
    };
  }

  /** Every track of a playlist kept elsewhere, up to what a playlist may hold. */
  async function allOf(source: PlaylistSource, id: string): Promise<TrackRef[]> {
    const tracks: TrackRef[] = [];
    // By place, not by how many came: a page leaves out entries that can't be read.
    for (let offset = 0; offset < MUSIC_LIMITS.playlistTracks; offset += MUSIC_LIMITS.page) {
      const page = await source.page(id, offset, MUSIC_LIMITS.page);
      tracks.push(...page.tracks.map((t) => t.track));
      if (offset + MUSIC_LIMITS.page >= page.playlist.count) break;
    }
    readThrough.set(id, tracks);
    dirty("music.playlists");
    return tracks;
  }

  /** Reads an opened playlist to its end, so its "not for the stream" and "can't play" counts are whole. */
  function count(source: PlaylistSource, id: string): void {
    if (readThrough.has(id) || reading.has(id)) return;
    reading.add(id);
    void allOf(source, id)
      .catch((err: unknown) => log.debug("A playlist could not be read to its end", { reason: String(err) }))
      .finally(() => reading.delete(id));
  }

  /** What is known of a source's playlists is out of date. */
  function forget(source: PlaylistSource): void {
    for (const id of [...readThrough.keys()]) if (source.has(id)) readThrough.delete(id);
  }

  /** `known`: its tracks, when they have just been asked for. */
  async function playPlaylist(id: string, options: PlayOptions = {}, known?: TrackRef[]): Promise<string | null> {
    const there = elsewhere(id);
    if (!there) return music.playPlaylist(id, options);
    const name = there.playlist.name.slice(0, MUSIC_LIMITS.playlistName);
    const tracks = known ?? (await allOf(there.source, id));
    if (tracks.length === 0) throw new MusicError("empty-playlist", EMPTY_PLAYLIST);
    const why = await music.playTracks(tracks, { ...options, from: name, playlist: { id, name } });
    // It goes round, as one of the streamer's own does.
    music.setRepeat("all");
    return why;
  }

  // ---------------------------------------------------------------- what a button acts on

  interface Chosen {
    tracks: TrackRef[];
    /** What the queue's heading says it came from; null for tracks picked one by one. */
    name: string | null;
  }

  async function chosen(selection: MusicSelection): Promise<Chosen> {
    if (selection.kind === "playlist") {
      const mine = own(selection.id);
      if (mine) return { tracks: mine.tracks.map((t) => t.track), name: mine.name };
      const there = elsewhere(selection.id);
      if (!there) throw new IpcMethodError("bad_request", NO_PLAYLIST);
      return { tracks: await allOf(there.source, selection.id), name: there.playlist.name };
    }
    const tracks = library.select(selection);
    return { tracks, name: nameOf(selection, tracks) };
  }

  function nameOf(selection: Exclude<MusicSelection, { kind: "playlist" }>, tracks: readonly TrackRef[]): string | null {
    const cut = (name: string | null | undefined): string | null => name?.slice(0, MUSIC_LIMITS.playlistName) || null;
    switch (selection.kind) {
      case "tracks":
        return null;
      case "album":
        return cut(tracks[0]?.metadata.album);
      case "artist":
        return cut(tracks[0]?.metadata.artist);
      case "folder":
        return cut(selection.path.split("/").at(-1));
      case "favourites":
        return "Favourites";
    }
  }

  const NOTHING = "There is no music in that yet.";

  /** Refusals come back as a plain answer, so the window can show them where the button is. */
  async function refusable<T>(work: () => Promise<T> | T): Promise<T> {
    try {
      return await work();
    } catch (err) {
      if (err instanceof IpcMethodError) throw err;
      if (err instanceof MusicError) throw new IpcMethodError(err.code === "not-started" ? "unavailable" : "bad_request", err.message);
      log.warn("A music request failed", { reason: String(err) });
      throw new IpcMethodError("unavailable", plain(err, "That did not work. Try again."));
    }
  }

  /** The entries a window saw at these places must still be there. */
  function unchanged(id: string, items: readonly { index: number; track: MusicTrackKey }[]): void {
    const tracks = own(id)?.tracks ?? [];
    if (items.some(({ index, track }) => !tracks[index] || keyOf(tracks[index].track) !== keyOf(track))) throw new IpcMethodError("bad_request", CHANGED);
  }

  /** A change to a playlist kept here, or to one kept elsewhere. */
  async function change(id: string, here: () => void, there: (source: PlaylistSource) => Promise<unknown>): Promise<null> {
    return refusable(async () => {
      if (own(id)) here();
      else {
        const found = elsewhere(id);
        if (!found) throw new IpcMethodError("bad_request", NO_PLAYLIST);
        await there(found.source);
        readThrough.delete(id);
        dirty("music.playlists");
      }
      return null;
    });
  }

  async function importFile(file: string): Promise<{ id: string; name: string; added: number; notFound: number }> {
    if (!/\.m3u8?$/i.test(file)) throw new IpcMethodError("bad_request", "Choose an M3U or M3U8 playlist file.");
    let bytes: Uint8Array;
    try {
      bytes = await readFile(file);
    } catch (err) {
      if (err instanceof IpcMethodError) throw err;
      throw new IpcMethodError("bad_request", "That file could not be read. Check it is still there, then try again.");
    }
    const read = readM3u(bytes, file);
    if (read.files.length === 0) throw new IpcMethodError("bad_request", "There are no tracks in that file.");
    const paths = read.files.filter((f) => f !== null);
    const found = deps.findFiles(paths).filter((t) => t !== null);
    if (found.length === 0) {
      throw new IpcMethodError(
        "bad_request",
        read.files.length === 1
          ? "The file in that playlist isn't in your library. Add its folder first, then import it again."
          : `None of the ${read.files.length} files in that playlist are in your library. Add their folder first, then import it again.`,
      );
    }
    const name = (read.name ?? path.basename(file).replace(/\.m3u8?$/i, "")).slice(0, MUSIC_LIMITS.playlistName);
    const { id, added } = music.createPlaylist(name, found);
    return { id, name: own(id)?.name ?? name, added, notFound: read.files.length - found.length };
  }

  async function exportFile(id: string, file: string): Promise<{ written: number; left: number }> {
    if (!/\.m3u8?$/i.test(file)) throw new IpcMethodError("bad_request", "Save it as an M3U or M3U8 file.");
    const { tracks, name } = await chosen({ kind: "playlist", id });
    const entries: M3uEntry[] = [];
    for (const t of rows(tracks)) {
      const at = t.provider === "local" ? deps.fileOf(t.id) : null;
      if (at) entries.push({ file: at, title: t.title, artist: t.artist, durationMs: t.durationMs });
    }
    if (entries.length === 0) {
      throw new IpcMethodError("bad_request", "An M3U file lists music files on this computer, and none of the tracks in this playlist has one there now.");
    }
    try {
      await writeText(file, writeM3u(name ?? "", entries));
    } catch (err) {
      log.warn("A playlist could not be exported", { reason: String(err) });
      throw new IpcMethodError("bad_request", "The file could not be saved there. Try another folder.");
    }
    return { written: entries.length, left: tracks.length - entries.length };
  }

  // ---------------------------------------------------------------- publishing

  const waiting = new Set<keyof PlaybackTopics>();
  let running = false;
  /** When the track playing began; null: before this start of ShowSteward. */
  let startedAt: number | null = null;
  const last = new Map<keyof PlaybackTopics, string>();
  let lastState: { key: string; view: MusicStateView } | null = null;
  let cancelPlaylists: (() => void) | null = null;

  /** Sends these topics once the work going on now is done, however many times they are asked for meanwhile. */
  function dirty(...topics: (keyof PlaybackTopics)[]): void {
    if (!running) return;
    const idle = waiting.size === 0;
    for (const t of topics) waiting.add(t);
    if (idle && waiting.size > 0) queueMicrotask(flush);
  }

  function flush(): void {
    const topics = [...waiting];
    waiting.clear();
    if (!running) return;
    for (const topic of topics) {
      try {
        if (topic === "music.state") publishState();
        else if (topic === "music.queue") publishIfNew(topic, queue());
        else if (topic === "music.playlists") publishIfNew(topic, playlists());
        else publishIfNew(topic, settingsView());
      } catch (err) {
        log.warn("Could not tell the windows about the music", { topic, reason: String(err) });
      }
    }
  }

  function publishIfNew<T extends Exclude<keyof PlaybackTopics, "music.state">>(topic: T, payload: PlaybackTopics[T]): void {
    const key = JSON.stringify(payload);
    if (last.get(topic) === key) return;
    last.set(topic, key);
    deps.publish(topic, payload);
  }

  /** Windows count on from the last position themselves, so it goes out only when they would be wrong. */
  function publishState(): void {
    const view = state();
    const key = JSON.stringify({ ...view, positionSec: 0, at: 0 });
    if (lastState?.key === key) {
      const was = lastState.view;
      const expected = was.positionSec + (was.status === "playing" ? (view.at - was.at) / 1000 : 0);
      const capped = view.durationSec > 0 ? Math.min(expected, view.durationSec) : expected;
      if (Math.abs(capped - view.positionSec) <= POSITION_SLACK_SEC) return;
    }
    lastState = { key, view };
    deps.publish("music.state", view);
  }

  function playlistsLater(): void {
    if (!running || cancelPlaylists) return;
    cancelPlaylists = schedule(() => {
      cancelPlaylists = null;
      dirty("music.playlists");
    }, PLAYLISTS_PAUSE_MS);
  }

  function start(): () => void {
    running = true;
    const offs = [
      music.subscribe((_, change) => {
        if (change === "position") return dirty("music.state");
        if (change === "playlists") return dirty("music.playlists", "music.queue");
        if (change === "settings") return dirty("music.state", "music.settings", "music.queue", "music.playlists");
        dirty("music.state", "music.queue");
      }),
      music.onEvent((event) => {
        if (event.type === "track-started") startedAt = music.state().nowPlaying.startsAt ?? clock.now().getTime();
      }),
      deps.live().subscribe(() => dirty("music.state", "music.queue")),
      library.onChange((changed) => {
        currentRow = null;
        anyMusic = null;
        if (changed.tracks) music.libraryChanged();
        else dirty("music.state", "music.queue");
        playlistsLater();
      }),
    ];
    return () => {
      running = false;
      cancelPlaylists?.();
      cancelPlaylists = null;
      for (const off of offs) off();
    };
  }

  // ---------------------------------------------------------------- undo

  /** `order`: what the queue, or the playlists, were in when it was taken out. */
  const queueRemoved = new Map<string, { track: TrackRef; requestedBy: string | null; order: readonly string[] }>();
  const deleted = new Map<string, { playlist: { id: string; name: string; tracks: TrackRef[] }; order: readonly string[]; startsStream: boolean }>();
  const queuePlaces = createPlaces((key) => queueRemoved.has(key));
  const playlistPlaces = createPlaces((id) => deleted.has(id));
  const queueKeys = (): string[] => music.state().queue.map((item) => item.key);
  const playlistIds = (): string[] => ownPlaylists().map((p) => p.id);
  function keep<T>(kept: Map<string, T>, id: string, was: T, most: number): void {
    kept.set(id, was);
    if (kept.size > most) kept.delete(kept.keys().next().value!);
  }

  // ---------------------------------------------------------------- excluding a track (S-M18)

  function exclude(track: MusicTrackKey, on: boolean): boolean {
    const changed = library.setExcluded({ tracks: [track], on }) > 0;
    // Not only once the library says so: the window that asked is looking.
    currentRow = null;
    dirty("music.state", "music.queue");
    music.exclusionChanged(track).catch((err: unknown) => log.warn("The music did not go on from an excluded track", { reason: String(err) }));
    return changed;
  }

  function excludeCurrent(): { track: MusicTrack } | { why: string } {
    const s = music.state();
    const { status, track } = s.nowPlaying;
    if (s.playingFrom === "web") return { why: "The web player has the sound, so there is no track of yours to exclude." };
    if (!track || (status !== "playing" && status !== "paused"))
      return { why: status === "loading" ? NOT_YET : "Nothing is playing, so there is nothing to exclude." };
    // Pressed twice, or for the one before.
    if (startedAt !== null && clock.now().getTime() - startedAt < JUST_STARTED_MS + s.settings.crossfadeSec * 500) return { why: NOT_YET };
    const row = currentTrack(s)!;
    if (!inLibrary(track) || !library.rows([row])[0]) return { why: `"${row.title}" is no longer in your library, so it can't be excluded.`.slice(0, 300) };
    exclude(row, true);
    return { track: row };
  }

  function replaceTracks(moves: ReadonlyMap<string, string>): void {
    const refs = new Map<string, TrackRef>();
    for (const [from, to] of moves) {
      const [ref] = library.select({ kind: "tracks", tracks: [{ provider: "local", id: to }] });
      if (ref) refs.set(keyOf({ provider: "local", id: from }), ref);
    }
    const now = (t: TrackRef): TrackRef => refs.get(keyOf(t)) ?? t;
    // What Undo would put back, too.
    for (const was of queueRemoved.values()) was.track = now(was.track);
    for (const { playlist } of deleted.values()) playlist.tracks = playlist.tracks.map(now);
    music.replaceTracks(refs);
  }

  // ---------------------------------------------------------------- the methods

  const handlers: PlaybackMethods = {
    "music.get": () => state(),
    "music.control": ({ action }) =>
      refusable(async () => {
        await music[action]();
        return null;
      }),
    "music.seek": ({ positionSec, track }) =>
      refusable(() => {
        music.seek(positionSec, track);
        return null;
      }),
    "music.setVolume": ({ output, fraction }) =>
      refusable(() => {
        music.setVolumeFraction(output, fraction);
        return null;
      }),
    "music.setMode": ({ shuffle, repeat, sendToStream }) =>
      refusable(() => {
        if (shuffle !== undefined) music.setShuffle(shuffle);
        if (repeat !== undefined) music.setRepeat(repeat);
        if (sendToStream !== undefined) music.setSendToStream(sendToStream);
        return null;
      }),
    "music.play": async ({ selection, startAt, shuffle }) => {
      try {
        const { tracks, name } = await chosen(selection);
        const [only] = tracks;
        if (!only && selection.kind === "playlist") return { ok: false, message: EMPTY_PLAYLIST };
        if (!only) return { ok: false, message: selection.kind === "tracks" ? `That track can't be played. ${GONE}` : NOTHING };
        const at = startAt ? tracks.findIndex((t) => keyOf(t) === keyOf(startAt)) : -1;
        const startIndex = at < 0 ? undefined : at;
        const why =
          selection.kind === "playlist"
            ? await playPlaylist(selection.id, { startIndex, shuffle }, tracks)
            : selection.kind === "tracks" && tracks.length === 1
              ? await music.playNow(only)
              : await music.playTracks(tracks, { startIndex, shuffle, from: name });
        if (why !== null) return { ok: false, message: why.slice(0, 300) };
        // Decision record 50: played by hand while live, it plays for the streamer only, and the player says so.
        const playing = music.state().nowPlaying.track;
        return { ok: true, message: playing && music.heldBack(playing) ? onlyYouHear(playing.metadata.title).slice(0, 300) : null };
      } catch (err) {
        if (err instanceof MusicError || err instanceof IpcMethodError) return { ok: false, message: err.message.slice(0, 300) };
        log.warn("Could not play what was chosen", { reason: String(err) });
        return { ok: false, message: plain(err, "That would not play. Try again.") };
      }
    },

    "music.getQueue": () => queue(),
    "music.queueAdd": ({ selection, next }) =>
      refusable(async () => {
        const { tracks } = await chosen(selection);
        if (tracks.length === 0) return { added: 0 };
        return { added: music.addToQueue(tracks, { next }) };
      }),
    "music.queueMove": ({ key, toIndex }) =>
      refusable(() => {
        music.moveInQueue(key, toIndex);
        return null;
      }),
    "music.queueRemove": ({ keys }) =>
      refusable(() => {
        const going = new Set(keys);
        const were = music.state().queue.filter((item) => going.has(item.key));
        const order = queuePlaces.order(queueKeys());
        music.removeFromQueue(keys);
        for (const { key, track, requestedBy } of were) keep(queueRemoved, key, { track, requestedBy, order }, MUSIC_LIMITS.queue);
        return null;
      }),
    "music.queueRestore": ({ keys }) =>
      refusable(() => {
        // One that had begun to play was never taken out, so it is not among them.
        const back = keys.flatMap((key) => {
          const was = queueRemoved.get(key);
          return was ? [{ key, ...was }] : [];
        });
        if (back.length === 0) throw new IpcMethodError("bad_request", TOO_LATE);
        for (const { key, track, requestedBy, order } of back) {
          const at = placeBack(queueKeys(), key, order);
          music.addToQueue([track], { next: true, requestedBy, key });
          queueRemoved.delete(key);
          music.moveInQueue(key, at);
        }
        return null;
      }),
    "music.queueClear": () =>
      refusable(() => {
        music.clearQueue();
        return null;
      }),
    "music.queueSave": ({ name }) => refusable(() => music.saveQueueAsPlaylist(name)),

    "music.getPlaylists": () => playlists(),
    "music.getPlaylist": ({ id, offset, limit }) =>
      refusable(async () => {
        const mine = own(id);
        if (mine) {
          const all = mine.tracks.map((t) => t.track);
          const row = lookUp([all]);
          return { playlist: playlistView(mine, all, row), tracks: all.slice(offset, offset + limit).map((t, i) => ({ index: offset + i, track: row(t) })) };
        }
        const there = elsewhere(id);
        if (!there) throw new IpcMethodError("bad_request", NO_PLAYLIST);
        const page = await there.source.page(id, offset, limit);
        const row = lookUp([page.tracks.map((t) => t.track), readThrough.get(id) ?? []]);
        count(there.source, id);
        return {
          playlist: sourceView(there.source, page.playlist, row),
          tracks: page.tracks.slice(0, limit).map(({ index, track }) => ({ index, track: row(track) })),
        };
      }),
    "music.playlistCreate": ({ name, selection }) => refusable(async () => music.createPlaylist(name, selection ? (await chosen(selection)).tracks : [])),
    "music.playlistRename": ({ id, name }) =>
      change(
        id,
        () => music.renamePlaylist(id, name),
        (s) => s.rename(id, name),
      ),
    "music.playlistDelete": async ({ id }) => {
      const startsStream = music.state().settings.startPlaylist === id;
      await change(
        id,
        () => {
          const playlist = ownPlaylists().find((p) => p.id === id)!;
          const order = playlistPlaces.order(playlistIds());
          music.deletePlaylist(id);
          keep(deleted, id, { playlist, order, startsStream }, UNDO_KEPT);
        },
        (s) => s.delete(id),
      );
      // The stream would start with a playlist that isn't there: back to carrying on from where it was.
      if (startsStream) music.setPreferences({ startPlaylist: null });
      return null;
    },
    "music.playlistRestore": ({ id }) =>
      refusable(() => {
        const was = deleted.get(id);
        if (!was) throw new IpcMethodError("bad_request", TOO_LATE);
        music.restorePlaylist(was.playlist, placeBack(playlistIds(), id, was.order));
        deleted.delete(id);
        // Unless another was chosen meanwhile.
        if (was.startsStream && music.state().settings.startPlaylist === null) music.setPreferences({ startPlaylist: id });
        return null;
      }),
    "music.playlistAdd": ({ id, selection }) =>
      refusable(async () => {
        const { tracks } = await chosen(selection);
        if (own(id)) return { added: music.addToPlaylist(id, tracks) };
        const there = elsewhere(id);
        if (!there) throw new IpcMethodError("bad_request", NO_PLAYLIST);
        const theirs = tracks.filter((t) => t.provider === there.source.provider);
        if (theirs.length === 0 && tracks.length > 0) throw new IpcMethodError("bad_request", "A playlist on your Plex server can only hold music from Plex.");
        const added = theirs.length === 0 ? 0 : await there.source.add(id, theirs);
        readThrough.delete(id);
        dirty("music.playlists");
        return { added };
      }),
    "music.playlistRemove": ({ id, items }) =>
      change(
        id,
        () => {
          unchanged(id, items);
          music.removeFromPlaylist(
            id,
            items.map((i) => i.index),
          );
        },
        (s) => s.remove(id, items),
      ),
    "music.playlistMove": ({ id, from, to, track }) =>
      change(
        id,
        () => {
          unchanged(id, [{ index: from, track }]);
          music.movePlaylistTrack(id, from, to);
        },
        (s) => s.move(id, from, to, track),
      ),
    "music.playlistImport": ({ path: file }) => refusable(() => importFile(file)),
    "music.playlistExport": ({ id, path: file }) => refusable(() => exportFile(id, file)),

    "music.exclude": ({ track, on }) =>
      refusable(() => {
        if (on && !library.rows([track])[0]) throw new IpcMethodError("bad_request", `That track can't be excluded. ${GONE}`);
        return { changed: exclude(track, on) };
      }),

    "music.getSettings": () => settingsView(),
    "music.setSettings": (settings) =>
      refusable(async () => {
        const before = settingsView();
        music.setPreferences(settings);
        try {
          await music.settingsSaved();
        } catch {
          music.setPreferences(Object.fromEntries(Object.keys(settings).map((key) => [key, before[key as keyof MusicSettingsView]])));
          throw new IpcMethodError("internal", "ShowSteward could not write its settings. Is the disk full?");
        }
        return settingsView();
      }),
  };

  return {
    handlers,
    start,
    state,
    queue,
    playlists,
    settings: settingsView,
    onSettingsChange(listener) {
      let told = JSON.stringify(settingsView());
      return music.subscribe((_, change) => {
        if (change !== "settings") return;
        const settings = settingsView();
        const now = JSON.stringify(settings);
        if (now === told) return;
        told = now;
        listener(settings);
      });
    },
    addPlaylistSource(source) {
      sources.add(source);
      const off = source.onChange(() => {
        forget(source);
        dirty("music.playlists");
      });
      dirty("music.playlists");
      return () => {
        off();
        forget(source);
        sources.delete(source);
        dirty("music.playlists");
      };
    },
    playlistNames: () => [
      ...music.state().playlists.map((p) => ({ id: p.id, name: p.name })),
      ...[...sources].flatMap((s) => s.list().map((p) => ({ id: p.id, name: p.name }))),
    ],
    playPlaylist: (id, options) => playPlaylist(id, options),
    playlistTracks: async (id) => (await chosen({ kind: "playlist", id })).tracks,
    playlistsWith: (track) => ownPlaylists().filter((p) => p.tracks.some((t) => keyOf(t) === keyOf(track))).length,
    exclude,
    excludeCurrent,
    replaceTracks,
    excluded,
    whyNot,
    label,
  };
}
