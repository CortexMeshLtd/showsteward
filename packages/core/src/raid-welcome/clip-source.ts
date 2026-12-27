/**
 * "ShowSteward Clip" (O-27, S-43; decision record 58): ShowSteward's own browser source for a raider's clip, in
 * every scene, stretched to the canvas, on top and hidden until a clip plays. It shows the clip page on
 * showsteward.com (RAID_CLIP_PAGE), told which clip after the # of its address, which never leaves OBS.
 *
 * It is made and found by the same code as the overlay and the music (obs-sources), with what differs here:
 * - "Shutdown source when not visible" is on, so hiding it stops the clip's sound at once (panic, Stop it).
 * - "Control audio via OBS" is on, so its loudness is OBS's slider, set from S-43's "How loud", and its sound is
 *   in OBS's meters (InputVolumeMeters). That sound is how ShowSteward knows the clip started: the page's own card
 *   is drawn at once, before Twitch's player has anything, so a picture of the source can't tell (RAID4-8).
 *
 * Requests used besides obs-sources' (obs-websocket v5): SetSceneItemEnabled, SetInputVolume, GetInputSettings, and
 * the InputVolumeMeters event (only while a clip is starting).
 */
import { RAID_CLIP_PAGE, RAID_CLIP_SOURCE_NAME, type RaidClipSourceStatus } from "@showsteward/protocol";
import type { Obs, ObsData } from "../obs/index.js";
import { createObsSources, stretchOnTop, type ManagedSource, type SourceMemory } from "../obs-sources/index.js";
import type { Logger } from "../ports/index.js";

/** The page, with or without a clip after the #. */
export const isClipPage = (address: string): boolean => address === RAID_CLIP_PAGE || address.startsWith(`${RAID_CLIP_PAGE}#`);

export const CLIP_SOURCE: ManagedSource = {
  name: RAID_CLIP_SOURCE_NAME,
  noun: "clip",
  pagePath: new URL(RAID_CLIP_PAGE).pathname,
  size: "canvas",
  create: { shutdown: true, restart_when_active: false, reroute_audio: true },
  needs: {
    shutdown: 'Switch "Shutdown source when not visible" on, so a clip stops at once when it goes.',
    reroute_audio: 'Switch "Control audio via OBS" on, so ShowSteward can set how loud a clip is.',
  },
  async place(obs, sceneUuid, sceneItemId, canvas) {
    await stretchOnTop(obs, sceneUuid, sceneItemId, canvas);
    await obs.call("SetSceneItemEnabled", { sceneUuid, sceneItemId, sceneItemEnabled: false });
  },
  notPlaced: "It is in the scene; hide it in OBS, and put it on top.",
  ours: isClipPage,
};

export interface ClipSourceCheck {
  status: RaidClipSourceStatus;
  problem: string | null;
}

export interface ClipSource {
  /** Reads OBS; changes nothing. */
  check(): Promise<ClipSourceCheck>;
  /** "Add it to OBS": in every scene, hidden. Null when done, else why not. */
  add(): Promise<string | null>;
  /** Points it at `address`, sets its loudness and shows it in every scene. Throws when OBS refuses. */
  show(address: string, volumePercent: number): Promise<void>;
  /** Hides it everywhere and empties it. Never throws; false when OBS couldn't be told. */
  hide(): Promise<boolean>;
  /**
   * Hides it if it was left showing a clip (shown in a scene, or pointing at a clip), as after a crash or a hide OBS
   * didn't take. Never throws; true when nothing is left showing (or there is no source), false when OBS couldn't be read or told.
   */
  sweep(): Promise<boolean>;
  /** Calls `heard` each time sound comes from it (OBS's meters, before its slider), until the returned function is called. */
  listen(heard: () => void): () => void;
}

/** Quieter than this (about -60 dB) is silence: Twitch's player loading, or nothing. */
export const CLIP_SOUND_FLOOR = 0.001;

const str = (value: unknown): string => (typeof value === "string" ? value : "");
const list = (value: unknown): ObsData[] => (Array.isArray(value) ? value.filter((v): v is ObsData => typeof v === "object" && v !== null) : []);

export function createClipSource(deps: { obs: Pick<Obs, "call" | "state" | "watchMeters">; memory: SourceMemory; logger: Logger }): ClipSource {
  const log = deps.logger.child("raid-clip-source");
  const sources = createObsSources({ source: CLIP_SOURCE, obs: deps.obs, overlayUrl: () => RAID_CLIP_PAGE, logger: deps.logger, memory: deps.memory });

  /** The last uuid found, so the meters can be matched to it. */
  let known: string | null = null;

  /** The source's uuid, and its items in each scene that holds it directly (with whether each is shown). */
  async function find(): Promise<{ uuid: string; items: { sceneUuid: string; sceneItemId: number; shown: boolean }[] } | null> {
    const plan = await sources.plan();
    const uuid = plan.source?.uuid;
    if (!uuid) return null;
    known = uuid;
    const items: { sceneUuid: string; sceneItemId: number; shown: boolean }[] = [];
    for (const scene of plan.scenes) {
      if (!scene.contains) continue;
      const found = list((await deps.obs.call("GetSceneItemList", { sceneUuid: scene.sceneUuid })).sceneItems);
      for (const item of found)
        if (str(item.sourceUuid) === uuid && typeof item.sceneItemId === "number")
          items.push({ sceneUuid: scene.sceneUuid, sceneItemId: item.sceneItemId, shown: item.sceneItemEnabled === true });
    }
    return { uuid, items };
  }

  async function hideFound(found: { uuid: string; items: { sceneUuid: string; sceneItemId: number }[] }): Promise<void> {
    await setShown(found.items, false);
    await deps.obs.call("SetInputSettings", { inputUuid: found.uuid, inputSettings: { url: RAID_CLIP_PAGE }, overlay: true });
  }

  async function setShown(items: { sceneUuid: string; sceneItemId: number }[], shown: boolean): Promise<void> {
    for (const { sceneUuid, sceneItemId } of items) await deps.obs.call("SetSceneItemEnabled", { sceneUuid, sceneItemId, sceneItemEnabled: shown });
  }

  return {
    async check() {
      if (deps.obs.state().status !== "connected") return { status: "no-obs", problem: "OBS isn't connected. Open OBS, and ShowSteward connects by itself." };
      const plan = await sources.plan();
      if (!plan.ok || !plan.source) return { status: "unknown", problem: plan.error ?? "ShowSteward couldn't read OBS." };
      if (plan.source.status === "name-taken") return { status: "name-taken", problem: plan.source.message };
      if (plan.source.status === "missing") return { status: "missing", problem: null };
      const without = plan.scenes.filter((scene) => !scene.contains);
      if (without.length > 0 || plan.source.status === "needs-repair")
        return {
          status: "not-everywhere",
          problem:
            without.length > 0
              ? `It isn't in ${without.length === 1 ? `"${without[0]!.sceneName}"` : `${without.length} of your scenes`}. Add it to OBS again.`
              : plan.source.changes.join(" "),
        };
      return { status: "in-obs", problem: null };
    },
    async add() {
      if (deps.obs.state().status !== "connected") return "OBS isn't connected. Open OBS, and ShowSteward connects by itself.";
      const plan = await sources.plan();
      if (!plan.ok) return plan.error ?? "ShowSteward couldn't read OBS.";
      const done = await sources.ensure({ scenes: plan.scenes.map((scene) => ({ sceneUuid: scene.sceneUuid })) });
      if (done.ok) return null;
      return (
        done.error ?? done.source?.message ?? done.scenes.find((scene) => scene.message !== null)?.message ?? "The clip's source couldn't be added in OBS."
      );
    },
    async show(address, volumePercent) {
      const found = await find();
      if (!found || found.items.length === 0) throw new Error(`"${RAID_CLIP_SOURCE_NAME}" isn't in OBS.`);
      await deps.obs.call("SetInputSettings", { inputUuid: found.uuid, inputSettings: { url: address }, overlay: true });
      await deps.obs.call("SetInputVolume", { inputUuid: found.uuid, inputVolumeMul: volumePercent / 100 });
      await setShown(found.items, true);
    },
    async hide() {
      try {
        const found = await find();
        if (!found) return true;
        await hideFound(found);
        return true;
      } catch (err) {
        log.warn("could not hide the clip's source", { error: err });
        return false;
      }
    },
    async sweep() {
      if (deps.obs.state().status !== "connected") return false;
      try {
        const found = await find();
        if (!found) return true;
        const settings = (await deps.obs.call("GetInputSettings", { inputUuid: found.uuid })).inputSettings;
        const url = typeof settings === "object" && settings !== null ? str((settings as ObsData).url) : "";
        if (!found.items.some((item) => item.shown) && !url.includes("#")) return true;
        log.info("the clip's source was left showing; hiding it");
        await hideFound(found);
        return true;
      } catch (err) {
        log.warn("could not look at the clip's source", { error: err });
        return false;
      }
    },
    listen(heard) {
      return deps.obs.watchMeters((levels) => {
        if (levels.some((level) => (level.uuid === known || level.name === RAID_CLIP_SOURCE_NAME) && level.peakIn > CLIP_SOUND_FLOOR)) heard();
      });
    },
  };
}
