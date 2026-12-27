/**
 * What the music screens ask the Core to do, with the words that say how it went. One place, so
 * "Play next" reads the same in a track's menu, an album, the queue and the dashboard.
 */
import { useMemo } from "react";
import type { MusicSelection, MusicStateView, MusicTrack, MusicTrackKey } from "@showsteward/protocol";
import { useToaster, spell, spelt } from "@showsteward/ui";
import { useBridge } from "../bridge.js";
import { musicFailure } from "./failure.js";
import { countWords, keyOf, playlistHref, trackKey } from "./music-format.js";

/** Sent in this window when favourites or excluded tracks change here, so its lists show them as they are now. */
export const MARKS_CHANGED = "showsteward:track-marks";

const UNDO_MS = 10_000;
/** The message with Undo for a track excluded from this window: it goes once the track is put back. */
const undoable = new Map<string, number>();

export interface MusicActions {
  /** Plays it now. `name` is for the message: "Evening Light". */
  play: (selection: MusicSelection, name: string, options?: { startAt?: MusicTrackKey; shuffle?: boolean }) => Promise<void>;
  /** Adds it to the queue, or to its front (`next`). `excluded`: it is one track, and an excluded one. */
  queue: (selection: MusicSelection, name: string, next?: boolean, excluded?: boolean) => Promise<void>;
  /** Resolves with whether it worked. */
  addToPlaylist: (playlist: { id: string; name: string }, selection: MusicSelection) => Promise<boolean>;
  /** Makes a playlist, with these in it when given. Resolves with its id, or null when it was not made. */
  createPlaylist: (name: string, selection?: MusicSelection) => Promise<string | null>;
  favourite: (tracks: readonly MusicTrack[], on: boolean) => Promise<void>;
  /**
   * Excludes this track (S-M18), which skips it when it is the one playing, or puts it back. Resolves with
   * whether it worked. `oneMessage`: its message takes the place of those of the tracks before it.
   */
  exclude: (track: MusicTrack, on: boolean, oneMessage?: boolean) => Promise<boolean>;
  control: (action: "play" | "pause" | "toggle" | "stop" | "next" | "previous") => Promise<void>;
  /** `track`: the one the place is in. */
  seek: (positionSec: number, track: MusicTrackKey) => Promise<void>;
  setVolume: (output: "stream" | "listen", fraction: number) => Promise<void>;
  setMode: (mode: { shuffle?: boolean; repeat?: MusicStateView["repeat"]; sendToStream?: boolean }) => Promise<void>;
  /** Runs `work`, and says `title` with the reason when it fails. Resolves with whether it worked. */
  attempt: (title: string, work: () => Promise<unknown>) => Promise<boolean>;
  /** Shows a music page: here in the Studio, or in the Studio from the dashboard. */
  open: (route: string) => void;
}

/** A page's own address fits the window process's rule for routes; one with an unusual id opens Music instead. */
const OPENABLE = /^#[a-z0-9][a-z0-9/_-]{0,95}$/;
const inStudio = (): boolean => location.pathname.endsWith("/studio.html");

export function useMusicActions(): MusicActions {
  const bridge = useBridge();
  const toaster = useToaster();
  return useMemo<MusicActions>(() => {
    const attempt: MusicActions["attempt"] = async (title, work) => {
      try {
        await work();
        return true;
      } catch (err) {
        toaster.show({ kind: "problem", title, text: musicFailure(err) });
        return false;
      }
    };
    const open = (route: string): void => {
      if (inStudio()) location.hash = route;
      else void bridge.windows.open("studio", OPENABLE.test(route) ? route : "#music").catch(() => undefined);
    };
    const exclude: MusicActions["exclude"] = (track, on, oneMessage = false) =>
      attempt(on ? `${track.title} was not excluded` : `${track.title} was not put back`, async () => {
        const { changed } = await bridge.request("music.exclude", { track: keyOf(track), on });
        window.dispatchEvent(new Event(MARKS_CHANGED));
        for (const [key, id] of undoable) {
          if (key !== trackKey(track) && !oneMessage) continue;
          toaster.dismiss(id);
          undoable.delete(key);
        }
        if (!on) toaster.show({ kind: "done", title: `${track.title} can play again` });
        else {
          const id = toaster.show({
            kind: "done",
            icon: "ban",
            title: `${track.title} is excluded`,
            text: `It won't play again. ${track.provider === "plex" ? "Nothing changes on your Plex server." : "Your file isn't touched."}`,
            // It was excluded before this press: there is nothing to take back.
            ...(changed ? { lifetimeMs: UNDO_MS, action: { label: "Undo", run: () => void exclude(track, false) } } : {}),
          });
          if (changed) undoable.set(trackKey(track), id);
        }
      });
    return {
      attempt,
      exclude,
      open,
      async play(selection, name, options = {}) {
        await attempt(`${name} did not play`, async () => {
          const outcome = await bridge.request("music.play", { selection, ...options });
          if (!outcome.ok) toaster.show({ kind: "warning", title: `${name} did not play`, text: outcome.message ?? "It can't be played now." });
          else toaster.show({ kind: outcome.message ? "info" : "done", title: `Playing ${name}`, text: outcome.message ?? undefined });
        });
      },
      async queue(selection, name, next = false, excluded = false) {
        await attempt("Nothing was added to the queue", async () => {
          const { added } = await bridge.request("music.queueAdd", { selection, next });
          if (added === 0)
            toaster.show({ kind: "warning", title: "Nothing was added to the queue", text: "The queue is full, or these tracks can't be played now." });
          else if (excluded)
            toaster.show({ kind: "info", title: "Added to the queue", text: `${name} is excluded, so it is passed over until you put it back.` });
          else if (next) toaster.show({ kind: "done", title: `${name} ${added > 1 && /^\d/.test(name) ? "play" : "plays"} next` });
          else toaster.show({ kind: "done", title: added === 1 ? "Added to the queue" : `${countWords(added, "track")} added to the queue` });
        });
      },
      addToPlaylist(playlist, selection) {
        return attempt(`Nothing was added to ${playlist.name}`, async () => {
          const { added } = await bridge.request("music.playlistAdd", { id: playlist.id, selection });
          if (added === 0) toaster.show({ kind: "info", title: `Nothing new for ${playlist.name}`, text: "These tracks are in it already, or it is full." });
          else toaster.show({ kind: "done", title: added === 1 ? `Added to ${playlist.name}` : `${countWords(added, "track")} added to ${playlist.name}` });
        });
      },
      async createPlaylist(name, selection) {
        let id: string | null = null;
        await attempt("The playlist was not made", async () => {
          const made = await bridge.request("music.playlistCreate", { name, ...(selection ? { selection } : {}) });
          id = made.id;
          toaster.show({
            kind: "done",
            title: "New playlist created",
            text: made.added > 0 ? `${countWords(made.added, "track")} in ${name}` : undefined,
            ...(selection ? { action: { label: "Open it", run: () => open(playlistHref(made.id)) }, lifetimeMs: 6_000 } : {}),
          });
        });
        return id;
      },
      async favourite(tracks, on) {
        await attempt(spell("Your favourites did not change"), async () => {
          await bridge.request("musicLibrary.setFavourite", { tracks: tracks.map(keyOf), on });
          window.dispatchEvent(new Event(MARKS_CHANGED));
          const what = tracks.length === 1 ? tracks[0]!.title : countWords(tracks.length, "track");
          toaster.show({ kind: "done", title: on ? spelt`${what} added to favourites` : spelt`${what} removed from favourites` });
        });
      },
      control: async (action) => void (await attempt("The player did not change", () => bridge.request("music.control", { action }))),
      seek: async (positionSec, track) =>
        void (await attempt("The player did not move", () => bridge.request("music.seek", { positionSec, track: keyOf(track) }))),
      setVolume: async (output, fraction) =>
        void (await attempt("The volume did not change", () => bridge.request("music.setVolume", { output, fraction: Math.min(1, Math.max(0, fraction)) }))),
      setMode: async (mode) => void (await attempt("The player did not change", () => bridge.request("music.setMode", mode))),
    };
  }, [bridge, toaster]);
}
