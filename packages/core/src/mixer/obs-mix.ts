/**
 * "ShowSteward Mix" in OBS (decision 81): the same code and rules as the overlay's and the music's sources (../obs-sources), with
 * what is different for the mixer:
 *
 * - It is in every scene, and a scene made later is given it without asking: without it the streamer would be silent there. A
 *   scene it was in and has been taken out of is the streamer's doing: it is named (`missing`), and `repair` puts it back.
 * - It comes about 105 ms after OBS's own sound, so its sync offset is set when it is made (MIX_SYNC_OFFSET_MS). Its offset, slider
 *   and tracks are remembered as they are changed in OBS, and a source made again gets them.
 * - Switching the mixer off takes it out.
 * - Its address has a key in it: it is never logged, nor said to a window.
 *
 * obs-websocket requests besides those of ../obs-sources: GetInputMute, GetInputVolume, SetInputVolume, GetInputAudioTracks,
 * SetInputAudioTracks, GetInputAudioSyncOffset, SetInputAudioSyncOffset, SetSceneItemEnabled and PressInputPropertiesButton.
 */
import { MIX_SYNC_OFFSET_MS } from "@showsteward/protocol";
import type { Obs, ObsData } from "../obs/index.js";
import {
  AUDIO_TRACKS,
  createObsSources,
  createSourceKeeper,
  MIX_SOURCE,
  type EnsureResult,
  type ObsSourcesPlan,
  type SceneMemory,
  type SourceMemory,
} from "../obs-sources/index.js";
import type { Clock, Logger, Schedule } from "../ports/index.js";
import type { MixerHere } from "./area.js";

type Sound = NonNullable<MixerHere["sound"]>;
export interface Done {
  ok: boolean;
  message: string | null;
}

export interface MixSourceDeps {
  obs: Pick<Obs, "call" | "state" | "subscribe" | "onEvent">;
  /** The engine's /mix page with its key; null: it has never run. */
  pageUrl: () => string | null;
  /** The mixer is on, or is being switched on: only then is anything put in OBS. */
  wanted: () => boolean;
  memory: SourceMemory;
  /** The scenes seen while the mixer was on. */
  scenes: SceneMemory;
  sound: { get(): Sound | null; set(sound: Sound): void };
  onChange: () => void;
  clock: Clock;
  schedule: Schedule;
  logger: Logger;
}

export interface MixSource {
  start(): void;
  stop(): void;
  /** Null while OBS isn't connected, or hasn't been read. */
  state(): { uuid: string | null; name: string; missing: string[]; muted: boolean; problem: string | null } | null;
  check(): Promise<void>;
  /** In every scene, shown, at the right address. */
  everywhere(): Promise<Done>;
  /** Has OBS load the page again. */
  refresh(): Promise<void>;
  /** The engine is another one, with another key: its page's address in OBS is put right at once, before all else is looked at. */
  readdress(): Promise<void>;
  /** Out of OBS. Nothing happens when it isn't there. */
  remove(): Promise<Done>;
}

/** Lower than this is no volume anybody chose to talk at (-60 dB): it isn't put back on a source made again. */
const QUIETEST_DB = -60;
const REFUSED = "OBS refused part of it. The details are in ShowSteward's log.";

export function createMixSource(deps: MixSourceDeps): MixSource {
  const { obs } = deps;
  const log = deps.logger.child("mixer");
  const sources = createObsSources({ obs, overlayUrl: deps.pageUrl, logger: deps.logger, memory: deps.memory, source: MIX_SOURCE });
  let last: ObsSourcesPlan | null = null;
  let muted = false;
  let sound: Sound | null = null;
  const off: (() => void)[] = [];
  /** Read once: a save takes a moment, and a scene must not look new in between. */
  let seenScenes: readonly string[] | null = null;
  const seen = (): readonly string[] => (seenScenes ??= deps.scenes.get());
  function saw(uuids: readonly string[]): void {
    seenScenes = [...uuids, ...seen().filter((uuid) => !uuids.includes(uuid))];
    deps.scenes.set(seenScenes);
  }
  const connected = (): boolean => obs.state().status === "connected";
  const uuid = (): string | null => last?.source?.uuid ?? null;

  function keep(change: Partial<Sound>): void {
    if (!sound) return;
    sound = { ...sound, ...change };
    // Pulled right down for a moment isn't how it is to come back.
    if (sound.volumeDb > QUIETEST_DB) deps.sound.set(sound);
  }

  async function readSound(inputUuid: string): Promise<void> {
    try {
      const [mute, volume, tracks, offset] = await Promise.all([
        obs.call("GetInputMute", { inputUuid }),
        obs.call("GetInputVolume", { inputUuid }),
        obs.call("GetInputAudioTracks", { inputUuid }),
        obs.call("GetInputAudioSyncOffset", { inputUuid }),
      ]);
      muted = mute.inputMuted === true;
      const on = (tracks.inputAudioTracks ?? {}) as Record<string, unknown>;
      sound = {
        volumeDb: Math.max(-100, Math.min(26, typeof volume.inputVolumeDb === "number" && Number.isFinite(volume.inputVolumeDb) ? volume.inputVolumeDb : -100)),
        tracks: Array.from({ length: AUDIO_TRACKS }, (_, i) => on[String(i + 1)] !== false),
        offsetMs: typeof offset.inputAudioSyncOffset === "number" ? Math.round(offset.inputAudioSyncOffset) : 0,
      };
      keep({});
    } catch (err) {
      log.info("How ShowSteward Mix is set in OBS could not be read", { error: err });
    }
  }

  /** What a source made just now needs that OBS doesn't give it by itself. */
  async function setUp(result: EnsureResult): Promise<void> {
    const inputUuid = result.source?.uuid ?? null;
    if (result.source?.outcome !== "created" || inputUuid === null) return;
    const had = deps.sound.get();
    await obs.call("SetInputAudioSyncOffset", { inputUuid, inputAudioSyncOffset: had?.offsetMs ?? MIX_SYNC_OFFSET_MS });
    if (!had) return;
    await obs.call("SetInputVolume", { inputUuid, inputVolumeDb: had.volumeDb });
    await obs.call("SetInputAudioTracks", { inputUuid, inputAudioTracks: Object.fromEntries(had.tracks.map((on, i) => [String(i + 1), on])) });
  }

  /** Puts it in these scenes, with what is wrong with it put right. */
  async function put(plan: ObsSourcesPlan, scenes: ObsSourcesPlan["scenes"]): Promise<Done> {
    const result = await sources.ensure({ scenes: scenes.map(({ sceneUuid }) => ({ sceneUuid })) });
    if (result.error !== null) return { ok: false, message: result.error };
    let problem = result.source?.message ?? result.scenes.find((s) => s.message !== null)?.message ?? null;
    // One that OBS refused is new again, so it is tried again at the next look.
    saw(result.scenes.filter((s) => s.outcome === "added" || s.outcome === "already-there").flatMap((s) => s.sceneUuid ?? []));
    try {
      await setUp(result);
      const hidden = new Set(plan.scenes.filter((s) => s.contains && s.hidden).map((s) => s.sceneUuid));
      for (const { sceneUuid, sceneItemId } of result.scenes)
        if (sceneUuid !== null && sceneItemId !== null && hidden.has(sceneUuid))
          await obs.call("SetSceneItemEnabled", { sceneUuid, sceneItemId, sceneItemEnabled: true });
    } catch (err) {
      log.warn("ShowSteward Mix could not be set as it should be", { error: err });
      problem ??= REFUSED;
    }
    return { ok: problem === null, message: problem };
  }

  /** Reads OBS. While the mixer is on: scenes never seen before are given it, and its address and settings are kept right. */
  async function look(): Promise<ObsSourcesPlan> {
    let plan = await sources.plan();
    if (plan.ok && deps.wanted() && plan.source?.status !== "name-taken") {
      const known = new Set(seen());
      const fresh = plan.scenes.filter((s) => !known.has(s.sceneUuid));
      // Seen before, and not in OBS at all: the streamer deleted it. Making it again would fight them.
      const deleted = plan.source?.uuid === null && fresh.length < plan.scenes.length;
      const wrong = plan.source?.status === "needs-repair" && deps.pageUrl() !== null;
      if (!deleted && (wrong || fresh.some((s) => !s.contains))) {
        const { ok, message } = await put(plan, fresh);
        if (!ok) log.warn("ShowSteward Mix could not be put in a new scene, or set right", { message });
        plan = await sources.plan();
      } else if (!deleted) saw(fresh.map((s) => s.sceneUuid));
    }
    if (plan.ok) {
      last = plan;
      if (plan.source?.uuid) await readSound(plan.source.uuid);
      else muted = false;
    }
    deps.onChange();
    return plan;
  }

  const keeper = createSourceKeeper({
    obs,
    sources: { plan: look, ensure: (options) => sources.ensure(options) },
    // Only looked at: which scenes have been seen is kept here.
    scenes: { get: () => [...seen()], set: () => undefined },
    clock: deps.clock,
    logger: deps.logger,
    noun: "mix",
    publish: () => deps.onChange(),
    schedule: deps.schedule,
  });

  function onEvent(type: string, data: ObsData): void {
    if (uuid() === null || data.inputUuid !== uuid()) return;
    if (type === "InputMuteStateChanged") {
      muted = data.inputMuted === true;
      deps.onChange();
    } else if (type === "InputVolumeChanged" && typeof data.inputVolumeDb === "number" && Number.isFinite(data.inputVolumeDb)) {
      keep({ volumeDb: Math.max(-100, Math.min(26, data.inputVolumeDb)) });
      deps.onChange();
    } else if (type === "InputAudioSyncOffsetChanged" && typeof data.inputAudioSyncOffset === "number")
      keep({ offsetMs: Math.round(data.inputAudioSyncOffset) });
    else if (type === "InputAudioTracksChanged") {
      const on = (data.inputAudioTracks ?? {}) as Record<string, unknown>;
      keep({ tracks: Array.from({ length: AUDIO_TRACKS }, (_, i) => on[String(i + 1)] !== false) });
    }
  }

  return {
    start() {
      keeper.start();
      off.push(
        obs.onEvent(onEvent),
        obs.subscribe(() => {
          if (!connected()) last = null;
        }),
      );
    },
    stop() {
      for (const stop of off.splice(0)) stop();
      keeper.stop();
    },
    state() {
      if (!connected() || !last?.source) return null;
      const { source } = last;
      return {
        uuid: source.uuid,
        name: source.name,
        // Hidden in a scene (its eye off) is the same as not there: OBS doesn't play it.
        missing: last.scenes.filter((s) => !s.contains || s.hidden).map((s) => s.sceneName),
        muted: muted || (sound !== null && sound.volumeDb <= QUIETEST_DB),
        problem: source.status === "name-taken" ? source.message : null,
      };
    },
    async check() {
      await keeper.checkNow();
    },
    async everywhere() {
      const plan = await sources.plan();
      if (!plan.ok) return { ok: false, message: plan.error };
      if (plan.scenes.length === 0) return { ok: false, message: "OBS has no scenes yet. Make one in OBS, then try again." };
      const done = await put(plan, plan.scenes);
      await keeper.checkNow();
      return done;
    },
    async refresh() {
      const inputUuid = uuid();
      if (inputUuid !== null) await obs.call("PressInputPropertiesButton", { inputUuid, propertyName: "refreshnocache" });
    },
    async readdress() {
      const [inputUuid, url] = [uuid(), deps.pageUrl()];
      if (inputUuid !== null && url !== null && connected() && last?.source?.seen?.url !== url)
        await obs.call("SetInputSettings", { inputUuid, inputSettings: { url }, overlay: true });
      await keeper.checkNow();
    },
    async remove() {
      const { ok, message } = await sources.remove();
      if (!ok) return { ok, message };
      seenScenes = [];
      deps.scenes.set([]);
      last = null;
      muted = false;
      sound = null;
      await keeper.checkNow();
      return { ok: true, message: null };
    },
  };
}
