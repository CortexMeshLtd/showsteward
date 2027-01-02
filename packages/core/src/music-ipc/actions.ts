/**
 * What a rule (or a reward, a command, a deck button) can do with the music (S-17 "Music"):
 *
 * - "music.control": lower it on stream and bring it back, play, pause, skip, exclude a track, or set the volume.
 * - "music.play": play a playlist or a track, or put it in the queue. The viewer who set the rule
 *   off is kept as who asked for it. While live, "Do not stream" music is refused (decision record 50).
 *
 * Music lowered by a rule stays down until a step raises it, the streamer moves the Stream volume,
 * or the rule is stopped part-way. Test runs change nothing and say what they would have done.
 */
import { MUSIC_LIMITS, musicTrackKeySchema, type MusicTrackKey } from "@showsteward/protocol";
import { personOf, type ActionDefinition } from "../engine/index.js";
import { NOTHING_PLAYED, playsNow, type Music, type TrackRef } from "../music/index.js";
import type { LibraryStore } from "../music-library/index.js";
import type { MusicPlayback } from "./playback.js";

export const MUSIC_ACTIONS = { control: "music.control", play: "music.play" } as const;

/** How long it takes to come back when the rule that lowered it is stopped part-way. */
const COME_BACK_SEC = 1;
const MAX_SECONDS = 30;

export type MusicControlStep =
  | { do: "lower"; percent: number; seconds: number }
  | { do: "raise"; seconds: number }
  | { do: "volume"; percent: number }
  | { do: "play" | "pause" | "toggle" | "next" | "exclude" };

export type MusicPlayStep = { when: "now" | "next" | "last" } & ({ playlist: string } | { track: MusicTrackKey });

export interface MusicActionDeps {
  music: Music;
  library: Pick<LibraryStore, "select" | "rows">;
  playback: Pick<MusicPlayback, "playPlaylist" | "playlistNames" | "playlistTracks" | "excludeCurrent">;
}

const percentOf = (v: unknown, what: string): number => {
  if (typeof v !== "number" || !Number.isInteger(v) || v < 0 || v > 100) throw new Error(`${what} must be a whole number from 0 to 100`);
  return v;
};
const secondsOf = (v: unknown): number => {
  if (typeof v !== "number" || !Number.isFinite(v) || v < 0 || v > MAX_SECONDS) throw new Error(`seconds must be from 0 to ${MAX_SECONDS}`);
  return v;
};

function parseControl(p: Record<string, unknown>): MusicControlStep {
  switch (p.do) {
    case "lower":
      return { do: "lower", percent: percentOf(p.percent, "percent"), seconds: secondsOf(p.seconds ?? 0.5) };
    case "raise":
      return { do: "raise", seconds: secondsOf(p.seconds ?? 2) };
    case "volume":
      return { do: "volume", percent: percentOf(p.percent, "percent") };
    case "play":
    case "pause":
    case "toggle":
    case "next":
    case "exclude":
      return { do: p.do };
    default:
      throw new Error("do must be lower, raise, play, pause, toggle, next, exclude or volume");
  }
}

function parsePlay(p: Record<string, unknown>): MusicPlayStep {
  const { when = "now" } = p;
  if (when !== "now" && when !== "next" && when !== "last") throw new Error("when must be now, next or last");
  if (typeof p.playlist === "string" && p.playlist !== "" && p.playlist.length <= 100) return { when, playlist: p.playlist };
  const track = musicTrackKeySchema.safeParse(p.track);
  if (track.success) return { when, track: track.data };
  throw new Error("choose a playlist or a track");
}

export function createMusicActions(deps: MusicActionDeps): { control: ActionDefinition<MusicControlStep>; play: ActionDefinition<MusicPlayStep> } {
  const { music, playback, library } = deps;
  /** `done`, when that is so. */
  const played = (done: string): string => {
    const { nowPlaying, playingFrom } = music.state();
    return playsNow(nowPlaying.status, playingFrom) ? done : NOTHING_PLAYED;
  };
  const percent = (): number => Math.round(music.state().settings.streamVolume * 100);

  const control: ActionDefinition<MusicControlStep> = {
    name: MUSIC_ACTIONS.control,
    label: "Lower, raise, pause or skip the music",
    outsideEffects: false,
    parse: parseControl,
    async run(step, ctx) {
      const would = (what: string): void => ctx.note(`Test run: would ${what}.`);
      switch (step.do) {
        case "lower":
          if (ctx.test) return would(`lower the music to ${step.percent}%`);
          music.lowerStream(step.percent / 100, step.seconds, ctx.runId);
          // A rule stopped part-way never reaches the step that brings the music back.
          ctx.runSignal.addEventListener("abort", () => music.raiseStream(COME_BACK_SEC, ctx.runId), { once: true });
          return ctx.note(`Music lowered to ${Math.min(step.percent, percent())}%`);
        case "raise":
          if (ctx.test) return would(`raise the music back to ${percent()}%`);
          // Its own lowering ends. A rule that only raises ends every other's.
          music.raiseStream(step.seconds, music.isLowered(ctx.runId) ? ctx.runId : undefined);
          return ctx.note(music.isLowered() ? "Music stays lowered until another rule has finished with it" : `Music raised back to ${percent()}%`);
        case "volume":
          if (ctx.test) return would(`set the music's volume on stream to ${step.percent}%`);
          music.setVolumeFraction("stream", step.percent / 100);
          return ctx.note(`Music volume on stream set to ${step.percent}%`);
        case "play":
          if (ctx.test) return would("play the music");
          if (!music.isPlaying()) await music.play({ auto: true });
          return ctx.note(played("Music playing"));
        case "pause":
          if (ctx.test) return would("pause the music");
          music.pause();
          return ctx.note("Music paused");
        case "toggle": {
          const on = music.isPlaying();
          if (ctx.test) return would(on ? "pause the music" : "play the music");
          if (on) music.pause();
          else await music.play({ auto: true });
          return ctx.note(on ? "Music paused" : played("Music playing"));
        }
        case "next":
          if (ctx.test) return would("skip to the next track");
          await music.next();
          return ctx.note(played("Skipped to the next track"));
        case "exclude": {
          if (ctx.test) return would("exclude the track playing and skip to the next");
          const done = playback.excludeCurrent();
          if ("why" in done) throw new Error(done.why);
          return ctx.note(`"${done.track.title}" is excluded`);
        }
      }
    },
  };

  function trackOf(key: MusicTrackKey): TrackRef {
    const [track] = library.select({ kind: "tracks", tracks: [key] });
    if (!track) throw new Error("That track is no longer in your library.");
    return track;
  }
  const playlistName = (id: string): string | undefined => playback.playlistNames().find((p) => p.id === id)?.name;

  const play: ActionDefinition<MusicPlayStep> = {
    name: MUSIC_ACTIONS.play,
    label: "Play a playlist or a track",
    outsideEffects: false,
    parse: parsePlay,
    problem(step) {
      if ("playlist" in step) return playlistName(step.playlist) === undefined ? "That playlist no longer exists. Choose another one." : null;
      return library.rows([step.track])[0] ? null : "That track is no longer in your library. Choose another one.";
    },
    async run(step, ctx) {
      const name = "playlist" in step ? playlistName(step.playlist) : trackOf(step.track).metadata.title;
      if (name === undefined) throw new Error("That playlist no longer exists.");
      const what = `"${name}"`;
      const where = step.when === "now" ? "" : step.when === "next" ? " next" : " at the end of the queue";
      if (ctx.test) return ctx.note(`Test run: would ${step.when === "now" ? "play" : "put"} ${what}${where}.`);
      const person = personOf(ctx.event);
      const viewer = person && !(person.roles ?? []).includes("broadcaster") ? person.displayName.slice(0, MUSIC_LIMITS.playlistName) : null;
      // Never by hand, so "Do not stream" music can't be played by a rule while live.
      const options = { requestedBy: viewer, auto: true };
      if (step.when === "now") {
        const why = "playlist" in step ? await playback.playPlaylist(step.playlist, options) : await music.playNow(trackOf(step.track), options);
        if (why !== null) throw new Error(why);
      } else {
        const tracks = "playlist" in step ? await playback.playlistTracks(step.playlist) : [trackOf(step.track)];
        if (music.addToQueue(tracks, { next: step.when === "next", ...options }) === 0) throw new Error("The queue is full, so nothing was added.");
      }
      ctx.note(`${step.when === "now" ? "Playing" : "Added"} ${what}${where}${viewer ? `, for ${viewer}` : ""}`);
    },
  };

  return { control, play };
}
