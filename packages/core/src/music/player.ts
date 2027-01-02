/**
 * The music player: V1's state machine (src/music.js) generalised to providers.
 *
 * It decides what plays; it never plays audio. Playback clients (the ShowSteward Music source in
 * OBS and the in-app Listen player) are told what to load and from where, and report back. The
 * behaviours ported from V1, and the deliberate changes, are listed at the top of
 * player.unit.test.ts.
 *
 * Moving parts:
 * - `current`: the track playing (or paused, or the last one after the music stopped).
 * - `queue`: up next. `played`: with repeat all, queue tracks already played this time round.
 * - `history`: for Previous. `walk`: the place in the library when music carries on after the queue.
 * - `seq`: one number per playing session of a track. Bumped whenever a track starts or is left,
 *   so a late report about an old track can never move the player on.
 * - `live`: while the stream is on, tracks labelled "Do not stream" are passed over (decision
 *   record 50). They stay in the queue and play after the stream. One the streamer picks by hand
 *   plays in Listen only.
 * - `outside`: the web player, while it has the sound. The queue waits and the controls go to it.
 */
import { randomUUID } from "node:crypto";
import { musicSettingsSchema, type MusicSettingsView as MusicPreferences } from "@showsteward/protocol";
import type { HealthStatus } from "../diagnostics/index.js";
import { steadyNow, systemSchedule, type Clock, type Logger, type Schedule } from "../ports/index.js";
import type { Settings } from "../settings/index.js";
import {
  AFTER_QUEUE,
  isVolumeFraction,
  MAX_PLAYLIST_NAME,
  MAX_PLAYLIST_TRACKS,
  MAX_PLAYLISTS,
  MAX_QUEUE,
  musicArea,
  musicSessionArea,
  parseTrack,
  REPEAT_MODES,
  type MusicSession,
  type MusicSettings,
  type StoredEntry,
  type StoredPlaylist,
} from "./area.js";
import { createRamp } from "./ramp.js";
import { moveItem, nextPass, shuffled, type Random } from "./shuffle.js";
import type {
  AfterQueue,
  IdleReason,
  MusicChange,
  MusicControl,
  MusicEvent,
  MusicProvider,
  MusicState,
  LibraryStanding,
  OutsidePlayer,
  OutsideState,
  Playable,
  PlaybackClient,
  PlaybackClientKind,
  PlaybackCommand,
  PlaybackConnection,
  PlaybackReport,
  PlaybackSound,
  PlayerStatus,
  QueueItem,
  RepeatMode,
  RightsLabel,
  TrackEndHow,
  TrackOrigin,
  TrackRef,
  VolumeOutput,
} from "./types.js";

/** Previous restarts the current track instead when it has played longer than this (V1). */
export const PREVIOUS_RESTARTS_AFTER_SEC = 4;
export const MAX_HISTORY = 30;
/**
 * With no crossfade, the next track is sent this long before the one playing ends, so the players have it loaded
 * and start it the moment that one ends (armCrossfade). Long enough for a track from Plex to load; short, as the
 * screens name the next track from then.
 */
export const FOLLOW_AHEAD_SEC = 1.5;
/** An address due to run out within this long is resolved again before it is handed to a client. */
export const EXPIRY_MARGIN_MS = 30_000;
/** While playing, the position is saved at most this often (and always on pause, seek and track change). */
export const POSITION_SAVE_INTERVAL_MS = 15_000;
export const BACKOFF_MAX_MS = 30_000;

/** Tracks that would not play, in a row, before the music stops. With fewer to try, each is tried once and then it stops. */
const MAX_FAILURES = 10;

/** Wait before trying the next track after `failures` in a row: none after the first, then 1 s, 2 s, 4 s ... up to 30 s. */
export function backoffDelayMs(failures: number): number {
  return failures <= 1 ? 0 : Math.min(BACKOFF_MAX_MS, 1000 * 2 ** (failures - 2));
}

/** Plain words for the streamer. */
export const REASONS = {
  notStarted: "Music is not ready yet.",
  nothingToPlay: "Nothing to play yet. Add some music to the queue first.",
  nothingToAdd: "None of those tracks can be added. Their music source may not be connected.",
  unknownPlaylist: "That playlist no longer exists.",
  emptyPlaylist: "That playlist has no playable tracks yet.",
  playlistFull: `A playlist can hold up to ${MAX_PLAYLIST_TRACKS} tracks.`,
  tooManyPlaylists: `ShowSteward can keep up to ${MAX_PLAYLISTS} playlists.`,
  noName: "Give the playlist a name.",
  nothingToSave: "The queue is empty, so there is nothing to save.",
  notConnected: "Its music source is not connected.",
  gone: "It is no longer available.",
  notForStream: 'It is labelled "Do not stream".',
  onlyNotForStream: 'Everything left to play is labelled "Do not stream", so the music has stopped while you\'re live.',
  excluded: "You excluded it.",
  allExcluded: "You excluded everything in that. Put a track back to play it.",
  onlyExcluded: "Everything left to play is excluded, so the music has stopped. Put a track back to hear it again.",
  onlyHeldOrExcluded: 'Everything left to play is excluded or labelled "Do not stream", so the music has stopped while you\'re live.',
  noneCanPlay: "Nothing left in the queue can play right now.",
  libraryAway: "Nothing in your library can play right now.",
  wouldNotLoad: "It would not load.",
  wouldNotPlay: "It would not play.",
  stoppedAfterFailures: "Several tracks in a row would not play, so the music has stopped. Check your music sources, then press play.",
  stoppedAfterFailure:
    "The last track tried would not play and nothing else can play now, so the music has stopped. Check your music sources, then press play.",
  badSource: "That is not a music source ShowSteward knows.",
} as const;

/** Said when the streamer plays one by hand while live (decision record 50). */
export const onlyYouHear = (title: string): string => `"${title}" is labelled "Do not stream", so only you hear it.`;

export type MusicErrorCode =
  "not-started" | "nothing-to-play" | "nothing-to-add" | "not-for-stream" | "excluded" | "unknown-playlist" | "empty-playlist" | "invalid";

/** The only error the player throws. The message is plain words for the streamer. */
export class MusicError extends Error {
  readonly code: MusicErrorCode;
  constructor(code: MusicErrorCode, message: string) {
    super(message);
    this.name = "MusicError";
    this.code = code;
  }
}

export interface MusicDeps {
  /** Must be open before start(), with `musicArea` and `musicSessionArea` registered. */
  settings: Settings;
  /** More can be added later with registerProvider. */
  providers?: readonly MusicProvider[];
  clock: Clock;
  logger: Logger;
  schedule?: Schedule;
  /** For shuffle. Math.random by default; tests pass seededRandom(n). */
  random?: Random;
  /** Ids for queue entries and playlists. crypto.randomUUID by default. */
  newId?: () => string;
  /**
   * The label that applies to a track: the library's (`LibraryStore.label`), or null for one the library
   * no longer has, which is never sent to the stream. "stream" for every track when left out.
   */
  label?: (track: TrackRef) => RightsLabel | null;
  /** Why the library says a track can't play now (its file has gone, Plex is offline), or null. */
  whyNot?: (track: TrackRef) => string | null;
  /** Whether the streamer excluded it (S-M18): passed over wherever it comes up by itself. No track is, when left out. */
  excluded?: (track: TrackRef) => boolean;
  /** The whole library in order, for carrying on when the queue runs out. Asked again after `libraryChanged`. */
  library: () => readonly TrackRef[];
  /** Each library track's label, whether it is excluded and why it can't play now, from one look at the index: for asking about all of them. */
  standing: () => readonly LibraryStanding[];
}

export interface PlayOptions {
  /** Start with this one of them. */
  startIndex?: number;
  /** In a random order (or not) this time. Left out: as the shuffle button is set. */
  shuffle?: boolean;
  /** The viewer who asked. Their music is never played for the streamer only: while live, "Do not stream" music is refused. */
  requestedBy?: string | null;
  /** Nobody picked it by hand (a rule, a viewer, the stream starting), so "Do not stream" music is not played while live. */
  auto?: boolean;
}

export interface Music {
  /** Loads the saved queue, playlists and current track. The music starts paused, as V1 did. */
  start(): void;
  /** Cancels timers and saves where playback is. */
  close(): Promise<void>;

  state(): MusicState;
  /** Called after every change, including position reports (about once a second while playing). */
  subscribe(listener: (state: MusicState, change: MusicChange) => void): () => void;
  onEvent(listener: (event: MusicEvent) => void): () => void;
  health(): HealthStatus;

  registerProvider(provider: MusicProvider): () => void;
  /**
   * The library changed (files added or removed, a label set): the library order is rebuilt on next
   * use, and the stream is told at once if it may no longer have the track playing, or now may.
   */
  libraryChanged(): void;
  /**
   * The streamer excluded this track, or put it back. One that is playing or paused gives way to the next, which
   * plays or waits as it did; any other track, and the web player, go on as they are.
   */
  exclusionChanged(track: Pick<TrackRef, "provider" | "id">): Promise<void>;
  /**
   * These tracks are others now (two files that turned out to be one song): they change wherever they are held.
   * By provider and id, joined as `trackKey` does.
   */
  replaceTracks(moves: ReadonlyMap<string, TrackRef>): void;
  /** The stream started or stopped. While on, "Do not stream" music is passed over. */
  setLive(live: boolean): void;
  /** Labelled "Do not stream" while the stream is on, so the queue passes over it. */
  heldBack(track: TrackRef): boolean;

  /**
   * Gives the sound to another player (the web player): the queue pauses and waits, and play, pause,
   * stop, next and previous go to it. Playing anything from the queue takes the sound back, pausing it first.
   */
  takeOver(source: OutsidePlayer): void;
  /**
   * The other player has finished. The queue carries on if it was playing before and the streamer has not paused
   * since, here or (`quiet`) on the other player's own page (decision 104).
   */
  giveBack(options?: { quiet?: boolean }): void;
  /** What the other player is doing changed (it started, stopped, or plays something else). */
  outsideChanged(): void;

  play(options?: { auto?: boolean }): Promise<void>;
  pause(): void;
  /** Fades the music out over `seconds`, then pauses it. Playing again starts at the full level. False, and nothing happens, when it is not on. */
  fadeOutAndPause(seconds: number): boolean;
  /** `fadeOutAndPause` is why the music is off: nobody has played, paused or stopped anything since. */
  pausedByFade(): boolean;
  toggle(): Promise<void>;
  /** It plays, or will once its song has loaded: a pause is what turns it round. */
  isPlaying(): boolean;
  /** Stops and rewinds the current track; clients unload it. Play starts it again from the start. */
  stop(): void;
  next(): Promise<void>;
  previous(): Promise<void>;
  /** `track`: the one the place is in. Nothing happens once another is playing. */
  seek(positionSec: number, track?: Pick<TrackRef, "provider" | "id">): void;
  /** Plays one track at once, leaving the queue alone. Returns why it would not play, or null. */
  playNow(track: TrackRef, options?: { requestedBy?: string | null; auto?: boolean }): Promise<string | null>;
  /** Replaces the queue with these tracks and plays them. `from` names what they are, for the queue's heading. Returns why the first would not play, or null. */
  playTracks(
    tracks: readonly TrackRef[],
    options?: PlayOptions & { from?: string | null; playlist?: { id: string; name: string } | null },
  ): Promise<string | null>;

  /** Returns how many went in: the queue holds up to 500. `key`: the one a single track had before it was taken out, for putting it back. */
  addToQueue(tracks: readonly TrackRef[], options?: { next?: boolean; requestedBy?: string | null; auto?: boolean; key?: string }): number;
  moveInQueue(key: string, toIndex: number): void;
  removeFromQueue(key: string | readonly string[]): void;
  clearQueue(): void;

  createPlaylist(name: string, tracks?: readonly TrackRef[]): { id: string; added: number };
  renamePlaylist(id: string, name: string): void;
  deletePlaylist(id: string): void;
  /** Puts back one that was deleted, as it was and at place `at`. Nothing happens when it is there. */
  restorePlaylist(playlist: { id: string; name: string; tracks: readonly TrackRef[] }, at: number): void;
  /** Returns how many were added; tracks already in the playlist are skipped. */
  addToPlaylist(id: string, tracks: readonly TrackRef[]): number;
  removeFromPlaylist(id: string, index: number | readonly number[]): void;
  movePlaylistTrack(id: string, from: number, to: number): void;
  /** Replaces the queue with the playlist and loops it (turns repeat all on, as V1). */
  playPlaylist(id: string, options?: PlayOptions): Promise<string | null>;
  /** Adds the playlist's tracks to the end of the queue. */
  queuePlaylist(id: string): void;
  /** The track that is playing, the queue, and (with repeat all) the tracks already played this time round, as the state's `saves` says. Refused when there are none. */
  saveQueueAsPlaylist(name: string): { id: string; added: number };

  /** `fraction`: from 0 (silent) to 1 (full). Refused outside that: 40 is not 40%, and must not come out as full volume. */
  setVolumeFraction(output: VolumeOutput, fraction: number): void;
  setShuffle(on: boolean): void;
  setRepeat(mode: RepeatMode): void;
  setAfterQueue(mode: AfterQueue): void;
  /** S-M01 "Send music to stream". */
  setSendToStream(on: boolean): void;
  /** S-M11 to S-M13. Only what is given changes. */
  setPreferences(change: Partial<Omit<MusicPreferences, "card">> & { card?: Partial<MusicPreferences["card"]> }): void;
  /** Resolves once the last change of settings is on the disk; rejects when it couldn't be written. */
  settingsSaved(): Promise<void>;
  /**
   * Lowers what viewers hear to `fraction` over `seconds`, for `by` (a rule's run). Never raises it, and the
   * lowest of several wins. Moving the Stream volume by hand ends them all.
   */
  lowerStream(fraction: number, seconds: number, by: string): void;
  /** Brings it back over `seconds`, as far as any others still lowering it allow. Left out `by`: all of them end. */
  raiseStream(seconds: number, by?: string): void;
  /** Whether `by` is lowering it; left out, whether anything is. */
  isLowered(by?: string): boolean;
  /** How loud viewers get it now, 0 to 1: the Stream volume, lowered by a rule, faded as the stream ends. Dipping under an alert isn't in it. */
  streamGain01(): number;
  /** Told each time that changes, also in the middle of a fade. */
  onStreamGain(listener: () => void): () => void;

  /** Connects a playback client and brings it up to date at once (resync). */
  attachClient(client: PlaybackClient): PlaybackConnection;
  /** Dip the music for an alert. Several can overlap; music comes back when each has been restored. */
  /** Turns the music down until `restore` with the same reason. The "lower the music" setting is for alerts: `always` lowers it whatever that says (a key held by hand, Read aloud with its own switch on). */
  duck(reason?: string, options?: { always?: boolean }): void;
  restore(reason?: string): void;
}

interface Entry {
  key: string;
  order: number;
  track: TrackRef;
  requestedBy: string | null;
  byHand: boolean;
  /** Passed over already this time round, so it is said once. */
  passed: boolean;
}

interface Current {
  entry: Entry;
  origin: TrackOrigin;
  /** null until resolved (e.g. after a restart). */
  playable: Playable | null;
  /** This track's address has already been resolved again once after an error. */
  retried: boolean;
  /** Left behind: moved on from, waiting for the next track, or the music ran out. */
  done: boolean;
  startedAt: number;
  /** With no crossfade: sent before the track before it ended, to begin the moment that one does (load's `follows`), until a player says it started. */
  follows?: true;
}

interface Attached {
  client: PlaybackClient;
  order: number;
  live: boolean;
  leader: boolean;
}

/** The library, in play order, for carrying on after the queue (V1's folder order). Everything up to `index` has played this time round. */
interface Walk {
  /** As the library listed it. */
  listed: TrackRef[];
  order: TrackRef[];
  /** The library track played last; -1 before the first. */
  index: number;
  shuffled: boolean;
}

/** The music stopped by itself, because what it was playing can't play now. */
interface Waiting {
  /** `gone`: it has been seen to be gone, so it has come back once it can play again. One that would not play may never have been. */
  tracks: { track: TrackRef; gone: boolean }[];
  /** Carry on when one is back: nobody has paused or stopped since. */
  resume: boolean;
}

/** How many library tracks are asked about one by one before the whole index is. */
const ASK_ONE_BY_ONE = 20;
/** A volume is saved once the slider has rested this long: it shares a file with every playlist. */
const VOLUME_REST_MS = 500;

const PROVIDER_ID = /^[a-z][a-z0-9-]{0,31}$/;
export const trackKey = (t: { provider: string; id: string }): string => `${t.provider}\u0000${t.id}`;
const sameTrack = (a: TrackRef, b: Pick<TrackRef, "provider" | "id">): boolean => a.provider === b.provider && a.id === b.id;
const finite = (n: unknown): n is number => typeof n === "number" && Number.isFinite(n);

export function createMusic(deps: MusicDeps): Music {
  const log = deps.logger.child("music");
  const schedule = deps.schedule ?? systemSchedule;
  const random = deps.random ?? Math.random;
  const newId = deps.newId ?? randomUUID;
  const nowMs = (): number => deps.clock.now().getTime();

  const providers = new Map<string, MusicProvider>();
  const clients = new Map<string, Attached>();
  const listeners = new Set<(state: MusicState, change: MusicChange) => void>();
  const eventListeners = new Set<(event: MusicEvent) => void>();
  /** Why the music is lowered now, and whether each reason heeds the setting. */
  const ducks = new Map<string, { always: boolean }>();

  let started = false;
  let queue: Entry[] = [];
  let played: Entry[] = [];
  let history: { entry: Entry; origin: TrackOrigin }[] = [];
  let current: Current | null = null;
  let playlistLabel: { id: string; name: string } | null = null;
  let playing = false;
  /** Whether the track now on its way starts playing. Pause and Play pressed while it loads change it. */
  let playWhenLoaded = true;
  let loading = false;
  /** The one on its way, once it has been picked. */
  let arriving: Entry | null = null;
  /** Clients have been told to load the current track. */
  let loaded = false;
  let seq = 0;
  let request = 0;
  let pos = { base: 0, at: 0 };
  let durationSec = 0;
  /** The entries that would not play, since one last did: none is picked again before one plays (`hasFailed`). */
  let failed: Entry[] = [];
  let waiting: Waiting | null = null;
  let problem: string | null = null;
  /** Something is wrong, rather than "nothing here may play while live". */
  let problemIsFault = false;
  /** `problem` says why nothing was left to play: it is worked out again when that may have changed. */
  let ranOut = false;
  let live = false;
  let fromLabel: string | null = null;
  let outside: { source: OutsidePlayer; resume: boolean } | null = null;
  /** The web player's last track that went into what has played (its site, title and artist), so each goes in once. */
  let outsideNoted: string | null = null;
  /** Whether the stream players were last given the current track. */
  let sentToStream = false;
  /** The music's own fade (the stream ending): 1 is the volume as set. */
  let fade = 1;
  /** Turned off by the fade, with nothing pressed since. "off" once the other player was seen to stop. */
  let faded: "fading" | "off" | null = null;
  /** The level each rule's run has lowered the Stream volume to. */
  const holds = new Map<string, number>();
  /** The Stream volume's level while it is lowered, or on its way back; null when it is as set. */
  let held: number | null = null;
  let cancelCrossfade: (() => void) | null = null;
  let lastOrder = 0;
  let firstOrder = 0;
  let attachCount = 0;
  let lastPositionSave = 0;
  let cancelBackoff: (() => void) | null = null;
  let walk: Walk | null = null;
  /** The library may have other tracks than when `walk` was made. */
  let walkStale = false;

  const fadeRamp = createRamp(schedule, steadyNow(deps.clock));
  const holdRamp = createRamp(schedule, steadyNow(deps.clock));

  for (const p of deps.providers ?? []) addProvider(p);

  // ---------- small helpers ----------

  function ensureStarted(): void {
    if (!started) throw new MusicError("not-started", REASONS.notStarted);
  }

  /** Volumes moved, and not saved yet. */
  let unsaved: Partial<Pick<MusicSettings, "streamVolume" | "listenVolume">> = {};
  let cancelVolumeSave: (() => void) | null = null;
  const prefs = (): MusicSettings => ({ ...deps.settings.get(musicArea), ...unsaved });

  let savingPrefs = false;
  let prefsSaved: Promise<void> = Promise.resolve();
  let stopPrefs: (() => void) | null = null;
  function savePrefs(change: (s: MusicSettings) => MusicSettings): void {
    const next = change(prefs());
    forgetVolumes();
    savingPrefs = true;
    try {
      prefsSaved = deps.settings.set(musicArea, next);
      prefsSaved.catch((err: unknown) => log.warn("Could not save music settings", { reason: String(err) }));
    } finally {
      savingPrefs = false;
    }
  }

  function forgetVolumes(): void {
    cancelVolumeSave?.();
    cancelVolumeSave = null;
    unsaved = {};
  }
  const saveVolumes = (): void => {
    if (cancelVolumeSave) savePrefs((s) => s);
  };

  /** The settings were replaced from outside (a profile, a backup): the players are told everything again. */
  function prefsReplaced(): void {
    if (savingPrefs) return;
    forgetVolumes();
    checkStream();
    sendVolumes();
    broadcast({ type: "duck", ducked: isDucked() });
    broadcast({ type: "card", cardMode: cardMode() });
    broadcast({ type: "sound", sound: sound() });
    notify("playlists");
    notify("settings");
  }

  function addProvider(p: MusicProvider): void {
    if (!PROVIDER_ID.test(p.id)) throw new MusicError("invalid", REASONS.badSource);
    if (providers.has(p.id)) throw new MusicError("invalid", `A music source called "${p.id}" is already connected.`);
    providers.set(p.id, p);
  }

  const playableProvider = (t: TrackRef): MusicProvider | null => {
    const p = providers.get(t.provider);
    return p && p.capabilities.playback === "full" ? p : null;
  };

  /** Why a track can't play now, in plain words; null when it can. */
  function whyNot(t: TrackRef): string | null {
    const p = playableProvider(t);
    if (!p) return REASONS.notConnected;
    try {
      const said = deps.whyNot?.(t) ?? null;
      if (said !== null) return said;
      return !p.available || p.available(t) ? null : REASONS.gone;
    } catch {
      return REASONS.gone;
    }
  }
  const isAvailable = (t: TrackRef): boolean => whyNot(t) === null;

  /** Only tracks that parse and come from a connected source ShowSteward can play. */
  const playableTracks = (tracks: readonly TrackRef[]): TrackRef[] =>
    tracks.map(parseTrack).filter((t): t is TrackRef => t !== null && playableProvider(t) !== null);

  /** The current track's label when the library last knew it: it plays on, labelled the same, if its folder or library is taken out. */
  let lastLabel: { key: string; label: RightsLabel } | null = null;
  function labelOf(t: TrackRef): RightsLabel | null {
    if (!deps.label) return "stream";
    const key = trackKey(t);
    const label = deps.label(t);
    if (label !== null) {
      if (current && trackKey(current.entry.track) === key) lastLabel = { key, label };
      return label;
    }
    return lastLabel?.key === key ? lastLabel.label : null;
  }

  /** Whether viewers may be sent this track: labelled for it, with "Send music to stream" on. */
  const onStream = (t: TrackRef): boolean => prefs().sendToStream && labelOf(t) === "stream";

  /** Kept from playing now only because the stream is on. */
  const heldBack = (t: TrackRef): boolean => live && labelOf(t) === "listen-only";

  const isExcluded = (t: TrackRef): boolean => deps.excluded?.(t) ?? false;

  /**
   * Why the queue passes over an entry now, or null when it can play. One picked by hand plays whatever this
   * says, that once: a track excluded is passed over here even so, or it would come round again.
   */
  const passReason = (e: Pick<Entry, "track" | "byHand">): string | null => {
    if (!e.byHand && heldBack(e.track)) return REASONS.notForStream;
    return isExcluded(e.track) ? REASONS.excluded : whyNot(e.track);
  };

  const hasFailed = (t: TrackRef): boolean => failed.some((e) => sameTrack(e.track, t));

  const makeEntry = (track: TrackRef, order = ++lastOrder, more: { requestedBy?: string | null; byHand?: boolean } = {}): Entry => ({
    key: newId(),
    order,
    track,
    requestedBy: more.requestedBy ?? null,
    byHand: more.byHand ?? false,
    passed: false,
  });
  const asked = (e: Entry): { requestedBy?: string } => (e.requestedBy === null ? {} : { requestedBy: e.requestedBy });

  function positionNow(): number {
    if (!current) return 0;
    let p = pos.base;
    // A track that follows on (`follows`) counts from when the one before it ends.
    if (playing && loaded && !loading && !current.done) p += Math.max(0, nowMs() - pos.at) / 1000;
    return durationSec > 0 ? Math.min(p, durationSec) : p;
  }

  function setPosition(sec: number): void {
    pos = { base: Math.max(0, sec), at: nowMs() };
  }

  /** What is left to hear of the playing track, in milliseconds. One that follows on has the end of the track before it to wait for first. */
  const leftMs = (): number => Math.max(0, pos.at - nowMs()) + Math.max(0, durationSec - positionNow()) * 1000;

  const expiringSoon = (p: Playable): boolean => p.expiresAt !== undefined && p.expiresAt - nowMs() < EXPIRY_MARGIN_MS;

  function status(): PlayerStatus {
    if (loading) return "loading";
    if (!current) return "idle";
    if (!loaded || current.done) return "stopped";
    return playing ? "playing" : "paused";
  }

  function emit(event: MusicEvent): void {
    for (const listener of [...eventListeners]) {
      try {
        listener(event);
      } catch (err) {
        log.warn("A music event listener failed", { reason: String(err) });
      }
    }
  }

  /** `change`: the most that changed. "queue" includes what is playing. */
  function notify(change: MusicChange = "now"): void {
    armCrossfade();
    if (listeners.size === 0) return;
    const snapshot = view();
    for (const listener of [...listeners]) {
      try {
        listener(snapshot, change);
      } catch (err) {
        log.warn("A music state listener failed", { reason: String(err) });
      }
    }
  }

  function queueChanged(): void {
    persistSession();
    emit({ type: "queue-changed" });
  }

  function persistSession(): void {
    if (!started) return;
    lastPositionSave = nowMs();
    const stored = (e: Entry): StoredEntry => ({ key: e.key, order: e.order, track: e.track, ...asked(e), ...(e.byHand ? { byHand: true } : {}) });
    const session: MusicSession = {
      queue: queue.map(stored),
      played: played.map(stored),
      current: current ? { entry: stored(current.entry), origin: current.origin, positionSec: current.done ? 0 : positionNow() } : null,
      playlist: playlistLabel,
      from: fromLabel,
    };
    deps.settings.set(musicSessionArea, session).catch((err: unknown) => log.warn("Could not save the music queue", { reason: String(err) }));
  }

  function clearBackoff(): void {
    cancelBackoff?.();
    cancelBackoff = null;
  }

  // ---------- playback clients ----------

  const volumeFor = (kind: PlaybackClientKind): number => fade * (kind === "stream" ? (held ?? prefs().streamVolume) : prefs().listenVolume);
  const cardMode = (): "always" | "change" => (prefs().card.always ? "always" : "change");
  const sound = (): PlaybackSound => {
    const { crossfadeSec, levelling, duckBy, duckFadeSec } = prefs();
    return { crossfadeSec, levelling, duckBy, duckFadeSec };
  };
  const isDucked = (): boolean => [...ducks.values()].some((d) => d.always || prefs().duck);
  const liveClients = (): Attached[] => [...clients.values()].filter((a) => a.live).sort((x, y) => x.order - y.order);
  const carriesAudio = (c: PlaybackCommand): boolean => c.type === "load" || c.type === "play" || c.type === "pause" || c.type === "seek";

  /**
   * The one place commands leave the core. A track labelled "Do not stream", or any track with
   * "Send music to stream" off, never reaches a stream client, whatever path built the command.
   */
  function deliver(a: Attached, command: PlaybackCommand): void {
    if (!a.live) return;
    if (a.client.kind === "stream" && carriesAudio(command) && !(current && onStream(current.entry.track))) return;
    try {
      a.client.send(command);
    } catch (err) {
      log.warn("Could not reach a music player", { client: a.client.id, reason: String(err) });
    }
  }

  /** Only one client's reports count. A stream client leads when it can play the track; otherwise Listen. */
  function electLeader(tell?: Attached): void {
    const live = liveClients();
    const streamOk = !current || onStream(current.entry.track);
    const leader = (streamOk ? live.find((a) => a.client.kind === "stream") : undefined) ?? live.find((a) => a.client.kind === "listen") ?? null;
    for (const a of live) {
      const isLeader = a === leader;
      if (a.leader !== isLeader || a === tell) {
        a.leader = isLeader;
        deliver(a, { type: "role", leader: isLeader });
      }
    }
  }

  function idleFor(a: Attached, reason: IdleReason): PlaybackCommand {
    return { type: "idle", reason, volume: volumeFor(a.client.kind), ducked: isDucked(), cardMode: cardMode(), sound: sound() };
  }

  function loadFor(a: Attached, c: Current, playable: Playable): PlaybackCommand {
    const m = c.entry.track.metadata;
    return {
      type: "load",
      seq,
      url: playable.url,
      track: { title: m.title, artist: m.artist, album: m.album, artwork: m.artwork, durationSec },
      positionSec: positionNow(),
      playing,
      volume: volumeFor(a.client.kind),
      ducked: isDucked(),
      cardMode: cardMode(),
      sound: sound(),
      ...(playable.gainDb === undefined ? {} : { gainDb: playable.gainDb }),
      ...(c.follows ? { follows: true } : {}),
    };
  }

  /** The full picture for one client: what V1 called resync. One load at the live position, or idle. */
  function syncClient(a: Attached): void {
    const c = current;
    if (loading || !c || !loaded || c.done || !c.playable) {
      deliver(a, idleFor(a, loading ? "loading" : c ? "stopped" : "nothing"));
      return;
    }
    if (a.client.kind === "stream" && !onStream(c.entry.track)) {
      deliver(a, idleFor(a, "listen-only"));
      return;
    }
    if (!expiringSoon(c.playable)) {
      deliver(a, loadFor(a, c, c.playable));
      return;
    }
    // The address has run out: get a fresh one for this client; the others keep what they have.
    const at = seq;
    const provider = playableProvider(c.entry.track);
    if (!provider) {
      deliver(a, loadFor(a, c, c.playable));
      return;
    }
    provider.resolve(c.entry.track).then(
      (fresh) => {
        if (seq !== at || current !== c) return syncClient(a);
        c.playable = fresh;
        deliver(a, loadFor(a, c, fresh));
      },
      // Send the old one: if it fails, the error report re-resolves once.
      () => (seq === at && current === c ? deliver(a, loadFor(a, c, c.playable as Playable)) : syncClient(a)),
    );
  }

  const syncAll = (): void => {
    sentToStream = current !== null && onStream(current.entry.track);
    liveClients().forEach(syncClient);
  };
  const gainListeners = new Set<() => void>();
  const tellGain = (): void => {
    for (const listener of [...gainListeners]) listener();
  };
  const sendVolumes = (): void => {
    liveClients().forEach((a) => deliver(a, { type: "volume", volume: volumeFor(a.client.kind) }));
    tellGain();
  };

  /** A label or "Send music to stream" changed: only stream players are affected, and Listen carries on without a reload. */
  function checkStream(): void {
    const now = current !== null && onStream(current.entry.track);
    if (now === sentToStream) return;
    sentToStream = now;
    electLeader();
    for (const a of liveClients()) if (a.client.kind === "stream") syncClient(a);
  }

  /** The music is wanted again: ends a fade-out, and brings the level back. */
  function wake(): void {
    fadeRamp.cancel();
    if (fade === 1) return;
    fade = 1;
    sendVolumes();
  }
  const broadcast = (command: PlaybackCommand): void => liveClients().forEach((a) => deliver(a, command));

  function attachClient(client: PlaybackClient): PlaybackConnection {
    if (client.kind !== "stream" && client.kind !== "listen") throw new MusicError("invalid", "Unknown kind of music player.");
    const prior = clients.get(client.id);
    if (prior) prior.live = false; // a reconnect replaces the old connection: its reports are ignored from now on
    const a: Attached = { client, order: ++attachCount, live: true, leader: false };
    clients.set(client.id, a);
    electLeader(a);
    syncClient(a);
    notify();
    return {
      report: (report) => {
        if (a.live) onReport(a, report);
      },
      detach: () => {
        if (!a.live) return;
        a.live = false;
        if (clients.get(client.id) === a) clients.delete(client.id);
        electLeader();
        notify();
      },
    };
  }

  function onReport(a: Attached, r: PlaybackReport): void {
    // Only the leader's reports count, and only about the track playing now.
    if (!a.leader || !current || current.done || !loaded || loading || r.seq !== seq) return;
    switch (r.type) {
      case "started":
        if (finite(r.positionSec)) setPosition(r.positionSec);
        delete current.follows; // it has begun: a player that joins now starts it at once
        notify();
        return;
      case "position":
        if (finite(r.positionSec)) setPosition(r.positionSec);
        if (finite(r.durationSec) && r.durationSec > 0) durationSec = r.durationSec;
        if (nowMs() - lastPositionSave >= POSITION_SAVE_INTERVAL_MS) persistSession();
        notify("position");
        return;
      case "ended":
        failed = [];
        void advance("finished");
        return;
      case "error":
        onPlayError(r.detail);
        return;
    }
  }

  // ---------- moving between tracks ----------

  /** Leaves the current track: into history, and (repeat all, from the queue) into this time round's played list. */
  function retire(how: TrackEndHow): void {
    const c = current;
    if (!c || c.done) return;
    c.done = true;
    seq += 1; // reports about it are now late
    loaded = false;
    history.push({ entry: c.entry, origin: c.origin });
    if (history.length > MAX_HISTORY) history.shift();
    if (prefs().repeat === "all" && c.origin === "queue" && !played.includes(c.entry)) played.push(c.entry);
    emit({ type: "track-ended", track: c.entry.track, how, startedAt: c.startedAt, ...asked(c.entry) });
  }

  async function resolveTrack(t: TrackRef): Promise<Playable> {
    const p = playableProvider(t);
    const why = whyNot(t);
    if (!p || why !== null) throw new Error(why ?? REASONS.notConnected);
    const playable = await p.resolve(t);
    if (!playable || typeof playable.url !== "string" || playable.url === "") throw new Error(REASONS.wouldNotLoad);
    return playable;
  }

  function skipReason(t: TrackRef, err: unknown, fallback: string): string {
    const said = err instanceof Error && err.message && err.message.length <= 300 ? err.message : fallback;
    return `"${t.metadata.title}" was skipped. ${said}`;
  }

  interface BeginOptions {
    positionSec?: number;
    /** Resolving the current track again (its address ran out): same track, new session. */
    again?: boolean;
    retried?: boolean;
    playing?: boolean;
    /** With no crossfade: the track before it is heard until then (milliseconds since the epoch), and this one follows on. */
    endsAt?: number;
  }

  /** Returns why it would not play; null when it plays, or when something newer was picked meanwhile. */
  async function begin(entry: Entry, origin: TrackOrigin, options: BeginOptions = {}): Promise<string | null> {
    clearBackoff();
    const ticket = ++request;
    const wasExcluded = isExcluded(entry.track);
    loading = true;
    arriving = entry;
    playWhenLoaded = options.playing ?? true;
    notify();
    let playable: Playable;
    try {
      playable = await resolveTrack(entry.track);
    } catch (err) {
      if (ticket !== request) {
        if (!options.again) putBack(entry, origin);
        return null;
      }
      loading = false;
      if (options.again) retire("failed");
      const reason = skipReason(entry.track, err, REASONS.wouldNotLoad);
      if (current && !current.done && loaded) {
        // A track picked by hand would not load, but the one playing is fine: say so and carry on with it.
        log.warn("A chosen track would not load", { provider: entry.track.provider, reason });
        emit({ type: "track-failed", track: entry.track, reason, ...asked(entry) });
        notify();
        return reason;
      }
      await fail(entry, origin, reason);
      return reason;
    }
    if (ticket !== request) {
      if (!options.again) putBack(entry, origin); // something newer was picked, or the music stopped, meanwhile
      return null;
    }
    if (!wasExcluded && isExcluded(entry.track)) {
      // Excluded while it loaded. What is heard carries on, or else the next one is tried.
      loading = false;
      putBack(entry, origin);
      if (current && !current.done && loaded) notify();
      else await advance("skipped");
      return null;
    }

    if (current && !current.done && !options.again) retire("skipped");
    played = played.filter((e) => e !== entry);
    entry.passed = false;
    // Still on its way while the one before it plays: it begins, and is counted, from when that one ends.
    const endsAt = options.endsAt !== undefined && options.endsAt > nowMs() && playWhenLoaded && !options.again ? options.endsAt : null;
    const startedAt = options.again && current ? current.startedAt : (endsAt ?? nowMs());
    current = { entry, origin, playable, retried: options.retried ?? false, done: false, startedAt, ...(endsAt === null ? {} : { follows: true as const }) };
    seq += 1;
    loading = false;
    loaded = true;
    playing = playWhenLoaded;
    durationSec = entry.track.metadata.durationMs / 1000;
    setPosition(options.positionSec ?? 0);
    if (endsAt !== null) pos = { base: 0, at: endsAt };
    electLeader();
    syncAll();
    persistSession();
    if (!options.again) announceStart(entry);
    notify("queue");
    return null;
  }

  function announceStart(entry: Entry): void {
    // The web player playing the same song again after this is a new play.
    outsideNoted = null;
    emit({ type: "track-started", track: entry.track, onStream: onStream(entry.track), ...asked(entry) });
  }

  /** A track that lost a race with a newer pick, or with Stop, goes back to where it came from, so it is not lost. */
  function putBack(entry: Entry, origin: TrackOrigin): void {
    if (origin === "queue" && !queue.includes(entry)) queue.unshift(entry);
    const at = walk?.order[walk.index];
    if (origin === "library" && walk && at && sameTrack(at, entry.track)) walk.index -= 1;
  }

  /** `playWhenLoaded` says whether the one tried after it starts playing. */
  async function fail(entry: Entry, origin: TrackOrigin, reason: string): Promise<void> {
    failed.push(entry);
    const failures = failed.length;
    log.warn("Skipped a track that would not play", { provider: entry.track.provider, reason, failuresInARow: failures });
    emit({ type: "track-failed", track: entry.track, reason, ...asked(entry) });
    if (prefs().repeat === "all" && origin === "queue" && !played.includes(entry)) played.push(entry);
    if (failures >= MAX_FAILURES) {
      sayWouldNotPlay([], playWhenLoaded && faded === null);
      halt(problem);
      return;
    }
    // With nothing left to try, that is said at once.
    const delay = canCarryOn() ? backoffDelayMs(failures) : 0;
    if (delay === 0) return advance("failed");
    loading = true;
    notify();
    cancelBackoff = schedule(() => {
      cancelBackoff = null;
      void advance("failed");
    }, delay);
  }

  /** The music stops because what it tried would not play. `gone`: what else there is and can't play now, which is waited for too. */
  function sayWouldNotPlay(gone: readonly TrackRef[], resume: boolean): void {
    problem = failed.length === 1 ? REASONS.stoppedAfterFailure : REASONS.stoppedAfterFailures;
    problemIsFault = true;
    ranOut = false;
    waiting = {
      tracks: [...failed.map(({ track }) => ({ track, gone: !isAvailable(track) })), ...gone.map((track) => ({ track, gone: true }))],
      resume,
    };
    log.warn("The tracks tried would not play; music stopped", { failuresInARow: failed.length });
  }

  function onPlayError(detail: string | undefined): void {
    const c = current as Current;
    log.info("A music player could not play a track", { provider: c.entry.track.provider, detail: detail?.slice(0, 200) });
    // Signed addresses run out; one fresh address usually fixes it (V1). Carry on from the same place.
    if (c.playable?.expiresAt !== undefined && !c.retried) {
      void begin(c.entry, c.origin, { again: true, retried: true, positionSec: positionNow(), playing });
      return;
    }
    retire("failed");
    playWhenLoaded = playing;
    void fail(c.entry, c.origin, skipReason(c.entry.track, null, REASONS.wouldNotPlay));
  }

  /** Music stops: clients unload, the last track stays on show. */
  function halt(reason: string | null): void {
    clearBackoff();
    request += 1; // drop any resolve in flight
    loading = false;
    playing = false;
    loaded = false;
    syncAll(); // each client goes idle
    persistSession();
    emit({ type: "stopped", reason });
    notify("queue");
  }

  /** Another time round. Entries passed over this time, which the queue still holds, join in again. */
  function startNewPass(): void {
    const last = history.at(-1)?.entry;
    const all = [...queue, ...played];
    for (const e of all) e.passed = false;
    queue = prefs().shuffle ? nextPass(all, random, (e) => e === last) : all.sort((x, y) => x.order - y.order);
    played = [];
  }

  /**
   * The library in play order. Music added since joins what is left of this time round, and music taken out
   * leaves it; the place stays. Shuffle turned on or off since makes a new order, from the track at the place.
   */
  function libraryWalk(): Walk {
    const shuffle = prefs().shuffle;
    if (!walk) {
      walk = { listed: listLibrary(), order: [], index: -1, shuffled: shuffle };
      const keep = current?.origin === "library" || current?.origin === "direct" ? current.entry.track : null;
      reorderWalk(walk, keep);
    } else if (walkStale) refreshWalk(walk);
    walkStale = false;
    if (walk.shuffled !== shuffle) {
      walk.shuffled = shuffle;
      reorderWalk(walk, walk.order[walk.index] ?? null);
    }
    return walk;
  }

  function listLibrary(): TrackRef[] {
    const listed = new Map<string, TrackRef>();
    for (const t of deps.library()) if (playableProvider(t) && !listed.has(trackKey(t))) listed.set(trackKey(t), t);
    return [...listed.values()];
  }

  /** V1's rebuildOrder: shuffle (or not), with `keep` as the place to carry on from. */
  function reorderWalk(w: Walk, keep: TrackRef | null): void {
    const order = w.shuffled ? shuffled(w.listed, random) : [...w.listed];
    let at = keep ? order.findIndex((t) => sameTrack(t, keep)) : -1;
    if (at > 0 && w.shuffled) {
      order.unshift(...order.splice(at, 1));
      at = 0;
    }
    w.order = order;
    w.index = at;
  }

  function refreshWalk(w: Walk): void {
    w.listed = listLibrary();
    const fresh = new Map(w.listed.map((t) => [trackKey(t), t]));
    const still = (tracks: TrackRef[]): TrackRef[] => tracks.flatMap((t) => fresh.get(trackKey(t)) ?? []);
    const done = still(w.order.slice(0, w.index + 1));
    const last = done.at(-1);
    if (!w.shuffled) {
      w.order = w.listed;
      w.index = last ? w.order.indexOf(last) : -1;
      return;
    }
    const left = still(w.order.slice(w.index + 1));
    const known = new Set([...done, ...left]);
    const added = w.listed.filter((t) => !known.has(t));
    w.order = [...done, ...(added.length > 0 ? shuffled([...left, ...added], random) : left)];
    w.index = done.length - 1;
  }

  /** A library track picked by hand is where the library carries on from (V1). With shuffle, nothing is passed over to get there. */
  function moveWalkTo(t: TrackRef): void {
    const w = libraryWalk();
    const at = w.order.findIndex((x) => sameTrack(x, t));
    if (at < 0) return;
    if (!w.shuffled) {
      w.index = at;
      return;
    }
    const [picked] = w.order.splice(at, 1);
    if (at > w.index) w.index += 1;
    w.order.splice(w.index, 0, picked as TrackRef);
  }

  /** For asking about the whole library: its labels, what is excluded and what can't play, from one look at the index. */
  function lookAtLibrary(): Record<"away" | "held" | "excluded", (t: TrackRef) => boolean> {
    const all = new Map(deps.standing().map((s) => [trackKey(s), s]));
    return {
      away: (t) => !playableProvider(t) || (all.get(trackKey(t))?.why ?? null) !== null || !all.has(trackKey(t)),
      held: (t) => live && all.get(trackKey(t))?.label === "listen-only",
      excluded: (t) => all.get(trackKey(t))?.excluded ?? false,
    };
  }

  /** Whether a library track can play now, for asking until one can. */
  function libraryTest(): (t: TrackRef) => boolean {
    let no = 0;
    let look: ReturnType<typeof lookAtLibrary> | null = null;
    return (t) => {
      if (no >= ASK_ONE_BY_ONE) {
        look ??= lookAtLibrary();
        if (look.away(t) || look.held(t) || look.excluded(t)) return false;
      }
      const yes = !hasFailed(t) && passReason({ track: t, byHand: false }) === null;
      if (!yes) no += 1;
      return yes;
    };
  }

  /** The next library track that can play now. Each is tried once at most, so a library where nothing can play comes to an end. */
  function nextFromLibrary(): TrackRef | null {
    const w = libraryWalk();
    const canPlay = libraryTest();
    // From the queue it may come next here as well: shuffled, it isn't heard twice in a row unless there is nothing else.
    const heard = w.shuffled ? history.at(-1)?.entry.track : undefined;
    let again: TrackRef | null = null;
    for (let tried = 0; tried < w.order.length; tried += 1) {
      let index = w.index + 1;
      if (index >= w.order.length) {
        const last = w.order[w.index];
        if (w.shuffled) w.order = nextPass(w.order, random, (t) => last !== undefined && sameTrack(t, last));
        index = 0;
      }
      w.index = index;
      const t = w.order[index] as TrackRef;
      if (!canPlay(t)) continue;
      if (!heard || !sameTrack(t, heard)) return t;
      again = t;
    }
    if (again) w.index = w.order.indexOf(again);
    return again;
  }

  /** Takes the first entry that can play now. The ones before it stay, and are said to be passed over once each. */
  function takeFromQueue(): Entry | null {
    for (const [i, e] of queue.entries()) {
      if (hasFailed(e.track)) continue;
      const why = passReason(e);
      if (why === null) {
        queue.splice(i, 1);
        return e;
      }
      // An excluded one is no news: the streamer said so, and the queue shows it.
      if (e.passed || why === REASONS.excluded) continue;
      e.passed = true;
      emit({ type: "track-passed", track: e.track, why, ...asked(e) });
    }
    return null;
  }

  /** Whether anything can play after the current track, without moving on to it. */
  function canCarryOn(): boolean {
    const plays = (e: Entry): boolean => !hasFailed(e.track) && passReason(e) === null;
    if (queue.some(plays)) return true;
    const round = current?.origin === "queue" ? [current.entry, ...played] : played;
    if (prefs().repeat === "all" && round.some(plays)) return true;
    return goesToLibrary() && libraryWalk().order.some(libraryTest());
  }

  /** The library carries on after the queue. Not with repeat all, when only what would not play keeps the queue from coming round again. */
  function goesToLibrary(): boolean {
    const { repeat, afterQueue } = prefs();
    return afterQueue !== "stop" && !(repeat === "all" && [...queue, ...played].some((e) => hasFailed(e.track) && passReason(e) === null));
  }

  /** Repeat one, on a track that may play again. */
  const repeats = (c: Current): boolean => prefs().repeat === "one" && !isExcluded(c.entry.track);

  /**
   * Crossfade: the next track's `load` is sent `crossfadeSec` before this one ends, and the players
   * fade between them. A short track fades over half its length at most. Nothing happens with no
   * player connected (nobody is playing the track), with the track repeating, or with nothing to follow.
   *
   * With no crossfade the next track is sent FOLLOW_AHEAD_SEC before the end all the same, marked `follows`: the
   * players load it while this one plays and start it the moment this one ends, so nothing is lost to asking the
   * Core and loading in between. Its clock starts when this one is due to end, and so does the wait for the one
   * after it: a short track would else be replaced before it had begun.
   */
  function armCrossfade(): void {
    cancelCrossfade?.();
    cancelCrossfade = null;
    const c = current;
    if (!c) return; // also before the player has started, when its settings are not open yet
    const fades = prefs().crossfadeSec > 0;
    const sec = Math.min(fades ? prefs().crossfadeSec : FOLLOW_AHEAD_SEC, durationSec / 2);
    if (sec <= 0 || c.done || !loaded || loading || !playing || repeats(c) || !liveClients().some((a) => a.leader)) return;
    cancelCrossfade = schedule(
      () => {
        cancelCrossfade = null;
        failed = []; // this one has played
        if (!canCarryOn()) return;
        const left = leftMs();
        void advance("finished", fades || left <= 0 ? {} : { endsAt: nowMs() + left });
      },
      Math.max(0, leftMs() - sec * 1000),
    );
  }

  /** What plays next: the queue; with repeat all, another time round; then the library, unless set to stop. */
  function pickNext(): { entry: Entry; origin: TrackOrigin } | null {
    let head = takeFromQueue();
    if (!head && prefs().repeat === "all" && played.length > 0) {
      startNewPass();
      head = takeFromQueue();
    }
    if (head) return { entry: head, origin: "queue" };
    if (goesToLibrary()) {
      const t = nextFromLibrary();
      if (t) return { entry: makeEntry(t), origin: "library" };
    }
    return null;
  }

  /** On to the next track. It starts playing when `playWhenLoaded` says so by the time it has loaded. `endsAt`: it follows on (BeginOptions). */
  async function advance(how: "finished" | "skipped" | "failed", more: { endsAt?: number } = {}): Promise<void> {
    clearBackoff();
    const c = current;
    if (how === "finished" && c && !c.done && repeats(c)) {
      // Same track again: rewind instead of resolving it a second time (V1).
      emit({ type: "track-ended", track: c.entry.track, how, startedAt: c.startedAt, ...asked(c.entry) });
      c.startedAt = nowMs();
      setPosition(0);
      playing = true;
      broadcast({ type: "play", seq, positionSec: 0 });
      announceStart(c.entry);
      notify();
      return;
    }
    if (how === "finished") playWhenLoaded = playing;
    retire(how);
    const ticket = ++request;
    loading = true;
    arriving = null;
    notify();
    const next = pickNext();
    if (ticket !== request) {
      // Stopped, or something else picked, while the next track was being found.
      if (next) putBack(next.entry, next.origin);
      return;
    }
    if (!next) {
      sayNothingLeft(playWhenLoaded && faded === null);
      halt(problem);
      queueChanged();
      return;
    }
    queueChanged();
    await begin(next.entry, next.origin, { playing: playWhenLoaded, ...(more.endsAt === undefined ? {} : { endsAt: more.endsAt }) });
  }

  /**
   * Why nothing can play, when there is music: it was tried and would not, it has gone for now, and is waited for,
   * viewers must not hear it, or the streamer excluded it. `resume`: carry on when what has gone is back.
   */
  function sayNothingLeft(resume: boolean): void {
    problem = null;
    problemIsFault = false;
    waiting = null;
    const library = prefs().afterQueue === "stop" ? [] : libraryWalk().order;
    const queued = queue.map((e) => e.track);
    const look = lookAtLibrary();
    const left = [...queued.filter((t) => !isExcluded(t)), ...library.filter((t) => !look.excluded(t))];
    const excluded = left.length < queued.length + library.length || (current !== null && isExcluded(current.entry.track));
    const inQueue = new Set(queued);
    const gone = left.filter((t) => (inQueue.has(t) ? whyNot(t) !== null : look.away(t)));
    if (failed.some((e) => isAvailable(e.track))) return sayWouldNotPlay(gone, resume);
    // What failed has gone too, and may be in neither any more.
    for (const { track } of failed) if (!isExcluded(track) && !gone.some((t) => sameTrack(t, track))) gone.push(track);
    const first = gone.find((t) => !look.held(t));
    if (first) {
      problem = `${inQueue.has(first) || library.length === 0 ? REASONS.noneCanPlay : REASONS.libraryAway} ${whyNot(first) ?? ""}`.trim();
      problemIsFault = true;
    } else if (left.length === 0) problem = excluded ? REASONS.onlyExcluded : null;
    else if (live) problem = excluded ? REASONS.onlyHeldOrExcluded : REASONS.onlyNotForStream;
    if (gone.length > 0) waiting = { tracks: gone.map((track) => ({ track, gone: true })), resume };
    ranOut = problem !== null;
  }

  /** What may play has changed: the reason the music ran out goes when something can, and else is the one there is now. */
  function sayAgain(): void {
    if (!ranOut) return;
    if (!canCarryOn()) return sayNothingLeft(waiting?.resume ?? false);
    problem = null;
    problemIsFault = false;
    ranOut = false;
  }

  /** The library or a source changed: music that stopped only because its tracks had gone carries on once one is back. */
  function lookAgain(): void {
    if (waiting) {
      // What was taken out of the library is not waited for, unless the queue still has it.
      const known = waiting.tracks.filter(({ track: t }) => deps.label?.(t) !== null || queue.some((e) => e.track === t));
      if (known.length > 0) waiting.tracks = known;
      else {
        waiting = null;
        // Those were the ones that would not play: that they did not is over with them.
        if (!ranOut) {
          problem = null;
          problemIsFault = false;
        }
      }
    }
    if (!waiting) return sayAgain();
    for (const w of waiting.tracks) w.gone ||= !isAvailable(w.track);
    const tried = failed;
    failed = []; // one that would not play and has come back since is tried again
    if (
      !waiting.tracks
        .filter((w) => w.gone)
        .map((w) => w.track)
        .some(libraryTest())
    ) {
      failed = tried;
      return sayAgain();
    }
    const { resume } = waiting;
    waiting = null;
    problem = null;
    problemIsFault = false;
    ranOut = false;
    if (!resume || outside) return;
    playWhenLoaded = true;
    void advance("skipped");
  }

  /** Plays the current track again from `positionSec`, resolving it first if it has no fresh address. */
  async function startCurrent(positionSec: number): Promise<void> {
    const c = current as Current;
    if (c.playable && !expiringSoon(c.playable)) {
      c.done = false;
      c.startedAt = nowMs();
      seq += 1;
      loading = false;
      loaded = true;
      playing = true;
      setPosition(positionSec);
      electLeader();
      syncAll();
      persistSession();
      announceStart(c.entry);
      notify();
      return;
    }
    c.done = true; // replaced by begin below, without going into history again
    await begin(c.entry, c.origin, { positionSec });
  }

  /** The streamer, a rule or a viewer asked for music: what went wrong before is over. */
  function resetFailures(): void {
    clearBackoff();
    failed = [];
    waiting = null;
    faded = null;
    problem = null;
    problemIsFault = false;
    ranOut = false;
    wake();
  }

  function pauseQueue(): void {
    // The next track is still loading: it arrives paused.
    if (loading) playWhenLoaded = false;
    if (!playing) return;
    setPosition(positionNow());
    playing = false;
    if (loaded && current && !current.done) broadcast({ type: "pause", seq, positionSec: pos.base });
    // Between two tracks the players are still on the one before: they are told there is nothing to play.
    else syncAll();
    persistSession();
    notify();
  }

  /** Paused or stopped by hand: nothing starts by itself after this. */
  function keepOff(): void {
    fadeRamp.cancel();
    faded = null;
    if (waiting) waiting.resume = false;
  }

  /** The queue is playing, or will as soon as it can. */
  const isOn = (): boolean => (loading ? playWhenLoaded : playing) || (waiting?.resume ?? false);

  // ---------- the web player ----------

  function tellOutside(action: MusicControl): void {
    const o = outside;
    if (!o) return;
    // Paused by the streamer: the queue must not start by itself when the web player closes.
    if (action === "pause" || action === "stop" || (action === "toggle" && outsideState(o.source).playing)) o.resume = false;
    const failed = (err: unknown): void => log.warn("The web player did not answer", { action, reason: String(err) });
    let done: ReturnType<OutsidePlayer["control"]>;
    try {
      done = o.source.control(action);
    } catch (err) {
      return failed(err);
    }
    // A skip that could not reach the site: the button that asked says why, and does not say "done".
    if (typeof done === "string") throw new MusicError("invalid", done);
    Promise.resolve(done).catch(failed);
  }

  function outsideState(source: OutsidePlayer): OutsideState {
    try {
      return source.state();
    } catch {
      return { playing: false, title: null, artist: null, name: "Web player", label: "listen-only" };
    }
  }

  /**
   * What the web player plays goes into what has played (S-M06), once for each track, when it is heard: a title
   * from the system's media controls while the site makes sound. The page's own title is never one (web-player.ts),
   * so where the controls can't be reached (a Mac, Linux, the tray icon not running) nothing goes in. A pause and
   * carrying on, or the turn being given back and taken again, is the same track.
   */
  function noteOutside(): void {
    if (!outside) return;
    const web = outsideState(outside.source);
    if (!web.playing || web.title === null) return;
    const key = `${web.name}\n${web.title}\n${web.artist ?? ""}`;
    if (key === outsideNoted) return;
    outsideNoted = key;
    emit({ type: "outside-started", track: webTrack(web), label: web.label });
  }

  /** The queue wants the sound back: the web player pauses, and no longer gets the controls. */
  function takeBack(): void {
    if (!outside) return;
    tellOutside("pause");
    outside = null;
  }

  // ---------- playlists ----------

  function findPlaylist(id: string): StoredPlaylist {
    const pl = prefs().playlists.find((p) => p.id === id);
    if (!pl) throw new MusicError("unknown-playlist", REASONS.unknownPlaylist);
    return pl;
  }

  function savePlaylists(change: (list: StoredPlaylist[]) => StoredPlaylist[]): void {
    savePrefs((s) => ({ ...s, playlists: change(s.playlists.map((p) => ({ ...p, tracks: [...p.tracks] }))) }));
    notify("playlists");
  }

  /** V1's addEntries: skips tracks already in the playlist (and repeats within `tracks`). */
  function withAdded(pl: StoredPlaylist, tracks: readonly TrackRef[]): { tracks: TrackRef[]; added: number } {
    const have = new Set(pl.tracks.map(trackKey));
    const out = [...pl.tracks];
    let added = 0;
    for (const t of tracks) {
      if (have.has(trackKey(t)) || out.length >= MAX_PLAYLIST_TRACKS) continue;
      have.add(trackKey(t));
      out.push(t);
      added += 1;
    }
    return { tracks: out, added };
  }

  function createPlaylist(name: string, tracks: readonly TrackRef[] = []): { id: string; added: number } {
    ensureStarted();
    const list = prefs().playlists;
    if (list.length >= MAX_PLAYLISTS) throw new MusicError("invalid", REASONS.tooManyPlaylists);
    const clean =
      String(name ?? "")
        .trim()
        .slice(0, MAX_PLAYLIST_NAME) || `Playlist ${list.length + 1}`;
    const pl: StoredPlaylist = { id: newId(), name: clean, tracks: [] };
    const { tracks: items, added } = withAdded(
      pl,
      tracks.map(parseTrack).filter((t): t is TrackRef => t !== null),
    );
    savePlaylists((all) => [...all, { ...pl, tracks: items }]);
    return { id: pl.id, added };
  }

  const notWhileLive = (tracks: readonly TrackRef[]): string =>
    tracks.length === 1
      ? `"${tracks[0]?.metadata.title ?? ""}" is labelled "Do not stream", so it can't be asked for while you're live.`
      : "That music is labelled \"Do not stream\", so it can't be asked for while you're live.";

  const isOut = (tracks: readonly TrackRef[]): string =>
    tracks.length === 1
      ? `"${tracks[0]?.metadata.title ?? ""}" is excluded, so it can't be asked for.`
      : "All of that music is excluded, so it can't be asked for.";

  /** Refuses what nobody at the controls may start: music viewers must not hear while live, and excluded music. */
  function mustBeAllowed(tracks: readonly TrackRef[]): void {
    if (tracks.every(isExcluded)) throw new MusicError("excluded", isOut(tracks));
    if (tracks.every((t) => heldBack(t) || isExcluded(t))) throw new MusicError("not-for-stream", notWhileLive(tracks));
  }

  /** Nobody is at the controls: a rule, a viewer, or the stream starting. */
  const automatic = (o: { auto?: boolean; requestedBy?: string | null }): boolean => o.auto === true || (o.requestedBy ?? null) !== null;

  async function playList(
    tracks: readonly TrackRef[],
    options: PlayOptions & { from: string | null; playlist: { id: string; name: string } | null },
  ): Promise<string | null> {
    const at = options.startIndex;
    const start = at !== undefined && Number.isInteger(at) && at >= 0 && at < tracks.length ? at : null;
    const rotated = [...tracks.slice(start ?? 0), ...tracks.slice(0, start ?? 0)];
    // While live, "Do not stream" music plays only when the streamer picks it: the track they chose, or a whole selection of it.
    const wanted = rotated.filter((t) => !isExcluded(t));
    const allHeld = live && wanted.length > 0 && wanted.every(heldBack);
    if (automatic(options)) mustBeAllowed(rotated);
    const byHand = (t: TrackRef, i: number): boolean => !automatic(options) && heldBack(t) && (allHeld || (start !== null && i === 0));
    const entries = rotated.map((t, i) => makeEntry(t, undefined, { requestedBy: options.requestedBy, byHand: byHand(t, i) }));
    const [first, ...rest] = entries;
    if (!first) return null;
    if (start === null && entries.every((e) => passReason(e) !== null)) {
      const other = entries.find((e) => !isExcluded(e.track));
      throw new MusicError(other ? "nothing-to-play" : "excluded", (other && passReason(other)) ?? REASONS.allExcluded);
    }
    resetFailures();
    takeBack();
    // With shuffle, a chosen start track still plays first; the rest are shuffled.
    const mixed = options.shuffle ?? prefs().shuffle;
    queue = !mixed ? entries : start === null ? shuffled(entries, random) : [first, ...shuffled(rest, random)];
    if (queue.length > MAX_QUEUE) queue.length = MAX_QUEUE;
    played = [];
    playlistLabel = options.playlist;
    fromLabel = options.from;
    // A chosen track is tried whatever the library says about it, so the streamer hears why when it won't play.
    const head = (start === null ? takeFromQueue() : null) ?? (queue.shift() as Entry);
    queueChanged();
    return begin(head, "queue");
  }

  /**
   * What the Queue page shows as playing, however it was started: by hand, from the queue or by the library carrying
   * on. One from the queue counts while the music is stopped or the web player has the sound, as it is still to come.
   */
  function nowInQueue(): Entry | null {
    if (current && !current.done && (current.origin === "queue" || (loaded && !outside))) return current.entry;
    return loading && !outside && arriving && !failed.includes(arriving) ? arriving : null;
  }

  /** A playlist goes round until something else is chosen, as in V1. */
  function loopQueue(): void {
    if (prefs().repeat !== "all") savePrefs((s) => ({ ...s, repeat: "all" }));
  }

  // ---------- the public surface ----------

  function view(): MusicState {
    const s = prefs();
    const item = (e: Entry): QueueItem => ({
      key: e.key,
      track: e.track,
      available: isAvailable(e.track),
      skipped: !e.byHand && heldBack(e.track),
      requestedBy: e.requestedBy,
    });
    const attached = liveClients();
    const c = current;
    const web = outside ? outsideState(outside.source) : null;
    const saved = nowInQueue();
    const { playlists, ...settings } = s;
    return {
      nowPlaying: web
        ? {
            status: web.playing ? "playing" : "paused",
            track: webTrack(web),
            sourceName: web.name,
            positionSec: 0,
            durationSec: 0,
            onStream: s.sendToStream && web.label === "stream",
            requestedBy: null,
          }
        : {
            status: status(),
            track: c?.entry.track ?? null,
            sourceName: c ? (providers.get(c.entry.track.provider)?.displayName ?? null) : null,
            positionSec: c?.done ? 0 : positionNow(),
            ...(c?.follows && playing && pos.at > nowMs() ? { startsAt: pos.at } : {}),
            durationSec,
            onStream: c ? onStream(c.entry.track) : false,
            requestedBy: c?.entry.requestedBy ?? null,
          },
      playingFrom: web ? "web" : "queue",
      outside: web,
      queueCount: queue.length,
      saves: { current: saved && { track: saved.track, playing: !outside && status() !== "stopped" }, again: played.length },
      get queue() {
        return queue.map(item);
      },
      get played() {
        return played.map(item);
      },
      playlist: playlistLabel,
      from: fromLabel,
      get playlists() {
        return playlists.map((p) => ({ id: p.id, name: p.name, tracks: p.tracks.map((track, index) => ({ index, track, available: isAvailable(track) })) }));
      },
      settings,
      get providers() {
        return [...providers.values()].map((p) => ({ id: p.id, displayName: p.displayName, capabilities: { ...p.capabilities }, health: safeHealth(p) }));
      },
      clients: {
        stream: attached.filter((a) => a.client.kind === "stream").length,
        listen: attached.filter((a) => a.client.kind === "listen").length,
      },
      ducked: isDucked() || held !== null,
      problem,
    };
  }

  /** The web player's music as a track, for those who show what is playing. Never queued or stored. */
  const webTrack = (web: OutsideState): TrackRef => ({
    provider: "web",
    id: web.name,
    source: null,
    metadata: { title: web.title ?? web.name, artist: web.artist ?? "", album: null, durationMs: 0, artwork: null },
  });

  /** Moves the Stream volume to the lowest level a rule holds it at, or back to the streamer's own when none does. */
  function moveHeld(seconds: number): void {
    const own = prefs().streamVolume;
    const from = held ?? own;
    const to = Math.min(own, ...holds.values());
    const release = holds.size === 0;
    held = from;
    holdRamp.run(
      from,
      to,
      seconds,
      (level) => {
        held = level;
        for (const a of liveClients()) if (a.client.kind === "stream") deliver(a, { type: "volume", volume: volumeFor("stream") });
        tellGain();
      },
      () => {
        if (release) held = null;
        notify();
      },
    );
    notify();
  }

  function safeHealth(p: MusicProvider): HealthStatus {
    try {
      return p.health();
    } catch {
      return { state: "failed", reason: `${p.displayName} could not say how it is.` };
    }
  }

  const api: Music = {
    start() {
      if (started) return;
      const saved = deps.settings.get(musicSessionArea);
      const copy = (e: StoredEntry): Entry => ({
        key: e.key,
        order: e.order,
        track: e.track,
        requestedBy: e.requestedBy ?? null,
        byHand: e.byHand ?? false,
        passed: false,
      });
      queue = saved.queue.map(copy);
      played = saved.played.map(copy);
      playlistLabel = saved.playlist;
      fromLabel = saved.from;
      const orders = [...queue, ...played].map((e) => e.order);
      lastOrder = Math.max(0, ...orders);
      firstOrder = Math.min(0, ...orders);
      if (saved.current) {
        // Back where it was, paused (V1 also started paused). The address is resolved on play.
        current = { entry: copy(saved.current.entry), origin: saved.current.origin, playable: null, retried: false, done: false, startedAt: nowMs() };
        durationSec = saved.current.entry.track.metadata.durationMs / 1000;
        setPosition(saved.current.positionSec);
      }
      started = true;
      stopPrefs = deps.settings.subscribe(musicArea, prefsReplaced);
    },

    async close() {
      clearBackoff();
      fadeRamp.cancel();
      holdRamp.cancel();
      cancelCrossfade?.();
      cancelCrossfade = null;
      if (started) saveVolumes();
      stopPrefs?.();
      stopPrefs = null;
      if (!started) return;
      persistSession();
      await deps.settings.flush();
    },

    state: () => view(),
    subscribe(listener) {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },
    onEvent(listener) {
      eventListeners.add(listener);
      return () => void eventListeners.delete(listener);
    },

    health() {
      if (problem && problemIsFault) return { state: "degraded", reason: problem };
      for (const p of providers.values()) {
        const h = safeHealth(p);
        // A provider not set up (Plex not connected) is no fault of the music (decision 62: "off" is not "degraded").
        if (h.state !== "ok" && h.state !== "off") return { state: "degraded", reason: `${p.displayName}: ${h.reason ?? "not working"}` };
      }
      return { state: "ok" };
    },

    registerProvider(provider) {
      addProvider(provider);
      walkStale = true;
      lookAgain();
      notify("queue");
      return () => {
        if (providers.get(provider.id) !== provider) return;
        providers.delete(provider.id);
        walkStale = true;
        notify("queue");
      };
    },

    libraryChanged() {
      walkStale = true;
      if (started) checkStream();
      lookAgain();
      notify("queue");
    },

    async exclusionChanged(track) {
      ensureStarted();
      const c = current;
      if (!outside && c && !c.done && loaded && sameTrack(c.entry.track, track) && isExcluded(c.entry.track)) {
        failed = [];
        if (loading && arriving !== c.entry) {
          // Another was picked and is on its way: it plays as soon as it is here.
          retire("skipped");
          syncAll();
        } else {
          if (!loading) playWhenLoaded = playing;
          return advance("skipped");
        }
      }
      sayAgain();
      notify("queue");
    },

    replaceTracks(moves) {
      ensureStarted();
      if (moves.size === 0) return;
      const now = (t: TrackRef): TrackRef => moves.get(trackKey(t)) ?? t;
      const entries = new Set([...queue, ...played, ...history.map((h) => h.entry), ...(current ? [current.entry] : []), ...(arriving ? [arriving] : [])]);
      for (const e of entries) e.track = now(e.track);
      for (const w of waiting?.tracks ?? []) w.track = now(w.track);
      walkStale = true;
      if (prefs().playlists.some((p) => p.tracks.some((t) => moves.has(trackKey(t)))))
        savePlaylists((all) =>
          all.map((p) => {
            // A playlist holds a track once: where the first of the two was.
            const have = new Set<string>();
            return { ...p, tracks: p.tracks.map(now).filter((t) => !have.has(trackKey(t)) && have.add(trackKey(t))) };
          }),
        );
      emit({ type: "tracks-replaced", moves });
      queueChanged();
      notify("queue");
    },

    setLive(on) {
      if (on === live) return;
      live = on;
      for (const e of [...queue, ...played]) {
        e.passed = false;
        if (!on) e.byHand = false;
      }
      sayAgain();
      notify("queue");
    },
    heldBack,

    takeOver(source) {
      ensureStarted();
      if (outside?.source === source) return;
      const resume = outside?.resume ?? isOn();
      outside = null;
      keepOff();
      pauseQueue();
      outside = { source, resume };
      notify();
      noteOutside();
    },
    giveBack({ quiet = false } = {}) {
      const o = outside;
      if (!o) return;
      outside = null;
      faded = null;
      notify();
      if (o.resume && !quiet)
        api.play({ auto: true }).catch((err: unknown) => log.info("The queue did not carry on after the web player", { reason: String(err) }));
    },
    outsideChanged() {
      if (!outside) return;
      if (faded) {
        // It is told to pause, and says so a moment later. Playing after that: the streamer played it.
        if (!outsideState(outside.source).playing) faded = "off";
        else if (faded === "off") faded = null;
      }
      notify();
      noteOutside();
    },

    async play(options = {}) {
      ensureStarted();
      if (outside) {
        faded = null;
        return tellOutside("play");
      }
      const backingOff = cancelBackoff !== null;
      resetFailures();
      if (backingOff) {
        // Waiting after a failure: the streamer asked, so try the next track now.
        playWhenLoaded = true;
        await advance("failed");
        return;
      }
      if (loading) {
        playWhenLoaded = true;
        return;
      }
      if (current && !playing && options.auto && !current.entry.byHand && heldBack(current.entry.track)) {
        // Waiting on a track viewers must not hear, and nobody picked it: on to one they may.
        playWhenLoaded = true;
        await advance("skipped");
        return;
      }
      // Pressed by hand while live, on a "Do not stream" track: it plays, for the streamer only.
      if (current && !options.auto && heldBack(current.entry.track)) current.entry.byHand = true;
      if (!current) {
        playWhenLoaded = true;
        if (queue.length === 0 && played.length === 0 && libraryWalk().order.length === 0) throw new MusicError("nothing-to-play", REASONS.nothingToPlay);
        await advance("skipped");
        return;
      }
      if (isExcluded(current.entry.track) && (options.auto || !loaded || current.done) && !playing) {
        // It had its turn, or was excluded since.
        playWhenLoaded = true;
        await advance("skipped");
        return;
      }
      if (!loaded || current.done) {
        await startCurrent(current.done ? 0 : positionNow());
        return;
      }
      if (playing) return;
      if (current.playable && expiringSoon(current.playable)) {
        await begin(current.entry, current.origin, { again: true, positionSec: positionNow() });
        return;
      }
      setPosition(pos.base);
      playing = true;
      broadcast({ type: "play", seq, positionSec: pos.base });
      persistSession();
      notify();
    },

    pause() {
      ensureStarted();
      keepOff();
      if (outside) return tellOutside("pause");
      pauseQueue();
    },

    fadeOutAndPause(seconds) {
      ensureStarted();
      if (!(outside ? outsideState(outside.source).playing : isOn())) return false;
      const fades = !outside && playing;
      if (!fades) api.pause();
      faded = "fading";
      if (fades)
        fadeRamp.run(
          fade,
          0,
          seconds,
          (level) => {
            fade = level;
            sendVolumes();
          },
          pauseQueue,
        );
      return true;
    },
    pausedByFade: () => faded !== null,

    async toggle() {
      if (outside) {
        faded = null;
        return tellOutside("toggle");
      }
      if (api.isPlaying()) api.pause();
      else await api.play();
    },
    isPlaying: () => (outside ? outsideState(outside.source).playing : loading ? playWhenLoaded : playing),

    stop() {
      ensureStarted();
      keepOff();
      if (outside) return tellOutside("stop");
      if (!current && !loading) return;
      if (current && loaded && !current.done) {
        emit({ type: "track-ended", track: current.entry.track, how: "stopped", startedAt: current.startedAt, ...asked(current.entry) });
      }
      setPosition(0);
      seq += 1;
      halt(null);
    },

    async next() {
      ensureStarted();
      if (outside) return tellOutside("next");
      resetFailures();
      playWhenLoaded = true;
      await advance("skipped");
    },

    async previous() {
      ensureStarted();
      if (outside) return tellOutside("previous");
      resetFailures();
      const c = current;
      if (!c) return api.play();
      // While a track is being left, history already ends with it; look past it.
      let back = c.done && history.at(-1)?.entry === c.entry ? history.length - 2 : history.length - 1;
      // Back past the excluded ones and, while live, the ones viewers must not hear.
      for (let h = history[back]; h && (isExcluded(h.entry.track) || (!h.entry.byHand && heldBack(h.entry.track))); h = history[back]) back -= 1;
      const prev = history[back];
      if (positionNow() > PREVIOUS_RESTARTS_AFTER_SEC || !prev) {
        if (loaded && !c.done) {
          setPosition(0);
          playing = true;
          broadcast({ type: "play", seq, positionSec: 0 });
          notify();
        } else if (isExcluded(c.entry.track)) {
          playWhenLoaded = true;
          await advance("skipped");
        } else await startCurrent(0);
        return;
      }
      history = history.slice(0, back);
      if (!c.done) {
        c.done = true;
        seq += 1;
        loaded = false;
        emit({ type: "track-ended", track: c.entry.track, how: "skipped", startedAt: c.startedAt, ...asked(c.entry) });
      }
      // The track being left goes back to the front of the queue (V1).
      played = played.filter((e) => e !== c.entry && e !== prev.entry);
      if (!queue.includes(c.entry)) queue.unshift(c.entry);
      queueChanged();
      await begin(prev.entry, prev.origin);
    },

    seek(positionSec, track) {
      ensureStarted();
      if (outside || !current || current.done || !finite(positionSec)) return;
      if (track && !sameTrack(current.entry.track, track)) return;
      const to = Math.max(0, durationSec > 0 ? Math.min(positionSec, durationSec) : positionSec);
      // One still waiting for the track before it to end goes on waiting: its clock starts then.
      pos = { base: to, at: Math.max(nowMs(), pos.at) };
      if (loaded) broadcast({ type: "seek", seq, positionSec: to });
      persistSession();
      notify();
    },

    async playNow(track, options = {}) {
      ensureStarted();
      const [t] = playableTracks([track]);
      if (!t) throw new MusicError("nothing-to-add", REASONS.nothingToAdd);
      if (automatic(options)) mustBeAllowed([t]);
      resetFailures();
      takeBack();
      moveWalkTo(t);
      return begin(makeEntry(t, undefined, { requestedBy: options.requestedBy, byHand: heldBack(t) }), "direct");
    },

    async playTracks(tracks, options = {}) {
      ensureStarted();
      const list = playableTracks(tracks);
      if (list.length === 0) throw new MusicError("nothing-to-add", REASONS.nothingToAdd);
      // The chosen one may have moved up, past tracks whose source isn't connected.
      const chosen = options.startIndex === undefined ? undefined : tracks[options.startIndex];
      const startIndex = chosen ? list.findIndex((t) => sameTrack(t, chosen)) : -1;
      return playList(list, {
        ...options,
        startIndex: startIndex < 0 ? undefined : startIndex,
        from: options.from ?? null,
        playlist: options.playlist ?? null,
      });
    },

    addToQueue(tracks, options = {}) {
      ensureStarted();
      const usable = playableTracks(tracks);
      if (usable.length === 0) throw new MusicError("nothing-to-add", REASONS.nothingToAdd);
      if (automatic(options)) mustBeAllowed(usable);
      const more = { requestedBy: options.requestedBy };
      const list = usable.slice(0, options.next ? MAX_QUEUE : MAX_QUEUE - queue.length);
      if (options.next) {
        firstOrder -= list.length;
        queue.unshift(...list.map((t, i) => makeEntry(t, firstOrder + i, more)));
        if (options.key !== undefined && list.length === 1) (queue[0] as Entry).key = options.key;
        if (queue.length > MAX_QUEUE) queue.length = MAX_QUEUE;
      } else {
        queue.push(...list.map((t) => makeEntry(t, undefined, more)));
      }
      queueChanged();
      notify("queue");
      return list.length;
    },

    moveInQueue(key, toIndex) {
      ensureStarted();
      const from = queue.findIndex((e) => e.key === key);
      if (from < 0 || !moveItem(queue, from, toIndex)) return;
      // With shuffle off, the new order is the arranged order. With it on, only the play order changes.
      if (!prefs().shuffle) {
        const orders = queue.map((e) => e.order).sort((x, y) => x - y);
        queue.forEach((e, i) => (e.order = orders[i] as number));
      }
      queueChanged();
      notify("queue");
    },

    removeFromQueue(key) {
      ensureStarted();
      const before = queue.length;
      const going = new Set(typeof key === "string" ? [key] : key);
      queue = queue.filter((e) => !going.has(e.key));
      if (queue.length === before) return;
      queueChanged();
      notify("queue");
    },

    clearQueue() {
      ensureStarted();
      queue = [];
      played = [];
      playlistLabel = null;
      fromLabel = null;
      queueChanged();
      notify("queue");
    },

    createPlaylist,

    renamePlaylist(id, name) {
      ensureStarted();
      findPlaylist(id);
      const clean = String(name ?? "")
        .trim()
        .slice(0, MAX_PLAYLIST_NAME);
      if (!clean) throw new MusicError("invalid", REASONS.noName);
      if (playlistLabel?.id === id) {
        playlistLabel = { id, name: clean };
        fromLabel = clean;
        persistSession();
      }
      savePlaylists((all) => all.map((p) => (p.id === id ? { ...p, name: clean } : p)));
    },

    deletePlaylist(id) {
      ensureStarted();
      if (!prefs().playlists.some((p) => p.id === id)) return;
      if (playlistLabel?.id === id) {
        playlistLabel = null;
        persistSession();
      }
      savePlaylists((all) => all.filter((p) => p.id !== id));
    },

    restorePlaylist({ id, name, tracks }, at) {
      ensureStarted();
      const list = prefs().playlists;
      if (list.some((p) => p.id === id)) return;
      if (list.length >= MAX_PLAYLISTS) throw new MusicError("invalid", REASONS.tooManyPlaylists);
      savePlaylists((all) => [...all.slice(0, at), { id, name, tracks: [...tracks] }, ...all.slice(at)]);
    },

    addToPlaylist(id, tracks) {
      ensureStarted();
      const pl = findPlaylist(id);
      const clean = tracks.map(parseTrack).filter((t): t is TrackRef => t !== null);
      const { tracks: items, added } = withAdded(pl, clean);
      if (added === 0 && clean.length > 0 && pl.tracks.length >= MAX_PLAYLIST_TRACKS) throw new MusicError("invalid", REASONS.playlistFull);
      savePlaylists((all) => all.map((p) => (p.id === id ? { ...p, tracks: items } : p)));
      return added;
    },

    removeFromPlaylist(id, index) {
      ensureStarted();
      const before = findPlaylist(id).tracks;
      const going = new Set(typeof index === "number" ? [index] : index);
      const tracks = before.filter((_, i) => !going.has(i));
      if (tracks.length === before.length) return;
      savePlaylists((all) => all.map((p) => (p.id === id ? { ...p, tracks } : p)));
    },

    movePlaylistTrack(id, from, to) {
      ensureStarted();
      const tracks = [...findPlaylist(id).tracks];
      if (!moveItem(tracks, from, to)) return;
      savePlaylists((all) => all.map((p) => (p.id === id ? { ...p, tracks } : p)));
    },

    async playPlaylist(id, options = {}) {
      ensureStarted();
      const pl = findPlaylist(id);
      // Unavailable tracks stay in the playlist but are left out of this play.
      const usable = pl.tracks.map((track, index) => ({ track, index })).filter((x) => isAvailable(x.track));
      if (usable.length === 0) throw new MusicError("empty-playlist", REASONS.emptyPlaylist);
      const startAt = options.startIndex === undefined ? undefined : usable.findIndex((x) => x.index === options.startIndex);
      const why = playList(
        usable.map((x) => x.track),
        { ...options, startIndex: startAt === undefined || startAt < 0 ? undefined : startAt, from: pl.name, playlist: { id: pl.id, name: pl.name } },
      );
      // Not when it was refused: then nothing about the player changes.
      if (playlistLabel?.id === pl.id) loopQueue();
      return why;
    },

    queuePlaylist(id) {
      ensureStarted();
      const usable = findPlaylist(id).tracks.filter(isAvailable);
      if (usable.length === 0) throw new MusicError("empty-playlist", REASONS.emptyPlaylist);
      api.addToQueue(usable);
    },

    saveQueueAsPlaylist(name) {
      ensureStarted();
      const now = nowInQueue();
      const all = [...(now ? [now] : []), ...queue, ...played];
      if (all.length === 0) throw new MusicError("nothing-to-add", REASONS.nothingToSave);
      return createPlaylist(
        name,
        all.map((e) => e.track),
      );
    },

    setVolumeFraction(output, volume) {
      ensureStarted();
      if (!isVolumeFraction(volume)) throw new MusicError("invalid", "A music volume must be from 0 (silent) to 1 (full).");
      unsaved = { ...unsaved, ...(output === "stream" ? { streamVolume: volume } : { listenVolume: volume }) };
      cancelVolumeSave?.();
      cancelVolumeSave = schedule(saveVolumes, VOLUME_REST_MS);
      if (output === "stream") {
        holdRamp.cancel();
        holds.clear();
        held = null;
      }
      for (const a of liveClients()) if (a.client.kind === output) deliver(a, { type: "volume", volume: volumeFor(output) });
      if (output === "stream") tellGain();
      notify();
    },

    setShuffle(on) {
      ensureStarted();
      const value = Boolean(on);
      if (value === prefs().shuffle) return;
      savePrefs((s) => ({ ...s, shuffle: value }));
      queue = value ? shuffled(queue, random) : [...queue].sort((x, y) => x.order - y.order);
      queueChanged();
      notify("queue");
    },

    setRepeat(mode) {
      ensureStarted();
      if (!REPEAT_MODES.includes(mode)) throw new MusicError("invalid", "Unknown repeat setting.");
      savePrefs((s) => ({ ...s, repeat: mode }));
      notify("queue");
    },

    setAfterQueue(mode) {
      ensureStarted();
      if (!AFTER_QUEUE.includes(mode)) throw new MusicError("invalid", "Unknown setting for when the queue runs out.");
      savePrefs((s) => ({ ...s, afterQueue: mode }));
      notify("queue");
    },

    setSendToStream(on) {
      ensureStarted();
      const value = Boolean(on);
      if (value === prefs().sendToStream) return;
      savePrefs((s) => ({ ...s, sendToStream: value }));
      checkStream();
      notify("settings");
    },

    settingsSaved: () => prefsSaved,
    setPreferences(change) {
      ensureStarted();
      const { card, ...rest } = change;
      const before = prefs();
      const asked = { ...before, ...rest, card: { ...before.card, ...card } };
      const read = musicSettingsSchema.safeParse(asked);
      if (!read.success) throw new MusicError("invalid", "That music setting can't be used.");
      // Only what the card has: a theme of its own, from before it followed the overlay's, isn't kept.
      const next = { ...asked, card: read.data.card };
      const was = { ducked: isDucked(), card: cardMode(), sound: JSON.stringify(sound()) };
      savePrefs(() => next);
      if (isDucked() !== was.ducked) broadcast({ type: "duck", ducked: isDucked() });
      if (cardMode() !== was.card) broadcast({ type: "card", cardMode: cardMode() });
      if (JSON.stringify(sound()) !== was.sound) broadcast({ type: "sound", sound: sound() });
      notify("settings");
    },

    lowerStream(fraction, seconds, by) {
      ensureStarted();
      if (!isVolumeFraction(fraction)) throw new MusicError("invalid", "A music volume must be from 0 (silent) to 1 (full).");
      holds.set(by, Math.min(holds.get(by) ?? prefs().streamVolume, fraction));
      moveHeld(seconds);
    },
    raiseStream(seconds, by) {
      if (by === undefined) holds.clear();
      else if (!holds.delete(by)) return;
      if (held !== null) moveHeld(seconds);
    },
    isLowered: (by) => (by === undefined ? holds.size > 0 : holds.has(by)),
    streamGain01: () => volumeFor("stream"),
    onStreamGain(listener) {
      gainListeners.add(listener);
      return () => void gainListeners.delete(listener);
    },

    attachClient,

    duck(reason = "alert", options = {}) {
      const before = isDucked();
      ducks.set(reason, { always: options.always === true });
      if (isDucked() !== before) broadcast({ type: "duck", ducked: true });
      notify();
    },

    restore(reason = "alert") {
      const before = isDucked();
      ducks.delete(reason);
      if (isDucked() !== before) broadcast({ type: "duck", ducked: false });
      notify();
    },
  };
  return api;
}
