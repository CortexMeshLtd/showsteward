/**
 * The views' sources in OBS from before layouts (S-O05, replaced by decision record 47): each view of
 * the overlay could be its own browser source, "ShowSteward: Chat only", showing the overlay page with
 * `?view=<name>`. They are only read, kept working and taken out now; nothing makes new ones.
 *
 * - read() finds, without changing anything, each view's sources by the address they show, and the
 *   scenes that show them, on their own or through a nested scene or a group.
 * - remove() removes a view's source from OBS, and with it every scene item showing it (S-O22).
 * - repairMoved() points view sources that show the overlay page at an old port at the new
 *   address, as the source keeper does for the main overlay (X-13); the keeper calls it each time
 *   it checks OBS. Nothing else about a source is changed.
 * - refreshPages() presses OBS's own refresh button on every one of them, the main overlay
 *   included, for pages that never loaded (page-watch.ts).
 *
 * A source counts as a view's only when it is a browser source showing ShowSteward's overlay page
 * (127.0.0.1, the overlay path, any port) with that view: nothing else is ever changed or removed.
 *
 * Requests used (obs-websocket v5 protocol.md): GetSceneList, GetInputList, GetInputSettings,
 * GetSceneItemList, GetGroupSceneItemList, those of remove-source.ts, SetInputSettings (`overlay` true: only the address is changed),
 * PressInputPropertiesButton (obs-browser's `refreshnocache`, "Refresh cache of current page").
 */
import { withoutPageKey } from "@showsteward/protocol";
import type { Obs, ObsData } from "../obs/index.js";
import type { Logger } from "../ports/index.js";
import { oldAddress } from "./keeper.js";
import { inputsIn, itemsOnce, obsWords, quote, scenesIn, str, type InputSeen as Input } from "./reading.js";
import { removeSource } from "./remove-source.js";
import { BROWSER_SOURCE_KIND } from "./sources.js";

export interface ViewScene {
  name: string;
  uuid: string;
  /** The main overlay is in it. */
  main: boolean;
  /** The views it shows, on their own or through a nested scene or a group. */
  views: string[];
  /** Those whose source is in the scene itself, or in a group of it. */
  direct: string[];
}

export interface ViewsObsReport {
  /** Why OBS could not be read, or null. */
  note: string | null;
  /** Every scene, top of OBS's list first. */
  scenes: ViewScene[];
  /** How many sources OBS has for each view that has any. */
  sources: Record<string, number>;
}

export interface ViewSourcesDeps {
  obs: Pick<Obs, "call" | "state">;
  /** The main overlay page's address, or null while the overlay server is not running. */
  pageUrl: () => string | null;
  logger: Logger;
}

export interface ViewSources {
  read(): Promise<ViewsObsReport>;
  /** True when a source was removed; false when OBS had none. Throws a plain error when OBS could not be changed. */
  remove(view: string): Promise<boolean>;
  /** X-13 for views, and for the streamer's own sources with the old single address: how many were pointed at the overlay's new one. Never throws. */
  repairMoved(): Promise<number>;
  /** Has OBS load the pages of ShowSteward's sources again. Returns how many it asked; throws when OBS could not be read or refused. */
  refreshPages(): Promise<number>;
}

/** The address a view's browser source shows. */
export function viewAddress(pageUrl: string, view: string): string {
  const url = new URL(pageUrl);
  url.searchParams.set("view", view);
  return url.href;
}

export function createViewSources(deps: ViewSourcesDeps): ViewSources {
  const log = deps.logger.child("obs-views");
  let queue: Promise<unknown> = Promise.resolve();
  const serial = <T>(run: () => Promise<T>): Promise<T> => {
    const next = queue.then(run, run);
    queue = next.catch(() => undefined);
    return next;
  };
  const call = <T extends ObsData = ObsData>(requestType: string, requestData?: ObsData): Promise<T> => deps.obs.call<T>(requestType, requestData);

  const { notConnected, failure } = obsWords(deps.obs, log);

  /** Which ShowSteward page an address shows: "" for the main overlay, a view's name, or null for anything else. */
  function pageOf(address: string): string | null {
    const current = deps.pageUrl();
    try {
      const path = current === null ? "/overlay/" : new URL(current).pathname;
      const seen = new URL(address);
      if (seen.protocol !== "http:" || seen.hostname !== "127.0.0.1" || seen.pathname !== path) return null;
      return seen.searchParams.get("view") ?? "";
    } catch {
      return null;
    }
  }

  /** ShowSteward's browser sources by the page they show ("" is the main overlay). */
  async function ours(): Promise<{ byPage: Map<string, Input[]> }> {
    const inputs = inputsIn(await call("GetInputList"));
    const byPage = new Map<string, Input[]>();
    for (const input of inputs) {
      if (input.kind !== BROWSER_SOURCE_KIND) continue;
      const settings = ((await call("GetInputSettings", { inputUuid: input.uuid })).inputSettings ?? {}) as ObsData;
      const page = pageOf(str(settings.url));
      if (page === null) continue;
      byPage.set(page, [...(byPage.get(page) ?? []), input]);
    }
    return { byPage };
  }

  async function read(): Promise<ViewsObsReport> {
    const blank = (note: string): ViewsObsReport => ({ note, scenes: [], sources: {} });
    if (deps.obs.state().status !== "connected") return blank(`ShowSteward could not read OBS. ${notConnected()}`);
    try {
      const [scenes, { byPage }] = await Promise.all([call("GetSceneList").then(scenesIn), ours()]);
      const sources = Object.fromEntries([...byPage].filter(([page]) => page !== "").map(([page, inputs]) => [page, inputs.length]));
      if (Object.keys(sources).length === 0) return { note: null, scenes: scenes.map((s) => ({ ...s, main: false, views: [], direct: [] })), sources };
      const pageOfUuid = new Map([...byPage].flatMap(([page, inputs]) => inputs.map((input) => [input.uuid, page] as const)));
      const sceneUuids = new Set(scenes.map((s) => s.uuid));
      const itemsOf = itemsOnce(call);
      const pagesIn = async (uuid: string, group: boolean, nested: boolean, above: readonly string[]): Promise<Set<string>> => {
        const pages = new Set<string>();
        for (const item of await itemsOf(uuid, group)) {
          const source = str(item.sourceUuid);
          const page = pageOfUuid.get(source);
          if (page !== undefined) pages.add(page);
          else if (above.includes(source)) continue;
          else if (item.isGroup === true) for (const p of await pagesIn(source, true, nested, [...above, source])) pages.add(p);
          else if (nested && sceneUuids.has(source)) for (const p of await pagesIn(source, false, true, [...above, source])) pages.add(p);
        }
        return pages;
      };
      const rows: ViewScene[] = [];
      for (const scene of scenes) {
        const shown = await pagesIn(scene.uuid, false, true, [scene.uuid]);
        const direct = await pagesIn(scene.uuid, false, false, [scene.uuid]);
        rows.push({ ...scene, main: shown.has(""), views: [...shown].filter((p) => p !== "").sort(), direct: [...direct].filter((p) => p !== "").sort() });
      }
      return { note: null, scenes: rows, sources };
    } catch (err) {
      return blank(failure("read OBS's scenes and sources", err));
    }
  }

  async function remove(view: string): Promise<boolean> {
    if (deps.obs.state().status !== "connected") throw new Error(`ShowSteward could not remove the view's source from OBS. ${notConnected()}`);
    let inputs: Input[];
    try {
      inputs = (await ours()).byPage.get(view) ?? [];
    } catch (err) {
      throw new Error(failure("read OBS's sources", err), { cause: err });
    }
    for (const input of inputs) {
      try {
        await removeSource(deps.obs, input.uuid);
      } catch (err) {
        throw new Error(failure(`remove ${quote(input.name)} from OBS`, err), { cause: err });
      }
    }
    if (inputs.length > 0) log.info("a view's source was removed from OBS", { view });
    return inputs.length > 0;
  }

  async function repairMoved(): Promise<number> {
    const page = deps.pageUrl();
    if (page === null || deps.obs.state().status !== "connected") return 0;
    let repaired = 0;
    try {
      const { byPage } = await ours();
      for (const [view, inputs] of byPage) {
        const wanted = view === "" ? page : viewAddress(page, view);
        for (const input of inputs) {
          const seen = str(((await call("GetInputSettings", { inputUuid: input.uuid })).inputSettings as ObsData | undefined)?.url);
          if (seen === wanted || !oldAddress(seen, wanted)) continue;
          await call("SetInputSettings", { inputUuid: input.uuid, inputSettings: { url: wanted }, overlay: true });
          repaired++;
          log.info("pointed a view's OBS source at the overlay's new address", { view, from: withoutPageKey(seen), to: withoutPageKey(wanted) });
        }
      }
    } catch (err) {
      log.warn("could not point the views' OBS sources at the overlay's new address", { error: err });
    }
    return repaired;
  }

  async function refreshPages(): Promise<number> {
    if (deps.pageUrl() === null || deps.obs.state().status !== "connected") return 0;
    const inputs = [...(await ours()).byPage.values()].flat();
    for (const input of inputs) await call("PressInputPropertiesButton", { inputUuid: input.uuid, propertyName: "refreshnocache" });
    return inputs.length;
  }

  return {
    read: () => serial(read),
    refreshPages: () => serial(refreshPages),
    repairMoved: () => serial(() => repairMoved()),
    remove: (view) => serial(() => remove(view)),
  };
}
