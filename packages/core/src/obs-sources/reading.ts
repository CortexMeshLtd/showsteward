/**
 * How OBS's answers are read, and the words for when OBS could not be asked: one place for the modules that look
 * after sources in OBS (sources.ts, layout-sources.ts, views.ts, v1-sources.ts, ../overlay/scene-layouts.ts, ../obs-build).
 *
 * obs-websocket requests: GetSceneList and GetInputList (their answers), GetSceneItemList ("Scenes only") and
 * GetGroupSceneItemList (a group's).
 */
import { OBS_BUSY_REASON, ObsError, type Obs, type ObsData } from "../obs/index.js";
import type { Logger } from "../ports/index.js";

type Call = (requestType: string, requestData?: ObsData) => Promise<ObsData>;

export const str = (value: unknown): string => (typeof value === "string" ? value : "");
export const num = (value: unknown, fallback: number): number => (typeof value === "number" && Number.isFinite(value) ? value : fallback);
export const list = (value: unknown): ObsData[] =>
  Array.isArray(value) ? value.filter((v): v is ObsData => typeof v === "object" && v !== null && !Array.isArray(v)) : [];
export const quote = (name: string): string => `"${name}"`;

export interface SceneSeen {
  name: string;
  uuid: string;
}

export interface InputSeen {
  name: string;
  uuid: string;
  /** Without its version: "browser_source". */
  kind: string;
}

/** GetSceneList's scenes, top of OBS's list first: OBS gives the bottom first, with sceneIndex 0 at the bottom. */
export function scenesIn(answer: ObsData): SceneSeen[] {
  return list(answer.scenes)
    .map((s, i) => ({ scene: { name: str(s.sceneName), uuid: str(s.sceneUuid) }, index: num(s.sceneIndex, i) }))
    .filter((s) => s.scene.name !== "")
    .sort((a, b) => b.index - a.index)
    .map((s) => s.scene);
}

/** GetInputList's inputs. */
export const inputsIn = (answer: ObsData): InputSeen[] =>
  list(answer.inputs).map((i) => ({ name: str(i.inputName), uuid: str(i.inputUuid), kind: str(i.unversionedInputKind) || str(i.inputKind) }));

/** The items of a scene, or of a group (`isGroup` on the item that shows it), by its UUID. */
export const sceneItemsOf = async (call: Call, uuid: string, group = false): Promise<ObsData[]> =>
  list((await call(group ? "GetGroupSceneItemList" : "GetSceneItemList", { sceneUuid: uuid })).sceneItems);

/** sceneItemsOf, with each scene and group asked for once. */
export function itemsOnce(call: Call): (uuid: string, group: boolean) => Promise<ObsData[]> {
  const read = new Map<string, Promise<ObsData[]>>();
  return (uuid, group) => {
    const known = read.get(uuid) ?? sceneItemsOf(call, uuid, group);
    read.set(uuid, known);
    return known;
  };
}

/** Why OBS can't be asked now, and what to do about it. */
export function notConnectedWords(state: ReturnType<Obs["state"]> | undefined): string {
  if (state?.problem) return `${state.problem.message} ${state.problem.fix}`;
  if (state?.status === "off") return "The OBS connection is switched off in ShowSteward. Switch it on in ShowSteward's OBS settings.";
  return "OBS is not connected. Open OBS and wait until ShowSteward shows it as connected, then try again.";
}

export interface ObsWords {
  notConnected: () => string;
  /** "ShowSteward could not <doing>. <why>", with the detail in the log. */
  failure: (doing: string, err: unknown) => string;
}

export function obsWords(obs: Pick<Obs, "state">, log: Pick<Logger, "warn">): ObsWords {
  const notConnected = (): string => notConnectedWords(obs.state());
  const why = (err: unknown): string => {
    if (!(err instanceof ObsError)) return "Something unexpected went wrong. The details are in ShowSteward's log.";
    switch (err.code) {
      case "not-connected":
        return notConnected();
      case "timeout":
        return "OBS did not answer in time. Try again.";
      case "busy":
        return OBS_BUSY_REASON;
      case "not-found":
        return "OBS could not find it; it may have been removed or renamed a moment ago. Try again.";
      case "failed":
        return "OBS refused the request. The details are in ShowSteward's log.";
    }
  };
  return {
    notConnected,
    failure(doing, err) {
      log.warn(`could not ${doing}`, { error: err });
      return `ShowSteward could not ${doing}. ${why(err)}`;
    },
  };
}
