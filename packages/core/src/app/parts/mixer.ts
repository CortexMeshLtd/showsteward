/** The mixer (decision 81): the microphone, games, other apps, alerts and music mixed outside OBS, by an engine of its own. */
import path from "node:path";
import { DEFAULT_LAYOUT_GROUP_NAME } from "@showsteward/protocol";
import type { AlertAudioControl } from "../../alert-audio/index.js";
import type { MusicObsSource, MusicOutputs } from "../../music-audio/index.js";
import type { Music } from "../../music/index.js";
import { createMixer, createMixerHandlers } from "../../mixer/index.js";
import { settingsSceneMemory, settingsSourceMemory } from "../../obs-sources/index.js";
import type { Obs } from "../../obs/index.js";
import type { OtherApps } from "../../other-apps/index.js";
import { overlayLayoutArea } from "../../overlay/index.js";
import type { OverlayServer } from "../../overlay-server/index.js";
import { systemSchedule } from "../../ports/index.js";
import { partTopic, stateTopic } from "../state-topics.js";
import type { Shared } from "./shared.js";

export interface MixerNeeds {
  obs: Obs | null;
  music: Music;
  otherApps: Pick<OtherApps, "programs" | "subscribe">;
  /** There is music in the library. */
  hasMusic: () => boolean;
  musicOutputs: MusicOutputs;
  musicObsSource: MusicObsSource | null;
  /** The music's source in OBS may have changed (musicObsSource's onChange). */
  onMusicSource: (listener: () => void) => () => void;
  alertAudio: AlertAudioControl;
  overlay: () => OverlayServer | null;
  note: (line: { text: string; stopped: boolean }) => void;
}

export function assembleMixer({ deps, settings, secrets, clock, logger, diagnostics, steps, publish }: Shared, needs: MixerNeeds) {
  const { obs, music, otherApps, musicOutputs, musicObsSource, alertAudio } = needs;
  let open = false;
  const volumeOf = (output: "stream" | "listen"): number => {
    const { streamVolume, listenVolume } = music.state().settings;
    return Math.round((output === "stream" ? streamVolume : listenVolume) * 100);
  };
  const mixer = createMixer({
    engine: deps.mixerEngine ?? null,
    platform: process.platform,
    settings,
    secrets,
    registerSecret: (value) => diagnostics.registerSecret(value),
    obs,
    mixSource: { memory: settingsSourceMemory(settings, logger, "mix"), scenes: settingsSceneMemory(settings, logger, "mix") },
    music: {
      percent: volumeOf,
      setPercent: (output, percent) => music.setVolumeFraction(output, percent / 100),
      gain01: () => music.streamGain01(),
      dip01: () => {
        const { duck, duckBy } = music.state().settings;
        return duck ? duckBy : 0;
      },
      followed: () => otherApps.programs(),
      has: needs.hasMusic,
      // Found by its name: a browser and Windows give a device different ids.
      setListenDevice: (listenDevice) => music.setPreferences({ listenDevice }),
      subscribe: (listener) => {
        const off = [music.subscribe(listener), music.onStreamGain(listener), otherApps.subscribe(() => listener())];
        return () => off.forEach((stop) => stop());
      },
      source: musicObsSource,
      onSource: needs.onMusicSource,
      vodExcluded: () => musicOutputs.routing().vod?.on === true,
      endVodExclusion: () => musicOutputs.excludeFromVods(false),
    },
    alerts: { state: () => alertAudio.state(), set: (change) => alertAudio.set(change), subscribe: (listener) => alertAudio.subscribe(listener) },
    games: {
      now() {
        const { game, games = [] } = settings.get(overlayLayoutArea);
        const inUse = games.find((g) => g.id === game);
        return {
          id: inUse?.id ?? null,
          name: inUse?.name ?? DEFAULT_LAYOUT_GROUP_NAME,
          all: ["unreadable", "too-new"].includes(settings.status(overlayLayoutArea).state) ? null : games.map((g) => g.id),
        };
      },
      subscribe: (listener) => settings.subscribe(overlayLayoutArea, listener),
    },
    overlayPort: () => needs.overlay()?.address()?.port ?? null,
    logs: path.join(deps.dataRoot, "logs"),
    note: needs.note,
    ...deps.mixerForTests,
    clock,
    schedule: systemSchedule,
    logger,
  });
  diagnostics.registerHealth("mixer", () => (open ? mixer.health() : { state: "ok" }));

  let offLevels: (() => void) | null = null;
  return {
    mixer,
    handlers: createMixerHandlers(mixer),
    topics: [
      { ...partTopic("mixer.state", mixer), get: () => (open ? mixer.state() : undefined) },
      // Only while a window follows them (followLevels).
      stateTopic("mixer.levels", () => mixer.levels(), null),
    ],
    /** A window started, or the last one stopped, following `mixer.levels`: the engine measures only meanwhile. */
    followLevels(followed: boolean): void {
      offLevels?.();
      offLevels = followed ? mixer.onLevels((levels) => publish("mixer.levels", levels)) : null;
    },
    /** What the overlay's and the music's pages are told (their feeds): where to send their sound. */
    pages: {
      mixerLink: (page: "alerts" | "music") => mixer.pageLink(page),
      onMixerLink: (listener: () => void) => mixer.onPageLink(listener),
    },
    async start(): Promise<void> {
      await steps.start("The mixer", () => {
        open = true;
        // Muted there, it is muted on every button, panel and deck that shows OBS's microphone.
        if (obs) mixer.subscribe(() => obs.mixedChanged());
        // The scenes it keeps the music out of are the OBS page's too.
        let leftOut = "";
        mixer.subscribe(() => {
          const now = JSON.stringify(mixer.musicLeftOut());
          if (now === leftOut) return;
          leftOut = now;
          musicOutputs.changed();
        });
        return mixer.start();
      });
    },
  };
}
