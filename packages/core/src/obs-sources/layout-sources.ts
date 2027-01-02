/**
 * Decision 61: a browser source in OBS for each overlay layout, "ShowSteward Overlay: Gameplay", showing
 * that layout's own address (`/overlay/<number>`). One source is shared by every scene the layout is on,
 * so switching between them reloads nothing.
 *
 * - read() reads OBS once: its scenes, what each holds (also inside groups and nested scenes), and every
 *   browser source that shows an overlay address: a layout's own, the old single one (`/overlay/`), or a
 *   view's from before layouts (`?view=`). Sources are known by their address (127.0.0.1, any port), so one
 *   renamed in OBS, or made by the streamer with the address, still counts.
 * - holdingsOf() and placeIn() are pure: what each scene holds, and what to do to a scene so it holds
 *   exactly the layout sources it is to have. That is one or none, and one more for each other layout group
 *   (decision 77) whose layout there has a number of its own: the page of one not in use is empty.
 * - put() does that to scenes: the layout's source goes in exactly where another overlay source was (the same
 *   transform, the same place in the scene's list), else on top over the whole canvas; other layouts' sources
 *   in the scene come out. A new source is made with "Shutdown source when not visible" and "Refresh browser
 *   when scene becomes active" off, so a scene shows its layout the moment it comes on, with its own fader
 *   ("Control audio via OBS"), at the same volume as the other layout sources.
 * - swap() is S-O22: the old single source and view sources are swapped for each scene's layout source in
 *   place, with the old source's volume and filters; the streamer's own sources with the old address only
 *   have their address changed; then the old sources are deleted.
 * - rename(), retire(), fix actions (show, put back, unmute, reload, take out), repairMoved() (X-13) and
 *   followVolumes(), which keeps every layout source's slider in step.
 *
 * Requests used (obs-websocket 5, protocol.md): GetSceneList, GetInputList, GetVideoSettings,
 * GetInputSettings, GetSceneItemList, GetGroupSceneItemList, GetInputMute, GetInputVolume, CreateInput,
 * CreateSceneItem, RemoveSceneItem, RemoveInput, SetInputSettings, SetInputName, SetSceneItemTransform,
 * SetSceneItemIndex, SetSceneItemLocked, SetSceneItemEnabled, SetInputVolume, SetInputMute,
 * PressInputPropertiesButton (obs-browser's "refreshnocache"), GetSourceFilterList, CreateSourceFilter and
 * SetSourceFilterEnabled. Events: InputVolumeChanged (Inputs, in the default subscription).
 */
import { layoutSourceName, SHARED_OVERLAY_SOURCE, withoutPageKey } from "@showsteward/protocol";
import { ObsError, settableTransform, type Obs, type ObsData } from "../obs/index.js";
import type { Logger } from "../ports/index.js";
import { oldAddress } from "./keeper.js";
import { inputsIn, sceneItemsOf, list, num, obsWords, quote, scenesIn, str } from "./reading.js";
import { removeSource } from "./remove-source.js";
import { ALIGN_TOP_LEFT, BROWSER_DEFAULTS, BROWSER_SOURCE_KIND, CREATE_SETTINGS, MAX_BROWSER_SIZE, stretchOnTop, type Canvas } from "./sources.js";

/** What an address shows: one layout, the old single overlay that follows the scene, or a view from before layouts. */
export type OverlayAddress = { kind: "layout"; number: number } | { kind: "shared" } | { kind: "view"; view: string };

const OVERLAY_PATH = "/overlay/";
const LAYOUT_PATH = /^\/overlay\/([1-9][0-9]{0,3})$/;

/** Which of ShowSteward's overlay pages an address shows, whatever its port; null for anything else. */
export function overlayAddressOf(address: string): OverlayAddress | null {
  let url: URL;
  try {
    url = new URL(address);
  } catch {
    return null;
  }
  if (url.protocol !== "http:" || url.hostname !== "127.0.0.1") return null;
  const layout = LAYOUT_PATH.exec(url.pathname);
  if (layout) return { kind: "layout", number: Number(layout[1]) };
  if (url.pathname !== OVERLAY_PATH) return null;
  const view = url.searchParams.get("view");
  return view ? { kind: "view", view } : { kind: "shared" };
}

/** A browser source that shows one of the overlay's addresses. */
export interface OverlayInput {
  readonly uuid: string;
  readonly name: string;
  readonly url: string;
  readonly address: OverlayAddress;
  readonly width: number;
  readonly height: number;
}

/** One item in a scene or a group, as GetSceneItemList gives it. */
export interface ReadItem {
  readonly id: number;
  readonly sourceUuid: string;
  readonly sourceName: string;
  readonly enabled: boolean;
  readonly locked: boolean;
  /** 0 is the bottom of the scene. */
  readonly index: number;
  readonly transform: ObsData;
  readonly isGroup: boolean;
}

/** What OBS holds, read in one go. */
export interface ObsOverlayRead {
  readonly canvas: Canvas;
  /** The scene on air; null when OBS did not say. */
  readonly programUuid: string | null;
  /** Top of OBS's list first. */
  readonly scenes: readonly { readonly name: string; readonly uuid: string }[];
  /** Browser sources showing an overlay address. */
  readonly inputs: readonly OverlayInput[];
  /** Muted in OBS's mixer, by input UUID: layout sources only. */
  readonly muted: Readonly<Record<string, boolean>>;
  /** Each scene's and each group's items, by its UUID. */
  readonly items: Readonly<Record<string, readonly ReadItem[]>>;
}

/** An overlay source's item directly in a scene, or in a group of it (`parent` is then the group). */
export interface DirectItem {
  readonly parent: string;
  readonly item: ReadItem;
  readonly input: OverlayInput;
  /** Its eye is on, and that of its group. */
  readonly visible: boolean;
}

export interface SceneHolding {
  readonly name: string;
  readonly uuid: string;
  /** Top of the scene first. */
  readonly direct: readonly DirectItem[];
  /** Overlay sources it shows through a scene nested in it (at any depth). */
  readonly nested: readonly { readonly input: OverlayInput; readonly via: string; readonly visible: boolean }[];
}

/** What each scene holds: its own overlay items, and those it shows through nested scenes. Pure. */
export function holdingsOf(read: ObsOverlayRead): Map<string, SceneHolding> {
  const inputs = new Map(read.inputs.map((i) => [i.uuid, i]));
  const scenes = new Map(read.scenes.map((s) => [s.uuid, s]));
  const topFirst = (items: readonly ReadItem[]): ReadItem[] => [...items].sort((a, b) => b.index - a.index);
  const directOf = (parent: string, shown: boolean, seen: readonly string[]): DirectItem[] =>
    topFirst(read.items[parent] ?? []).flatMap((item) => {
      const input = inputs.get(item.sourceUuid);
      if (input) return [{ parent, item, input, visible: shown && item.enabled }];
      if (item.isGroup && !seen.includes(item.sourceUuid)) return directOf(item.sourceUuid, shown && item.enabled, [...seen, item.sourceUuid]);
      return [];
    });
  const nestedOf = (uuid: string, shown: boolean, seen: readonly string[]): SceneHolding["nested"][number][] =>
    topFirst(read.items[uuid] ?? []).flatMap((item) => {
      if (item.isGroup && !seen.includes(item.sourceUuid)) return nestedOf(item.sourceUuid, shown && item.enabled, [...seen, item.sourceUuid]);
      const inner = scenes.get(item.sourceUuid);
      if (!inner || seen.includes(inner.uuid)) return [];
      const visible = shown && item.enabled;
      const there = directOf(inner.uuid, visible, [...seen, inner.uuid]).map((d) => ({ input: d.input, via: inner.name, visible: d.visible }));
      return [...there, ...nestedOf(inner.uuid, visible, [...seen, inner.uuid]).map((n) => ({ ...n, via: inner.name }))];
    });
  return new Map(
    read.scenes.map((s) => [s.uuid, { name: s.name, uuid: s.uuid, direct: directOf(s.uuid, true, [s.uuid]), nested: nestedOf(s.uuid, true, [s.uuid]) }]),
  );
}

/** An item inside a group of the scene whose eye is off: what is left where obs-websocket can't take an item out of a group. */
const hiddenInGroup = (h: SceneHolding, d: DirectItem): boolean => d.parent !== h.uuid && !d.visible;

/**
 * The layout numbers a scene holds the sources of, directly (in itself or a group of it), top first, each once.
 * A hidden item inside a group counts only when nothing else does: obs-websocket can't take an item out of a group
 * (RemoveSceneItem is "Scenes only"), so ShowSteward hides the one a new layout replaced there.
 */
export const layoutsIn = (h: SceneHolding | undefined): number[] => {
  const layouts = (h?.direct ?? []).filter((d) => d.input.address.kind === "layout");
  const counted = h ? layouts.filter((d) => !hiddenInGroup(h, d)) : layouts;
  return [...new Set((counted.length > 0 ? counted : layouts).flatMap((d) => (d.input.address.kind === "layout" ? [d.input.address.number] : [])))];
};

/** One layout's source to put in a scene. */
export interface SceneAdd {
  readonly number: number;
  /** It goes in place of this one: its transform and place in the list. */
  readonly replace: DirectItem | null;
  /** With nothing to replace: just above this one, over the same part of the scene. With neither, on top over the whole canvas. */
  readonly beside: DirectItem | null;
}
/** What to do to one scene so it holds the sources it is to have and no other layout's. Pure. */
export interface ScenePlan {
  readonly adds: readonly SceneAdd[];
  /** Overlay items to take out of the scene, besides those replaced. */
  readonly remove: readonly DirectItem[];
}

const numberIn = (input: OverlayInput): number | null => (input.address.kind === "layout" ? input.address.number : null);

/**
 * `want`: the layouts whose sources the scene is to hold, the one in use first. `keep`: others that stay if they are
 * there. Only layout sources, the old single source and view sources are touched: the streamer's other sources
 * never. A scene that already shows one of `want` through a nested scene gets nothing for it ("Nothing is added").
 */
export function placeIn(h: SceneHolding | undefined, want: readonly number[], keep: readonly number[] = []): ScenePlan {
  const overlays = h?.direct ?? [];
  const stays = (d: DirectItem): boolean => {
    const number = numberIn(d.input);
    return number !== null && (want.includes(number) || keep.includes(number));
  };
  const leaving = overlays.filter((d) => !stays(d));
  if (want.length === 0) return { adds: [], remove: leaving.filter((d) => numberIn(d.input) !== null) };
  const there = overlays.filter(stays);
  const nested = new Set((h?.nested ?? []).map((n) => numberIn(n.input)));
  const missing = want.filter((number) => !there.some((d) => numberIn(d.input) === number) && !(leaving.length === 0 && nested.has(number)));
  // One already hidden inside a group is left there: OBS won't let it be taken out (layoutsIn).
  if (missing.length === 0) return { adds: [], remove: h ? leaving.filter((d) => !hiddenInGroup(h, d)) : leaving };
  const adds = missing.map((number, i) => ({ number, replace: leaving[i] ?? null, beside: leaving[i] ? null : (there[0] ?? null) }));
  return { adds, remove: leaving.slice(missing.length) };
}

/** OBS's alignment flags. */
const ALIGN_LEFT = 1;
const ALIGN_RIGHT = 2;
const ALIGN_TOP = 4;
const ALIGN_BOTTOM = 8;
const tnum = (v: unknown, fallback: number): number => (typeof v === "number" && Number.isFinite(v) ? v : fallback);
const bounded = (t: ObsData): boolean => typeof t.boundsType === "string" && t.boundsType !== "OBS_BOUNDS_NONE";

/** An item's top-left corner and size in what holds it (the scene, or its group). */
function boxOf(t: ObsData): { x: number; y: number; width: number; height: number } {
  const width = bounded(t) ? tnum(t.boundsWidth, 0) : tnum(t.width, tnum(t.sourceWidth, 0) * tnum(t.scaleX, 1));
  const height = bounded(t) ? tnum(t.boundsHeight, 0) : tnum(t.height, tnum(t.sourceHeight, 0) * tnum(t.scaleY, 1));
  const a = tnum(t.alignment, ALIGN_TOP_LEFT);
  const dx = a & ALIGN_LEFT ? 0 : a & ALIGN_RIGHT ? width : width / 2;
  const dy = a & ALIGN_TOP ? 0 : a & ALIGN_BOTTOM ? height : height / 2;
  return { x: tnum(t.positionX, 0) - dx, y: tnum(t.positionY, 0) - dy, width, height };
}

/**
 * Where an item inside a group sits in the scene itself, as a transform for an item put straight in the scene:
 * obs-websocket can't add an item to a group (CreateSceneItem is "Scenes only"), so the new one goes just above
 * the group, over the same part of the screen. A turned group is not followed round.
 */
export function outOfGroup(item: ObsData, group: ObsData): ObsData {
  const g = boxOf(group);
  const i = boxOf(item);
  const sx = tnum(group.scaleX, 1);
  const sy = tnum(group.scaleY, 1);
  const out: ObsData = {
    ...settableTransform(item),
    alignment: ALIGN_TOP_LEFT,
    positionX: g.x + i.x * sx,
    positionY: g.y + i.y * sy,
    scaleX: tnum(item.scaleX, 1) * sx,
    scaleY: tnum(item.scaleY, 1) * sy,
  };
  if (bounded(item)) {
    out.boundsWidth = i.width * sx;
    out.boundsHeight = i.height * sy;
  }
  return out;
}

/** A layout as the sources know it: its number and name. */
export interface SourceLayout {
  readonly number: number;
  readonly name: string;
}

/** Sources ShowSteward made, by UUID: one renamed in OBS is still its own. */
export interface MadeMemory {
  list(): readonly { uuid: string; number: number }[];
  add(uuid: string, number: number): void;
  forget(uuid: string): void;
}

export interface LayoutSourcesDeps {
  obs: Pick<Obs, "call" | "state" | "onEvent">;
  /** A layout's address, or null while the overlay server is not running. */
  addressOf: (number: number) => string | null;
  made: MadeMemory;
  /** ShowSteward hid this item, as its layout's game isn't on stream (scene-layouts.ts): one put in its place starts shown. */
  asleep?: (parent: string, item: number) => boolean;
  /** The OBS UUIDs ShowSteward's old single source had (the source memory). */
  sharedUuids: () => readonly string[];
  logger: Logger;
}

/** One scene to put right: the layouts it is to hold the sources of, the one in use first, and the numbers that stay if they are there. */
export interface ScenePut {
  readonly uuid: string;
  readonly layouts: readonly SourceLayout[];
  readonly keep?: readonly number[];
}

/** What put() did to one scene. */
export interface PutResult {
  readonly scene: string;
  readonly changed: boolean;
  /** The layouts whose source was put in it now, by number. */
  readonly added?: readonly number[];
  /** Plain words when OBS refused; null when it went well. */
  readonly problem: string | null;
  /** Something left as it is on purpose, in plain words (a source the streamer made, left where it is); null or missing when nothing was. */
  readonly kept?: string | null;
}

export interface SwapScene {
  readonly uuid: string;
  readonly name: string;
  /** The layout it gets; null keeps it without an overlay. */
  readonly layout: SourceLayout | null;
}

export interface SwapDone {
  /** Scenes now holding their layout's source, by number. */
  readonly placed: readonly { scene: string; sceneName: string; number: number }[];
  /** The streamer's own sources pointed at a layout's address. */
  readonly own: readonly { name: string; scene: string; number: number }[];
  readonly failed: readonly { scene: string; problem: string }[];
  readonly removedShared: boolean;
  readonly removedViews: number;
}

/** An item in a scene or a group (`parent`), by OBS's number for it there. */
export interface Eye {
  readonly parent: string;
  readonly item: number;
}

export interface LayoutSources {
  read(): Promise<ObsOverlayRead>;
  /** Brings each scene to its layouts' sources (placeIn), or none. Never throws: each scene says how it went. */
  put(changes: readonly ScenePut[], all: readonly SourceLayout[]): Promise<PutResult[]>;
  /**
   * S-O28 Rename: each layout's own source takes the layout's name ("ShowSteward Overlay: <name>"), also after a
   * rename made while OBS was closed. A name the streamer gave it in OBS (one without "ShowSteward Overlay: " in
   * front) is theirs and left alone. `from`: what OBS was just read to hold, so it is not read again. `problem`: null, or why OBS said no.
   */
  followNames(all: readonly SourceLayout[], from?: ObsOverlayRead): Promise<{ renamed: number; problem: string | null }>;
  /** ShowSteward's own source for a layout, as read: one it made, else one with its usual name, else any with its address. */
  ownOf(r: ObsOverlayRead, layout: SourceLayout): OverlayInput | null;
  /** ShowSteward's old single source (by the source memory, or its name); the streamer's own with the old address is not. */
  isShared(input: OverlayInput): boolean;
  /** S-05 "Remove from OBS": every layout source ShowSteward made (one the streamer made stays). How many. */
  removeAll(): Promise<number>;
  /**
   * S-O28 Delete: its scenes get the sources `wants` says in place, or `to`'s when it says none, then its own source is
   * deleted; the streamer's own sources with its address show `to`. `to` null (decision 77, a layout that wasn't in use):
   * nothing takes its place.
   */
  retire(number: number, to: SourceLayout | null, all: readonly SourceLayout[], wants?: (sceneUuid: string) => readonly SourceLayout[]): Promise<string | null>;
  /** Turns the eyes of these items on or off. Those OBS did it for; never throws. */
  setEyes<T extends Eye>(items: readonly T[], on: boolean): Promise<T[]>;
  /** S-O27 and X-20. Null, or why OBS said no. */
  show(number: number, sceneUuid: string): Promise<string | null>;
  takeOut(number: number, sceneUuid: string): Promise<string | null>;
  unmute(number: number): Promise<string | null>;
  reload(number: number): Promise<string | null>;
  /** Presses OBS's own refresh on every layout source: for pages that never loaded (page-watch.ts). How many. */
  refreshAll(): Promise<number>;
  /** S-O22. */
  swap(scenes: readonly SwapScene[], all: readonly SourceLayout[]): Promise<SwapDone>;
  /** X-13: layout sources showing their address at another port, or without the page key, are pointed at the new one. How many. Never throws. */
  repairMoved(): Promise<number>;
  /**
   * S-05's Repair: the sources ShowSteward made get their own address and the canvas's size back, whatever was done to them
   * in OBS. The streamer's own are left as they are. How many, and null or why OBS said no.
   */
  repairMade(): Promise<{ repaired: number; problem: string | null }>;
  /** Keeps the volume sliders of the layout sources ShowSteward made in step: moving one moves the others. Returns the stop. */
  followVolumes(): () => void;
}

export function createLayoutSources(deps: LayoutSourcesDeps): LayoutSources {
  const log = deps.logger.child("obs-sources");
  const call = <T extends ObsData = ObsData>(type: string, data?: ObsData): Promise<T> => deps.obs.call<T>(type, data);
  const removeInput = (inputUuid: string): Promise<void> => removeSource(deps.obs, inputUuid);
  let queue: Promise<unknown> = Promise.resolve();
  /** One change to OBS at a time, so two quick clicks never make two sources. */
  const serial = <T>(run: () => Promise<T>): Promise<T> => {
    const next = queue.then(run, run);
    queue = next.catch(() => undefined);
    return next;
  };
  /** The layout sources last read, for following their volumes without asking OBS each time. */
  let lastInputs: readonly OverlayInput[] = [];

  const { notConnected, failure } = obsWords(deps.obs, log);

  // ------------------------------------------------------------ reading

  async function read(): Promise<ObsOverlayRead> {
    if (deps.obs.state().status !== "connected") throw new ObsError("not-connected", notConnected());
    const [sceneData, inputData, video] = await Promise.all([call("GetSceneList"), call("GetInputList"), call("GetVideoSettings")]);
    const scenes = scenesIn(sceneData);
    const browsers = inputsIn(inputData).filter((i) => i.kind === BROWSER_SOURCE_KIND);
    const inputs: OverlayInput[] = [];
    for (const b of browsers) {
      const settings = ((await call("GetInputSettings", { inputUuid: b.uuid })).inputSettings ?? {}) as ObsData;
      const address = overlayAddressOf(str(settings.url));
      if (!address) continue;
      inputs.push({
        uuid: b.uuid,
        name: b.name,
        url: str(settings.url),
        address,
        width: num(settings.width, BROWSER_DEFAULTS.width),
        height: num(settings.height, BROWSER_DEFAULTS.height),
      });
    }
    const items: Record<string, ReadItem[]> = {};
    const readItems = async (uuid: string, group: boolean): Promise<void> => {
      if (items[uuid]) return;
      items[uuid] = [];
      const got = (await sceneItemsOf(call, uuid, group)).map((it, n) => ({
        id: num(it.sceneItemId, -1),
        sourceUuid: str(it.sourceUuid),
        sourceName: str(it.sourceName),
        enabled: it.sceneItemEnabled !== false,
        locked: it.sceneItemLocked === true,
        index: num(it.sceneItemIndex, n),
        transform: (typeof it.sceneItemTransform === "object" && it.sceneItemTransform !== null ? it.sceneItemTransform : {}) as ObsData,
        isGroup: it.isGroup === true,
      }));
      items[uuid] = got;
      for (const it of got) if (it.isGroup) await readItems(it.sourceUuid, true);
    };
    for (const s of scenes) await readItems(s.uuid, false);
    const muted: Record<string, boolean> = {};
    for (const input of inputs.filter((i) => i.address.kind === "layout"))
      muted[input.uuid] = (await call("GetInputMute", { inputUuid: input.uuid }).catch(() => ({ inputMuted: false }))).inputMuted === true;
    lastInputs = inputs;
    const programUuid = str(sceneData.currentProgramSceneUuid) || null;
    const width = Math.min(num(video.baseWidth, 1920), MAX_BROWSER_SIZE);
    const height = Math.min(num(video.baseHeight, 1080), MAX_BROWSER_SIZE);
    return { canvas: { width, height }, programUuid, scenes, inputs, muted, items };
  }

  // ------------------------------------------------------------ a layout's source

  /** ShowSteward's own source for a layout: one it made, else one with its usual name, else (with `any`) one the streamer made with its address. */
  function ownSource(r: ObsOverlayRead, layout: SourceLayout, any = false): OverlayInput | null {
    const mine = r.inputs.filter((i) => i.address.kind === "layout" && i.address.number === layout.number);
    const made = new Set(
      deps.made
        .list()
        .filter((m) => m.number === layout.number)
        .map((m) => m.uuid),
    );
    return mine.find((i) => made.has(i.uuid)) ?? mine.find((i) => i.name === layoutSourceName(layout.name)) ?? (any ? (mine[0] ?? null) : null);
  }

  /** A name OBS has nothing else called: the usual one, else with a number after it. */
  async function freeName(wanted: string): Promise<string> {
    const taken = new Set([...inputsIn(await call("GetInputList")).map((i) => i.name), ...scenesIn(await call("GetSceneList")).map((s) => s.name)]);
    if (!taken.has(wanted)) return wanted;
    for (let n = 2; ; n++) if (!taken.has(`${wanted} (${n})`)) return `${wanted} (${n})`;
  }

  /** The volume the layout sources are at: the first one's; null when there is none. */
  async function volumeNow(r: ObsOverlayRead, except: string): Promise<number | null> {
    const other = r.inputs.find((i) => i.address.kind === "layout" && i.uuid !== except);
    if (!other) return null;
    return num((await call("GetInputVolume", { inputUuid: other.uuid })).inputVolumeMul, 1);
  }

  /** Copies an old source's volume and filters to a new one (S-O22 "the same filters, and the same volume in the mixer"). */
  async function carryOver(from: string, to: string): Promise<void> {
    const volume = num((await call("GetInputVolume", { inputUuid: from })).inputVolumeMul, 1);
    await call("SetInputVolume", { inputUuid: to, inputVolumeMul: volume });
    for (const f of list((await call("GetSourceFilterList", { sourceUuid: from })).filters)) {
      const filterName = str(f.filterName);
      await call("CreateSourceFilter", { sourceUuid: to, filterName, filterKind: str(f.filterKind), filterSettings: f.filterSettings ?? {} });
      if (f.filterEnabled === false) await call("SetSourceFilterEnabled", { sourceUuid: to, filterName, filterEnabled: false });
    }
  }

  /**
   * Puts the layout's source into a scene, in place of `replace`, just above `beside`, or on top, making the source first
   * if OBS has none. Returns the source's UUID. `from`: an old source whose volume and filters a new one takes.
   */
  async function putSource(
    r: ObsOverlayRead,
    made: Map<number, string>,
    scene: { uuid: string },
    layout: SourceLayout,
    { replace, beside }: Pick<SceneAdd, "replace" | "beside">,
    from?: string,
  ): Promise<string> {
    const url = deps.addressOf(layout.number);
    if (url === null)
      throw new Error("The overlay server is not running, so there is no address for OBS to show. Check the Overlay entry in ShowSteward's health list.");
    let uuid = made.get(layout.number) ?? ownSource(r, layout)?.uuid ?? null;
    let itemId = -1;
    if (uuid !== null) {
      try {
        itemId = num(
          (await call<{ sceneItemId?: number }>("CreateSceneItem", { sceneUuid: scene.uuid, sourceUuid: uuid, sceneItemEnabled: true })).sceneItemId,
          -1,
        );
        made.set(layout.number, uuid);
      } catch (err) {
        // OBS deleted it once it was in no scene: it is made again.
        if (!(err instanceof ObsError && err.code === "not-found")) throw err;
        log.info("a layout's source had gone from OBS; making it again", { number: layout.number });
        deps.made.forget(uuid);
        made.delete(layout.number);
        uuid = null;
      }
    }
    if (uuid === null) {
      const created = await call<{ inputUuid?: string; sceneItemId?: number }>("CreateInput", {
        sceneUuid: scene.uuid,
        inputName: await freeName(layoutSourceName(layout.name)),
        inputKind: BROWSER_SOURCE_KIND,
        inputSettings: { url, width: r.canvas.width, height: r.canvas.height, ...CREATE_SETTINGS },
        sceneItemEnabled: true,
      });
      uuid = str(created.inputUuid);
      itemId = num(created.sceneItemId, -1);
      deps.made.add(uuid, layout.number);
      made.set(layout.number, uuid);
      if (from) await carryOver(from, uuid);
      else {
        const volume = await volumeNow(r, uuid);
        if (volume !== null) await call("SetInputVolume", { inputUuid: uuid, inputVolumeMul: volume });
      }
    }
    if (itemId < 0) return uuid;
    const spot = replace ?? beside;
    if (spot === null) {
      await stretchOnTop(deps.obs, scene.uuid, itemId, r.canvas);
      return uuid;
    }
    // In a group the new item goes in the scene itself, just above the group, over the same part of the screen:
    // obs-websocket can't add an item to a group.
    const group = spot.parent === scene.uuid ? null : (r.items[scene.uuid] ?? []).find((i) => i.isGroup && i.sourceUuid === spot.parent);
    const t = group ? outOfGroup(spot.item.transform, group.transform) : settableTransform(spot.item.transform);
    await call("SetSceneItemTransform", {
      sceneUuid: scene.uuid,
      sceneItemId: itemId,
      sceneItemTransform: Object.keys(t).length > 0 ? t : { positionX: 0, positionY: 0, alignment: ALIGN_TOP_LEFT },
    });
    const index = group ? group.index + 1 : spot.parent === scene.uuid ? spot.item.index + (replace ? 0 : 1) : null;
    if (index !== null) await call("SetSceneItemIndex", { sceneUuid: scene.uuid, sceneItemId: itemId, sceneItemIndex: index });
    if (replace && !replace.item.enabled && !deps.asleep?.(replace.parent, replace.item.id))
      await call("SetSceneItemEnabled", { sceneUuid: scene.uuid, sceneItemId: itemId, sceneItemEnabled: false });
    if (spot.item.locked) await call("SetSceneItemLocked", { sceneUuid: scene.uuid, sceneItemId: itemId, sceneItemLocked: true });
    return uuid;
  }

  /**
   * Takes an item out of its scene. obs-websocket can't take one out of a group (RemoveSceneItem is "Scenes only"),
   * so one in a group is hidden there instead.
   */
  async function removeItem(d: DirectItem, sceneUuid: string): Promise<void> {
    if (d.parent === sceneUuid) {
      await call("RemoveSceneItem", { sceneUuid: d.parent, sceneItemId: d.item.id });
      return;
    }
    if (d.item.enabled) await call("SetSceneItemEnabled", { sceneUuid: d.parent, sceneItemId: d.item.id, sceneItemEnabled: false });
    log.info("an overlay source inside a group was hidden there: OBS can't take an item out of a group", { source: d.input.name });
  }

  /** Every place a source is in OBS: items in scenes and in groups. */
  const placesOf = (r: ObsOverlayRead, uuid: string): number =>
    Object.values(r.items).reduce((n, items) => n + items.filter((i) => i.sourceUuid === uuid).length, 0);

  // ------------------------------------------------------------ changes

  /**
   * Every scene gets what it is to hold first, and only then does anything come out: OBS deletes a source the
   * moment it is in no scene, so a layout moving from its only scene to another would otherwise be deleted before
   * it got there. A source the streamer made by hand with an overlay address is theirs (lesson 93): one in no other
   * scene is pointed at the scene's new layout instead, and never taken out where that would delete it.
   */
  async function put(changes: readonly ScenePut[], all: readonly SourceLayout[]): Promise<PutResult[]> {
    let r: ObsOverlayRead;
    try {
      r = await read();
    } catch (err) {
      const problem = failure("read OBS's scenes and sources", err);
      return changes.map((c) => ({ scene: c.uuid, changed: false, problem }));
    }
    const held = holdingsOf(r);
    const made = new Map<number, string>();
    for (const l of all) {
      const own = ownSource(r, l);
      if (own) made.set(l.number, own.uuid);
    }
    const mine = new Set(deps.made.list().map((m) => m.uuid));
    /** ShowSteward's: one it made, its old single source, or a view's from before layouts. */
    const ours = (i: OverlayInput): boolean => mine.has(i.uuid) || isShared(i) || i.address.kind === "view";
    const results = new Map<string, PutResult>();
    const outgoing: { uuid: string; scene: string; items: DirectItem[]; what: string }[] = [];
    const whatOf = ({ layouts: [first] }: ScenePut, h: SceneHolding): string =>
      first ? `put ${quote(layoutSourceName(first.name))} in ${quote(h.name)}` : `take the overlay out of ${quote(h.name)}`;
    for (const change of changes) {
      const h = held.get(change.uuid);
      if (!h) {
        results.set(change.uuid, {
          scene: change.uuid,
          changed: false,
          problem: "That scene is not in OBS any more. It may have been renamed in another scene collection, or deleted.",
        });
        continue;
      }
      const plan = placeIn(
        h,
        change.layouts.map((l) => l.number),
        change.keep,
      );
      const leaving = [...plan.adds.flatMap((a) => a.replace ?? []), ...plan.remove];
      const onlyHere = (d: DirectItem): boolean => placesOf(r, d.input.uuid) <= h.direct.filter((x) => x.input.uuid === d.input.uuid).length;
      /** The streamer's own source that only this scene holds: it can't come out without being deleted. */
      const theirsHere = (d: DirectItem): boolean => !ours(d.input) && onlyHere(d) && !hiddenInGroup(h, d);
      const notes: string[] = [];
      try {
        const [first] = plan.adds;
        const repoint = first ? leaving.find(theirsHere) : undefined;
        const url = first ? deps.addressOf(first.number) : null;
        // The top one first: putting one in moves up only what is above it.
        const heightOf = ({ replace, beside }: SceneAdd): number => (replace ?? beside)?.item.index ?? Infinity;
        for (const add of [...plan.adds].sort((a, b) => (heightOf(a) === heightOf(b) ? 0 : heightOf(b) - heightOf(a)))) {
          if (add === first && repoint && url !== null) {
            await call("SetInputSettings", { inputUuid: repoint.input.uuid, inputSettings: { url }, overlay: true });
            log.info("the streamer's own overlay source was pointed at the scene's new layout", { source: repoint.input.name, number: add.number });
          } else
            await putSource(
              r,
              made,
              h,
              change.layouts.find((l) => l.number === add.number)!,
              add,
            );
        }
        const items: DirectItem[] = [];
        for (const d of leaving) {
          if (d === repoint && url !== null) continue;
          if (theirsHere(d)) {
            notes.push(
              `${quote(d.input.name)} is a source you made in OBS, so ShowSteward leaves it in ${quote(h.name)}: taking it out would delete it. Delete it in OBS if you don't want it there.`,
            );
            continue;
          }
          items.push(d);
        }
        outgoing.push({ uuid: change.uuid, scene: h.uuid, items, what: whatOf(change, h) });
        results.set(change.uuid, {
          scene: change.uuid,
          changed: plan.adds.length > 0 || items.length > 0,
          added: plan.adds.map((a) => a.number),
          problem: null,
          kept: notes.length > 0 ? notes.join(" ").slice(0, 2000) : null,
        });
      } catch (err) {
        results.set(change.uuid, {
          scene: change.uuid,
          changed: true,
          problem: err instanceof Error && !(err instanceof ObsError) ? err.message : failure(whatOf(change, h), err),
        });
      }
    }
    // Then what comes out: each layout's source is in every scene it is to be in by now.
    for (const o of outgoing) {
      try {
        for (const d of o.items) await removeItem(d, o.scene);
      } catch (err) {
        const before = results.get(o.uuid);
        results.set(o.uuid, { scene: o.uuid, changed: true, problem: failure(o.what, err), kept: before?.kept ?? null });
      }
    }
    return changes.map((c) => results.get(c.uuid) ?? { scene: c.uuid, changed: false, problem: null });
  }

  async function followNames(all: readonly SourceLayout[], from?: ObsOverlayRead): Promise<{ renamed: number; problem: string | null }> {
    let renamed = 0;
    try {
      const r = from ?? (await read());
      const made = new Set(deps.made.list().map((m) => m.uuid));
      const taken = new Set(r.inputs.map((i) => i.name));
      for (const layout of all) {
        const wanted = layoutSourceName(layout.name);
        for (const input of r.inputs) {
          if (input.address.kind !== "layout" || input.address.number !== layout.number || input.name === wanted) continue;
          // A name the streamer gave it in OBS is theirs; one OBS has for something else stays too.
          if (!made.has(input.uuid) || !input.name.startsWith(`${SHARED_OVERLAY_SOURCE}: `) || taken.has(wanted)) continue;
          await call("SetInputName", { inputUuid: input.uuid, newInputName: wanted });
          taken.delete(input.name);
          taken.add(wanted);
          renamed++;
        }
      }
      return { renamed, problem: null };
    } catch (err) {
      return { renamed, problem: failure("rename the layout's source in OBS", err) };
    }
  }

  const isShared = (i: OverlayInput): boolean => i.address.kind === "shared" && (deps.sharedUuids().includes(i.uuid) || i.name === SHARED_OVERLAY_SOURCE);

  /** Only the sources ShowSteward made go (lesson 93): one the streamer made with a layout's address is theirs, and stays. */
  async function removeAll(): Promise<number> {
    const mine = new Set(deps.made.list().map((m) => m.uuid));
    const inputs = (await read()).inputs.filter((i) => i.address.kind === "layout" && mine.has(i.uuid));
    for (const input of inputs) {
      await removeInput(input.uuid);
      deps.made.forget(input.uuid);
    }
    return inputs.length;
  }

  async function retire(
    number: number,
    to: SourceLayout | null,
    all: readonly SourceLayout[],
    wants: (sceneUuid: string) => readonly SourceLayout[] = () => [],
  ): Promise<string | null> {
    try {
      const r = await read();
      const scenes = [...holdingsOf(r).values()].filter((h) => h.direct.some((d) => d.input.address.kind === "layout" && d.input.address.number === number));
      const changes = scenes.map((h): ScenePut => {
        const layouts = wants(h.uuid).filter((l) => l.number !== number);
        // With nothing in its place, whatever else the scene holds stays.
        const others = h.direct.flatMap((d) => numberIn(d.input) ?? []).filter((n) => n !== number);
        return to === null ? { uuid: h.uuid, layouts, keep: others } : { uuid: h.uuid, layouts: layouts.length > 0 ? layouts : [to] };
      });
      const done = await put(changes, all);
      const problem = done.find((d) => d.problem)?.problem;
      if (problem) return problem;
      const url = to === null ? null : deps.addressOf(to.number);
      const made = new Set(
        deps.made
          .list()
          .filter((m) => m.number === number)
          .map((m) => m.uuid),
      );
      for (const input of (await read()).inputs.filter((i) => i.address.kind === "layout" && i.address.number === number)) {
        // ShowSteward's own goes, known by its UUID only (lesson 93); any other with the address shows the default layout instead.
        if (made.has(input.uuid)) {
          await removeInput(input.uuid);
          deps.made.forget(input.uuid);
        } else if (url !== null) await call("SetInputSettings", { inputUuid: input.uuid, inputSettings: { url }, overlay: true });
      }
      return null;
    } catch (err) {
      return failure("take the deleted layout's source out of OBS", err);
    }
  }

  /** The layout's sources' items in one scene (directly or in a group of it). */
  async function itemsIn(number: number, sceneUuid: string): Promise<DirectItem[]> {
    const h = holdingsOf(await read()).get(sceneUuid);
    return (h?.direct ?? []).filter((d) => d.input.address.kind === "layout" && d.input.address.number === number);
  }

  async function show(number: number, sceneUuid: string): Promise<string | null> {
    try {
      for (const d of await itemsIn(number, sceneUuid))
        await call("SetSceneItemEnabled", { sceneUuid: d.parent, sceneItemId: d.item.id, sceneItemEnabled: true });
      return null;
    } catch (err) {
      return failure("show the overlay in OBS", err);
    }
  }

  async function setEyes<T extends Eye>(items: readonly T[], on: boolean): Promise<T[]> {
    const done = await Promise.all(
      items.map((eye) =>
        call("SetSceneItemEnabled", { sceneUuid: eye.parent, sceneItemId: eye.item, sceneItemEnabled: on }).then(
          () => [eye],
          (err: unknown) => {
            failure(on ? "show an overlay source" : "hide an overlay source that shows nothing", err);
            return [];
          },
        ),
      ),
    );
    return done.flat();
  }

  async function takeOut(number: number, sceneUuid: string): Promise<string | null> {
    try {
      for (const d of await itemsIn(number, sceneUuid)) await removeItem(d, sceneUuid);
      return null;
    } catch (err) {
      return failure("take the source out of the scene in OBS", err);
    }
  }

  async function inputsOf(number: number): Promise<OverlayInput[]> {
    return (await read()).inputs.filter((i) => i.address.kind === "layout" && i.address.number === number);
  }

  async function unmute(number: number): Promise<string | null> {
    try {
      for (const input of await inputsOf(number)) await call("SetInputMute", { inputUuid: input.uuid, inputMuted: false });
      return null;
    } catch (err) {
      return failure("unmute the source in OBS", err);
    }
  }

  async function reload(number: number): Promise<string | null> {
    try {
      for (const input of await inputsOf(number)) await call("PressInputPropertiesButton", { inputUuid: input.uuid, propertyName: "refreshnocache" });
      return null;
    } catch (err) {
      return failure("reload the source in OBS", err);
    }
  }

  async function refreshAll(): Promise<number> {
    const inputs = (await read()).inputs.filter((i) => i.address.kind === "layout");
    for (const input of inputs) await call("PressInputPropertiesButton", { inputUuid: input.uuid, propertyName: "refreshnocache" });
    return inputs.length;
  }

  async function swap(scenes: readonly SwapScene[], all: readonly SourceLayout[]): Promise<SwapDone> {
    const r = await read();
    const held = holdingsOf(r);
    const isOwnOld = (i: OverlayInput): boolean => i.address.kind === "shared" && !isShared(i);
    const made = new Map<number, string>();
    for (const l of all) {
      const own = ownSource(r, l);
      if (own) made.set(l.number, own.uuid);
    }
    const placed: SwapDone["placed"][number][] = [];
    const own: SwapDone["own"][number][] = [];
    const failed: SwapDone["failed"][number][] = [];
    const pointed = new Set<string>();
    for (const scene of scenes) {
      const h = held.get(scene.uuid);
      if (!h) {
        failed.push({ scene: scene.name, problem: "It is not in the scene collection open in OBS." });
        continue;
      }
      const old = h.direct.filter((d) => isShared(d.input) || d.input.address.kind === "view");
      const mine = h.direct.filter((d) => isOwnOld(d.input));
      try {
        if (scene.layout) {
          const url = deps.addressOf(scene.layout.number);
          for (const d of mine) {
            if (pointed.has(d.input.uuid) || url === null) continue;
            await call("SetInputSettings", { inputUuid: d.input.uuid, inputSettings: { url }, overlay: true });
            pointed.add(d.input.uuid);
            own.push({ name: d.input.name, scene: scene.name, number: scene.layout.number });
          }
          if (old.length > 0) {
            const [first, ...rest] = old;
            await putSource(r, made, h, scene.layout, { replace: first!, beside: null }, first!.input.uuid);
            for (const d of [first!, ...rest]) await removeItem(d, scene.uuid);
            placed.push({ scene: scene.uuid, sceneName: scene.name, number: scene.layout.number });
          }
        } else for (const d of old) await removeItem(d, scene.uuid);
      } catch (err) {
        failed.push({
          scene: scene.name,
          problem: err instanceof Error && !(err instanceof ObsError) ? err.message : failure(`swap the overlay in ${quote(scene.name)}`, err),
        });
      }
    }
    let removedShared = false;
    let removedViews = 0;
    if (failed.length === 0) {
      // Every scene has its layout's source now: the old ones go. A failure leaves them, so no scene is left without its overlay.
      // OBS has already deleted any old source that was in no scene once it was taken out: that one is gone too.
      const still = new Set((await read()).inputs.map((i) => i.uuid));
      for (const input of r.inputs.filter((i) => isShared(i) || i.address.kind === "view")) {
        try {
          if (still.has(input.uuid)) await removeInput(input.uuid);
          if (input.address.kind === "view") removedViews++;
          else removedShared = true;
        } catch (err) {
          failed.push({ scene: input.name, problem: failure(`delete ${quote(input.name)} from OBS`, err) });
        }
      }
    }
    log.info("the overlay's sources swapped for a source for each layout", { placed: placed.length, own: own.length, failed: failed.length });
    return { placed, own, failed, removedShared, removedViews };
  }

  async function repairMoved(): Promise<number> {
    try {
      let n = 0;
      for (const input of (await read()).inputs) {
        if (input.address.kind !== "layout") continue;
        const url = deps.addressOf(input.address.number);
        if (url === null || !oldAddress(input.url, url)) continue;
        await call("SetInputSettings", { inputUuid: input.uuid, inputSettings: { url }, overlay: true });
        log.info("pointed a layout's source at the overlay's new address", { from: withoutPageKey(input.url), to: withoutPageKey(url) });
        n++;
      }
      return n;
    } catch (err) {
      log.warn("could not check the layout sources' addresses", { error: err });
      return 0;
    }
  }

  async function repairMade(): Promise<{ repaired: number; problem: string | null }> {
    let repaired = 0;
    try {
      const { canvas } = await read();
      // By what was made and not by its address: with a wrong address nothing else says that it is ShowSteward's.
      const there = new Set(inputsIn(await call("GetInputList")).map((i) => i.uuid));
      for (const { uuid, number } of deps.made.list()) {
        const url = deps.addressOf(number);
        if (url === null || !there.has(uuid)) continue;
        const now = ((await call("GetInputSettings", { inputUuid: uuid })).inputSettings ?? {}) as ObsData;
        const size = { width: num(now.width, BROWSER_DEFAULTS.width), height: num(now.height, BROWSER_DEFAULTS.height) };
        if (str(now.url) === url && size.width === canvas.width && size.height === canvas.height) continue;
        await call("SetInputSettings", { inputUuid: uuid, inputSettings: { url, ...canvas }, overlay: true });
        log.info("put a layout's source right in OBS", { number, from: withoutPageKey(str(now.url)), size });
        repaired++;
      }
      return { repaired, problem: null };
    } catch (err) {
      return { repaired, problem: failure("put ShowSteward's sources right in OBS", err) };
    }
  }

  /**
   * Keeps the volume sliders of the layout sources ShowSteward made in step. OBS tells of every change, ShowSteward's
   * own included, and a fader drag sends many: each level ShowSteward sets is noted until OBS tells it back, and that
   * echo is not a move; the newest move wins, and one change at a time is sent. Following every echo as a move made the
   * sliders chase each other for ever (LAY5-1).
   */
  function followVolumes(): () => void {
    const same = (a: number, b: number): boolean => Math.abs(a - b) < 1e-4;
    /** Levels ShowSteward has set and OBS has not told back yet, by input. */
    const sent = new Map<string, number[]>();
    /** Each followed source's level as last known. */
    const levels = new Map<string, number>();
    let want: { level: number; from: string } | null = null;
    let queued = false;
    const followed = (): OverlayInput[] => {
      const mine = new Set(deps.made.list().map((m) => m.uuid));
      return lastInputs.filter((i) => i.address.kind === "layout" && mine.has(i.uuid));
    };
    async function catchUp(): Promise<void> {
      try {
        while (want) {
          const { level, from } = want;
          want = null;
          for (const input of followed()) {
            // A newer move has come: start again from that one.
            if (want) break;
            const now = levels.get(input.uuid);
            if (input.uuid === from || (now !== undefined && same(now, level))) continue;
            const waiting = sent.get(input.uuid) ?? [];
            sent.set(input.uuid, [...waiting, level].slice(-8));
            levels.set(input.uuid, level);
            try {
              await call("SetInputVolume", { inputUuid: input.uuid, inputVolumeMul: level });
            } catch (err) {
              const left = sent.get(input.uuid) ?? [];
              const at = left.findIndex((v) => same(v, level));
              if (at >= 0) left.splice(at, 1);
              levels.delete(input.uuid);
              log.warn("could not keep a layout source's volume in step", { error: err, source: input.name });
            }
          }
        }
      } finally {
        queued = false;
      }
    }
    return deps.obs.onEvent((type, data) => {
      if (type !== "InputVolumeChanged") return;
      const uuid = str(data.inputUuid);
      const mul = num(data.inputVolumeMul, NaN);
      if (!Number.isFinite(mul) || !followed().some((i) => i.uuid === uuid)) return;
      const waiting = sent.get(uuid);
      const at = waiting ? waiting.findIndex((v) => same(v, mul)) : -1;
      if (waiting && at >= 0) {
        // OBS telling back what ShowSteward set.
        waiting.splice(at, 1);
        return;
      }
      levels.set(uuid, mul);
      want = { level: mul, from: uuid };
      if (queued) return;
      queued = true;
      void serial(catchUp);
    });
  }

  return {
    read: () => serial(read),
    put: (changes, all) => serial(() => put(changes, all)),
    followNames: (all, from) => serial(() => followNames(all, from)),
    ownOf: (r, layout) => ownSource(r, layout, true),
    isShared,
    removeAll: () => serial(removeAll),
    retire: (number, to, all, wants) => serial(() => retire(number, to, all, wants)),
    // Not in its turn: a game being picked waits for it.
    setEyes,
    show: (number, scene) => serial(() => show(number, scene)),
    takeOut: (number, scene) => serial(() => takeOut(number, scene)),
    unmute: (number) => serial(() => unmute(number)),
    reload: (number) => serial(() => reload(number)),
    refreshAll: () => serial(refreshAll),
    swap: (scenes, all) => serial(() => swap(scenes, all)),
    repairMoved: () => serial(repairMoved),
    repairMade: () => serial(repairMade),
    followVolumes,
  };
}
