/**
 * Music and the stream (S-M12 "When my stream starts", S-M06 "Played this stream").
 *
 * - **Live** is whichever says so first: Twitch, or OBS starting to stream. The player then passes
 *   over "Do not stream" music (decision record 50).
 * - **Starting:** with "Start music when my stream starts" on, the music starts once per stream, from
 *   the playlist chosen or where it left off. A stream found already running when ShowSteward opens
 *   is not the stream starting. Music already playing for viewers is left alone.
 * - **Ending:** OBS stopping ends it at once (Twitch says so up to a minute later). Twitch saying it
 *   ended counts only while OBS is not streaming. Losing OBS ends it after a little while, if Twitch
 *   has not said it is live. The music fades out and pauses, if set to.
 * - **The same stream:** one that comes back within ten minutes carries on: what has played is kept,
 *   and music paused by the stream ending plays again. Nothing else starts by itself.
 * - **What has played** is kept with its times, who asked, and why a track was skipped, until the next
 *   stream starts. When not live it is since ShowSteward started. The web player's tracks are in it too, from
 *   the title the system's media controls give, noted as each starts (its end can't be seen).
 */
import { MUSIC_LIMITS, type MusicLabel } from "@showsteward/protocol";
import { systemSchedule, type Clock, type Logger, type Schedule } from "../ports/index.js";
import { defineArea, type Settings } from "../settings/index.js";
import { parseTrack } from "./area.js";
import { trackKey, type Music, type PlayOptions } from "./player.js";
import type { MusicEvent, TrackRef } from "./types.js";

/** How long the music takes to fade away when the stream ends. */
export const END_FADE_SEC = 3;
/** OBS not answering for longer than this, with nothing else saying the stream is on, is the stream ending. */
export const OBS_LOST_MS = 30_000;
/** A stream back within this long is the same one (as on the rest of ShowSteward). */
export const SAME_STREAM_MS = 10 * 60_000;
/** How often "still live" is saved, so a restart of ShowSteward mid-stream knows it is the same stream. */
const STILL_LIVE_MS = 2 * 60_000;

export interface PlayedTrack {
  /** When it began, or was skipped, in milliseconds since the Unix epoch. */
  at: number;
  track: TrackRef;
  requestedBy: string | null;
  /** "skipped, Plex was offline"; null when it played. */
  skippedWhy: string | null;
  /** For the web player's tracks, which the library doesn't have: its site's label when it played. */
  label?: MusicLabel;
}

export interface MusicHistory {
  stream: { startedAt: number; endedAt: number | null; seenAt: number } | null;
  /** Oldest first. */
  played: PlayedTrack[];
}

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
const time = (v: unknown): number | null => (typeof v === "number" && Number.isFinite(v) && v >= 0 ? Math.round(v) : null);
const words = (v: unknown, max: number): string | null => (typeof v === "string" && v !== "" ? v.slice(0, max) : null);

function parsePlayed(v: unknown): PlayedTrack | null {
  if (!isObject(v)) return null;
  const at = time(v.at);
  const track = parseTrack(v.track);
  if (at === null || !track) return null;
  const label: Pick<PlayedTrack, "label"> = v.label === "stream" ? { label: "stream" } : v.label === "listen-only" ? { label: "listen-only" } : {};
  return { at, track, requestedBy: words(v.requestedBy, 100), skippedWhy: words(v.skippedWhy, 200), ...label };
}

export const musicHistoryArea = defineArea<MusicHistory>({
  name: "music-history",
  version: 1,
  defaults: { stream: null, played: [] },
  parse(data) {
    if (!isObject(data)) throw new Error("music history must be an object");
    const s = isObject(data.stream) ? data.stream : null;
    const startedAt = time(s?.startedAt);
    return {
      stream: s && startedAt !== null ? { startedAt, endedAt: time(s.endedAt), seenAt: time(s.seenAt) ?? startedAt } : null,
      played: (Array.isArray(data.played) ? data.played : [])
        .map(parsePlayed)
        .filter((p) => p !== null)
        .slice(-MUSIC_LIMITS.played),
    };
  },
});

export interface MusicLiveDeps {
  settings: Settings;
  music: Music;
  /** Plays any playlist, a Plex one too. Returns why it would not play, or null. */
  playPlaylist(id: string, options: PlayOptions): Promise<string | null>;
  /** A track from the library began (`LibraryStore.played`). */
  played?(track: TrackRef, at: number): void;
  clock: Clock;
  logger: Logger;
  schedule?: Schedule;
}

export interface MusicLive {
  /** After the player has started. Returns a function that stops it. */
  start(): () => void;
  /** `late`: the stream was found already running. */
  twitchStarted(stream: { late: boolean }): void;
  twitchEnded(): void;
  obsStarted(): void;
  obsStopped(): void;
  /** OBS's own word for whether it is streaming, each time it is read. null: not connected. */
  obsReading(streaming: boolean | null): void;
  isLive(): boolean;
  /** Newest first. */
  history(): PlayedTrack[];
  /** Why the music could not start with the stream, in plain words; null when it did. */
  problem(): string | null;
  /** Called after the history, or whether it is live, changes. */
  subscribe(listener: () => void): () => void;
}

/** "Plex was offline." as it follows "skipped, ". */
export function skippedWords(reason: string): string {
  const why = reason.replace(/^.* was skipped\. /s, "").replace(/\.$/, "");
  return `skipped, ${/^(It|Its|The|That|This)\b/.test(why) ? why.charAt(0).toLowerCase() + why.slice(1) : why}`.slice(0, 200);
}

export function createMusicLive(deps: MusicLiveDeps): MusicLive {
  const { music, settings, clock } = deps;
  const log = deps.logger.child("music-live");
  const schedule = deps.schedule ?? systemSchedule;
  const now = (): number => clock.now().getTime();
  const listeners = new Set<() => void>();
  let twitch = false;
  /** null: not known (OBS is not connected, or hasn't said yet). */
  let obs: boolean | null = null;
  let live = false;
  let pausedByEnd = false;
  let problem: string | null = null;
  let cancelStillLive: (() => void) | null = null;
  let cancelLost: (() => void) | null = null;

  const saved = (): MusicHistory => settings.get(musicHistoryArea);
  function save(next: MusicHistory): void {
    settings.set(musicHistoryArea, next).catch((err: unknown) => log.warn("Could not save what has played", { reason: String(err) }));
  }
  const changed = (): void => [...listeners].forEach((l) => l());

  const sameStream = (s: MusicHistory["stream"]): boolean => s !== null && now() - (s.endedAt ?? s.seenAt) <= SAME_STREAM_MS;

  function stillLive(): void {
    cancelStillLive?.();
    cancelStillLive = schedule(() => {
      const h = saved();
      if (live && h.stream) save({ ...h, stream: { ...h.stream, seenAt: now() } });
      if (live) stillLive();
    }, STILL_LIVE_MS);
  }

  /** `starting`: it started just now, rather than being found running. */
  function goLive(starting: boolean): void {
    if (live) return;
    live = true;
    problem = null;
    const h = saved();
    const same = sameStream(h.stream);
    const resume = pausedByEnd && music.pausedByFade();
    pausedByEnd = false;
    save({
      stream: { startedAt: same && h.stream ? h.stream.startedAt : now(), endedAt: null, seenAt: now() },
      played: same ? h.played : [],
    });
    stillLive();
    music.setLive(true);
    changed();
    if (same) {
      if (resume) begin(() => music.play({ auto: true }).then(() => null));
      return;
    }
    if (!starting) return;
    const s = music.state().settings;
    if (s.startWithStream) begin(() => startMusic(s.startPlaylist, s.startShuffled));
  }

  function begin(play: () => Promise<string | null>): void {
    play().then(
      (why) => why !== null && say(why),
      (err: unknown) => say(err instanceof Error ? err.message : "It would not play."),
    );
  }

  function say(why: string): void {
    log.warn("The music did not start with the stream", { reason: why });
    problem = `The music could not start with your stream. ${why}`.slice(0, 300);
    changed();
  }

  async function startMusic(playlist: string | null, shuffle: boolean): Promise<string | null> {
    const { nowPlaying, playingFrom } = music.state();
    const playing = nowPlaying.status === "playing" || nowPlaying.status === "loading";
    // The web player, or music viewers can already hear, is left alone.
    if (playing && (playingFrom === "web" || (nowPlaying.track && !music.heldBack(nowPlaying.track)))) return null;
    if (playlist !== null) {
      try {
        return await deps.playPlaylist(playlist, { shuffle, auto: true });
      } catch (err) {
        // Deleted, or nothing in it can play now: music all the same.
        log.warn("The playlist to start with would not play, so the music carries on from where it was", { reason: String(err) });
      }
    }
    if (playing) await music.next();
    else await music.play({ auto: true });
    return null;
  }

  function foundObs(): void {
    cancelLost?.();
    cancelLost = null;
  }

  function goOffline(): void {
    foundObs();
    if (!live) return;
    live = false;
    cancelStillLive?.();
    cancelStillLive = null;
    const h = saved();
    if (h.stream) save({ ...h, stream: { ...h.stream, endedAt: now(), seenAt: now() } });
    pausedByEnd = music.state().settings.pauseWhenStreamEnds && music.fadeOutAndPause(END_FADE_SEC);
    music.setLive(false);
    changed();
  }

  function note(entry: PlayedTrack): void {
    const h = saved();
    save({ ...h, played: [...h.played, entry].slice(-MUSIC_LIMITS.played) });
    changed();
  }

  function onMusic(event: MusicEvent): void {
    switch (event.type) {
      case "track-started": {
        problem = null;
        if (event.track.provider === "local" || event.track.provider === "plex") deps.played?.(event.track, now());
        return;
      }
      case "outside-started":
        // The web player's: it plays on its site, so it is noted as it starts. It ends nowhere ShowSteward can see.
        note({ at: now(), track: event.track, requestedBy: null, skippedWhy: null, label: event.label });
        return;
      case "track-ended":
        // One that failed is said by the event after this one, with the reason.
        if (event.how !== "failed") note({ at: event.startedAt, track: event.track, requestedBy: event.requestedBy ?? null, skippedWhy: null });
        return;
      case "track-failed":
      case "track-passed":
        note({
          at: now(),
          track: event.track,
          requestedBy: event.requestedBy ?? null,
          skippedWhy: skippedWords(event.type === "track-failed" ? event.reason : event.why),
        });
        return;
      case "tracks-replaced": {
        const h = saved();
        if (h.played.some((p) => event.moves.has(trackKey(p.track))))
          save({ ...h, played: h.played.map((p) => ({ ...p, track: event.moves.get(trackKey(p.track)) ?? p.track })) });
        return;
      }
    }
  }

  return {
    start() {
      // What played before this start of ShowSteward belongs to a stream that may still be going.
      const h = saved();
      if (!sameStream(h.stream) && h.played.length > 0) save({ ...h, played: [] });
      const off = music.onEvent(onMusic);
      return () => {
        off();
        cancelStillLive?.();
        cancelStillLive = null;
        foundObs();
      };
    },
    twitchStarted({ late }) {
      twitch = true;
      foundObs();
      goLive(!late);
    },
    twitchEnded() {
      twitch = false;
      if (obs !== true) goOffline();
    },
    obsStarted() {
      obs = true;
      foundObs();
      goLive(true);
    },
    obsStopped() {
      obs = false;
      // Twitch follows within a minute; until then its "live" is out of date.
      twitch = false;
      goOffline();
    },
    obsReading(streaming) {
      if (streaming === null) {
        const was = obs;
        obs = null;
        // Nothing else says the stream is still on. The connection may only have dropped for a moment.
        if (was === true && !twitch) cancelLost = schedule(goOffline, OBS_LOST_MS);
        return;
      }
      // Only the first reading after OBS connects is news; from then on it says itself when it starts and stops.
      if (obs !== null) return;
      obs = streaming;
      foundObs();
      if (streaming) goLive(false);
      else if (live && !twitch) goOffline();
    },
    isLive: () => live,
    history: () => [...saved().played].reverse(),
    problem: () => problem,
    subscribe(listener) {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },
  };
}
