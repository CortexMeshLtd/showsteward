/**
 * Music (milestones M9 and M13): folders and Plex in one library, the player, other apps' and websites' music, and where it all plays.
 */
import { randomUUID } from "node:crypto";
import os from "node:os";
import path from "node:path";
import { MUSIC_PAGE_MOUNT, webPlayerTestOrigin, type AppMethodHandlers } from "@showsteward/protocol";
import { ART_SIDE, createArtwork, createMusicLibrary, createShrink, SAMPLE_COVER } from "../../music-library/index.js";
import { contentTypeFor, type OverlayServer, readPageBuild, type ResolveMusicFile } from "../../overlay-server/index.js";
import { createMusic, createMusicLive, type MusicLive } from "../../music/index.js";
import { createMusicActions, createMusicLibraryHandlers, createMusicPlayback, moveDuckSetting, sourcesView } from "../../music-ipc/index.js";
import { createMusicAudioHandlers, createMusicChannel, createMusicObsSource, createMusicOutputs, type MusicOutputs } from "../../music-audio/index.js";
import { createMusicFolders } from "../../music-folders/index.js";
import { createNodeProcessRunner, defaultFfmpegDir, ffmpegIn } from "../../media-convert/index.js";
import { createNowPlaying } from "../../now-playing/index.js";
import { createOtherApps, SHOWSTEWARD_APP_ID } from "../../other-apps/index.js";
import { createPlex, leavePlayer, plexSourceStatuses } from "../../plex/index.js";
import { createWebPlayer, createWebPlayerHandlers } from "../../web-player/index.js";
import {
  settingsMonitoringMemory,
  settingsMusicSourceMemory,
  settingsMusicVodMemory,
  settingsSceneMemory,
  settingsSourceMemory,
} from "../../obs-sources/index.js";
import { systemSchedule } from "../../ports/index.js";
import type { MixerCore } from "../../mixer/index.js";
import type { Obs, ObsState } from "../../obs/index.js";
import type { Tray } from "../../tray/index.js";
import { followTracks } from "../follow-tracks.js";
import { partTopic, stateTopic } from "../state-topics.js";
import type { Shared } from "./shared.js";

export interface MusicNeeds {
  tray: Tray | null;
  /** Music's topics go out only while the Core starts or runs. */
  serving: () => boolean;
  rules: () => Parameters<typeof followTracks>[0]["rules"];
  /** Why the now-playing card isn't on stream, or null. */
  cardNotOnStream: () => string | null;
  /** The playlists as the windows get them. */
  playlists: Parameters<typeof createMusicLibraryHandlers>[0]["playlists"];
}

/** The library, the player and where its music comes from. */
export function assembleMusic({ deps, settings, secrets, clock, logger, diagnostics, bus, steps, cleanups, publish }: Shared, needs: MusicNeeds) {
  const { tray } = needs;
  // Music (milestone M9). The library (decision record 50): folders and Plex libraries in one index, in <data>/music.
  // Album pictures are served at /music-art/<key>; a track's file is found by its id with musicFolders.fileOf.
  const musicDir = path.join(deps.dataRoot, "music");
  const artworkDir = path.join(musicDir, "artwork");
  const musicArtwork = createArtwork({
    dir: artworkDir,
    shrink: createShrink({ paths: ffmpegIn(deps.ffmpegDir ?? defaultFfmpegDir()), run: createNodeProcessRunner(), dir: artworkDir, side: ART_SIDE, logger }),
    clock,
    logger,
  });
  // The made-up track in the Studio's preview of a now-playing look.
  musicArtwork.later("sample", () => Promise.resolve(SAMPLE_COVER));
  const musicLibrary = createMusicLibrary({ dir: musicDir, settings, artwork: musicArtwork, clock, logger, starter: deps.starterMusicDir !== undefined });
  let musicLibraryVersion = 0;
  /** Counts changes to which tracks and playlists there are, and which of them viewers may hear, for the pre-show check. */
  let musicToPlayVersion = 0;
  diagnostics.registerHealth("music library", () => musicLibrary.health());
  // The player plays nothing by itself: providers (folders, Plex) and playback pages attach to it. The
  // library says each track's label and whether it can play.
  const music = createMusic({
    settings,
    clock,
    logger,
    label: (track) => musicPlayback.label(track),
    whyNot: (track) => musicPlayback.whyNot(track),
    excluded: (track) => musicPlayback.excluded(track),
    library: () => [...musicLibrary.all("local"), ...musicLibrary.all("plex")],
    standing: () => musicLibrary.standing(),
  });
  const musicPlayback = createMusicPlayback({
    music,
    library: musicLibrary,
    findFiles: (files) => musicFolders.findFiles(files),
    fileOf: (id) => musicFolders.fileOf(id),
    live: () => musicLive,
    publish: (topic, payload) => {
      if (topic === "music.playlists") musicToPlayVersion++;
      if (needs.serving()) publish(topic, payload as never); // each topic's own payload (PlaybackTopics)
    },
    clock,
    logger,
  });
  const musicLive: MusicLive = createMusicLive({
    settings,
    music,
    playPlaylist: (id, options) => musicPlayback.playPlaylist(id, options),
    played: (track, at) => musicLibrary.played({ provider: track.provider as "local" | "plex", id: track.id }, at),
    clock,
    logger,
  });
  // What another app is playing (S-M10), and media control for ShowSteward's own sessions (part G).
  const otherApps = createOtherApps({ settings, tray, platform: deps.platformForTests ?? process.platform, schedule: systemSchedule, logger });
  // O-04 and S-M11: the now-playing widget, from ShowSteward's own music first, then a followed app.
  const nowPlaying = createNowPlaying({
    own: () => musicPlayback.state(),
    otherApp: () => otherApps.state().now,
    card: () => musicPlayback.settings().card,
    cannotShow: () => needs.cardNotOnStream(),
    clock,
    schedule: systemSchedule,
    logger,
  });
  let started = false;
  diagnostics.registerHealth("music", () => music.health());
  const musicFolders = createMusicFolders({
    library: musicLibrary,
    dataRoot: deps.dataRoot,
    starterDir: deps.starterMusicDir,
    playlists: {
      count(ids) {
        const counts = new Map<string, number>(ids.map((id) => [id, 0]));
        for (const { tracks } of music.state().playlists)
          for (const { track } of tracks) {
            const count = track.provider === "local" ? counts.get(track.id) : undefined;
            if (count !== undefined) counts.set(track.id, count + 1);
          }
        return counts;
      },
      forget(ids) {
        const gone = new Set(ids);
        for (const { id, tracks } of music.state().playlists)
          for (const { index, track } of [...tracks].reverse()) if (track.provider === "local" && gone.has(track.id)) music.removeFromPlaylist(id, index);
      },
      replace(moves) {
        musicPlayback.replaceTracks(moves);
        void followTracks({ rules: needs.rules(), settings, logger }, moves);
      },
    },
    clock,
    logger,
  });
  music.registerProvider(musicFolders.provider);
  // Plex (S-M08, S-M09).
  const plex = createPlex({
    settings,
    secrets,
    registerSecret: (value) => diagnostics.registerSecret(value),
    library: musicLibrary,
    clock,
    logger,
    appVersion: deps.app.version,
    cacheDir: path.join(deps.dataRoot, "cache", "plex"),
    plex: deps.plex ?? "off",
    onSignedOut: () => void leavePlayer(music).catch((err: unknown) => logger.info("Nothing to play after signing out of Plex", { reason: String(err) })),
  });
  music.registerProvider(plex.provider);
  musicPlayback.addPlaylistSource(plex.playlists);
  diagnostics.registerHealth("Plex", () => plex.health());
  /** What viewers can hear, for !song, {song} and {song_artist}. */
  const songOnStream = (): { title: string; artist: string; album: string } | null => {
    const now = musicPlayback.state();
    if (now.status !== "playing" || !now.onStream || !now.track) return null;
    return { title: now.track.title, artist: now.track.artist, album: now.track.album ?? "" };
  };
  // S-M17: the web player. It takes turns with the player, and its sites' labels are kept by the library.
  const webPlayer = createWebPlayer({
    settings,
    labels: musicLibrary,
    player: music,
    media: otherApps.sessions,
    mediaApps: [SHOWSTEWARD_APP_ID],
    sendToStream: () => music.state().settings.sendToStream,
    logger,
    testOrigin: webPlayerTestOrigin(deps.webPlayerTestSite, deps.dataRoot, os.tmpdir()),
  });

  const musicActions = createMusicActions({ music, library: musicLibrary, playback: musicPlayback });

  return {
    music,
    musicLibrary,
    musicPlayback,
    musicFolders,
    musicArtwork,
    musicActions,
    nowPlaying,
    otherApps,
    plex,
    webPlayer,
    songOnStream,
    /** Changes when a track or playlist does, or whether viewers may hear one. */
    toPlayVersion: () => musicToPlayVersion,
    handlers: {
      // Music (milestone M9): each part replaces its own group.
      ...musicPlayback.handlers,
      ...createMusicLibraryHandlers({
        library: musicLibrary,
        folders: musicFolders,
        playlists: () => needs.playlists(),
      }),
      ...plex.handlers,
      // S-M11 "Show it now", and S-M10 "What another app is playing" (part G).
      "music.showCard": () => nowPlaying.showNow(),
      "otherApps.get": () => otherApps.state(),
      "otherApps.set": (change) => otherApps.set(change),
      "otherApps.look": () => otherApps.look(),
      ...createWebPlayerHandlers(webPlayer),
    } satisfies Partial<AppMethodHandlers>,
    topics: [
      partTopic("otherApps.state", otherApps),
      partTopic("plex.state", plex),
      partTopic("webPlayer.state", webPlayer),
      stateTopic(
        "webPlayer.links",
        () => webPlayer.sound.links(),
        (say) => webPlayer.sound.onLinks(say),
      ),
      // The player publishes its own (needs.serving), and the sources only when they read differently.
      stateTopic("music.state", () => musicPlayback.state(), null),
      stateTopic("music.queue", () => musicPlayback.queue(), null),
      stateTopic("music.playlists", () => musicPlayback.playlists(), null),
      stateTopic("music.settings", () => musicPlayback.settings(), null),
      stateTopic("music.sources", () => sourcesView(musicLibrary), null),
      stateTopic("music.libraryChanged", () => ({ version: musicLibraryVersion }), null),
    ],
    async start(obs: Obs | null): Promise<void> {
      // The library before the player, which carries on through it. Its folders are looked at once everything has started.
      await steps.start("The music library", () => musicLibrary.open());
      let lastMusicSources = "";
      cleanups.push(
        musicLibrary.onSources(() => {
          const view = sourcesView(musicLibrary);
          const key = JSON.stringify(view);
          if (key === lastMusicSources) return;
          lastMusicSources = key;
          publish("music.sources", view);
        }),
        // musicPlayback tells the player itself.
        musicLibrary.onChange(({ tracks }) => {
          if (tracks) musicToPlayVersion++;
          publish("music.libraryChanged", { version: ++musicLibraryVersion });
        }),
        music.subscribe((_state, change) => void (change === "playlists" && musicToPlayVersion++)),
      );
      // Before the player, so the Plex tracks in its queue are known when it opens. Connecting carries on by itself.
      cleanups.push(
        plex.subscribe((state) => {
          // S-M10 lists the Plex libraries beside the folders, and says when one is being read or can't be reached.
          for (const { id, status } of plexSourceStatuses(state)) musicLibrary.setStatus(id, status);
        }),
      );
      await steps.start("Plex", () => plex.start());
      cleanups.push(plex.watchPlayer(music));
      started = await steps.start("Music", () => {
        music.start();
        cleanups.push(musicPlayback.start(), musicLive.start(), moveDuckSetting({ settings, music, logger }));
        // S-M12 "When my stream starts": whichever says so first, Twitch or OBS.
        cleanups.push(
          bus.subscribe(
            (event, meta) => {
              if (meta.test) return;
              if (event.type === "stream.started") musicLive.twitchStarted({ late: (event.payload as { late?: unknown } | null)?.late === true });
              else if (event.type === "stream.ended") musicLive.twitchEnded();
              else if (event.type === "obs.stream.started") musicLive.obsStarted();
              else musicLive.obsStopped();
            },
            { types: ["stream.started", "stream.ended", "obs.stream.started", "obs.stream.stopped"] },
          ),
        );
        const obsSaid = (state: ObsState): void => {
          if (state.status !== "connected") musicLive.obsReading(null);
          else if (state.readings) musicLive.obsReading(state.readings.streaming);
        };
        if (obs) cleanups.push(obs.subscribe(obsSaid));
      });
      await steps.start("Your music folders", () => musicFolders.start());
      cleanups.push(
        // "Send music to stream" decides where the site's sound goes too, and isn't among the settings `onSettingsChange` tells of.
        music.subscribe((_, change) => {
          if (change === "settings") webPlayer.refresh();
        }),
      );
      await steps.start("The web player", () => void cleanups.push(webPlayer.start()));
    },
    /** Once the overlay is up: `changed` draws it again. */
    async startOnStream(changed: () => void): Promise<void> {
      cleanups.push(
        nowPlaying.subscribe(changed),
        music.subscribe(() => nowPlaying.refresh()),
        musicPlayback.onSettingsChange(() => nowPlaying.refresh()),
        otherApps.subscribe(() => {
          nowPlaying.refresh();
          // Whether a site can be played, paused and skipped from here goes with it.
          webPlayer.refresh();
        }),
        () => nowPlaying.stop(),
      );
      await steps.start("What other apps are playing", () => cleanups.push(otherApps.start()));
      nowPlaying.refresh();
    },
    /** Where the player was, saved. */
    async savePlace(): Promise<void> {
      if (started) await steps.stop("The music position", () => music.close());
    },
  };
}

export interface MusicSoundNeeds {
  parts: ReturnType<typeof assembleMusic>;
  obs: Obs | null;
  overlay: () => OverlayServer | null;
  windowProcess: Parameters<typeof createMusicOutputs>[0]["windowProcess"];
  startWindowProcess: Parameters<typeof createMusicOutputs>[0]["startWindowProcess"];
  /** The mixer (decision 81), made after this: what it has muted, what it needs before the music leaves VODs, and the scenes it keeps the music silent in. */
  mixer: () => Pick<MixerCore, "isReplaced" | "needsSplit" | "musicLeftOut" | "musicScenes">;
}

/** Where the music is heard (S-M13): the music page in OBS and the app's own Listen player, over the overlay server. */
export function assembleMusicSound(
  { deps, settings, clock, logger, steps, cleanups, publish }: Shared,
  { parts, obs, overlay, windowProcess, startWindowProcess, mixer }: MusicSoundNeeds,
) {
  const { music, musicPlayback, musicFolders, webPlayer } = parts;
  const musicPageUrl = (): string | null => {
    try {
      return overlay()?.pageUrl(MUSIC_PAGE_MOUNT) ?? null;
    } catch {
      return null;
    }
  };
  const sourceListeners = new Set<() => void>();
  const musicListenKey = randomUUID();
  const musicPageDir = deps.musicPageDir ? path.resolve(deps.musicPageDir) : null;
  const musicChannel = createMusicChannel({
    player: music,
    listenKey: musicListenKey,
    clock,
    logger,
    pageBuild: () => (musicPageDir ? readPageBuild(musicPageDir) : null),
    joinWebSound: (kind, send) => webPlayer.sound.join(kind, send),
    onChange: () => musicOutputs.changed(),
  });
  /** A track's file, for /music-files/<id>: only ids the library knows, and only files in the folder it names. */
  const musicFile: ResolveMusicFile = (id) => {
    const file = musicFolders.fileOf(id);
    const contentType = file === null ? null : contentTypeFor(file);
    return Promise.resolve(file === null || contentType === null ? null : { root: path.dirname(file), file, contentType });
  };
  const musicObsSource = obs
    ? createMusicObsSource({
        obs,
        pageUrl: musicPageUrl,
        memory: settingsSourceMemory(settings, logger, "music"),
        scenes: settingsSceneMemory(settings, logger, "music"),
        heardIn: settingsSceneMemory(settings, logger, "music heard"),
        leftOut: settingsSceneMemory(settings, logger, "music left out"),
        source: settingsMusicSourceMemory(settings, logger),
        vod: settingsMusicVodMemory(settings),
        monitoringIsOurs: settingsMonitoringMemory(settings, logger),
        wantMonitoring: () => musicPlayback.settings().listenBy === "obs",
        pageReady: () => musicChannel.connected("stream"),
        obsAsked: () => overlay()?.obsAsked() ?? 0,
        replaced: (uuid) => mixer().isReplaced(uuid),
        onChange: () => {
          musicOutputs.changed();
          for (const listener of [...sourceListeners]) listener();
        },
        clock,
        logger,
      })
    : null;
  const musicOutputs: MusicOutputs = createMusicOutputs({
    source: musicObsSource,
    obs,
    channel: musicChannel,
    player: music,
    settings: () => musicPlayback.settings(),
    pageUrl: musicPageUrl,
    listenKey: musicListenKey,
    windowProcess,
    startWindowProcess,
    publish: (routing) => publish("music.routing", routing),
    publishListen: (page) => publish("music.listenPlayer", { page }),
    beforeExclude: () => mixer().needsSplit(),
    mixer: () => mixer(),
    logger,
  });

  return {
    musicOutputs,
    musicObsSource,
    musicChannel,
    musicFile,
    /** What OBS has of the music's source may have changed. */
    onSource(listener: () => void): () => void {
      sourceListeners.add(listener);
      return () => void sourceListeners.delete(listener);
    },
    handlers: createMusicAudioHandlers(musicOutputs),
    topics: [
      stateTopic("music.routing", () => musicOutputs.routing(), null),
      stateTopic("music.listenPlayer", () => ({ page: musicOutputs.listenPage() }), null),
    ],
    async start(): Promise<void> {
      await steps.start("Where the music plays", () => {
        cleanups.push(
          () => musicOutputs.stop(),
          () => musicObsSource?.stop(),
          musicPlayback.onSettingsChange(() => musicOutputs.settingsChanged()),
        );
        musicOutputs.start();
        musicObsSource?.start();
      });
    },
  };
}
