/**
 * Managed sources (task 3.3, first part): ShowSteward adds and looks after its own browser source
 * in OBS, "ShowSteward Overlay", so the streamer never pastes an address. "ShowSteward Music" (milestone
 * M9) is looked after by the same code and the same rules; what differs is in its ManagedSource.
 *
 * - plan() reads OBS and says what ensure() would do. It changes nothing.
 * - ensure() creates the source if it is missing, points it back at the overlay page and the
 *   canvas size if either drifted (for example the overlay server moved port), and adds it to each
 *   chosen scene that lacks it: on top, stretched to the canvas, locked. A second call changes
 *   nothing.
 * - remove() removes ShowSteward's own source, and nothing else.
 * - onAir() reads whether the scene on air shows the source (also inside a nested scene or a
 *   group), for the "overlay in OBS" health check. It changes nothing.
 *
 * Which source is ShowSteward's: one whose UUID `memory` holds (so a rename in OBS is
 * respected), else the browser source called "ShowSteward Overlay" that shows ShowSteward's
 * overlay page (127.0.0.1, the overlay path, any port; not one of its views), else any browser
 * source that does (renamed, in a scene collection not seen before). Anything else, including a
 * source of another kind or a browser source showing another page that has taken the name, is never
 * changed or removed. Only scenes the streamer chose are touched, and a source already in a scene
 * (also inside a nested scene or a group) is left where the streamer put it.
 *
 * Requests used (obs-websocket v5): GetSceneList (also for the scene on air: currentProgramSceneUuid), GetInputList, GetVideoSettings,
 * GetInputSettings, SetInputSettings, CreateInput, CreateSceneItem, GetSceneItemList,
 * GetGroupSceneItemList, SetSceneItemTransform, SetSceneItemIndex, SetSceneItemLocked, RemoveInput.
 */
import { MIX_SOURCE_NAME, MUSIC_PAGE_MOUNT, MUSIC_SOURCE_NAME, withoutPageKey } from "@showsteward/protocol";
import type { Obs, ObsData, SceneTarget } from "../obs/index.js";
import type { Logger } from "../ports/index.js";
import { inputsIn, sceneItemsOf, itemsOnce, num, obsWords, quote, scenesIn, str, type InputSeen as Input, type SceneSeen as Scene } from "./reading.js";
import { removeSource } from "./remove-source.js";

/** The name ShowSteward gives its overlay source in OBS. */
export const OVERLAY_SOURCE_NAME = "ShowSteward Overlay";
/** OBS's input kind for a browser source. */
export const BROWSER_SOURCE_KIND = "browser_source";
/** A browser source's width and height may be 1 to 8192 (obs-browser). */
export const MAX_BROWSER_SIZE = 8192;
/** obs-browser's defaults, which GetInputSettings leaves out. */
export const BROWSER_DEFAULTS = { width: 800, height: 600 } as const;
/** OBS_ALIGN_LEFT | OBS_ALIGN_TOP: position (0, 0) is the canvas's top-left corner. */
export const ALIGN_TOP_LEFT = 5;
/** Where the overlay server serves the overlay page (`pageUrl("overlay")`), used while the server is not running. */
const OVERLAY_PAGE_PATH = "/overlay/";

/**
 * Set only when the source is created; afterwards they are the streamer's to change.
 * shutdown false: the page stays alive when hidden, so alerts and chat keep their place.
 * restart_when_active false: no reload on every scene switch.
 * reroute_audio true: alert sounds get their own fader in OBS's mixer ("Control audio via OBS").
 */
export const CREATE_SETTINGS = { shutdown: false, restart_when_active: false, reroute_audio: true } as const;

/**
 * Puts a scene item showing ShowSteward's overlay on top of its scene, stretched to the canvas, and locked. Throws when OBS refuses any of it.
 */
export async function stretchOnTop(obs: Pick<Obs, "call">, sceneUuid: string, sceneItemId: number, canvas: Canvas): Promise<void> {
  await obs.call("SetSceneItemTransform", {
    sceneUuid,
    sceneItemId,
    sceneItemTransform: {
      positionX: 0,
      positionY: 0,
      rotation: 0,
      alignment: ALIGN_TOP_LEFT,
      boundsType: "OBS_BOUNDS_STRETCH",
      boundsAlignment: 0,
      boundsWidth: canvas.width,
      boundsHeight: canvas.height,
      cropLeft: 0,
      cropRight: 0,
      cropTop: 0,
      cropBottom: 0,
    },
  });
  // Index 0 is the bottom of the scene; the highest index is on top.
  const items = await sceneItemsOf((type, data) => obs.call(type, data), sceneUuid);
  await obs.call("SetSceneItemIndex", { sceneUuid, sceneItemId, sceneItemIndex: Math.max(0, items.length - 1) });
  await obs.call("SetSceneItemLocked", { sceneUuid, sceneItemId, sceneItemLocked: true });
}

/** Where ShowSteward remembers its sources' OBS UUIDs: one for each scene collection, the last used first. */
export interface SourceMemory {
  list(): readonly string[];
  add(uuid: string): void;
  forget(uuid: string): void;
}

/** One of ShowSteward's own sources: what it is called and how it is made. */
export interface ManagedSource {
  /** The name ShowSteward gives it in OBS. */
  readonly name: string;
  /** What messages call it: "the <noun> source", "ShowSteward's <noun>". */
  readonly noun: string;
  /** Where the overlay server serves its page, used while the server is not running. */
  readonly pagePath: string;
  /** Its size in OBS: the canvas, kept so; or a size of its own, set once and then the streamer's. */
  readonly size: "canvas" | Canvas;
  /** Set when it is made. */
  readonly create: Readonly<Record<string, boolean>>;
  /** Of those, the ones it does not work without: put right like its address, with the words a repair is described in. */
  readonly needs?: Readonly<Record<string, string>>;
  /** Puts a new scene item in its place. Throws when OBS refuses any of it. */
  place(obs: Pick<Obs, "call">, sceneUuid: string, sceneItemId: number, canvas: Canvas): Promise<void>;
  /** Said when that did not work. */
  readonly notPlaced: string;
  /**
   * A scene must not hold it twice (itself and through a nested scene), as it would be heard twice: scenes
   * shown inside others are given it first, and the others then have it already.
   */
  readonly once?: boolean;
  /**
   * A page that is not on the overlay server (the raider's clip, decision record 58): whether an address is its page. A
   * source showing it is ShowSteward's, and its address is right, whatever follows the page (the clip it is told to play).
   */
  readonly ours?: (address: string) => boolean;
}

export const OVERLAY_SOURCE: ManagedSource = {
  name: OVERLAY_SOURCE_NAME,
  noun: "overlay",
  pagePath: OVERLAY_PAGE_PATH,
  size: "canvas",
  create: CREATE_SETTINGS,
  place: stretchOnTop,
  notPlaced: "It is in the scene; you can move it to the top and stretch it in OBS.",
};

/**
 * "ShowSteward Music": it draws nothing, so it is small, at the bottom of each scene and locked, out of
 * the way. Its sound goes through OBS ("Control audio via OBS"), so it has a fader of its own; and its
 * page is never shut down or loaded again on a scene change, which would stop the track and start it over.
 */
export const MUSIC_SOURCE: ManagedSource = {
  name: MUSIC_SOURCE_NAME,
  noun: "music",
  pagePath: `/${MUSIC_PAGE_MOUNT}/`,
  size: { width: 32, height: 32 },
  create: CREATE_SETTINGS,
  needs: {
    reroute_audio: 'Switch "Control audio via OBS" on, so the music has its own slider in the OBS mixer.',
    shutdown: 'Switch "Shutdown source when not visible" off, so the music does not stop on a scene change.',
    restart_when_active: 'Switch "Refresh browser when scene becomes active" off, so the music does not start again on a scene change.',
  },
  async place(obs, sceneUuid, sceneItemId) {
    await obs.call("SetSceneItemIndex", { sceneUuid, sceneItemId, sceneItemIndex: 0 });
    await obs.call("SetSceneItemLocked", { sceneUuid, sceneItemId, sceneItemLocked: true });
  },
  notPlaced: "It is in the scene and works there.",
  once: true,
};

/**
 * "ShowSteward Mix" (decision 81): the mixer's page, which the engine serves by itself (apps/mixer-engine), so it goes on when
 * the Core stops. It is made and kept as the music's is: it draws nothing, and is heard once in each scene.
 */
export const MIX_SOURCE: ManagedSource = {
  ...MUSIC_SOURCE,
  name: MIX_SOURCE_NAME,
  noun: "mix",
  pagePath: "/mix",
  needs: {
    reroute_audio: 'Switch "Control audio via OBS" on, so the mix has its own slider in the OBS mixer.',
    shutdown: 'Switch "Shutdown source when not visible" off, so the sound does not stop on a scene change.',
    restart_when_active: 'Switch "Refresh browser when scene becomes active" off, so the sound does not start again on a scene change.',
  },
};

export interface ObsSourcesDeps {
  /** Which source this looks after. Default: the overlay. */
  source?: ManagedSource;
  /** The OBS connection. `state` is read to explain "not connected" in OBS's own diagnosis words. */
  obs: Pick<Obs, "call" | "state">;
  /** Its page's address (overlay server `pageUrl`), or null while the server is not running. */
  overlayUrl: () => string | null;
  logger: Logger;
  /** Default: kept in memory for this run only, so renames are followed until ShowSteward restarts. */
  memory?: SourceMemory;
}

export interface Canvas {
  width: number;
  height: number;
}

/** What the source in OBS is set to now. */
export interface OverlaySourceSeen {
  url: string;
  width: number;
  height: number;
}

export type OverlaySourceStatus =
  /** Not in OBS: ensure() creates it. */
  | "missing"
  /** In OBS, pointing at the overlay page at the canvas size. */
  | "ok"
  /** In OBS, but its address or size has drifted: ensure() puts them right. */
  | "needs-repair"
  /** Something that is not ShowSteward's has the name; ShowSteward will not touch it. */
  | "name-taken";

export interface ScenePresence {
  sceneName: string;
  sceneUuid: string;
  /** True when the scene holds ShowSteward's source, directly or inside a nested scene or a group, as ensure() and onAir() count it. */
  contains: boolean;
  /** It holds it, but hidden: its eye, or that of the group or nested scene around it, is off in OBS. */
  hidden: boolean;
}

export interface ObsSourcesPlan {
  ok: boolean;
  /** Why OBS could not be read; then `source` is null and `scenes` empty. */
  error: string | null;
  overlayUrl: string | null;
  canvas: Canvas | null;
  source: {
    status: OverlaySourceStatus;
    /** Its name in OBS now (the streamer may have renamed it). */
    name: string;
    uuid: string | null;
    seen: OverlaySourceSeen | null;
    /** What ensure() would change, in plain words. Empty when nothing. */
    changes: string[];
    message: string | null;
  } | null;
  /** Every scene in OBS, top of OBS's list first. */
  scenes: ScenePresence[];
  /** Whether any layout's or view's source still shows the overlay at an old port (X-13); left out by a plan that did not look at those. */
  moved?: boolean;
}

export type SourceOutcome = "created" | "repaired" | "unchanged" | "not-created" | "failed";
export type SceneOutcome =
  | "added"
  | "already-there"
  /** The chosen scene is not in OBS (renamed or removed). */
  | "scene-missing"
  /** Not tried, because the source could not be created. */
  | "skipped"
  | "failed";

export interface SceneResult {
  sceneName: string;
  sceneUuid: string | null;
  outcome: SceneOutcome;
  sceneItemId: number | null;
  /** Why it failed, or a note (for example: added, but could not be locked). */
  message: string | null;
}

export interface EnsureOptions {
  scenes: readonly SceneTarget[];
  /** Only point the source at the page's address; a size the streamer chose is left alone (X-13's repair). Default false. */
  addressOnly?: boolean;
}

export interface EnsureResult {
  /** True when the source is in place and every chosen scene has it, with nothing to report. */
  ok: boolean;
  /** Why nothing was done at all (OBS not connected, overlay server not running, no scene chosen). */
  error: string | null;
  source: { outcome: SourceOutcome; name: string; uuid: string | null; message: string | null } | null;
  /** One per chosen scene, in the order given. */
  scenes: SceneResult[];
  /** True when anything in OBS was changed. */
  changed: boolean;
}

export interface RemoveResult {
  /** True when ShowSteward's source is no longer in OBS. */
  ok: boolean;
  outcome: "removed" | "not-found" | "failed";
  message: string | null;
}

/** Whether the scene on air in OBS shows ShowSteward's overlay. */
export type OverlayOnAir =
  /** OBS is not connected: `message` says why, in the OBS module's words. */
  | { status: "not-connected"; message: string }
  /** The scene on air shows the source, directly or inside a nested scene or a group. */
  | { status: "on-air"; sceneName: string; sceneUuid: string; sourceName: string }
  /** The scene on air holds the source, but it is hidden in OBS (its eye, or that of what holds it, is off): viewers do not see it. */
  | { status: "hidden"; sceneName: string; sceneUuid: string; sourceName: string }
  /** The scene on air does not show it. `sourceExists` is false when OBS has no ShowSteward overlay at all. ensure() puts it right. */
  | { status: "not-in-scene"; sceneName: string; sceneUuid: string; sourceExists: boolean }
  /** OBS has no ShowSteward overlay, and something that is not ShowSteward's has the name: ensure() cannot put it right. */
  | { status: "name-taken"; sceneName: string; sceneUuid: string; message: string }
  /** OBS could not be read, or did not say which scene is on air. */
  | { status: "unknown"; message: string };

export interface ObsSources {
  /** `recent`: a read made a moment ago will do, if OBS has said nothing since that could change it. */
  plan(options?: { recent?: boolean }): Promise<ObsSourcesPlan>;
  /** Reads OBS; changes nothing. `switched`: only the scene on air has changed since the last answer, so what the scenes hold may be taken from the last read. */
  onAir(options?: { switched?: boolean }): Promise<OverlayOnAir>;
  ensure(options: EnsureOptions): Promise<EnsureResult>;
  remove(): Promise<RemoveResult>;
}

/** What OBS holds, read in one go before anything is decided. */
interface Snapshot {
  scenes: Scene[];
  inputs: Input[];
  canvas: Canvas;
}

const isBrowser = (input: Input): boolean => input.kind === BROWSER_SOURCE_KIND;
/** An address read from OBS can be anything the streamer typed (even a whole data: URL): shortened for showing. */
const clip = (text: string, max: number): string => (text.length > max ? `${text.slice(0, max - 3)}...` : text);
/** Longest address reported back in a plan. */
const MAX_SEEN_URL = 2048;

function memoryInRun(): SourceMemory {
  let uuids: string[] = [];
  return {
    list: () => uuids,
    add: (uuid) => void (uuids = [uuid, ...uuids.filter((u) => u !== uuid)]),
    forget: (uuid) => void (uuids = uuids.filter((u) => u !== uuid)),
  };
}

export function createObsSources(deps: ObsSourcesDeps): ObsSources {
  const log = deps.logger.child("obs-sources");
  const memory = deps.memory ?? memoryInRun();
  const kind = deps.source ?? OVERLAY_SOURCE;
  const { noun } = kind;
  /** One operation at a time, so two quick clicks cannot create two sources. */
  let queue: Promise<unknown> = Promise.resolve();
  const serial = <T>(run: () => Promise<T>): Promise<T> => {
    const next = queue.then(run, run);
    queue = next.catch(() => undefined);
    return next;
  };

  const { notConnected, failure } = obsWords(deps.obs, log);
  const NO_OVERLAY_SERVER = `The overlay server is not running, so there is no ${noun} page for OBS to show. Check the Overlay entry in ShowSteward's health list.`;
  const nameTaken = (): string =>
    `OBS already has a source or scene called ${quote(kind.name)} that is not ShowSteward's ${noun}, and ShowSteward never changes what it did not make. Rename that one in OBS, then try again.`;

  // ------------------------------------------------------------ reading OBS

  const call = <T extends ObsData = ObsData>(requestType: string, requestData?: ObsData): Promise<T> => deps.obs.call<T>(requestType, requestData);

  async function snapshot(): Promise<Snapshot> {
    const [sceneData, inputData, video] = await Promise.all([call("GetSceneList"), call("GetInputList"), call("GetVideoSettings")]);
    const scenes = scenesIn(sceneData);
    const inputs = inputsIn(inputData);
    const width = num(video.baseWidth, 0);
    const height = num(video.baseHeight, 0);
    if (width < 1 || height < 1) throw new Error("GetVideoSettings gave no canvas size");
    return { scenes, inputs, canvas: { width: Math.min(width, MAX_BROWSER_SIZE), height: Math.min(height, MAX_BROWSER_SIZE) } };
  }

  /** Does this address show this source's page (ShowSteward's overlay page, and not one of its views, S-O05)? Host and path decide: the port may have moved since. */
  function isOverlayPage(address: string): boolean {
    if (kind.ours) return kind.ours(address);
    let path = kind.pagePath;
    const current = deps.overlayUrl();
    try {
      if (current !== null) path = new URL(current).pathname;
      const seen = new URL(address);
      return seen.protocol === "http:" && seen.hostname === "127.0.0.1" && seen.pathname === path && !seen.searchParams.get("view");
    } catch {
      return false;
    }
  }

  /**
   * ShowSteward's source, or whether its name is taken by something else. A source that is not
   * remembered only counts when it shows ShowSteward's overlay page: a browser source someone else
   * made with that name is never taken over.
   */
  async function locate(snap: Snapshot): Promise<{ ours: Input | null; nameTaken: boolean }> {
    const browsers = snap.inputs.filter(isBrowser);
    for (const uuid of memory.list()) {
      const byUuid = browsers.find((i) => i.uuid === uuid);
      if (byUuid) return { ours: byUuid, nameTaken: false };
    }
    // The one with ShowSteward's name first, then one the streamer renamed: adding a second would show every alert twice.
    for (const input of [...browsers].sort((a, b) => Number(b.name === kind.name) - Number(a.name === kind.name)))
      if (isOverlayPage((await readSeen(input)).seen.url)) return { ours: input, nameTaken: false };
    const taken = snap.inputs.some((i) => i.name === kind.name) || snap.scenes.some((s) => s.name === kind.name);
    return { ours: null, nameTaken: taken };
  }

  /** What it is set to; `wrong`: the settings it needs and does not have (ManagedSource.needs). */
  interface Seen {
    seen: OverlaySourceSeen;
    wrong: string[];
  }

  async function readSeen(input: Input): Promise<Seen> {
    const data = await call("GetInputSettings", { inputUuid: input.uuid });
    const settings = (data.inputSettings ?? {}) as ObsData;
    const seen = { url: str(settings.url), width: num(settings.width, BROWSER_DEFAULTS.width), height: num(settings.height, BROWSER_DEFAULTS.height) };
    // GetInputSettings leaves out what is at obs-browser's default, which is off for all of these.
    const wrong = Object.keys(kind.needs ?? {}).filter((key) => (settings[key] === true) !== (kind.create[key] === true));
    return { seen, wrong };
  }

  /** What would change, in plain words. A null URL (no overlay server) is not judged. */
  function drift({ seen, wrong }: Seen, url: string | null, canvas: Canvas): string[] {
    const changes: string[] = [];
    if (url !== null && (kind.ours ? !kind.ours(seen.url) : seen.url !== url)) {
      // Said without the key each holds. The same but for that: an address from before there was one, or from another set-up.
      const [from, to] = [withoutPageKey(seen.url), withoutPageKey(url)];
      changes.push(
        from === to ? "Renew its address, so ShowSteward knows the page is its own." : `Point it at ${to} (it points at ${clip(from, 200) || "nothing"}).`,
      );
    }
    for (const key of wrong) changes.push(kind.needs![key]!);
    if (kind.size === "canvas" && (seen.width !== canvas.width || seen.height !== canvas.height)) {
      changes.push(`Make it ${canvas.width} × ${canvas.height} to match the OBS canvas (it is ${seen.width} × ${seen.height}).`);
    }
    return changes;
  }

  /**
   * Finds the item in a scene that shows the source: itself, or a nested scene or group holding it
   * at any depth. `visible` is false when its eye, or one on the way to it, is off; an item that
   * does show it is preferred. `scenes` are OBS's scenes. Each scene is read from OBS once.
   */
  function holder(uuid: string, scenes: readonly Scene[]): (scene: Scene) => Promise<{ item: ObsData; visible: boolean } | null> {
    const itemsOf = itemsOnce(call);
    async function find(inside: string, group: boolean, above: readonly string[]): Promise<{ item: ObsData; visible: boolean } | null> {
      let hidden: ObsData | null = null;
      for (const item of await itemsOf(inside, group)) {
        const source = str(item.sourceUuid);
        let inner: boolean | null = source === uuid ? true : null;
        if (inner === null) {
          const isGroup = item.isGroup === true;
          if ((!isGroup && !scenes.some((s) => s.uuid === source)) || above.includes(source)) continue;
          inner = (await find(source, isGroup, [...above, source]))?.visible ?? null;
        }
        if (inner === null) continue;
        if (inner && item.sceneItemEnabled !== false) return { item, visible: true };
        hidden ??= item;
      }
      return hidden ? { item: hidden, visible: false } : null;
    }
    return (scene) => find(scene.uuid, false, [scene.uuid]);
  }

  /** Puts a new item in its place (ManagedSource.place). Returns a note when any of it failed (the item is in the scene either way). */
  async function place(scene: Scene, sceneItemId: number, canvas: Canvas): Promise<string | null> {
    try {
      await kind.place(deps.obs, scene.uuid, sceneItemId, canvas);
      return null;
    } catch (err) {
      return `${failure(`finish placing the ${noun} in ${quote(scene.name)}`, err)} ${kind.notPlaced}`;
    }
  }

  /** The size it is made with. */
  const sizeIn = (canvas: Canvas): Canvas => (kind.size === "canvas" ? { width: canvas.width, height: canvas.height } : kind.size);

  /** Puts scenes that are shown inside others before those others (ManagedSource.once). */
  async function nestedFirst(targets: { scene: Scene | null }[], scenes: readonly Scene[]): Promise<void> {
    const inside = async (uuid: string, group: boolean): Promise<string[]> => {
      const found: string[] = [];
      for (const item of await sceneItemsOf(call, uuid, group)) {
        const source = str(item.sourceUuid);
        if (item.isGroup === true) found.push(...(await inside(source, true)));
        else if (scenes.some((s) => s.uuid === source)) found.push(source);
      }
      return found;
    };
    const children = new Map<string, string[]>();
    for (const scene of scenes) children.set(scene.uuid, await inside(scene.uuid, false));
    const order: string[] = [];
    const seen = new Set<string>();
    const visit = (uuid: string): void => {
      if (seen.has(uuid)) return;
      seen.add(uuid);
      for (const child of children.get(uuid) ?? []) visit(child);
      order.push(uuid);
    };
    for (const scene of scenes) visit(scene.uuid);
    const place = (t: { scene: Scene | null }): number => (t.scene ? order.indexOf(t.scene.uuid) : -1);
    targets.sort((a, b) => place(a) - place(b));
  }

  // ------------------------------------------------------------ the three operations

  async function plan(): Promise<ObsSourcesPlan> {
    const url = deps.overlayUrl();
    const empty = (error: string): ObsSourcesPlan => ({ ok: false, error, overlayUrl: url, canvas: null, source: null, scenes: [] });
    if (deps.obs.state().status !== "connected") return empty(`ShowSteward could not read OBS. ${notConnected()}`);
    try {
      const snap = await snapshot();
      const { ours, nameTaken: taken } = await locate(snap);
      const scenes: ScenePresence[] = [];
      const holds = ours ? holder(ours.uuid, snap.scenes) : null;
      for (const scene of snap.scenes) {
        const held = (await holds?.(scene)) ?? null;
        scenes.push({ sceneName: scene.name, sceneUuid: scene.uuid, contains: held !== null, hidden: held?.visible === false });
      }
      if (!ours) {
        const source = taken
          ? { status: "name-taken" as const, name: kind.name, uuid: null, seen: null, changes: [], message: nameTaken() }
          : {
              status: "missing" as const,
              name: kind.name,
              uuid: null,
              seen: null,
              changes: [`Create the ${kind.name} browser source.`],
              message: null,
            };
        return { ok: true, error: null, overlayUrl: url, canvas: snap.canvas, source, scenes };
      }
      const found = await readSeen(ours);
      const { seen } = found;
      const changes = drift(found, url, snap.canvas);
      return {
        ok: true,
        error: null,
        overlayUrl: url,
        canvas: snap.canvas,
        source: {
          status: changes.length > 0 ? "needs-repair" : "ok",
          name: ours.name,
          uuid: ours.uuid,
          seen: { ...seen, url: clip(seen.url, MAX_SEEN_URL) },
          changes,
          message: url === null ? NO_OVERLAY_SERVER : null,
        },
        scenes,
      };
    } catch (err) {
      return empty(failure("read OBS's scenes and sources", err));
    }
  }

  async function ensure({ scenes: chosen, addressOnly = false }: EnsureOptions): Promise<EnsureResult> {
    const stop = (error: string): EnsureResult => ({ ok: false, error, source: null, scenes: [], changed: false });
    const url = deps.overlayUrl();
    if (url === null) return stop(NO_OVERLAY_SERVER);
    if (deps.obs.state().status !== "connected") return stop(`ShowSteward could not set up the ${noun} in OBS. ${notConnected()}`);

    let snap: Snapshot;
    let located: Awaited<ReturnType<typeof locate>>;
    try {
      snap = await snapshot();
      located = await locate(snap);
    } catch (err) {
      return stop(failure("read OBS's scenes and sources", err));
    }

    // Each chosen scene, looked up now; the same scene chosen twice is handled once.
    const seenUuids = new Set<string>();
    const targets: { label: string; scene: Scene | null }[] = [];
    for (const choice of chosen) {
      const scene =
        choice.sceneUuid !== undefined ? snap.scenes.find((s) => s.uuid === choice.sceneUuid) : snap.scenes.find((s) => s.name === choice.sceneName);
      if (scene && seenUuids.has(scene.uuid)) continue;
      if (scene) seenUuids.add(scene.uuid);
      targets.push({ label: scene?.name ?? choice.sceneName ?? "the chosen scene", scene: scene ?? null });
    }
    const results = new Map<(typeof targets)[number], SceneResult>();
    const result = (target: (typeof targets)[number], outcome: SceneOutcome, sceneItemId: number | null = null, message: string | null = null): void =>
      void results.set(target, { sceneName: target.label, sceneUuid: target.scene?.uuid ?? null, outcome, sceneItemId, message });
    for (const target of targets) {
      if (!target.scene)
        result(target, "scene-missing", null, `OBS has no scene called ${quote(target.label)}; it may have been renamed or removed. Choose the scene again.`);
    }

    if (kind.once) {
      try {
        await nestedFirst(targets, snap.scenes);
      } catch (err) {
        return stop(failure("read OBS's scenes and sources", err));
      }
    }

    const { ours, nameTaken: taken } = located;
    let changed = false;
    let source: NonNullable<EnsureResult["source"]>;
    const finish = (): EnsureResult => {
      const scenes = targets.map((t) => results.get(t)!);
      const ok =
        source.outcome !== "failed" &&
        source.outcome !== "not-created" &&
        scenes.every((s) => (s.outcome === "added" || s.outcome === "already-there") && s.message === null);
      if (changed) log.info(`OBS ${noun} source set up`, { source: source.outcome, added: scenes.filter((s) => s.outcome === "added").length, ok });
      return { ok, error: null, source, scenes, changed };
    };
    const skipRest = (why: string): void => {
      for (const t of targets) if (!results.has(t)) result(t, "skipped", null, why);
    };

    let uuid: string;
    if (!ours) {
      if (taken) {
        source = { outcome: "not-created", name: kind.name, uuid: null, message: nameTaken() };
        skipRest(`Skipped, because the ${noun} source could not be created.`);
        return finish();
      }
      // OBS creates a source inside a scene, so it needs one of the chosen scenes.
      const first = targets.find((t) => t.scene !== null);
      if (!first?.scene) {
        if (targets.length === 0) return stop(`Choose at least one scene for the ShowSteward ${noun}.`);
        source = {
          outcome: "not-created",
          name: kind.name,
          uuid: null,
          message: `None of the chosen scenes are in OBS, so the ${noun} source was not created. Choose the scenes again.`,
        };
        return finish();
      }
      try {
        const created = await call<{ inputUuid?: string; sceneItemId?: number }>("CreateInput", {
          sceneUuid: first.scene.uuid,
          inputName: kind.name,
          inputKind: BROWSER_SOURCE_KIND,
          inputSettings: { url, ...sizeIn(snap.canvas), ...kind.create },
          sceneItemEnabled: true,
        });
        uuid = str(created.inputUuid);
        changed = true;
        memory.add(uuid);
        source = { outcome: "created", name: kind.name, uuid, message: null };
        const sceneItemId = typeof created.sceneItemId === "number" ? created.sceneItemId : null;
        result(first, "added", sceneItemId, sceneItemId === null ? null : await place(first.scene, sceneItemId, snap.canvas));
      } catch (err) {
        source = { outcome: "failed", name: kind.name, uuid: null, message: failure(`create the ${noun} source in OBS`, err) };
        skipRest(`Skipped, because the ${noun} source could not be created.`);
        return finish();
      }
    } else {
      uuid = ours.uuid;
      memory.add(uuid);
      try {
        const found = await readSeen(ours);
        if (addressOnly ? found.seen.url !== url : drift(found, url, snap.canvas).length > 0) {
          const needed = Object.fromEntries(found.wrong.map((key) => [key, kind.create[key]!]));
          const inputSettings = addressOnly ? { url } : { url, ...(kind.size === "canvas" ? sizeIn(snap.canvas) : {}), ...needed };
          await call("SetInputSettings", { inputUuid: uuid, inputSettings, overlay: true });
          changed = true;
          source = { outcome: "repaired", name: ours.name, uuid, message: null };
        } else {
          source = { outcome: "unchanged", name: ours.name, uuid, message: null };
        }
      } catch (err) {
        // The scenes can still get the source; its address is reported as not put right.
        source = { outcome: "failed", name: ours.name, uuid, message: failure(`check the ${noun} source's address and size`, err) };
      }
    }

    for (const target of targets) {
      if (results.has(target) || !target.scene) continue;
      const scene = target.scene;
      try {
        // Already shown through a nested scene or a group counts too: a second copy on top would show it twice.
        const held = await holder(uuid, snap.scenes)(scene);
        if (held) {
          result(target, "already-there", typeof held.item.sceneItemId === "number" ? held.item.sceneItemId : null);
          continue;
        }
        const added = await call<{ sceneItemId?: number }>("CreateSceneItem", { sceneUuid: scene.uuid, sourceUuid: uuid, sceneItemEnabled: true });
        changed = true;
        const sceneItemId = typeof added.sceneItemId === "number" ? added.sceneItemId : null;
        result(target, "added", sceneItemId, sceneItemId === null ? null : await place(scene, sceneItemId, snap.canvas));
      } catch (err) {
        result(target, "failed", null, failure(`add the ${noun} to ${quote(scene.name)}`, err));
      }
    }
    return finish();
  }

  async function remove(): Promise<RemoveResult> {
    if (deps.obs.state().status !== "connected")
      return { ok: false, outcome: "failed", message: `ShowSteward could not remove its ${noun} from OBS. ${notConnected()}` };
    try {
      const inputs = inputsIn(await call("GetInputList"));
      // Only the remembered source, or one by the name that shows ShowSteward's overlay page.
      const { ours } = await locate({ scenes: [], inputs, canvas: { width: 1, height: 1 } });
      if (!ours) return { ok: true, outcome: "not-found", message: `There is no ShowSteward ${noun} in OBS to remove.` };
      await removeSource(deps.obs, ours.uuid);
      memory.forget(ours.uuid);
      log.info(`OBS ${noun} source removed`);
      return { ok: true, outcome: "removed", message: null };
    } catch (err) {
      return { ok: false, outcome: "failed", message: failure(`remove its ${noun} from OBS`, err) };
    }
  }

  async function onAir(): Promise<OverlayOnAir> {
    if (deps.obs.state().status !== "connected") return { status: "not-connected", message: notConnected() };
    try {
      const [sceneData, inputData] = await Promise.all([call("GetSceneList"), call("GetInputList")]);
      const scenes = scenesIn(sceneData);
      const programUuid = str(sceneData.currentProgramSceneUuid);
      const programName = str(sceneData.currentProgramSceneName);
      const program = scenes.find((s) => (programUuid ? s.uuid === programUuid : s.name === programName));
      // GetSceneList's program scene "can be null if non-main canvas or internal state desync" (obs-websocket protocol.md).
      if (!program) return { status: "unknown", message: "OBS did not say which scene is on air. ShowSteward checks again in a moment." };
      const scene = { sceneName: program.name, sceneUuid: program.uuid };
      // Only the inputs and scenes matter here: the canvas size is not read.
      const { ours, nameTaken: taken } = await locate({ scenes, inputs: inputsIn(inputData), canvas: { width: 1, height: 1 } });
      if (!ours) return taken ? { status: "name-taken", ...scene, message: nameTaken() } : { status: "not-in-scene", ...scene, sourceExists: false };
      // Shown through a nested scene or a group counts, as it does for ensure().
      const held = await holder(ours.uuid, scenes)(program);
      if (!held) return { status: "not-in-scene", ...scene, sourceExists: true };
      return { status: held.visible ? "on-air" : "hidden", ...scene, sourceName: ours.name };
    } catch (err) {
      return { status: "unknown", message: failure(`check the scene on air for its ${noun}`, err) };
    }
  }

  return {
    plan: () => serial(plan),
    onAir: () => serial(onAir),
    ensure: (options) => serial(() => ensure(options)),
    remove: () => serial(remove),
  };
}
