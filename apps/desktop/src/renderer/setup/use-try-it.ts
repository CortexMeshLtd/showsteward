/** W-16 "Try it before you go live": a test alert, a track and a look at OBS, each saying what really happened. */
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { MusicTrack, ObsWindowState } from "@showsteward/protocol";
import { useToaster, spell } from "@showsteward/ui";
import type { ConnectionState } from "../../bridge/api.js";
import { useBridge } from "../bridge.js";
import { errorWords } from "../connections/twitch-shared.js";
import { musicFailure } from "../music/failure.js";
import { useMusicLive } from "../music/live.js";
import { obsCheckProblems } from "./setup-facts.js";

/** How often the overlay's page is asked after: it appears as soon as a scene with it is on screen. */
const LOOK_EVERY_MS = 3_000;
/** How long a track may take to start, so "Playing" is only said once it is. */
const START_WITHIN_MS = 6_000;

export interface TryIt {
  busy: "alert" | "track" | "obs" | null;
  /** Why it can't be pressed; null when it can. */
  alertWhy: string | null;
  obsWhy: string | null;
  trackWhy: string | null;
  track: MusicTrack | null;
  playing: boolean;
  testAlert: () => Promise<void>;
  playOrPause: () => Promise<void>;
  checkObs: () => Promise<void>;
}

/** Whether the overlay's page is open in OBS now; null until the Core has said. */
export function useOverlayPage(connection: ConnectionState | null): boolean | null {
  const bridge = useBridge();
  const [open, setOpen] = useState<boolean | null>(null);
  useEffect(() => {
    if (connection !== "connected") return;
    let current = true;
    const look = (): void =>
      void bridge.request("app.getStatus", {}).then(
        (status) => current && setOpen(status.overlayPage ?? false),
        () => undefined,
      );
    look();
    const timer = setInterval(look, LOOK_EVERY_MS);
    return () => {
      current = false;
      clearInterval(timer);
    };
  }, [bridge, connection]);
  return open;
}

/** A track to try: the one last played or next in the queue, or else the first that can play of an album in the library. */
function useTrack(connection: ConnectionState | null, known: MusicTrack | null, hasMusic: boolean): { track: MusicTrack | null; looked: boolean } {
  const bridge = useBridge();
  const [found, setFound] = useState<MusicTrack | null>(null);
  const [looked, setLooked] = useState(false);
  const needed = connection === "connected" && known === null && hasMusic;
  useEffect(() => {
    if (!needed) return;
    let current = true;
    void (async () => {
      const overview = await bridge.request("musicLibrary.overview", {});
      let track = overview.recentlyPlayed.find((t) => t.available) ?? null;
      for (const album of overview.recentlyAdded) {
        if (track) break;
        track = (await bridge.request("musicLibrary.album", { id: album.id })).tracks.map((t) => t.track).find((t) => t.available) ?? null;
      }
      if (!current) return;
      setFound(track);
      setLooked(true);
    })().catch(() => current && setLooked(true));
    return () => {
      current = false;
    };
  }, [bridge, needed]);
  return { track: known ?? found, looked };
}

export function useTryIt(connection: ConnectionState | null, obs: ObsWindowState | null, overlayPage: boolean | null): TryIt {
  const bridge = useBridge();
  const toaster = useToaster();
  const connected = connection === "connected";
  const music = useMusicLive("music.state", connection).value;
  const queue = useMusicLive("music.queue", connection).value;
  const sources = useMusicLive("music.sources", connection).value;
  const tracks = sources?.sources.reduce((n, s) => n + s.tracks, 0) ?? 0;
  const ready = useMemo(() => [music?.track, queue?.items[0]?.track].find((t) => t?.available) ?? null, [music?.track, queue]);
  const { track, looked } = useTrack(connection, ready, tracks > 0);
  const playing = music?.status === "playing" || music?.status === "loading";
  const [busy, setBusy] = useState<TryIt["busy"]>(null);
  const alive = useRef(true);
  useEffect(() => {
    alive.current = true;
    return () => void (alive.current = false);
  }, []);
  const musicNow = useRef(music);
  musicNow.current = music;

  const run = async (what: NonNullable<TryIt["busy"]>, problem: string, work: () => Promise<void>, words = errorWords): Promise<void> => {
    setBusy(what);
    try {
      await work();
    } catch (err) {
      toaster.show({ kind: "problem", title: problem, text: words(err) });
    } finally {
      if (alive.current) setBusy(null);
    }
  };

  const started = useCallback(async (): Promise<boolean> => {
    const until = Date.now() + START_WITHIN_MS;
    while (Date.now() < until && alive.current) {
      if (musicNow.current?.status === "playing") return true;
      await new Promise((resolve) => setTimeout(resolve, 100));
    }
    return false;
  }, []);

  return {
    busy,
    alertWhy: !connected
      ? "Waiting for the background service."
      : overlayPage
        ? null
        : overlayPage === null
          ? "Looking for the overlay in OBS…"
          : "Open OBS on a scene with ShowSteward Overlay in it first.",
    obsWhy: !connected ? "Waiting for the background service." : obs?.status === "connected" ? null : "Open OBS first. ShowSteward connects to it by itself.",
    trackWhy: !connected
      ? "Waiting for the background service."
      : track
        ? null
        : tracks === 0
          ? "Add some music first."
          : looked
            ? "None of your music can play just now."
            : "Looking for a track that can play…",
    track,
    playing,
    testAlert: () =>
      run("alert", "The test alert could not be sent", async () => {
        const result = await bridge.request("alerts.test", { kind: "follow" });
        toaster.show(
          result.played.length > 0
            ? { kind: "done", title: "Test alert sent. Look at the OBS preview." }
            : { kind: "problem", title: "The test alert did not play", text: result.message },
        );
      }),
    playOrPause: () =>
      run(
        "track",
        "The track did not play",
        async () => {
          if (playing) return void (await bridge.request("music.control", { action: "pause" }));
          if (!track) return;
          let note: string | null = null;
          if (ready) await bridge.request("music.control", { action: "play" });
          else {
            const outcome = await bridge.request("music.play", { selection: { kind: "tracks", tracks: [{ provider: track.provider, id: track.id }] } });
            if (!outcome.ok) {
              toaster.show({ kind: "problem", title: "The track did not play", text: outcome.message ?? "Try again." });
              return;
            }
            note = outcome.message;
          }
          if (await started()) {
            const now = musicNow.current;
            toaster.show({
              kind: "done",
              title: `Playing ${now?.track?.title ?? track.title}`,
              text:
                note ??
                (now?.onStream === false
                  ? spell("Only you hear it. Your viewers do not, as it is not reaching OBS or is not labelled for stream.")
                  : undefined),
            });
          } else if (alive.current)
            toaster.show({
              kind: "problem",
              title: "The track has not started",
              text: musicNow.current?.problem ?? "Check that OBS is open with ShowSteward Music in it.",
            });
        },
        (err) => musicFailure(err),
      ),
    checkObs: () =>
      run("obs", "OBS could not be checked", async () => {
        const [found, routing, status] = await Promise.all([
          bridge.request("obs.checkSources", {}),
          bridge.request("music.getRouting", {}),
          bridge.request("app.getStatus", {}),
        ]);
        const problems = obsCheckProblems({ sources: found, music: routing, overlayPage: status.overlayPage ?? false });
        toaster.show(
          problems.length === 0
            ? { kind: "done", title: "OBS is connected. Both sources are responding." }
            : { kind: "problem", title: "OBS is connected, but something needs a look", text: problems.join(" ") },
        );
      }),
  };
}
