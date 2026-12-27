/**
 * The `obs-sources` settings area: the OBS UUIDs of ShowSteward's own sources (the overlay's and the
 * music's) and of the scenes that had them, so the source is still recognised after the streamer renames it in OBS
 * and ShowSteward restarts. OBS UUIDs are never used twice, so both are plain lists covering every
 * scene collection the streamer uses: each collection has its own source and scenes, and loading
 * another one does not forget those of the first. Not a setting the streamer changes; nothing is
 * shown from it.
 */
import { musicVodSettingsSchema, type MusicVodSettings } from "@showsteward/protocol";
import type { Logger } from "../ports/index.js";
import { defineArea, type Settings } from "../settings/index.js";
import type { SourceMemory } from "./sources.js";

export interface ObsSourcesSettings {
  /** The overlay source in each scene collection, the last one used first. Empty: not made yet, or removed. */
  overlaySourceUuids: string[];
  /** OBS UUIDs of the scenes the overlay was in (put there by ShowSteward or seen there), so a scene it goes missing from can be named (X-05). */
  overlayScenes?: string[];
  /** The same two for "ShowSteward Music" (milestone M9). A scene in `musicScenes` that has no music was left without it on purpose. */
  musicSourceUuids?: string[];
  musicScenes?: string[];
  /** The scenes the music was last heard in, so a source that has gone goes back where it was and nowhere else. */
  musicHeardIn?: string[];
  /** ShowSteward switched OBS's monitoring on for the music (S-M13), so it is the one to switch it off. */
  musicMonitoring?: boolean;
  /** Scenes the streamer said the music is not for ("Not in this scene"): never asked about, never warned about. */
  musicLeftOut?: string[];
  /** The streamer pressed Remove from OBS: its absence is not a fault until they put it back. */
  musicRemoved?: boolean;
  /** Its slider in the OBS mixer, in dB, and the six audio tracks it feeds, as last read: put back when the source is made again (X-05). */
  musicVolumeDb?: number;
  musicTracks?: boolean[];
  /** "Exclude music from VODs" (decision 80), once the streamer has switched it either way. */
  musicVod?: MusicVodSettings;
  /** "ShowSteward Mix" (decision 81), and the scenes seen while it was on: a scene not among them is new, and is given it. */
  mixSourceUuids?: string[];
  mixScenes?: string[];
}

/** Which source a memory is for. */
export type SourceOf = "overlay" | "music" | "mix";
const SOURCES_OF = { overlay: "overlaySourceUuids", music: "musicSourceUuids", mix: "mixSourceUuids" } as const;

/** OBS's audio tracks (MAX_AUDIO_MIXES): GetInputAudioTracks names them "1" to "6". */
export const AUDIO_TRACKS = 6;

/** Sources remembered at most: one for each scene collection. */
export const MAX_REMEMBERED_SOURCES = 50;
/** Scenes remembered at most. */
export const MAX_REMEMBERED_SCENES = 200;

/** OBS UUIDs are 36 characters; anything much longer is not one. */
const MAX_UUID = 64;

export const obsSourcesArea = defineArea<ObsSourcesSettings>({
  name: "obs-sources",
  version: 1,
  defaults: { overlaySourceUuids: [], overlayScenes: [] },
  parse(data) {
    if (typeof data !== "object" || data === null || Array.isArray(data)) throw new Error("obs-sources settings must be an object");
    const d = data as {
      overlaySourceUuid?: unknown;
      overlaySourceUuids?: unknown;
      overlayScenes?: unknown;
      musicSourceUuids?: unknown;
      musicScenes?: unknown;
      musicHeardIn?: unknown;
      musicMonitoring?: unknown;
      musicLeftOut?: unknown;
      musicRemoved?: unknown;
      musicVolumeDb?: unknown;
      musicTracks?: unknown;
      musicVod?: unknown;
      mixSourceUuids?: unknown;
      mixScenes?: unknown;
    };
    // Before there was a list, one source was remembered as "overlaySourceUuid".
    const sources = d.overlaySourceUuids ?? (d.overlaySourceUuid == null ? [] : [d.overlaySourceUuid]);
    const scenes = d.overlayScenes ?? [];
    if (!isUuidList(sources, MAX_REMEMBERED_SOURCES)) throw new Error(`overlaySourceUuids must be a list of up to ${MAX_REMEMBERED_SOURCES} OBS UUIDs`);
    if (!isUuidList(scenes, MAX_REMEMBERED_SCENES)) throw new Error(`overlayScenes must be a list of up to ${MAX_REMEMBERED_SCENES} OBS scene UUIDs`);
    const musicSources = d.musicSourceUuids ?? [];
    const musicScenes = d.musicScenes ?? [];
    if (!isUuidList(musicSources, MAX_REMEMBERED_SOURCES)) throw new Error(`musicSourceUuids must be a list of up to ${MAX_REMEMBERED_SOURCES} OBS UUIDs`);
    if (!isUuidList(musicScenes, MAX_REMEMBERED_SCENES)) throw new Error(`musicScenes must be a list of up to ${MAX_REMEMBERED_SCENES} OBS scene UUIDs`);
    const musicHeardIn = d.musicHeardIn ?? [];
    if (!isUuidList(musicHeardIn, MAX_REMEMBERED_SCENES)) throw new Error(`musicHeardIn must be a list of up to ${MAX_REMEMBERED_SCENES} OBS scene UUIDs`);
    const musicLeftOut = d.musicLeftOut ?? [];
    if (!isUuidList(musicLeftOut, MAX_REMEMBERED_SCENES)) throw new Error(`musicLeftOut must be a list of up to ${MAX_REMEMBERED_SCENES} OBS scene UUIDs`);
    // A value out of OBS's own range, or the wrong shape, is dropped rather than refused: it is only a memory.
    const volume = typeof d.musicVolumeDb === "number" && d.musicVolumeDb >= -100 && d.musicVolumeDb <= 26 ? d.musicVolumeDb : undefined;
    const tracks =
      Array.isArray(d.musicTracks) && d.musicTracks.length === AUDIO_TRACKS && d.musicTracks.every((t) => typeof t === "boolean") ? d.musicTracks : undefined;
    const vod = musicVodSettingsSchema.safeParse(d.musicVod);
    const mixSources = d.mixSourceUuids ?? [];
    const mixScenes = d.mixScenes ?? [];
    if (!isUuidList(mixSources, MAX_REMEMBERED_SOURCES)) throw new Error(`mixSourceUuids must be a list of up to ${MAX_REMEMBERED_SOURCES} OBS UUIDs`);
    if (!isUuidList(mixScenes, MAX_REMEMBERED_SCENES)) throw new Error(`mixScenes must be a list of up to ${MAX_REMEMBERED_SCENES} OBS scene UUIDs`);
    return {
      overlaySourceUuids: sources,
      overlayScenes: scenes,
      // Only once there is music in OBS, so the file says no more than it has to.
      ...(d.musicSourceUuids === undefined ? {} : { musicSourceUuids: musicSources }),
      ...(d.musicScenes === undefined ? {} : { musicScenes }),
      ...(d.musicHeardIn === undefined ? {} : { musicHeardIn }),
      ...(d.musicMonitoring === undefined ? {} : { musicMonitoring: d.musicMonitoring === true }),
      ...(d.musicLeftOut === undefined ? {} : { musicLeftOut }),
      ...(d.musicRemoved === true ? { musicRemoved: true } : {}),
      ...(volume === undefined ? {} : { musicVolumeDb: volume }),
      ...(tracks === undefined ? {} : { musicTracks: tracks }),
      ...(vod.success ? { musicVod: vod.data } : {}),
      ...(d.mixSourceUuids === undefined ? {} : { mixSourceUuids: mixSources }),
      ...(d.mixScenes === undefined ? {} : { mixScenes }),
    };
  },
});

function isUuidList(value: unknown, max: number): value is string[] {
  return Array.isArray(value) && value.length <= max && value.every((u) => typeof u === "string" && u !== "" && u.length <= MAX_UUID);
}

/** A SourceMemory kept in the `obs-sources` area (which must be registered and open). */
export function settingsSourceMemory(settings: Pick<Settings, "get" | "update">, logger: Logger, of: SourceOf = "overlay"): SourceMemory {
  const key = SOURCES_OF[of];
  const list = (): string[] => settings.get(obsSourcesArea)[key] ?? [];
  const save = (change: (uuids: string[]) => string[]): void =>
    void settings
      .update(obsSourcesArea, (current) => ({ ...current, [key]: change(current[key] ?? []) }))
      .catch((err: unknown) => logger.warn(`could not save which OBS source is ShowSteward's ${of}`, { error: err }));
  return {
    list,
    add(uuid) {
      if (list()[0] !== uuid) save((uuids) => [uuid, ...uuids.filter((u) => u !== uuid)].slice(0, MAX_REMEMBERED_SOURCES));
    },
    forget(uuid) {
      if (list().includes(uuid)) save((uuids) => uuids.filter((u) => u !== uuid));
    },
  };
}

/** Whether ShowSteward switched OBS's monitoring on for the music, kept in the same area. */
export function settingsMonitoringMemory(settings: Pick<Settings, "get" | "update">, logger: Logger): { get(): boolean; set(on: boolean): void } {
  return {
    get: () => settings.get(obsSourcesArea).musicMonitoring ?? false,
    set(on) {
      void settings
        .update(obsSourcesArea, (value) => ({ ...value, musicMonitoring: on }))
        .catch((err: unknown) => logger.warn("could not save that ShowSteward switched monitoring on for the music", { error: err }));
    },
  };
}

export interface MusicVodMemory {
  get(): MusicVodSettings | null;
  /** Done once it is saved: OBS is changed after that. */
  set(value: MusicVodSettings): Promise<void>;
}
export const settingsMusicVodMemory = (settings: Pick<Settings, "get" | "update">): MusicVodMemory => ({
  get: () => settings.get(obsSourcesArea).musicVod ?? null,
  set: async (musicVod) => void (await settings.update(obsSourcesArea, (value) => ({ ...value, musicVod }))),
});

/** The scenes the overlay (or the music) was in (X-05), kept in the `obs-sources` area (which must be registered and open). */
export interface SceneMemory {
  get(): string[];
  set(uuids: readonly string[]): void;
}

const SCENES_OF = {
  overlay: "overlayScenes",
  music: "musicScenes",
  "music heard": "musicHeardIn",
  "music left out": "musicLeftOut",
  mix: "mixScenes",
} as const;

export function settingsSceneMemory(settings: Pick<Settings, "get" | "update">, logger: Logger, of: keyof typeof SCENES_OF = "overlay"): SceneMemory {
  const key = SCENES_OF[of];
  return {
    get: () => settings.get(obsSourcesArea)[key] ?? [],
    set(uuids) {
      const next = [...new Set(uuids)].slice(0, MAX_REMEMBERED_SCENES);
      const current = settings.get(obsSourcesArea)[key] ?? [];
      if (current.length === next.length && current.every((u, i) => u === next[i])) return;
      void settings
        .update(obsSourcesArea, (value) => ({ ...value, [key]: next }))
        .catch((err: unknown) => logger.warn(`could not save which OBS scenes have ShowSteward's ${of}`, { error: err }));
    },
  };
}

/** What is remembered about "ShowSteward Music" besides its scenes: removed by the streamer, its volume and its tracks. */
export interface MusicSourceMemory {
  removed(): boolean;
  setRemoved(removed: boolean): void;
  volumeDb(): number | null;
  setVolumeDb(db: number): void;
  tracks(): boolean[] | null;
  setTracks(tracks: readonly boolean[]): void;
}

export function settingsMusicSourceMemory(settings: Pick<Settings, "get" | "update">, logger: Logger): MusicSourceMemory {
  const read = (): ObsSourcesSettings => settings.get(obsSourcesArea);
  const save = (change: (value: ObsSourcesSettings) => ObsSourcesSettings): void =>
    void settings
      .update(obsSourcesArea, change)
      .catch((err: unknown) => logger.warn("could not save what ShowSteward knows of its music source", { error: err }));
  return {
    removed: () => read().musicRemoved === true,
    setRemoved(removed) {
      if ((read().musicRemoved === true) === removed) return;
      save(({ musicRemoved: _, ...rest }) => (removed ? { ...rest, musicRemoved: true } : rest));
    },
    volumeDb: () => read().musicVolumeDb ?? null,
    setVolumeDb(db) {
      if (!Number.isFinite(db) || db < -100 || db > 26 || read().musicVolumeDb === db) return;
      save((value) => ({ ...value, musicVolumeDb: db }));
    },
    tracks: () => read().musicTracks ?? null,
    setTracks(tracks) {
      const now = read().musicTracks;
      if (tracks.length !== AUDIO_TRACKS || (now && now.every((t, i) => t === tracks[i]))) return;
      save((value) => ({ ...value, musicTracks: [...tracks] }));
    },
  };
}
