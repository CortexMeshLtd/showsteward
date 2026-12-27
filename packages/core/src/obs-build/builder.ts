/**
 * Building in OBS (decision record 20, roadmap 3.7): scenes and sources made on request, placed, sized
 * and ordered, and the transition set; everything made is recorded (area "obs-built") so S-05 can list it
 * and remove it, and S-26 can undo a build in one step. See packages/protocol/src/obs-build.ts.
 *
 * Only official obs-websocket 5.x requests are sent. Input kinds are found by asking OBS
 * (GetInputKindList), never assumed: a versioned name such as "text_gdiplus_v3" is taken as OBS gives it.
 * The settings keys are those of OBS's own source plugins (obs-studio's plugins folder).
 *
 * The streamer's own scenes are changed only with `ownScenes`; their own sources never: a source of theirs
 * is only shown in a scene ShowSteward made. Removing asks first (`changed`) when what was made has
 * been changed since, and never deletes a source of the streamer's.
 */
import { randomUUID } from "node:crypto";
import {
  isDeviceKind,
  OBS_BUILD_KINDS,
  OBS_BUILD_LIMITS,
  OBS_KIND_WORDS,
  obsSourceProblem,
  sameRuleData,
  type ObsArrangement,
  type ObsBuildCheck,
  type ObsBuildInfo,
  type ObsBuildKind,
  type ObsBuildParams,
  type ObsBuildResult,
  type ObsBuildSource,
  type ObsBuiltBuild,
  type ObsBuiltItem,
  type ObsBuiltRemoveResult,
  type ObsBuiltRow,
  type ObsBuiltScene,
  type ObsBuiltSource,
  type ObsBuiltState,
  type ObsChooseDeviceResult,
  type ObsDevice,
  type ObsDeviceKind,
  type ObsDevicesResult,
  type ObsArrangeResult,
  type ObsPlace,
} from "@showsteward/protocol";
import { IpcMethodError } from "../ipc/index.js";
import type { Obs } from "../obs/index.js";
import { notConnectedWords, quote, scenesIn, str } from "../obs-sources/index.js";
import type { Clock, Logger } from "../ports/index.js";
import type { Settings } from "../settings/index.js";
import { obsBuiltArea } from "./area.js";

type Data = Record<string, unknown>;
type MadeKind = Exclude<ObsBuildKind, "existing" | "overlay" | "music">;
interface SceneRef {
  name: string;
  uuid: string;
}

export interface ObsBuildDeps {
  obs: Pick<Obs, "call" | "state" | "subscribe">;
  settings: Settings;
  logger: Logger;
  clock: Clock;
  newId?: () => string;
  /** The overlay layouts, for a build's overlay (by id or name). */
  overlayLayouts(): Promise<{ layouts: { id: string; name: string }[]; defaultLayout: string }>;
  /** Gives a scene that overlay layout, through Overlay layouts' own method; a problem in plain words, or null. */
  placeOverlay(scene: SceneRef, layout: string): Promise<string | null>;
  /** The scene shows no overlay any more (before it goes). */
  leaveOverlay(scene: SceneRef): Promise<void>;
  /** Puts "ShowSteward Music" in the scene, through the music's own method; a problem, or null. */
  placeMusic(sceneName: string): Promise<string | null>;
  fileExists(path: string): Promise<boolean>;
  /** How long to wait for a new scene to reach ShowSteward's own list of OBS's scenes. Default 5 seconds. */
  sceneWaitMs?: number;
}

export interface ObsBuilder {
  info(): Promise<ObsBuildInfo>;
  devices(kind: ObsDeviceKind): Promise<ObsDevicesResult>;
  check(params: ObsBuildParams): Promise<ObsBuildCheck>;
  build(params: ObsBuildParams): Promise<ObsBuildResult>;
  chooseDevice(source: string, device: string | number | null, expect?: string | number | null): Promise<ObsChooseDeviceResult>;
  arrange(params: ArrangeParams): Promise<ObsArrangeResult>;
  setTransition(name: string, durationMs?: number, expect?: TransitionState): Promise<{ before: TransitionState; after: TransitionState }>;
  /** S-05's list, checked against OBS when it is connected. */
  built(): Promise<ObsBuiltState>;
  removeRow(row: string, anyway: boolean): Promise<ObsBuiltRemoveResult>;
  undoBuild(build: string, anyway: boolean): Promise<ObsBuiltRemoveResult>;
}

export interface ArrangeParams {
  scene: string;
  source: string;
  place?: ObsPlace | undefined;
  order?: "top" | "bottom" | "up" | "down" | number | undefined;
  visible?: boolean | undefined;
  ownScenes?: boolean | undefined;
  restore?: { to: ObsArrangement; expect: ObsArrangement } | undefined;
}

export interface TransitionState {
  name: string;
  durationMs: number | null;
}

// ---------------------------------------------------------------- what OBS calls each kind

/** One of OBS's input kinds for a kind of source, and the list in its Properties a device is picked from. */
interface Candidate {
  id: string;
  list?: string;
  settings?: Data;
}

/** First match wins: Windows, then macOS, then Linux (OBS lists only the kinds its system has). */
const CANDIDATES: Readonly<Record<MadeKind, readonly Candidate[]>> = {
  text: [{ id: "text_gdiplus" }, { id: "text_ft2_source" }],
  image: [{ id: "image_source" }],
  media: [{ id: "ffmpeg_source" }],
  colour: [{ id: "color_source" }],
  browser: [{ id: "browser_source" }],
  webcam: [
    { id: "dshow_input", list: "video_device_id" },
    { id: "macos-avcapture", list: "device" },
    { id: "av_capture_input", list: "device" },
    { id: "v4l2_input", list: "device_id" },
  ],
  microphone: [
    { id: "wasapi_input_capture", list: "device_id" },
    { id: "coreaudio_input_capture", list: "device_id" },
    { id: "pulse_input_capture", list: "device_id" },
  ],
  screen: [
    { id: "monitor_capture", list: "monitor_id" },
    { id: "screen_capture", list: "display_uuid", settings: { type: 0 } },
    { id: "xshm_input", list: "screen" },
  ],
  window: [
    { id: "window_capture", list: "window" },
    { id: "screen_capture", list: "window", settings: { type: 1 } },
    { id: "xcomposite_input", list: "capture_window" },
  ],
  game: [{ id: "game_capture", list: "window" }],
};

const MADE_KINDS = Object.keys(CANDIDATES) as MadeKind[];
const isMadeKind = (kind: ObsBuildKind): kind is MadeKind => (MADE_KINDS as string[]).includes(kind);

/** "text_gdiplus_v3" is a version of "text_gdiplus"; the highest version OBS has is used. */
function versionOf(kind: string, id: string): number | null {
  if (kind === id) return 0;
  if (!kind.startsWith(`${id}_v`)) return null;
  const rest = kind.slice(id.length + 2);
  return /^[0-9]{1,3}$/.test(rest) ? Number(rest) : null;
}

export function resolveKind(kind: MadeKind, available: readonly string[]): { candidate: Candidate; inputKind: string } | null {
  for (const candidate of CANDIDATES[kind]) {
    let best: { inputKind: string; version: number } | null = null;
    for (const k of available) {
      const version = versionOf(k, candidate.id);
      if (version !== null && (best === null || version > best.version)) best = { inputKind: k, version };
    }
    if (best) return { candidate, inputKind: best.inputKind };
  }
  return null;
}

const PLURAL: Readonly<Record<ObsDeviceKind, string>> = {
  webcam: "webcams",
  microphone: "microphones",
  screen: "screens",
  window: "windows",
  game: "windows",
};

// ---------------------------------------------------------------- colours, names, places

const rgb = (hex: string): [number, number, number] => [parseInt(hex.slice(1, 3), 16), parseInt(hex.slice(3, 5), 16), parseInt(hex.slice(5, 7), 16)];
/** Windows text: blue, green, red. */
export const bgrOf = (hex: string): number => {
  const [r, g, b] = rgb(hex);
  return b * 0x10000 + g * 0x100 + r;
};
/** Colour source: alpha, blue, green, red (0xAABBGGRR), fully opaque. */
export const abgrOf = (hex: string): number => 0xff000000 + bgrOf(hex);

function defaultName(s: ObsBuildSource): string {
  switch (s.kind) {
    case "text": {
      const words = (s.text ?? "").replace(/\s+/g, " ").trim();
      return `"${words.length > 40 ? `${words.slice(0, 37)}...` : words}" text`;
    }
    case "image":
      return "Picture";
    case "media":
      return "Video";
    case "colour":
      return "Background colour";
    case "browser":
      return "Web page";
    default:
      return OBS_KIND_WORDS[s.kind].charAt(0).toUpperCase() + OBS_KIND_WORDS[s.kind].slice(1);
  }
}

/** "Webcam", then "Webcam 2" and on while the name is taken; inputs and scenes share one namespace in OBS. */
export function freeName(wanted: string, taken: ReadonlySet<string>): string {
  if (!taken.has(wanted)) return wanted;
  for (let n = 2; ; n++) if (!taken.has(`${wanted} ${n}`)) return `${wanted} ${n}`;
}

interface Box {
  x: number;
  y: number;
  width: number;
  height: number;
}

/** Where each kind goes when the build does not say: the whole canvas, a webcam in the bottom right, words across the middle. */
function defaultBox(kind: ObsBuildKind, w: number, h: number): Box {
  if (kind === "webcam") {
    const width = Math.round(w * 0.25);
    const height = Math.round((width * 9) / 16);
    const margin = Math.round(w * 0.025);
    return { x: w - width - margin, y: h - height - margin, width, height };
  }
  if (kind === "text") return { x: Math.round(w * 0.1), y: Math.round(h * 0.4), width: Math.round(w * 0.8), height: Math.round(h * 0.2) };
  return { x: 0, y: 0, width: w, height: h };
}

/** The scene item's transform, or null for what has no picture (a microphone) or is left where OBS put it. */
export function transformFor(kind: ObsBuildKind, place: ObsPlace | undefined, canvas: { width: number; height: number }): Data | null {
  if (kind === "microphone" || kind === "music" || kind === "overlay") return null;
  if (kind === "existing" && !place) return null;
  const box = defaultBox(kind, canvas.width, canvas.height);
  const x = place?.x ?? box.x;
  const y = place?.y ?? box.y;
  const width = place?.width ?? (place?.x !== undefined ? Math.max(1, canvas.width - x) : box.width);
  const height = place?.height ?? (place?.y !== undefined ? Math.max(1, canvas.height - y) : box.height);
  return {
    positionX: x,
    positionY: y,
    alignment: 5,
    boundsType: kind === "colour" ? "OBS_BOUNDS_STRETCH" : kind === "text" ? "OBS_BOUNDS_MAX_ONLY" : "OBS_BOUNDS_SCALE_INNER",
    boundsAlignment: 0,
    boundsWidth: Math.max(1, Math.round(width)),
    boundsHeight: Math.max(1, Math.round(height)),
  };
}

/** The parts of a scene item's transform that can be set back (the rest OBS works out). */
const TRANSFORM_KEYS = [
  "positionX",
  "positionY",
  "rotation",
  "scaleX",
  "scaleY",
  "alignment",
  "boundsType",
  "boundsAlignment",
  "boundsWidth",
  "boundsHeight",
  "cropLeft",
  "cropRight",
  "cropTop",
  "cropBottom",
] as const;

function settableTransform(transform: Data): Record<string, number | string> {
  const out: Record<string, number | string> = {};
  for (const key of TRANSFORM_KEYS) {
    const value = transform[key];
    if (typeof value === "number" || (typeof value === "string" && value.length <= 64)) out[key] = value;
  }
  return out;
}

// ---------------------------------------------------------------- reading OBS

const num = (value: unknown): number => (typeof value === "number" && Number.isFinite(value) ? value : 0);
const clip = (text: string, max = 500): string => (text.length > max ? `${text.slice(0, max - 3)}...` : text);

interface ItemNow {
  sceneItemId: number;
  sourceName: string;
  sourceUuid: string;
  isGroup: boolean;
  enabled: boolean;
  index: number;
  transform: Data;
}

interface InputNow {
  name: string;
  uuid: string;
  kind: string;
  unversioned: string;
}

const isOurs = (name: string): boolean => name.startsWith("ShowSteward ");

export function createObsBuilder(deps: ObsBuildDeps): ObsBuilder {
  const { obs, settings } = deps;
  const log = deps.logger.child("obs-build");
  const newId = deps.newId ?? (() => randomUUID());
  let queue: Promise<unknown> = Promise.resolve();
  /** One change at a time: two builds must not pick the same free name. */
  const oneAtATime = <T>(run: () => Promise<T>): Promise<T> => {
    const next = queue.then(run, run);
    queue = next.catch(() => undefined);
    return next;
  };

  const connected = (): boolean => obs.state().status === "connected";
  const whyNot = (): string => notConnectedWords(obs.state());
  const needObs = (): void => {
    if (!connected()) throw new IpcMethodError("unavailable", whyNot());
  };
  const collection = (): string | null => obs.state().sceneCollection;
  const saved = (): ObsBuiltBuild[] => settings.get(obsBuiltArea).builds;
  const save = (builds: ObsBuiltBuild[]): Promise<void> => settings.set(obsBuiltArea, { builds: builds.slice(-OBS_BUILD_LIMITS.builds) });
  const putBuild = (build: ObsBuiltBuild): Promise<void> => {
    const rest = saved().filter((b) => b.id !== build.id);
    return save([...rest, build]);
  };
  /** Builds made in the scene collection open now (or whose collection is not known). */
  const here = (): ObsBuiltBuild[] => {
    const now = collection();
    return saved().filter((b) => b.collection === null || now === null || b.collection === now);
  };

  async function scenesNow(): Promise<{ scenes: SceneRef[]; program: string | null }> {
    const r = await obs.call("GetSceneList");
    return { scenes: scenesIn(r), program: str(r.currentProgramSceneUuid) || null };
  }
  async function itemsOf(sceneUuid: string, request: "GetSceneItemList" | "GetGroupSceneItemList" = "GetSceneItemList"): Promise<ItemNow[]> {
    const r = await obs.call(request, { sceneUuid });
    return (Array.isArray(r.sceneItems) ? (r.sceneItems as Data[]) : [])
      .map((i) => ({
        sceneItemId: num(i.sceneItemId),
        sourceName: str(i.sourceName),
        sourceUuid: str(i.sourceUuid),
        isGroup: i.isGroup === true,
        enabled: i.sceneItemEnabled === true,
        index: num(i.sceneItemIndex),
        transform: (i.sceneItemTransform as Data | undefined) ?? {},
      }))
      .sort((a, b) => a.index - b.index);
  }
  async function inputsNow(): Promise<InputNow[]> {
    const r = await obs.call("GetInputList");
    return (Array.isArray(r.inputs) ? (r.inputs as Data[]) : []).map((i) => ({
      name: str(i.inputName),
      uuid: str(i.inputUuid),
      kind: str(i.inputKind),
      unversioned: str(i.unversionedInputKind) || str(i.inputKind).replace(/_v[0-9]+$/, ""),
    }));
  }
  async function kindsNow(): Promise<string[]> {
    const r = await obs.call("GetInputKindList", { unversioned: false });
    return Array.isArray(r.inputKinds) ? (r.inputKinds as unknown[]).map(str) : [];
  }
  async function canvasNow(): Promise<{ width: number; height: number }> {
    const r = await obs.call("GetVideoSettings");
    return { width: num(r.baseWidth) || 1920, height: num(r.baseHeight) || 1080 };
  }
  async function transitionNow(): Promise<TransitionState & { fixed: boolean }> {
    const r = await obs.call("GetCurrentSceneTransition");
    const fixed = r.transitionFixed === true;
    return { name: str(r.transitionName), durationMs: fixed || typeof r.transitionDuration !== "number" ? null : r.transitionDuration, fixed };
  }
  async function transitionsNow(): Promise<{ name: string; kind: string; fixed: boolean }[]> {
    const r = await obs.call("GetSceneTransitionList");
    return (Array.isArray(r.transitions) ? (r.transitions as Data[]) : []).map((t) => ({
      name: str(t.transitionName),
      kind: str(t.transitionKind),
      fixed: t.transitionFixed === true,
    }));
  }
  /** The items in a list in an input's Properties: what OBS offers (enabled, and not the empty "none" entry). */
  async function listOf(inputUuid: string, propertyName: string): Promise<ObsDevice[]> {
    const r = await obs.call("GetInputPropertiesListPropertyItems", { inputUuid, propertyName });
    return (Array.isArray(r.propertyItems) ? (r.propertyItems as Data[]) : [])
      .filter((i) => i.itemEnabled !== false)
      .map((i) => ({
        name: clip(str(i.itemName) || (typeof i.itemValue === "number" ? String(i.itemValue) : str(i.itemValue))),
        value: typeof i.itemValue === "number" ? i.itemValue : clip(str(i.itemValue), 2000),
      }))
      .filter((d) => d.value !== "")
      .slice(0, OBS_BUILD_LIMITS.devices);
  }
  /** A microphone's "Default" follows Windows' own choice; it is not one of the microphones to choose from. */
  const choicesOf = (kind: ObsDeviceKind, list: readonly ObsDevice[]): ObsDevice[] =>
    kind === "microphone" ? list.filter((d) => d.value !== "default") : [...list];
  /** Exactly by name (any case) or by value: never a loose match (lesson 93). */
  function matchDevice(list: readonly ObsDevice[], wanted: string | number): ObsDevice | undefined {
    const w = String(wanted).trim().toLowerCase();
    return list.find((d) => d.name.trim().toLowerCase() === w) ?? list.find((d) => String(d.value) === String(wanted));
  }

  /** Waits until ShowSteward's own list of OBS's scenes has this one, so Overlay layouts and the music know it. */
  function sceneKnown(uuid: string): Promise<void> {
    const has = (): boolean => obs.state().scenes.some((s) => s.uuid === uuid);
    if (has()) return Promise.resolve();
    return new Promise((resolve) => {
      const timer = setTimeout(done, deps.sceneWaitMs ?? 5_000);
      const stop = obs.subscribe(() => {
        if (has()) done();
      });
      function done(): void {
        clearTimeout(timer);
        stop();
        resolve();
      }
    });
  }

  async function resolveLayout(wanted: string | undefined): Promise<{ id: string; name: string } | null> {
    const { layouts, defaultLayout } = await deps.overlayLayouts();
    if (wanted === undefined) return layouts.find((l) => l.id === defaultLayout) ?? layouts[0] ?? null;
    const w = wanted.trim().toLowerCase();
    return layouts.find((l) => l.id === wanted) ?? layouts.find((l) => l.name.trim().toLowerCase() === w) ?? null;
  }

  // ---------------------------------------------------------------- check

  /** The made scenes (by uuid) of the builds in this collection. */
  const madeScenes = (): Map<string, ObsBuiltScene> => new Map(here().flatMap((b) => b.scenes.filter((s) => s.made).map((s) => [s.uuid, s] as const)));

  async function checkNow(params: ObsBuildParams): Promise<ObsBuildCheck> {
    const problems: string[] = [];
    const ownScenes: string[] = [];
    const shows: string[] = [];
    if (!connected()) return { problems: [whyNot()], ownScenes, shows, newScenes: 0, sources: 0 };
    const [{ scenes }, inputs, kinds] = await Promise.all([scenesNow(), inputsNow(), kindsNow()]);
    const made = madeScenes();
    const names = new Set<string>();
    let newScenes = 0;
    let sources = 0;
    let layoutsRead: Awaited<ReturnType<ObsBuildDeps["overlayLayouts"]>> | null = null;
    for (const scene of params.scenes) {
      if (names.has(scene.name)) problems.push(`The scene ${quote(scene.name)} is in the list twice.`);
      names.add(scene.name);
      const existing = scenes.find((s) => s.name === scene.name);
      if (existing) {
        if (!made.has(existing.uuid)) ownScenes.push(scene.name);
      } else if (inputs.some((i) => i.name === scene.name)) {
        problems.push(`${quote(scene.name)} is already the name of a source in OBS. Choose another name for the scene.`);
      } else newScenes++;
      const overlays = scene.sources.filter((s) => s.kind === "overlay").length;
      if (overlays > 1) problems.push(`The scene ${quote(scene.name)} can show one overlay layout only.`);
      if (scene.sources.filter((s) => s.kind === "music").length > 1) problems.push(`The scene ${quote(scene.name)} needs the music only once.`);
      for (const s of scene.sources) {
        sources++;
        const missing = obsSourceProblem(s);
        if (missing) {
          problems.push(`In ${quote(scene.name)}: ${missing}`);
          continue;
        }
        if (isMadeKind(s.kind) && !resolveKind(s.kind, kinds))
          problems.push(`OBS on this computer can't make a ${OBS_KIND_WORDS[s.kind]} source${s.kind === "game" ? " (game capture is on Windows only)" : ""}.`);
        if (s.kind === "existing" && !inputs.some((i) => i.name === s.source) && !scenes.some((x) => x.name === s.source))
          problems.push(`OBS has no source called ${quote(s.source ?? "")}.`);
        if (s.kind === "existing" && s.source === scene.name) problems.push(`The scene ${quote(scene.name)} can't be shown inside itself.`);
        if (s.kind === "overlay") {
          layoutsRead ??= await deps.overlayLayouts();
          const w = s.layout?.trim().toLowerCase();
          if (w !== undefined && !layoutsRead.layouts.some((l) => l.id === s.layout || l.name.trim().toLowerCase() === w))
            problems.push(`There is no overlay layout called ${quote(s.layout ?? "")}.`);
        }
        if (s.file) {
          shows.push(s.file);
          if (!(await deps.fileExists(s.file))) problems.push(`There is no file at ${s.file}.`);
        }
        if (s.url) shows.push(s.url);
      }
    }
    if (params.transition) {
      const transitions = await transitionsNow();
      if (!transitions.some((t) => t.name === params.transition!.name))
        problems.push(`OBS has no transition called ${quote(params.transition.name)}. It has ${transitions.map((t) => quote(t.name)).join(", ")}.`);
    }
    return { problems: problems.slice(0, 100).map((p) => clip(p)), ownScenes, shows: [...new Set(shows)], newScenes, sources };
  }

  // ---------------------------------------------------------------- build

  interface Context {
    kinds: string[];
    canvas: { width: number; height: number };
    taken: Set<string>;
    inputs: InputNow[];
    scenes: SceneRef[];
  }

  /** Settings for a new source of this kind; and what could not be set, in plain words. */
  async function settingsFor(
    s: ObsBuildSource,
    inputKind: string,
    candidate: Candidate,
    canvas: Context["canvas"],
  ): Promise<{ settings: Data; problem: string | null }> {
    const base: Data = { ...(candidate.settings ?? {}) };
    switch (s.kind) {
      case "text": {
        const settings: Data = { ...base, text: s.text ?? "" };
        if (s.size !== undefined) {
          const defaults = (await obs.call("GetInputDefaultSettings", { inputKind })).defaultInputSettings as Data | undefined;
          settings.font = { ...(defaults?.font ?? {}), size: s.size };
        }
        if (s.colour && candidate.id === "text_gdiplus") settings.color = bgrOf(s.colour);
        // The colour keys of the other text source (color1, color2) are not in obs-websocket's documents, so they are not guessed.
        const problem = s.colour && candidate.id !== "text_gdiplus" ? "Its colour was left as OBS sets it: change it in the source's Properties in OBS." : null;
        return { settings, problem };
      }
      case "image":
        return { settings: { ...base, file: s.file }, problem: null };
      case "media":
        return { settings: { ...base, is_local_file: true, local_file: s.file, looping: s.loop === true }, problem: null };
      case "colour":
        return {
          settings: { ...base, color: abgrOf(s.colour ?? "#000000"), width: Math.min(4096, canvas.width), height: Math.min(4096, canvas.height) },
          problem: null,
        };
      case "browser":
        return { settings: { ...base, url: s.url, width: Math.min(8192, canvas.width), height: Math.min(8192, canvas.height) }, problem: null };
      case "game":
        return { settings: { ...base, capture_mode: "any_fullscreen" }, problem: null };
      default:
        return { settings: base, problem: null };
    }
  }

  async function addMade(
    scene: SceneRef,
    s: ObsBuildSource & { kind: MadeKind },
    ctx: Context,
  ): Promise<{ built: ObsBuiltSource; item: ObsBuiltItem | null; problem: string | null }> {
    const resolved = resolveKind(s.kind, ctx.kinds)!;
    const name = freeName(s.name ?? defaultName(s), ctx.taken);
    const { settings: inputSettings, problem: settingProblem } = await settingsFor(s, resolved.inputKind, resolved.candidate, ctx.canvas);
    const device = isDeviceKind(s.kind) && resolved.candidate.list !== undefined && !(s.kind === "game" && s.device === undefined);
    // A device source goes in hidden until its device is known: never a wrong webcam on stream.
    const r = await obs.call("CreateInput", {
      sceneUuid: scene.uuid,
      inputName: name,
      inputKind: resolved.inputKind,
      inputSettings,
      sceneItemEnabled: !(s.hidden === true || device),
    });
    ctx.taken.add(name);
    const item: ObsBuiltItem = { sceneItemId: num(r.sceneItemId), name, uuid: str(r.inputUuid), kind: s.kind, made: true };
    const transform = transformFor(s.kind, s.place, ctx.canvas);
    if (transform) await obs.call("SetSceneItemTransform", { sceneUuid: scene.uuid, sceneItemId: item.sceneItemId, sceneItemTransform: transform });
    const built: ObsBuiltSource = { name, kind: s.kind, made: true, shown: s.hidden !== true && !device, note: settingProblem };
    if (!device || !isDeviceKind(s.kind)) return { built, item, problem: null };

    const kind = s.kind;
    const word = OBS_KIND_WORDS[kind];
    let list: ObsDevice[] = [];
    try {
      list = await listOf(item.uuid, resolved.candidate.list!);
    } catch (err) {
      log.warn("could not read a device list from OBS", { kind, error: err });
    }
    const choices = choicesOf(kind, list);
    let chosen: ObsDevice | null = null;
    if (s.device !== undefined) {
      chosen = matchDevice(list, s.device) ?? null;
      if (!chosen) {
        built.note = `OBS has no ${word} called ${quote(s.device)}, so it was left hidden. Choose one of OBS's ${PLURAL[kind]}.`;
        built.devices = choices;
      } else if (choices.length > 1) built.chose = chosen.name;
    } else if (kind === "microphone" && choices.length === 0 && list.some((d) => d.value === "default")) {
      chosen = list.find((d) => d.value === "default")!;
    } else if (choices.length === 1) {
      chosen = choices[0]!;
    } else if (choices.length === 0) {
      built.note = `OBS found no ${word} on this computer, so it was left hidden.`;
    } else {
      built.note = `Left hidden: OBS has ${choices.length} ${PLURAL[kind]}. Ask which one to use, then choose it.`;
      built.devices = choices;
    }
    if (chosen) {
      const listName = resolved.candidate.list!;
      await obs.call("SetInputSettings", {
        inputUuid: item.uuid,
        inputSettings: { [listName]: chosen.value, ...(kind === "game" ? { capture_mode: "window" } : {}) },
      });
      if (s.hidden !== true) await obs.call("SetSceneItemEnabled", { sceneUuid: scene.uuid, sceneItemId: item.sceneItemId, sceneItemEnabled: true });
      built.shown = s.hidden !== true;
    }
    return { built, item, problem: null };
  }

  async function addExisting(scene: SceneRef, s: ObsBuildSource, ctx: Context): Promise<{ built: ObsBuiltSource; item: ObsBuiltItem }> {
    const input = ctx.inputs.find((i) => i.name === s.source);
    const nested = input ? undefined : ctx.scenes.find((x) => x.name === s.source);
    const uuid = input?.uuid ?? nested!.uuid;
    const r = await obs.call("CreateSceneItem", { sceneUuid: scene.uuid, sourceUuid: uuid, sceneItemEnabled: s.hidden !== true });
    const item: ObsBuiltItem = { sceneItemId: num(r.sceneItemId), name: s.source!, uuid, kind: "existing", made: false };
    const transform = transformFor("existing", s.place, ctx.canvas);
    if (transform) await obs.call("SetSceneItemTransform", { sceneUuid: scene.uuid, sceneItemId: item.sceneItemId, sceneItemTransform: transform });
    return { built: { name: item.name, kind: "existing", made: false, shown: s.hidden !== true, note: null }, item };
  }

  /** The overlay or the music, through their own modules: what they added is found by reading the scene before and after. */
  async function addThrough(scene: SceneRef, s: ObsBuildSource): Promise<{ built: ObsBuiltSource; items: ObsBuiltItem[] }> {
    const before = new Set((await itemsOf(scene.uuid)).map((i) => i.sceneItemId));
    await sceneKnown(scene.uuid);
    let problem: string | null;
    if (s.kind === "overlay") {
      const layout = await resolveLayout(s.layout);
      problem = layout ? await deps.placeOverlay(scene, layout.id) : "There is no overlay layout to show.";
    } else problem = await deps.placeMusic(scene.name);
    const added = (await itemsOf(scene.uuid)).filter((i) => !before.has(i.sceneItemId));
    const items = added.map((i): ObsBuiltItem => ({ sceneItemId: i.sceneItemId, name: i.sourceName, uuid: i.sourceUuid, kind: s.kind, made: false }));
    const name = added[0]?.sourceName ?? (s.kind === "overlay" ? "ShowSteward Overlay" : "ShowSteward Music");
    return { built: { name, kind: s.kind, made: false, shown: problem === null && added.length > 0, note: problem ? clip(problem) : null }, items };
  }

  async function buildNow(params: ObsBuildParams): Promise<ObsBuildResult> {
    const checked = await checkNow(params);
    if (checked.problems.length > 0) throw new IpcMethodError("bad_request", clip(`Nothing was changed in OBS. ${checked.problems.join(" ")}`, 2000));
    if (checked.ownScenes.length > 0 && params.ownScenes !== true)
      throw new IpcMethodError(
        "bad_request",
        clip(
          `Nothing was changed in OBS: ${checked.ownScenes.map(quote).join(", ")} ${checked.ownScenes.length === 1 ? "is one" : "are"} of the streamer's own scenes. Ask them first.`,
        ),
      );
    const [{ scenes }, inputs, kinds, canvas] = await Promise.all([scenesNow(), inputsNow(), kindsNow(), canvasNow()]);
    const ctx: Context = { kinds, canvas, inputs, scenes, taken: new Set([...inputs.map((i) => i.name), ...scenes.map((s) => s.name)]) };
    // Lesson 7: the record is saved before the first change, so a failure part way leaves nothing unlisted.
    const record: ObsBuiltBuild = {
      id: newId().slice(0, 40),
      at: deps.clock.now().getTime(),
      by: params.by,
      collection: collection(),
      scenes: [],
      transition: null,
    };
    await putBuild(record);
    const result: ObsBuildResult = { build: record.id, scenes: [], transition: null, problems: [], counts: { scenes: 0, sources: 0 } };
    const fail = (what: string, err: unknown): void => {
      log.warn("OBS would not do part of a build", { what, error: err });
      result.problems.push(clip(`${what}: ${err instanceof Error ? err.message : "OBS said no."}`));
    };

    for (const wanted of params.scenes) {
      let scene: SceneRef;
      let isNew = false;
      const existing = scenes.find((s) => s.name === wanted.name);
      if (existing) scene = existing;
      else {
        try {
          const r = await obs.call("CreateScene", { sceneName: wanted.name });
          scene = { name: wanted.name, uuid: str(r.sceneUuid) };
          ctx.taken.add(wanted.name);
          ctx.scenes.push(scene);
          isNew = true;
          result.counts.scenes++;
        } catch (err) {
          fail(`The scene ${quote(wanted.name)} was not made`, err);
          continue;
        }
      }
      // A scene made by an earlier build keeps that build's row; this one lists only what it added.
      const entry: ObsBuiltScene = { uuid: scene.uuid, name: scene.name, made: isNew, items: [] };
      record.scenes.push(entry);
      await putBuild(record);
      const sources: ObsBuiltSource[] = [];
      // The music, then the overlay last, so the overlay is on top of everything in the scene.
      const ordered = [
        ...wanted.sources.filter((s) => s.kind !== "overlay" && s.kind !== "music"),
        ...wanted.sources.filter((s) => s.kind === "music"),
        ...wanted.sources.filter((s) => s.kind === "overlay"),
      ];
      for (const s of ordered) {
        try {
          if (s.kind === "existing") {
            const { built, item } = await addExisting(scene, s, ctx);
            sources.push(built);
            entry.items.push(item);
          } else if (s.kind === "overlay" || s.kind === "music") {
            const { built, items } = await addThrough(scene, s);
            sources.push(built);
            entry.items.push(...items);
            if (built.note) result.problems.push(clip(`In ${quote(scene.name)}: ${built.note}`));
          } else if (isMadeKind(s.kind)) {
            const { built, item } = await addMade(scene, { ...s, kind: s.kind }, ctx);
            sources.push(built);
            if (item) entry.items.push(item);
          }
          result.counts.sources++;
        } catch (err) {
          fail(`In ${quote(scene.name)}, the ${OBS_KIND_WORDS[s.kind]}${s.name ? ` ${quote(s.name)}` : ""} was not added`, err);
        }
        await putBuild(record);
      }
      result.scenes.push({ name: scene.name, made: isNew, sources });
    }

    if (params.transition) {
      try {
        const before = await transitionNow();
        await obs.call("SetCurrentSceneTransition", { transitionName: params.transition.name });
        const set = await transitionNow();
        if (params.transition.durationMs !== undefined && !set.fixed)
          await obs.call("SetCurrentSceneTransitionDuration", { transitionDuration: params.transition.durationMs });
        const after = await transitionNow();
        record.transition = { before: { name: before.name, durationMs: before.durationMs }, made: { name: after.name, durationMs: after.durationMs } };
        result.transition = { name: after.name, durationMs: after.durationMs };
        await putBuild(record);
      } catch (err) {
        fail(`The transition was not set to ${quote(params.transition.name)}`, err);
      }
    }
    if (record.scenes.length === 0 && record.transition === null) {
      await save(saved().filter((b) => b.id !== record.id));
      result.build = null;
    }
    log.info("built in OBS", { scenes: result.counts.scenes, sources: result.counts.sources, problems: result.problems.length });
    return result;
  }

  // ---------------------------------------------------------------- what has changed since

  /** Every scene item ShowSteward recorded in a scene, in any build: what the streamer added is the rest. */
  const recordedIn = (sceneUuid: string): Set<number> =>
    new Set(here().flatMap((b) => b.scenes.filter((s) => s.uuid === sceneUuid).flatMap((s) => s.items.map((i) => i.sceneItemId))));

  interface Seen {
    scenes: SceneRef[];
    program: string | null;
    inputs: InputNow[];
    /** Scene items by scene uuid, read when needed. */
    items: Map<string, ItemNow[]>;
  }
  async function see(): Promise<Seen> {
    const [{ scenes, program }, inputs] = await Promise.all([scenesNow(), inputsNow()]);
    return { scenes, program, inputs, items: new Map() };
  }
  async function itemsIn(seen: Seen, uuid: string): Promise<ItemNow[]> {
    let items = seen.items.get(uuid);
    if (!items) {
      items = await itemsOf(uuid);
      seen.items.set(uuid, items);
    }
    return items;
  }
  /**
   * The same with what is inside the scene's groups: OBS lists a group as one item, and deletes what is in it with the
   * last scene the group is in. Groups hold no groups.
   */
  async function allIn(seen: Seen, uuid: string): Promise<ItemNow[]> {
    const items = await itemsIn(seen, uuid);
    const out = [...items];
    for (const group of items.filter((i) => i.isGroup)) {
      let inside = seen.items.get(group.sourceUuid);
      if (!inside) {
        inside = await itemsOf(group.sourceUuid, "GetGroupSceneItemList");
        seen.items.set(group.sourceUuid, inside);
      }
      out.push(...inside);
    }
    return out;
  }
  /** The other scenes a source is in now, on its own or in a group. */
  async function elsewhere(seen: Seen, sourceUuid: string, not: ReadonlySet<string>): Promise<string[]> {
    const out: string[] = [];
    for (const scene of seen.scenes) {
      if (not.has(scene.uuid)) continue;
      if ((await allIn(seen, scene.uuid)).some((i) => i.sourceUuid === sourceUuid)) out.push(scene.name);
    }
    return out;
  }

  /** How a scene ShowSteward made, or its sources in a scene of the streamer's, have changed since: nothing when unchanged. */
  async function changesOf(seen: Seen, scene: ObsBuiltScene, going: ReadonlySet<string>): Promise<string[]> {
    const now = seen.scenes.find((s) => s.uuid === scene.uuid);
    if (!now) return [];
    const out: string[] = [];
    const notHere = new Set([...going, scene.uuid]);
    if (scene.made && now.name !== scene.name) out.push(`The scene ${quote(scene.name)} was renamed ${quote(now.name)}.`);
    const items = await itemsIn(seen, scene.uuid);
    if (scene.made) {
      const ours = recordedIn(scene.uuid);
      for (const i of items) if (!ours.has(i.sceneItemId) && !isOurs(i.sourceName)) out.push(`${quote(i.sourceName)} was added to ${quote(now.name)}.`);
    }
    for (const item of scene.items) {
      if (item.kind === "overlay" || item.kind === "music") continue;
      const present = items.find((i) => i.sceneItemId === item.sceneItemId);
      if (!present) {
        if (scene.made) out.push(`${quote(item.name)} was taken out of ${quote(now.name)}.`);
        continue;
      }
      if (item.made && present.sourceName !== item.name) out.push(`${quote(item.name)} was renamed ${quote(present.sourceName)}.`);
      if (item.made) {
        const also = await elsewhere(seen, item.uuid, notHere);
        if (also.length > 0) out.push(`${quote(present.sourceName)} is also in ${also.map(quote).join(", ")} now; it stays there.`);
      }
    }
    if (scene.made)
      for (const name of (await lonelyIn(seen, scene, going)).values())
        out.push(`${quote(name)} is in no other scene now, so the scene is kept with it in; the rest of what ShowSteward made goes.`);
    return out;
  }

  /**
   * Sources of the streamer's in a scene ShowSteward made that are in no other scene, by uuid: OBS deletes a
   * source with the last scene it is in (lesson 169), so that scene must stay. One in a group there counts too. A scene
   * shown inside it is kept by OBS.
   */
  async function lonelyIn(seen: Seen, scene: ObsBuiltScene, going: ReadonlySet<string>): Promise<Map<string, string>> {
    const made = new Set(scene.items.filter((i) => i.made).map((i) => i.uuid));
    const lonely = new Map<string, string>();
    for (const i of await allIn(seen, scene.uuid)) {
      if (made.has(i.sourceUuid) || isOurs(i.sourceName) || lonely.has(i.sourceUuid)) continue;
      if (!seen.inputs.some((x) => x.uuid === i.sourceUuid)) continue;
      if ((await elsewhere(seen, i.sourceUuid, new Set([...going, scene.uuid]))).length === 0) lonely.set(i.sourceUuid, i.sourceName);
    }
    return lonely;
  }

  /** Takes away one scene's part of a build. Never deletes a source of the streamer's, or one of ShowSteward's they now use elsewhere. */
  async function takeAway(seen: Seen, scene: ObsBuiltScene, going: ReadonlySet<string>): Promise<void> {
    const now = seen.scenes.find((s) => s.uuid === scene.uuid);
    if (!now) return;
    const items = await itemsIn(seen, scene.uuid);
    const hadOverlay = scene.items.some((i) => i.kind === "overlay" && items.some((x) => x.sceneItemId === i.sceneItemId));
    if (hadOverlay) await deps.leaveOverlay(now);
    if (scene.made) {
      // A source of the streamer's in no other scene would be deleted with the scene (lesson 169): the scene stays with it in.
      const lonely = await lonelyIn(seen, scene, going);
      if (lonely.size > 0) {
        for (const item of scene.items)
          if (item.kind !== "overlay" && !lonely.has(item.uuid) && items.some((x) => x.sceneItemId === item.sceneItemId))
            await obs.call("RemoveSceneItem", { sceneUuid: scene.uuid, sceneItemId: item.sceneItemId });
      } else await obs.call("RemoveScene", { sceneUuid: scene.uuid });
    } else {
      for (const item of scene.items) {
        if (item.kind === "overlay") continue;
        if (items.some((x) => x.sceneItemId === item.sceneItemId)) await obs.call("RemoveSceneItem", { sceneUuid: scene.uuid, sceneItemId: item.sceneItemId });
      }
    }
    // OBS deletes a source with the last scene it is in; one it kept anyway, in no scene, goes too.
    const fresh = await see();
    for (const item of scene.items) {
      if (!item.made || !fresh.inputs.some((i) => i.uuid === item.uuid)) continue;
      if ((await elsewhere(fresh, item.uuid, new Set())).length === 0) await obs.call("RemoveInput", { inputUuid: item.uuid });
    }
  }

  const onAirMade = (seen: Seen, scenes: readonly ObsBuiltScene[]): ObsBuiltScene | undefined => scenes.find((s) => s.made && s.uuid === seen.program);

  async function removeScenes(build: ObsBuiltBuild, which: readonly ObsBuiltScene[], anyway: boolean, transition: boolean): Promise<ObsBuiltRemoveResult> {
    if (!connected()) return { ok: false, message: whyNot(), changed: [] };
    if (build.collection !== null && collection() !== null && build.collection !== collection())
      return { ok: false, message: `This was made in the scene collection ${quote(build.collection)}. Open it in OBS first.`, changed: [] };
    const seen = await see();
    const going = new Set(which.filter((s) => s.made).map((s) => s.uuid));
    const changed: string[] = [];
    for (const scene of which) changed.push(...(await changesOf(seen, scene, going)));
    let putBack = false;
    if (transition && build.transition) {
      const now = await transitionNow();
      const made = build.transition.made;
      if (now.name !== made.name || (made.durationMs !== null && now.durationMs !== made.durationMs))
        changed.push(`The transition is ${quote(now.name)} now, not ${quote(made.name)}; it would go back to ${quote(build.transition.before.name)}.`);
      putBack = true;
    }
    if (changed.length > 0 && !anyway)
      return {
        ok: false,
        message: "It has changed in OBS since ShowSteward made it, so nothing was removed yet.",
        changed: changed.slice(0, 100).map((c) => clip(c)),
      };
    const live = onAirMade(seen, which);
    if (live) {
      const name = seen.scenes.find((s) => s.uuid === live.uuid)?.name ?? live.name;
      return { ok: false, message: `${quote(name)} is on air in OBS. Switch OBS to another scene first, then try again.`, changed: [] };
    }
    for (const scene of which) await takeAway(seen, scene, going);
    if (putBack && build.transition) {
      const before = build.transition.before;
      await obs.call("SetCurrentSceneTransition", { transitionName: before.name });
      if (before.durationMs !== null) await obs.call("SetCurrentSceneTransitionDuration", { transitionDuration: before.durationMs });
    }
    const left = build.scenes.filter((s) => !which.includes(s));
    const next: ObsBuiltBuild | null =
      left.length > 0 || (!transition && build.transition !== null) ? { ...build, scenes: left, transition: transition ? null : build.transition } : null;
    await save(next ? saved().map((b) => (b.id === build.id ? next : b)) : saved().filter((b) => b.id !== build.id));
    const madeCount = which.filter((s) => s.made).length;
    const message =
      which.length === 0
        ? "The transition is as it was."
        : madeCount === which.length
          ? `Removed ${madeCount === 1 ? quote(which[0]!.name) : `${madeCount} scenes`} from OBS.`
          : `Removed what ShowSteward made from OBS.`;
    log.info("removed what was built in OBS", { scenes: which.length });
    return { ok: true, message, changed: [] };
  }

  // ---------------------------------------------------------------- S-05's list

  async function builtNow(): Promise<ObsBuiltState> {
    const rows: ObsBuiltRow[] = [];
    if (!connected()) {
      let made = 0;
      for (const b of saved())
        for (const s of b.scenes) {
          rows.push(
            rowOf(
              b,
              s,
              s.items.map((i) => i.name),
              null,
            ),
          );
          made += s.items.length;
        }
      return { connected: false, rows, counts: countsOf(rows, made) };
    }
    const seen = await see();
    const now = collection();
    let changedRecord = false;
    let made = 0;
    const next: ObsBuiltBuild[] = [];
    for (const b of saved()) {
      if (b.collection !== null && now !== null && b.collection !== now) {
        next.push(b);
        continue;
      }
      const scenes: ObsBuiltScene[] = [];
      for (const s of b.scenes) {
        const scene = seen.scenes.find((x) => x.uuid === s.uuid);
        if (!scene) {
          changedRecord = true;
          continue;
        }
        const items = await itemsIn(seen, s.uuid);
        const kept = s.made ? s.items : s.items.filter((i) => items.some((x) => x.sceneItemId === i.sceneItemId));
        if (!s.made && kept.length === 0) {
          changedRecord = true;
          continue;
        }
        if (kept.length !== s.items.length) changedRecord = true;
        const entry = { ...s, items: kept };
        scenes.push(entry);
        made += kept.length;
        const names = s.made ? items.map((i) => i.sourceName) : items.filter((i) => kept.some((k) => k.sceneItemId === i.sceneItemId)).map((i) => i.sourceName);
        rows.push(rowOf(b, { ...entry, name: scene.name }, names, seen.program));
      }
      if (scenes.length > 0 || b.transition) next.push({ ...b, scenes });
      else changedRecord = true;
    }
    if (changedRecord) await save(next);
    return { connected: true, rows, counts: countsOf(rows, made) };
  }

  function rowOf(b: ObsBuiltBuild, s: ObsBuiltScene, names: string[], program: string | null): ObsBuiltRow {
    return {
      id: `${b.id}:${s.uuid}`.slice(0, 120),
      build: b.id,
      kind: s.made ? "scene" : "sources",
      scene: s.name,
      sources: names.slice(0, OBS_BUILD_LIMITS.sourcesPerScene * 2),
      by: b.by,
      at: b.at,
      onAir: program !== null && program === s.uuid,
    };
  }
  /** Sources: only what ShowSteward made or added, not what the streamer has put in its scenes since. */
  const countsOf = (rows: readonly ObsBuiltRow[], sources: number) => ({ scenes: rows.filter((r) => r.kind === "scene").length, sources });

  // ---------------------------------------------------------------- one change at a time

  async function arrangementOf(sceneUuid: string, sceneItemId: number): Promise<ObsArrangement> {
    const item = (await itemsOf(sceneUuid)).find((i) => i.sceneItemId === sceneItemId);
    if (!item) throw new IpcMethodError("bad_request", "That source is not in the scene any more.");
    return { transform: settableTransform(item.transform), index: item.index, visible: item.enabled };
  }

  async function arrangeNow(p: ArrangeParams): Promise<ObsArrangeResult> {
    needObs();
    const { scenes } = await scenesNow();
    const scene = scenes.find((s) => s.name === p.scene);
    if (!scene) throw new IpcMethodError("bad_request", `OBS has no scene called ${quote(p.scene)}.`);
    const items = await itemsOf(scene.uuid);
    const item = items.find((i) => i.sourceName === p.source);
    if (!item) throw new IpcMethodError("bad_request", `${quote(p.source)} is not in ${quote(p.scene)}.`);
    const ours = madeScenes().has(scene.uuid) || recordedIn(scene.uuid).has(item.sceneItemId);
    if (!ours && p.ownScenes !== true)
      throw new IpcMethodError(
        "bad_request",
        `${quote(p.scene)} is one of the streamer's own scenes, and ${quote(p.source)} was not put there by ShowSteward. Ask them first.`,
      );
    const before = await arrangementOf(scene.uuid, item.sceneItemId);
    const at = { sceneUuid: scene.uuid, sceneItemId: item.sceneItemId };
    if (p.restore) {
      if (!sameRuleData(before, p.restore.expect))
        throw new IpcMethodError("bad_request", `${quote(p.source)} has been moved since, so it was left where it is.`);
      await obs.call("SetSceneItemTransform", { ...at, sceneItemTransform: p.restore.to.transform });
      await obs.call("SetSceneItemIndex", { ...at, sceneItemIndex: Math.min(p.restore.to.index, items.length - 1) });
      await obs.call("SetSceneItemEnabled", { ...at, sceneItemEnabled: p.restore.to.visible });
    } else {
      if (p.place) {
        const canvas = await canvasNow();
        const t = item.transform;
        const transform: Data = {
          positionX: p.place.x ?? num(t.positionX),
          positionY: p.place.y ?? num(t.positionY),
          alignment: 5,
        };
        if (p.place.width !== undefined || p.place.height !== undefined) {
          const x = num(transform.positionX);
          const y = num(transform.positionY);
          transform.boundsType = str(t.boundsType) && str(t.boundsType) !== "OBS_BOUNDS_NONE" ? t.boundsType : "OBS_BOUNDS_SCALE_INNER";
          transform.boundsAlignment = 0;
          transform.boundsWidth = Math.max(1, Math.round(p.place.width ?? (num(t.boundsWidth) || canvas.width - x)));
          transform.boundsHeight = Math.max(1, Math.round(p.place.height ?? (num(t.boundsHeight) || canvas.height - y)));
        }
        await obs.call("SetSceneItemTransform", { ...at, sceneItemTransform: transform });
      }
      if (p.order !== undefined) {
        const top = items.length - 1;
        const index =
          p.order === "top"
            ? top
            : p.order === "bottom"
              ? 0
              : p.order === "up"
                ? Math.min(top, before.index + 1)
                : p.order === "down"
                  ? Math.max(0, before.index - 1)
                  : Math.min(top, p.order);
        if (index !== before.index) await obs.call("SetSceneItemIndex", { ...at, sceneItemIndex: index });
      }
      if (p.visible !== undefined && p.visible !== before.visible) await obs.call("SetSceneItemEnabled", { ...at, sceneItemEnabled: p.visible });
    }
    return { scene: scene.name, source: item.sourceName, before, after: await arrangementOf(scene.uuid, item.sceneItemId) };
  }

  /** A device source ShowSteward made, by its name now: its input, kind and the scene items showing it. */
  async function madeDevice(name: string): Promise<{ input: InputNow; kind: ObsDeviceKind; list: string; items: { scene: string; sceneItemId: number }[] }> {
    const inputs = await inputsNow();
    const input = inputs.find((i) => i.name === name);
    const recorded = input
      ? here().flatMap((b) => b.scenes.flatMap((s) => s.items.filter((i) => i.made && i.uuid === input.uuid).map((i) => ({ scene: s.uuid, item: i }))))
      : [];
    const kind = recorded[0]?.item.kind;
    if (!input || !kind || !isDeviceKind(kind))
      throw new IpcMethodError("bad_request", `${quote(name)} is not a webcam, microphone, screen, window or game capture that ShowSteward made.`);
    const candidate = CANDIDATES[kind].find((c) => c.id === input.unversioned);
    if (!candidate?.list) throw new IpcMethodError("bad_request", `ShowSteward can't choose a ${OBS_KIND_WORDS[kind]} for ${quote(name)}.`);
    return { input, kind, list: candidate.list, items: recorded.map((r) => ({ scene: r.scene, sceneItemId: r.item.sceneItemId })) };
  }

  async function chooseNow(source: string, device: string | number | null, expect?: string | number | null): Promise<ObsChooseDeviceResult> {
    needObs();
    const { input, kind, list, items } = await madeDevice(source);
    const settingsNow = ((await obs.call("GetInputSettings", { inputUuid: input.uuid })).inputSettings as Data | undefined) ?? {};
    const raw = settingsNow[list];
    const before = typeof raw === "number" || (typeof raw === "string" && raw !== "") ? raw : null;
    if (expect !== undefined && before !== expect) throw new IpcMethodError("bad_request", `${quote(source)} has been changed since, so it was left as it is.`);
    const show = async (on: boolean): Promise<void> => {
      for (const i of items) {
        try {
          await obs.call("SetSceneItemEnabled", { sceneUuid: i.scene, sceneItemId: i.sceneItemId, sceneItemEnabled: on });
        } catch {
          // Taken out of that scene since: nothing to show there.
        }
      }
    };
    if (device === null) {
      await show(false);
      return { source: input.name, kind, device: null, before, shown: false };
    }
    const choices = await listOf(input.uuid, list);
    const chosen = matchDevice(choices, device);
    if (!chosen)
      throw new IpcMethodError(
        "bad_request",
        clip(
          `OBS has no ${OBS_KIND_WORDS[kind]} called ${quote(String(device))}. It has ${
            choicesOf(kind, choices)
              .map((d) => quote(d.name))
              .join(", ") || "none"
          }.`,
          2000,
        ),
      );
    await obs.call("SetInputSettings", {
      inputUuid: input.uuid,
      inputSettings: { [list]: chosen.value, ...(kind === "game" ? { capture_mode: "window" } : {}) },
    });
    await show(true);
    return { source: input.name, kind, device: chosen, before, shown: true };
  }

  return {
    async info() {
      if (!connected()) return { connected: false, canvas: null, transitions: [], transition: null, kinds: [], problem: whyNot() };
      const [kinds, canvas, transitions, transition] = await Promise.all([kindsNow(), canvasNow(), transitionsNow(), transitionNow()]);
      return {
        connected: true,
        canvas,
        transitions: transitions.slice(0, 100),
        transition: { name: transition.name, durationMs: transition.durationMs },
        kinds: OBS_BUILD_KINDS.filter((k) => !isMadeKind(k) || resolveKind(k, kinds) !== null),
        problem: null,
      };
    },

    async devices(kind) {
      needObs();
      const inputs = await inputsNow();
      const ids = CANDIDATES[kind].map((c) => c.id);
      const from = inputs.find((i) => ids.includes(i.unversioned));
      if (!from)
        return {
          kind,
          from: null,
          devices: [],
          note: `OBS has no ${OBS_KIND_WORDS[kind]} source yet, so its list can't be read. Build one: it goes in hidden, and its list comes back.`,
        };
      const candidate = CANDIDATES[kind].find((c) => c.id === from.unversioned)!;
      const devices = choicesOf(kind, await listOf(from.uuid, candidate.list!));
      return { kind, from: from.name, devices, note: devices.length === 0 ? `OBS found no ${OBS_KIND_WORDS[kind]} on this computer.` : null };
    },

    check: (params) => checkNow(params),
    build: (params) => oneAtATime(() => buildNow(params)),
    chooseDevice: (source, device, expect) => oneAtATime(() => chooseNow(source, device, expect)),
    arrange: (params) => oneAtATime(() => arrangeNow(params)),

    setTransition: (name, durationMs, expect) =>
      oneAtATime(async () => {
        needObs();
        const transitions = await transitionsNow();
        const found = transitions.find((t) => t.name === name);
        if (!found)
          throw new IpcMethodError(
            "bad_request",
            clip(`OBS has no transition called ${quote(name)}. It has ${transitions.map((t) => quote(t.name)).join(", ")}.`),
          );
        const now = await transitionNow();
        const before = { name: now.name, durationMs: now.durationMs };
        if (expect && !sameRuleData(before, expect)) throw new IpcMethodError("bad_request", "The transition has been changed since, so it was left as it is.");
        await obs.call("SetCurrentSceneTransition", { transitionName: found.name });
        if (durationMs !== undefined && !found.fixed) await obs.call("SetCurrentSceneTransitionDuration", { transitionDuration: durationMs });
        const after = await transitionNow();
        return { before, after: { name: after.name, durationMs: after.durationMs } };
      }),

    built: () => oneAtATime(builtNow),

    removeRow: (row, anyway) =>
      oneAtATime(async () => {
        const build = saved().find((b) => b.scenes.some((s) => `${b.id}:${s.uuid}`.slice(0, 120) === row));
        const scene = build?.scenes.find((s) => `${build.id}:${s.uuid}`.slice(0, 120) === row);
        if (!build || !scene) return { ok: false, message: "That is not in the list any more.", changed: [] };
        return removeScenes(build, [scene], anyway, false);
      }),

    undoBuild: (id, anyway) =>
      oneAtATime(async () => {
        const build = saved().find((b) => b.id === id);
        if (!build) return { ok: false, message: "What was made has already been removed.", changed: [] };
        return removeScenes(build, build.scenes, anyway, true);
      }),
  };
}
