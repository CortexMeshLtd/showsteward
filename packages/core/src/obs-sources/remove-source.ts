/**
 * Takes a source out of OBS, whole. Out of each scene first: `RemoveInput` alone leaves it in every scene that isn't showing until
 * that scene is next on screen, and until then OBS holds on to its name, so the same source can't be made again (seen in OBS 33.0.3,
 * 2026-12-25; protocol.md says it "will immediately remove all associated scene items").
 *
 * OBS deletes a source by itself once it is in no scene, so one already gone is what was wanted, not a failure. An item in a group
 * can't be taken out over obs-websocket: `RemoveInput` sees to that one.
 */
import { ObsError, type Obs, type ObsData } from "../obs/index.js";
import { list, num, scenesIn, str } from "./reading.js";

export async function removeSource(obs: Pick<Obs, "call">, inputUuid: string): Promise<void> {
  const gone = async (type: string, data: ObsData): Promise<ObsData | null> => {
    try {
      return await obs.call(type, data);
    } catch (err) {
      if (err instanceof ObsError && err.code === "not-found") return null;
      throw err;
    }
  };
  for (const { uuid: sceneUuid } of scenesIn(await obs.call("GetSceneList"))) {
    for (const item of list((await gone("GetSceneItemList", { sceneUuid }))?.sceneItems))
      if (str(item.sourceUuid) === inputUuid) await gone("RemoveSceneItem", { sceneUuid, sceneItemId: num(item.sceneItemId, -1) });
  }
  await gone("RemoveInput", { inputUuid });
}
