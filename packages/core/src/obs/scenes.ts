/**
 * The scene list as OBS shows it (top first) and the scene on air, kept in step with OBS's
 * scene events. GetSceneList returns scenes bottom first, each with `sceneIndex` (0 is the
 * bottom of OBS's list), so the list is sorted by `sceneIndex`, highest first.
 */
import type { ObsData } from "./client.js";

export interface ObsScene {
  name: string;
  /** OBS's permanent ID for the scene; survives renames. */
  uuid: string;
}

export interface SceneView {
  scenes: ObsScene[];
  current: ObsScene | null;
}

const str = (value: unknown): string => (typeof value === "string" ? value : "");

function parseScenes(value: unknown): ObsScene[] {
  if (!Array.isArray(value)) return [];
  return value
    .filter((s): s is ObsData => typeof s === "object" && s !== null)
    .map((s, i) => ({ scene: { name: str(s.sceneName), uuid: str(s.sceneUuid) }, index: typeof s.sceneIndex === "number" ? s.sceneIndex : i }))
    .filter((s) => s.scene.name !== "")
    .sort((a, b) => b.index - a.index)
    .map((s) => s.scene);
}

/** From a GetSceneList answer. */
export function sceneViewFrom(data: ObsData): SceneView {
  const scenes = parseScenes(data.scenes);
  const name = str(data.currentProgramSceneName);
  const uuid = str(data.currentProgramSceneUuid);
  const current = name === "" ? null : (scenes.find((s) => (uuid ? s.uuid === uuid : s.name === name)) ?? { name, uuid });
  return { scenes, current };
}

const same = (a: ObsScene, b: { name: string; uuid: string }): boolean => (a.uuid !== "" && b.uuid !== "" ? a.uuid === b.uuid : a.name === b.name);

/**
 * Applies one OBS event. Returns the new view, or null when the event does not concern scenes.
 * `refresh` is true when the order may be wrong and GetSceneList should be asked again.
 */
export function applySceneEvent(view: SceneView, eventType: string, data: ObsData): { view: SceneView; refresh: boolean } | null {
  switch (eventType) {
    case "CurrentProgramSceneChanged": {
      const target = { name: str(data.sceneName), uuid: str(data.sceneUuid) };
      return { view: { ...view, current: view.scenes.find((s) => same(s, target)) ?? target }, refresh: false };
    }
    case "SceneCreated": {
      if (data.isGroup === true) return null;
      const scene = { name: str(data.sceneName), uuid: str(data.sceneUuid) };
      if (view.scenes.some((s) => same(s, scene))) return { view, refresh: true };
      // OBS's event does not say where the new scene sits, so it is shown at the end until GetSceneList answers.
      return { view: { ...view, scenes: [...view.scenes, scene] }, refresh: true };
    }
    case "SceneRemoved": {
      if (data.isGroup === true) return null;
      const gone = { name: str(data.sceneName), uuid: str(data.sceneUuid) };
      const current = view.current && same(view.current, gone) ? null : view.current;
      return { view: { scenes: view.scenes.filter((s) => !same(s, gone)), current }, refresh: false };
    }
    case "SceneNameChanged": {
      const uuid = str(data.sceneUuid);
      const from = { name: str(data.oldSceneName), uuid };
      const rename = (s: ObsScene): ObsScene => (same(s, from) ? { name: str(data.sceneName), uuid: s.uuid || uuid } : s);
      return { view: { scenes: view.scenes.map(rename), current: view.current ? rename(view.current) : null }, refresh: false };
    }
    case "SceneListChanged": {
      const scenes = parseScenes(data.scenes);
      const current = view.current ? (scenes.find((s) => same(s, view.current!)) ?? view.current) : null;
      return { view: { scenes, current }, refresh: false };
    }
    default:
      return null;
  }
}

/** Finds a scene by UUID first, then by name. */
export function findScene(scenes: readonly ObsScene[], target: { uuid?: string; name?: string }): ObsScene | null {
  if (target.uuid) return scenes.find((s) => s.uuid === target.uuid) ?? null;
  if (target.name !== undefined) return scenes.find((s) => s.name === target.name) ?? null;
  return null;
}
