/**
 * "ShowSteward Music" in OBS (S-M13, S-05, X-05): the same code and rules as "ShowSteward Overlay" (../obs-sources:
 * found by UUID after a rename, its address put right after the port moved, nothing that is not
 * ShowSteward's ever touched), with what is different for sound:
 *
 * - Music is heard only in scenes that have the source (spike 0.1). ShowSteward never changes OBS by itself for
 *   it: a scene made later is asked about ("Add" or "Not in this scene", decision record 3's spike result), and a
 *   scene it was heard in and has gone from is named (X-05, "Put it back"). Every scene seen is remembered, so
 *   only one never seen before counts as new; a scene the streamer said "Not in this scene" for is left alone.
 * - It is never made without being asked for. "Remove from OBS" (S-05) takes it out of OBS, and its absence is
 *   then not a fault until the streamer puts it back.
 * - Hidden in a scene (its eye off) is the same as not there: OBS does not play it. `repair` shows it again.
 * - Its slider in the OBS mixer and its audio tracks are remembered, and put back when the source has to be made
 *   again (X-05: "Set its mixer volume to where it was"). The streamer can choose its tracks here, to keep
 *   music off Twitch's VOD track (S-M13); which track that is, is read from OBS's own settings.
 * - "Listen through OBS monitoring" switches OBS's monitoring on for this source, and off again only if
 *   ShowSteward switched it on.
 * - A page OBS never loaded (OBS opened first) is loaded again, once (page-watch.ts).
 *
 * obs-websocket v5 requests besides those of ../obs-sources (protocol.md): GetInputAudioMonitorType and
 * SetInputAudioMonitorType ("deprecated" from 5.8.0, where Get/SetInputAudioMonitorEnabled are tried if OBS
 * refuses them), SetSceneItemEnabled, PressInputPropertiesButton (obs-browser's `refreshnocache`),
 * GetInputVolume and SetInputVolume, GetInputAudioTracks and SetInputAudioTracks (keys "1" to "6"), and
 * GetProfileParameter. Events: InputVolumeChanged and InputAudioTracksChanged (Inputs).
 *
 * Twitch's VOD track, and "Exclude music from VODs", are ./vod.ts.
 */
import { MUSIC_SOURCE_NAME, type MusicRouting } from "@showsteward/protocol";
import { MONITORING, readMonitoring, type Obs, type ObsData } from "../obs/index.js";
import {
  AUDIO_TRACKS,
  createObsSources,
  createPageWatch,
  createSourceKeeper,
  MUSIC_SOURCE,
  sceneItemsOf,
  type EnsureResult,
  type MusicSourceMemory,
  type MusicVodMemory,
  type ObsSourcesPlan,
  type OverlayOnAir,
  type SceneMemory,
  type SourceMemory,
} from "../obs-sources/index.js";
import type { Clock, Logger, Schedule } from "../ports/index.js";
import { createMusicVod, readTracks, type VodTrack } from "./vod.js";

export interface MusicObsSourceDeps {
  obs: Pick<Obs, "call" | "state" | "subscribe" | "onEvent">;
  /** The music page's address, or null while the overlay server is not running. */
  pageUrl: () => string | null;
  memory: SourceMemory;
  /** Every scene seen while the source was in OBS, with it or without. */
  scenes: SceneMemory;
  /** The scenes it belongs in: heard there, and not since left out by the streamer. */
  heardIn: SceneMemory;
  /** The scenes the streamer said it is not for. */
  leftOut: SceneMemory;
  /** Removed by the streamer, its volume and its tracks. */
  source: MusicSourceMemory;
  /** "Exclude music from VODs". */
  vod: MusicVodMemory;
  /** By UUID: muted by the mixer, so viewers don't hear it live either. Default: none is. */
  replaced?: (uuid: string) => boolean;
  /** Remembers that ShowSteward switched monitoring on. */
  monitoringIsOurs: { get(): boolean; set(on: boolean): void };
  /** "Listen through OBS monitoring" is chosen. */
  wantMonitoring: () => boolean;
  /** The music page in OBS is connected. */
  pageReady: () => boolean;
  /** How many times OBS has asked the overlay server for anything (OverlayServer.obsAsked). */
  obsAsked: () => number;
  onChange: () => void;
  clock: Clock;
  logger: Logger;
  schedule?: Schedule;
}

export interface MusicObsState {
  /** False: OBS is not connected, or could not be read. */
  known: boolean;
  /** In OBS, and its page's address is right or can be put right. */
  inObs: boolean;
  uuid: string | null;
  /** Its name in OBS now (the streamer may have changed it). */
  name: string;
  /** Scenes in OBS's order: those where it is heard, and those where it is not. */
  scenes: string[];
  missingScenes: string[];
  /** Those of `missingScenes` that have it, with its eye off. */
  hiddenScenes: string[];
  /** Those of `missingScenes` it was heard in before, and was taken out of (X-05). */
  takenOut: string[];
  /** Scenes made since, not yet asked about: "Add" or "Not in this scene". */
  newScenes: string[];
  /** Scenes the streamer said it is not for. */
  leftOut: string[];
  /** The streamer pressed Remove from OBS, and it is not in OBS. */
  removed: boolean;
  /** Its slider in the OBS mixer (dB): now, or as it was when it was last in OBS. */
  volumeDb: number | null;
  /** The six audio tracks it feeds, Track 1 first; null when not known. */
  tracks: boolean[] | null;
  vodTrack: VodTrack;
  /** "Exclude music from VODs": null while OBS's settings are not known. */
  vod: NonNullable<MusicRouting["vod"]> | null;
  monitoring: boolean;
  /** For the streamer: what is wrong and what puts it right. */
  problem: string | null;
}

/** What the mixer changed about it (decision 81), by scene UUID, so switching the mixer off puts it back. */
export interface MusicEverywhere {
  /** It wasn't in these. */
  added: string[];
  /** Of those, the ones the streamer had said "Not in this scene" about. */
  leftOut: string[];
  /** It was in these with its eye off. */
  hidden: string[];
  /** It was not in OBS, and the streamer had taken it out. */
  removed: boolean;
  /** It was not in OBS at all. */
  absent: boolean;
  /** Viewers weren't to hear it in these (`quietScenes`): the mixer keeps it silent there. */
  quiet: string[];
}

export interface MusicObsSource {
  start(): void;
  stop(): void;
  state(): MusicObsState;
  /** Reads OBS again soon: the overlay server started, or how the streamer listens changed. */
  recheck(): void;
  /** Reads OBS now (S-05's Check again, lesson 76). */
  check(): Promise<void>;
  /**
   * Adds it to these scenes ("all": every one; "before": see musicRepairParamsSchema; none: where it is now, or where
   * it was when it is in none) and puts right what is wrong with it.
   */
  repair(scenes: "all" | "before" | readonly string[]): Promise<{ ok: boolean; message: string | null }>;
  /** S-05's Remove from OBS: out of every scene, and out of OBS. */
  remove(): Promise<{ ok: boolean; message: string | null }>;
  /** "Not in this scene": the music is not for it. Changes nothing in OBS. */
  leaveOut(scene: string): Promise<{ ok: boolean; message: string | null }>;
  /** Which of OBS's six tracks it feeds, Track 1 first. Read back from OBS before it says so. */
  setTracks(tracks: readonly boolean[]): Promise<{ ok: boolean; message: string | null }>;
  /** "Exclude music from VODs", switched on or off (./vod.ts). */
  excludeFromVods(on: boolean): Promise<{ ok: boolean; message: string | null }>;
  /** Another source that only live viewers hear goes on the VOD's track too. */
  putInVods(source: string): Promise<{ ok: boolean; message: string | null }>;
  /**
   * The scenes viewers are not to hear it in, by UUID, as the streamer has them in OBS: left unticked, "Not in this scene", or its
   * eye off. Not one it has gone from by accident, nor a new one that hasn't been asked about.
   */
  quietScenes(): string[];
  /** Whether the scene on air plays it. */
  onAir(): Promise<OverlayOnAir>;
  /**
   * The mixer is on: it goes in every scene, as the mixer decides what is heard where. Says what that changed, before it is
   * changed (`tell`), so it can be written down first.
   */
  everywhere(tell: (change: MusicEverywhere) => Promise<void>): Promise<{ ok: boolean; message: string | null }>;
  /** The mixer is off again: back to how it was. */
  asBefore(change: MusicEverywhere): Promise<void>;
}

const quote = (name: string): string => `"${name}"`;
/** How a problem that Audio routing's Repair puts right ends. */
export const PRESS_REPAIR = "Press Repair.";
/** Audio routing's card has "Put it back" then, and no Repair. */
export const notInObs = (name: string): string => `${quote(name)} is not in OBS yet. Press "Put it back" to add it.`;
const str = (value: unknown): string | null => (typeof value === "string" ? value : null);

/** "Track 2", or "Tracks 1 and 3". */
export function trackWords(tracks: readonly number[]): string {
  if (tracks.length === 0) return "no track";
  if (tracks.length === 1) return `Track ${tracks[0]}`;
  return `Tracks ${tracks.slice(0, -1).join(", ")} and ${tracks[tracks.length - 1]}`;
}

export function createMusicObsSource(deps: MusicObsSourceDeps): MusicObsSource {
  const { obs } = deps;
  const log = deps.logger.child("music-source");
  const sources = createObsSources({ obs, overlayUrl: deps.pageUrl, logger: deps.logger, memory: deps.memory, source: MUSIC_SOURCE });
  const schedule = deps.schedule ? { schedule: deps.schedule } : {};
  let last: ObsSourcesPlan | null = null;
  let monitoring = false;
  let tracks: boolean[] | null = null;
  let volumeDb: number | null = null;
  /** The source as OBS has it now, also while it is being looked at. */
  let inObsNow: string | null = null;
  /** OBS's own settings are to be read: it has connected, another profile is open, or somebody asked. OBS sends no event when they change. */
  let vodDue = true;
  /** Scenes never seen before, not yet answered: by UUID. */
  let asking: string[] = [];
  const off: (() => void)[] = [];
  /** Read once: a save takes a moment, and a scene must not look new in between. */
  let seenScenes: readonly string[] | null = null;
  const seen = (): readonly string[] => (seenScenes ??= deps.scenes.get());
  function remember(here: readonly string[]): void {
    if (here.length === 0) return;
    const next = [...here, ...seen().filter((uuid) => !here.includes(uuid))];
    seenScenes = next;
    deps.scenes.set(next);
  }

  /**
   * Where it belongs: every scene it is heard in now, and those it was heard in before (also in another scene
   * collection), unless the streamer said it is not for them or hid it there. A scene it has gone from stays, so it can be named.
   */
  function rememberHeard(plan: ObsSourcesPlan): void {
    const heard = plan.scenes.filter((s) => s.contains && !s.hidden).map((s) => s.sceneUuid);
    // Put back in OBS by the streamer: no longer left out.
    if (deps.leftOut.get().some((uuid) => heard.includes(uuid))) deps.leftOut.set(deps.leftOut.get().filter((uuid) => !heard.includes(uuid)));
    const leftOut = new Set(deps.leftOut.get());
    // Hidden by the streamer (its eye off) is a choice: it no longer belongs there. Gone from a scene is not: X-05 names it.
    const hidden = new Set(plan.scenes.filter((s) => s.contains && s.hidden).map((s) => s.sceneUuid));
    const before = deps.heardIn.get().filter((uuid) => !heard.includes(uuid) && !leftOut.has(uuid) && !hidden.has(uuid));
    deps.heardIn.set([...heard, ...before]);
  }
  /** Where it was heard before, and the scenes made since, which would have been asked about; every scene when that is not known. */
  function scenesBefore(plan: ObsSourcesPlan): ObsSourcesPlan["scenes"] {
    const heard = new Set(deps.heardIn.get());
    if (!plan.scenes.some((s) => heard.has(s.sceneUuid))) return plan.scenes;
    const known = new Set(seen());
    return plan.scenes.filter((s) => heard.has(s.sceneUuid) || !known.has(s.sceneUuid));
  }

  /** What `quietScenes` says of this look at OBS. */
  function quietIn(plan: ObsSourcesPlan): string[] {
    const leftOut = new Set(deps.leftOut.get());
    const belongs = new Set(scenesBefore(plan).map((s) => s.sceneUuid));
    return plan.scenes.flatMap((s) =>
      s.contains && !s.hidden ? [] : s.contains || leftOut.has(s.sceneUuid) || !belongs.has(s.sceneUuid) ? [s.sceneUuid] : [],
    );
  }

  const uuidOf = (plan: ObsSourcesPlan | null): string | null => plan?.source?.uuid ?? null;

  const vod = createMusicVod({
    obs,
    memory: deps.vod,
    music: () => (inObsNow === null ? null : { uuid: inObsNow, tracks }),
    setMusicTracks: (wanted) => setTracks(wanted),
    ...(deps.replaced ? { replaced: deps.replaced } : {}),
    logger: deps.logger,
  });

  /** Its volume and tracks. A failure leaves what was known. */
  async function readAudio(inputUuid: string): Promise<void> {
    try {
      const volume = await obs.call("GetInputVolume", { inputUuid });
      if (typeof volume.inputVolumeDb === "number" && Number.isFinite(volume.inputVolumeDb)) {
        volumeDb = Math.max(-100, Math.min(26, volume.inputVolumeDb));
        deps.source.setVolumeDb(volumeDb);
      }
      const read = readTracks((await obs.call("GetInputAudioTracks", { inputUuid })).inputAudioTracks);
      if (read) {
        tracks = read;
        deps.source.setTracks(read);
      }
    } catch (err) {
      log.warn("The music source's volume or tracks could not be read", { error: err });
    }
  }
  /** OBS's own settings, when they are due, and a profile or source not met yet set as the streamer chose. */
  async function readVod(): Promise<void> {
    if (!vodDue) return;
    vodDue = false;
    await vod.read();
    if (vod.track() === null) vodDue = true;
  }

  /** Reads OBS, notes new scenes to ask about, and keeps monitoring as chosen. Never adds the music anywhere. */
  async function look(): Promise<ObsSourcesPlan> {
    const plan = await sources.plan();
    const uuid = uuidOf(plan);
    // Another source than before: one made again, or that of another scene collection.
    if (plan.ok && uuid !== inObsNow) {
      inObsNow = uuid;
      if (uuid !== null) vodDue = true;
    }
    if (plan.ok && uuid !== null) {
      deps.source.setRemoved(false);
      const remembered = new Set(seen());
      const leftOut = new Set(deps.leftOut.get());
      const here = plan.scenes.map((s) => s.sceneUuid);
      const unseen = plan.scenes.filter((s) => !remembered.has(s.sceneUuid));
      // None of these scenes seen before: another scene collection, whose scenes are as the streamer has them.
      const news = unseen.length < here.length ? unseen.filter((s) => !s.contains && !leftOut.has(s.sceneUuid)) : [];
      asking = news.map((s) => s.sceneUuid);
      remember(unseen.filter((s) => !asking.includes(s.sceneUuid)).map((s) => s.sceneUuid));
      if (news.length > 0) log.info("New scenes in OBS without the music, to ask about", { scenes: news.length });
      rememberHeard(plan);
      await keepMonitoring(uuid);
      await readAudio(uuid);
    } else if (plan.ok) {
      monitoring = false;
      asking = [];
      tracks = null;
      volumeDb = null;
    }
    if (plan.ok) await readVod();
    last = plan;
    // A new scene to ask about, or its slider, tracks or VOD track changed: the keeper's own check may be the same.
    deps.onChange();
    return plan;
  }

  async function setMonitoring(inputUuid: string, on: boolean): Promise<void> {
    try {
      await obs.call("SetInputAudioMonitorType", { inputUuid, monitorType: on ? MONITORING.on : MONITORING.off });
    } catch {
      await obs.call("SetInputAudioMonitorEnabled", { inputUuid, monitorEnabled: on });
    }
  }

  async function keepMonitoring(inputUuid: string): Promise<void> {
    try {
      const now = await readMonitoring(obs, { inputUuid });
      monitoring = now !== MONITORING.off;
      if (deps.wantMonitoring()) {
        if (now === MONITORING.on) return;
        await setMonitoring(inputUuid, true);
        deps.monitoringIsOurs.set(true);
        monitoring = true;
      } else if (deps.monitoringIsOurs.get()) {
        if (monitoring) await setMonitoring(inputUuid, false);
        deps.monitoringIsOurs.set(false);
        monitoring = false;
      }
    } catch (err) {
      log.warn("OBS's monitoring of the music could not be read or changed", { error: err });
    }
  }

  async function refreshPage(): Promise<number> {
    const inputUuid = uuidOf(last);
    if (inputUuid === null) return 0;
    await obs.call("PressInputPropertiesButton", { inputUuid, propertyName: "refreshnocache" });
    return 1;
  }

  const keeper = createSourceKeeper({
    obs,
    sources: { plan: look, ensure: (options) => sources.ensure(options) },
    // Only looked at: which scenes have been seen is kept here.
    scenes: { get: () => [...seen()], set: () => undefined },
    clock: deps.clock,
    logger: deps.logger,
    noun: "music",
    publish: () => deps.onChange(),
    ...schedule,
  });
  const pageWatch = createPageWatch({
    obs,
    serving: () => deps.pageUrl() !== null,
    pageReady: deps.pageReady,
    asked: deps.obsAsked,
    refresh: refreshPage,
    onChange: deps.onChange,
    noun: "music",
    logger: deps.logger,
    ...schedule,
  });

  /** Reads OBS now and says what changed, also when the keeper's own check is the same as before (monitoring, a scene without it). */
  async function checkNow(): Promise<void> {
    vodDue = true;
    await keeper.checkNow();
    deps.onChange();
  }

  /** Its volume or tracks changed in OBS: kept at once, so a source deleted straight after is put back as it was. */
  function onEvent(eventType: string, data: ObsData): void {
    if (eventType === "CurrentProfileChanged") {
      vodDue = true;
      recheck();
    }
    const ours = uuidOf(last);
    if (typeof data.inputUuid === "string" && data.inputUuid !== ours && ["InputAudioTracksChanged", "InputRemoved"].includes(eventType)) {
      const read = eventType === "InputRemoved" ? null : readTracks(data.inputAudioTracks);
      if (eventType === "InputRemoved" || read) vod.sourceChanged(data.inputUuid, str(data.inputName) ?? "", read);
      if (vod.state()?.on) deps.onChange();
    }
    if (ours === null || data.inputUuid !== ours) return;
    if (eventType === "InputVolumeChanged" && typeof data.inputVolumeDb === "number" && Number.isFinite(data.inputVolumeDb)) {
      volumeDb = Math.max(-100, Math.min(26, data.inputVolumeDb));
      deps.source.setVolumeDb(volumeDb);
      deps.onChange();
    } else if (eventType === "InputAudioTracksChanged") {
      const read = readTracks(data.inputAudioTracks);
      if (!read) return;
      tracks = read;
      deps.source.setTracks(read);
      deps.onChange();
    }
  }

  function state(): MusicObsState {
    const check = keeper.state();
    const source = last?.source ?? null;
    if (!check.connected || check.checkedAt === null || !last?.ok || !source) {
      return {
        known: false,
        inObs: false,
        uuid: null,
        name: MUSIC_SOURCE_NAME,
        scenes: [],
        missingScenes: [],
        hiddenScenes: [],
        takenOut: [],
        newScenes: [],
        leftOut: [],
        removed: false,
        volumeDb: deps.source.volumeDb(),
        tracks: null,
        vodTrack: null,
        vod: null,
        monitoring: false,
        problem: check.error,
      };
    }
    const inObs = source.uuid !== null;
    const heardIn = new Set(deps.heardIn.get());
    const leftOut = new Set(deps.leftOut.get());
    const heard = last.scenes.filter((s) => s.contains && !s.hidden).map((s) => s.sceneName);
    const not = last.scenes.filter((s) => !s.contains || s.hidden).map((s) => s.sceneName);
    const hidden = last.scenes.filter((s) => s.contains && s.hidden).map((s) => s.sceneName);
    const takenOut = inObs ? last.scenes.filter((s) => !s.contains && heardIn.has(s.sceneUuid) && !leftOut.has(s.sceneUuid)).map((s) => s.sceneName) : [];
    const newScenes = inObs ? last.scenes.filter((s) => !s.contains && asking.includes(s.sceneUuid)).map((s) => s.sceneName) : [];
    const problem =
      source.status === "name-taken"
        ? source.message
        : source.status === "needs-repair"
          ? `${quote(source.name)} in OBS needs putting right. ${PRESS_REPAIR}`
          : inObs && pageWatch.stalled()
            ? `${quote(source.name)} is in OBS, but OBS has stopped loading web pages. Close OBS and open it again.`
            : inObs && pageWatch.away()
              ? `${quote(source.name)} is in OBS, but OBS has not loaded it. ${PRESS_REPAIR}`
              : null;
    return {
      known: true,
      inObs,
      uuid: source.uuid,
      name: source.name,
      scenes: heard,
      missingScenes: not,
      hiddenScenes: hidden,
      takenOut,
      newScenes,
      leftOut: last.scenes.filter((s) => !s.contains && leftOut.has(s.sceneUuid)).map((s) => s.sceneName),
      removed: !inObs && deps.source.removed(),
      volumeDb: inObs ? volumeDb : deps.source.volumeDb(),
      tracks: inObs ? tracks : null,
      vodTrack: inObs ? vod.track() : null,
      vod: vod.state(),
      monitoring: inObs && monitoring,
      problem,
    };
  }

  /** Turns its eye on again in these scenes. */
  async function show(scenes: readonly { sceneUuid: string }[], items: ReadonlyMap<string, number>): Promise<void> {
    for (const { sceneUuid } of scenes) {
      const sceneItemId = items.get(sceneUuid);
      if (sceneItemId !== undefined) await obs.call("SetSceneItemEnabled", { sceneUuid, sceneItemId, sceneItemEnabled: true });
    }
  }

  /** A source made again gets the slider and tracks it had (X-05). */
  async function restoreAudio(result: EnsureResult): Promise<void> {
    const inputUuid = result.source?.uuid ?? null;
    if (result.source?.outcome !== "created" || inputUuid === null) return;
    const db = deps.source.volumeDb();
    if (db !== null) await obs.call("SetInputVolume", { inputUuid, inputVolumeDb: db });
    const had = deps.source.tracks();
    if (had) await obs.call("SetInputAudioTracks", { inputUuid, inputAudioTracks: tracksObject(had) });
  }

  async function repair(wanted: "all" | "before" | readonly string[]): Promise<{ ok: boolean; message: string | null }> {
    const plan = await sources.plan();
    if (!plan.ok) return { ok: false, message: plan.error };
    const holding = plan.scenes.filter((s) => s.contains);
    const chosen =
      wanted === "all"
        ? plan.scenes
        : wanted === "before" || (wanted.length === 0 && holding.length === 0)
          ? scenesBefore(plan)
          : wanted.length === 0
            ? holding
            : plan.scenes.filter((s) => wanted.includes(s.sceneName));
    if (chosen.length === 0)
      return {
        ok: false,
        message: plan.scenes.length === 0 ? "OBS has no scenes yet. Make one in OBS, then try again." : "OBS no longer has those scenes. Choose them again.",
      };
    const hadPage = deps.pageReady();
    // Chosen now: no longer left out, and no longer a question.
    const picked = new Set(chosen.map((s) => s.sceneUuid));
    deps.leftOut.set(deps.leftOut.get().filter((uuid) => !picked.has(uuid)));
    asking = asking.filter((uuid) => !picked.has(uuid));
    // "Removed by you" stays until it is back (look() sees it), so there is no "missing" warning on the way.
    // Every scene OBS has counts as seen from now on: the scenes left out now were left out on purpose.
    const before = new Set(seen());
    remember(plan.scenes.map((s) => s.sceneUuid));
    const result = await sources.ensure({ scenes: chosen.map((s) => ({ sceneUuid: s.sceneUuid })) });
    // A scene never seen before that OBS refused is new again, so it is asked about later.
    const done = new Set(result.scenes.filter((s) => s.outcome === "added" || s.outcome === "already-there").map((s) => s.sceneUuid));
    const refused = new Set([...picked].filter((uuid) => !before.has(uuid) && !done.has(uuid)));
    if (refused.size > 0) {
      seenScenes = seen().filter((uuid) => !refused.has(uuid));
      deps.scenes.set(seenScenes);
    }
    let problem = result.error ?? result.source?.message ?? result.scenes.find((s) => s.message !== null)?.message ?? null;
    if (result.error === null) {
      try {
        const items = new Map(result.scenes.flatMap((s) => (s.sceneUuid !== null && s.sceneItemId !== null ? [[s.sceneUuid, s.sceneItemId] as const] : [])));
        await show(
          chosen.filter((s) => s.hidden),
          items,
        );
        await restoreAudio(result);
        // Already there at the right address, and still no page: OBS loads it again.
        if (!hadPage && result.source?.outcome === "unchanged") {
          last = plan;
          await refreshPage();
        }
      } catch (err) {
        log.warn("The music source could not be shown, set as it was, or loaded again", { error: err });
        problem ??= "OBS refused part of it. The details are in ShowSteward's log.";
      }
    }
    await checkNow();
    if (!problem) {
      const still = chosen.filter((s) => state().missingScenes.includes(s.sceneName));
      if (still.length > 0) problem = `It is still hidden in ${quote(still[0]!.sceneName)}. Click its eye in OBS, or the eye of the group or scene it is in.`;
    }
    if (problem) return { ok: false, message: problem };
    const { name } = state();
    const where =
      chosen.length === 1
        ? `the scene ${quote(chosen[0]!.sceneName)}`
        : chosen.length === plan.scenes.length
          ? `all ${chosen.length} of your scenes`
          : `${chosen.length} scenes`;
    return { ok: true, message: `${quote(name)} is in ${where}.` };
  }

  async function remove(): Promise<{ ok: boolean; message: string | null }> {
    // Noted first, so a look at OBS while it goes never reads as "missing".
    const was = deps.source.removed();
    deps.source.setRemoved(true);
    const result = await sources.remove();
    if (!result.ok) {
      deps.source.setRemoved(was);
      return { ok: false, message: result.message };
    }
    deps.source.setRemoved(true); // again, in case a look while it went still saw it
    asking = [];
    await checkNow();
    return { ok: true, message: result.outcome === "removed" ? `${quote(MUSIC_SOURCE_NAME)} was removed from OBS.` : result.message };
  }

  async function everywhere(tell: (change: MusicEverywhere) => Promise<void>): Promise<{ ok: boolean; message: string | null }> {
    const plan = await sources.plan();
    if (!plan.ok) return { ok: false, message: plan.error };
    const leftOut = new Set(deps.leftOut.get());
    const added = plan.scenes.filter((s) => !s.contains).map((s) => s.sceneUuid);
    const hidden = plan.scenes.filter((s) => s.contains && s.hidden).map((s) => s.sceneUuid);
    const absent = plan.source?.uuid == null;
    if (added.length + hidden.length === 0) return { ok: true, message: null };
    await tell({
      added,
      leftOut: added.filter((uuid) => leftOut.has(uuid)),
      hidden,
      removed: absent && deps.source.removed(),
      absent,
      quiet: quietIn(plan),
    });
    return repair("all");
  }

  async function asBefore({ added, leftOut, hidden, removed }: MusicEverywhere): Promise<void> {
    const inputUuid = inObsNow;
    const gone = new Set(added);
    // Before and after: a look at OBS in between takes a scene that still has it for one it belongs in.
    const forget = (): void => {
      deps.heardIn.set(deps.heardIn.get().filter((uuid) => !gone.has(uuid)));
      deps.leftOut.set([...new Set([...leftOut, ...deps.leftOut.get()])]);
    };
    forget();
    for (const sceneUuid of [...added, ...hidden]) {
      try {
        const items = await sceneItemsOf((type, data) => obs.call(type, data), sceneUuid);
        for (const { sourceUuid, sceneItemId } of items) {
          if (inputUuid === null || sourceUuid !== inputUuid) continue;
          if (gone.has(sceneUuid)) await obs.call("RemoveSceneItem", { sceneUuid, sceneItemId });
          else await obs.call("SetSceneItemEnabled", { sceneUuid, sceneItemId, sceneItemEnabled: false });
        }
      } catch (err) {
        log.info("The music could not be taken out of a scene again", { error: err });
      }
    }
    await checkNow();
    forget();
    if (inObsNow === null && removed) deps.source.setRemoved(true);
    deps.onChange();
  }

  function leaveOut(scene: string): Promise<{ ok: boolean; message: string | null }> {
    const plan = last;
    const found = plan?.ok ? plan.scenes.find((s) => s.sceneName === scene) : undefined;
    if (!found) return Promise.resolve({ ok: false, message: "OBS no longer has that scene. Check again." });
    deps.leftOut.set([found.sceneUuid, ...deps.leftOut.get().filter((uuid) => uuid !== found.sceneUuid)]);
    deps.heardIn.set(deps.heardIn.get().filter((uuid) => uuid !== found.sceneUuid));
    asking = asking.filter((uuid) => uuid !== found.sceneUuid);
    remember([found.sceneUuid]);
    deps.onChange();
    return Promise.resolve({
      ok: true,
      message: `ShowSteward won't ask about the music in ${quote(scene)} again. Add it from the OBS page if you change your mind.`,
    });
  }

  async function setTracks(wanted: readonly boolean[]): Promise<{ ok: boolean; message: string | null }> {
    const inputUuid = inObsNow;
    if (obs.state().status !== "connected") return { ok: false, message: "OBS is not connected. Open OBS, then try again." };
    if (inputUuid === null || wanted.length !== AUDIO_TRACKS) return { ok: false, message: notInObs(MUSIC_SOURCE_NAME) };
    try {
      await obs.call("SetInputAudioTracks", { inputUuid, inputAudioTracks: tracksObject(wanted) });
      // Lesson 57: done when it has been read back.
      const read = readTracks((await obs.call("GetInputAudioTracks", { inputUuid })).inputAudioTracks);
      if (read) {
        tracks = read;
        deps.source.setTracks(read);
      }
      deps.onChange();
      if (!read || read.some((on, i) => on !== wanted[i]))
        return { ok: false, message: "OBS did not keep the tracks as chosen. Check them in OBS's Advanced Audio Properties." };
      const on = read.flatMap((t, i) => (t ? [i + 1] : []));
      return { ok: true, message: `The music goes to ${trackWords(on)} in OBS.` };
    } catch (err) {
      log.warn("The music source's tracks could not be changed", { error: err });
      return { ok: false, message: "OBS refused the change. The details are in ShowSteward's log." };
    }
  }

  function recheck(): void {
    if (obs.state().status === "connected") void checkNow().catch((err: unknown) => log.warn("The music source could not be checked", { error: err }));
  }

  return {
    start() {
      keeper.start();
      pageWatch.start();
      off.push(
        obs.onEvent(onEvent),
        obs.subscribe(() => void (vodDue ||= obs.state().status !== "connected")),
      );
    },
    stop() {
      for (const stop of off.splice(0)) stop();
      keeper.stop();
      pageWatch.stop();
    },
    state,
    recheck,
    check: checkNow,
    repair,
    remove,
    leaveOut,
    setTracks,
    async excludeFromVods(on) {
      const done = await vod.set(on);
      deps.onChange();
      return done;
    },
    async putInVods(source) {
      const done = await vod.putIn(source);
      deps.onChange();
      return done;
    },
    quietScenes: () => (last?.ok ? quietIn(last) : []),
    onAir: () => sources.onAir(),
    everywhere,
    asBefore,
  };
}

const tracksObject = (tracks: readonly boolean[]): Record<string, boolean> => Object.fromEntries(tracks.map((on, i) => [String(i + 1), on]));
