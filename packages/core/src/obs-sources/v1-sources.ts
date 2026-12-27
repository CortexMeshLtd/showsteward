/**
 * Intermission V1's browser sources in OBS (decision record 59; W-27, S-49, W-25). V1 showed four
 * pages, served by V1 itself on this PC at port 4777: /events, /commands, /chat and /music (with or
 * without ".html"). A source counts as V1's only when it is a browser source showing one of those;
 * nothing else in OBS is read beyond where things sit in a scene, and nothing else is changed.
 *
 * - read() finds V1's sources in each scene, with where each sits on the canvas (after OBS's
 *   scaling), whether it was turned, flipped or cropped, and what visible source sat over it.
 * - setShown() hides V1's sources, or shows them again (SetSceneItemEnabled): hidden, not deleted.
 * - removeItem() takes one scene item out (the overlay the import added, when it is taken out again),
 *   only while it still shows that source.
 *
 * Requests used (obs-websocket v5): GetVideoSettings, GetSceneList, GetInputList, GetInputSettings,
 * GetSceneItemList, SetSceneItemEnabled, RemoveSceneItem.
 */
import type { V1Page } from "@showsteward/protocol";
import { ObsError, type Obs, type ObsData } from "../obs/index.js";
import type { Logger } from "../ports/index.js";
import { inputsIn, sceneItemsOf, num, obsWords, scenesIn, str } from "./reading.js";
import { BROWSER_DEFAULTS, BROWSER_SOURCE_KIND } from "./sources.js";

/** V1's own server's port (its PORT_DEFAULT). */
export const V1_PORT = 4777;
const V1_HOSTS = new Set(["127.0.0.1", "localhost", "[::1]"]);

/** Which of V1's pages an address shows, or null for anything else. */
export function v1PageOf(address: string): V1Page | null {
  try {
    const url = new URL(address);
    if (url.protocol !== "http:" || !V1_HOSTS.has(url.hostname) || url.port !== String(V1_PORT)) return null;
    const found = /^\/(events|commands|chat|music)(?:\.html)?\/?$/i.exec(url.pathname);
    return found ? (found[1]!.toLowerCase() as V1Page) : null;
  } catch {
    return null;
  }
}

export interface CanvasBox {
  x: number;
  y: number;
  width: number;
  height: number;
}

/** OBS's alignment bits (obs-websocket's `alignment`): left 1, right 2, top 4, bottom 8; none of a pair is the centre. */
const LEFT = 1;
const RIGHT = 2;
const TOP = 4;
const BOTTOM = 8;

/**
 * Where a scene item sits on OBS's canvas, from its transform. `natural` is the source's own size
 * (a browser source's width and height) for a transform that doesn't say.
 */
export function boxOfTransform(t: ObsData, natural: { width: number; height: number }): { box: CanvasBox; turned: boolean; cropped: boolean } {
  const scaleX = num(t.scaleX, 1);
  const scaleY = num(t.scaleY, 1);
  const crop = { l: num(t.cropLeft, 0), r: num(t.cropRight, 0), t: num(t.cropTop, 0), b: num(t.cropBottom, 0) };
  const sourceWidth = num(t.sourceWidth, 0) || natural.width;
  const sourceHeight = num(t.sourceHeight, 0) || natural.height;
  const bounded = str(t.boundsType) !== "" && str(t.boundsType) !== "OBS_BOUNDS_NONE";
  const width = bounded ? num(t.boundsWidth, 0) : Math.abs(num(t.width, 0)) || Math.abs((sourceWidth - crop.l - crop.r) * scaleX);
  const height = bounded ? num(t.boundsHeight, 0) : Math.abs(num(t.height, 0)) || Math.abs((sourceHeight - crop.t - crop.b) * scaleY);
  const align = num(t.alignment, LEFT | TOP);
  const x = num(t.positionX, 0) - (align & LEFT ? 0 : align & RIGHT ? width : width / 2);
  const y = num(t.positionY, 0) - (align & TOP ? 0 : align & BOTTOM ? height : height / 2);
  const rotation = num(t.rotation, 0) % 360;
  return {
    box: { x, y, width, height },
    turned: rotation !== 0 || scaleX < 0 || scaleY < 0,
    cropped: crop.l > 0 || crop.r > 0 || crop.t > 0 || crop.b > 0,
  };
}

const overlaps = (a: CanvasBox, b: CanvasBox): boolean => {
  const w = Math.min(a.x + a.width, b.x + b.width) - Math.max(a.x, b.x);
  const h = Math.min(a.y + a.height, b.y + b.height) - Math.max(a.y, b.y);
  return w > 8 && h > 8;
};

export interface V1SourceItem {
  sceneName: string;
  sceneUuid: string;
  sceneItemId: number;
  /** The name the streamer gave it in OBS. */
  sourceName: string;
  sourceUuid: string;
  page: V1Page;
  /** Shown in the scene (the eye is open). */
  enabled: boolean;
  /** On OBS's canvas. */
  box: CanvasBox;
  turned: boolean;
  cropped: boolean;
  /** Visible sources above it in the scene that cover part of it, by name. */
  under: string[];
}

export interface V1ObsRead {
  /** OBS's canvas (its base resolution). */
  canvas: { width: number; height: number };
  /** Every scene, top of OBS's list first. */
  scenes: { name: string; uuid: string }[];
  /** V1's sources in the scenes themselves (not inside groups or nested scenes), top of each scene's list first. */
  items: V1SourceItem[];
}

export interface V1SourcesDeps {
  obs: Pick<Obs, "call" | "state">;
  logger: Logger;
}

export interface SceneItemRef {
  sceneUuid: string;
  sceneItemId: number;
}

export interface V1Sources {
  /** Throws with a plain reason when OBS isn't connected or can't be read. */
  read(): Promise<V1ObsRead>;
  /** Hides (or shows) these scene items; how many changed, and why some could not be. Never throws. */
  setShown(items: readonly SceneItemRef[], shown: boolean): Promise<{ changed: number; problem: string | null }>;
  /** Takes a scene item out of its scene while it still shows `sourceUuid`. False when it is not there any more. Throws with a plain reason. */
  removeItem(item: SceneItemRef & { sourceUuid: string }): Promise<boolean>;
  /** The scene item showing `sourceUuid` in a scene, if any. Null when there is none or OBS can't be read. */
  itemOf(sceneUuid: string, sourceUuid: string): Promise<number | null>;
}

export function createV1Sources(deps: V1SourcesDeps): V1Sources {
  const log = deps.logger.child("obs-v1-sources");
  const call = <T extends ObsData = ObsData>(requestType: string, requestData?: ObsData): Promise<T> => deps.obs.call<T>(requestType, requestData);

  const { notConnected, failure } = obsWords(deps.obs, log);

  async function read(): Promise<V1ObsRead> {
    if (deps.obs.state().status !== "connected") throw new Error(`ShowSteward could not read OBS's scenes. ${notConnected()}`);
    try {
      const video = await call("GetVideoSettings");
      const canvas = { width: Math.max(1, Math.round(num(video.baseWidth, 1920))), height: Math.max(1, Math.round(num(video.baseHeight, 1080))) };
      const scenes = scenesIn(await call("GetSceneList")).filter((s) => s.uuid !== "");
      const v1Inputs = new Map<string, { page: V1Page; natural: { width: number; height: number } }>();
      for (const { uuid, kind } of inputsIn(await call("GetInputList"))) {
        if (kind !== BROWSER_SOURCE_KIND) continue;
        const settings = ((await call("GetInputSettings", { inputUuid: uuid })).inputSettings ?? {}) as ObsData;
        const page = v1PageOf(str(settings.url));
        if (page)
          v1Inputs.set(uuid, { page, natural: { width: num(settings.width, BROWSER_DEFAULTS.width), height: num(settings.height, BROWSER_DEFAULTS.height) } });
      }
      const items: V1SourceItem[] = [];
      if (v1Inputs.size === 0) return { canvas, scenes, items };
      for (const scene of scenes) {
        const all = (await sceneItemsOf(call, scene.uuid)).map((item, i) => ({ item, index: num(item.sceneItemIndex, i) })).sort((a, b) => b.index - a.index);
        const placed = all.map(({ item }) => {
          const v1 = v1Inputs.get(str(item.sourceUuid));
          const transform = (item.sceneItemTransform ?? {}) as ObsData;
          return { item, v1, ...boxOfTransform(transform, v1?.natural ?? { width: 0, height: 0 }) };
        });
        placed.forEach((p, i) => {
          if (!p.v1) return;
          const above = placed
            .slice(0, i)
            .filter(
              (o) =>
                !o.v1 &&
                o.item.sceneItemEnabled !== false &&
                o.box.width > 0 &&
                o.box.height > 0 &&
                o.box.width * o.box.height < canvas.width * canvas.height * 0.9 &&
                overlaps(o.box, p.box),
            )
            .map((o) => str(o.item.sourceName))
            .filter((n) => n !== "");
          items.push({
            sceneName: scene.name,
            sceneUuid: scene.uuid,
            sceneItemId: num(p.item.sceneItemId, -1),
            sourceName: str(p.item.sourceName),
            sourceUuid: str(p.item.sourceUuid),
            page: p.v1.page,
            enabled: p.item.sceneItemEnabled !== false,
            box: p.box,
            turned: p.turned,
            cropped: p.cropped,
            under: [...new Set(above)].slice(0, 5),
          });
        });
      }
      return { canvas, scenes, items };
    } catch (err) {
      throw new Error(failure("read OBS's scenes and sources", err), { cause: err });
    }
  }

  async function setShown(items: readonly SceneItemRef[], shown: boolean): Promise<{ changed: number; problem: string | null }> {
    if (items.length === 0) return { changed: 0, problem: null };
    if (deps.obs.state().status !== "connected")
      return { changed: 0, problem: `ShowSteward could not ${shown ? "show" : "hide"} V1's sources in OBS. ${notConnected()}` };
    let changed = 0;
    const problems = new Set<string>();
    for (const item of items) {
      try {
        await call("SetSceneItemEnabled", { sceneUuid: item.sceneUuid, sceneItemId: item.sceneItemId, sceneItemEnabled: shown });
        changed++;
      } catch (err) {
        // One removed from its scene since: nothing to hide or show.
        if (err instanceof ObsError && err.code === "not-found") continue;
        problems.add(failure(`${shown ? "show" : "hide"} one of V1's sources`, err));
      }
    }
    if (changed > 0) log.info(shown ? "V1's sources shown again in OBS" : "V1's sources hidden in OBS", { changed });
    return { changed, problem: problems.size > 0 ? [...problems].join(" ").slice(0, 600) : null };
  }

  async function itemOf(sceneUuid: string, sourceUuid: string): Promise<number | null> {
    try {
      const found = (await sceneItemsOf(call, sceneUuid)).find((i) => str(i.sourceUuid) === sourceUuid);
      return found ? num(found.sceneItemId, -1) : null;
    } catch {
      return null;
    }
  }

  async function removeItem(item: SceneItemRef & { sourceUuid: string }): Promise<boolean> {
    if (deps.obs.state().status !== "connected") throw new Error(`ShowSteward could not take the overlay out of a scene. ${notConnected()}`);
    let still: boolean;
    try {
      still = (await sceneItemsOf(call, item.sceneUuid)).some((i) => num(i.sceneItemId, -1) === item.sceneItemId && str(i.sourceUuid) === item.sourceUuid);
    } catch (err) {
      if (err instanceof ObsError && err.code === "not-found") return false;
      throw new Error(failure("read a scene in OBS", err), { cause: err });
    }
    if (!still) return false;
    try {
      await call("RemoveSceneItem", { sceneUuid: item.sceneUuid, sceneItemId: item.sceneItemId });
      return true;
    } catch (err) {
      throw new Error(failure("take the overlay out of a scene", err), { cause: err });
    }
  }

  return { read, setShown, removeItem, itemOf };
}
