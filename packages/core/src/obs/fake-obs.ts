/**
 * Test helpers: a fake OBS behind the socket port that speaks obs-websocket v5 (Hello, Identify
 * with the SHA-256 challenge, Identified, requests, batches, events, close codes), and fake time
 * (a clock plus a Schedule that follows it). No network.
 */
import { createHash } from "node:crypto";
import type { Clock, Schedule } from "../ports/index.js";
import type { ObsData } from "./client.js";
import { CloseCode, EventSubscription, OpCode } from "./protocol.js";
import type { ObsSocketFactory, SocketHandlers } from "./socket.js";

export interface FakeScene {
  name: string;
  uuid: string;
  /** Bottom of the scene first: index 0 is the bottom item, the last is on top. */
  items: { sceneItemId: number; sourceName: string; sourceUuid: string; enabled: boolean; locked?: boolean; transform?: ObsData }[];
  /** The scene's own filters. */
  filters?: FakeFilter[];
}

export interface FakeInput {
  name: string;
  uuid: string;
  kind: string;
  muted: boolean;
  /** Heard on stream now (GetSourceActive). */
  active: boolean;
  /** Push to talk is on for it and its key isn't held. GetInputMute doesn't say so. */
  pushToTalk?: boolean;
  /** As GetInputSettings returns them. */
  settings?: ObsData;
  /** GetInputVolume's inputVolumeMul (1 when not set). */
  volumeMul?: number;
  /** GetInputAudioMonitorType ("OBS_MONITORING_TYPE_NONE" when not set). */
  monitorType?: string;
  /** GetInputAudioTracks: the six tracks, Track 1 first (all on when not set, as OBS makes a source). */
  audioTracks?: boolean[];
  /** GetInputAudioSyncOffset, in ms (0 when not set). */
  syncOffsetMs?: number;
  /** The source's filters, top of OBS's list first. */
  filters?: FakeFilter[];
  /** TriggerMediaInputAction's actions received for this input, in order. */
  mediaActions?: string[];
  /** The properties buttons pressed on it (PressInputPropertiesButton), in order. */
  pressed?: string[];
}

/** One item of an input's dynamic list in its Properties (GetInputPropertiesListPropertyItems). */
export interface FakeListItem {
  itemName: string;
  itemValue: string | number | null;
  itemEnabled: boolean;
}

/** One of OBS's scene transitions (GetSceneTransitionList). */
export interface FakeTransition {
  name: string;
  kind: string;
  /** Its duration can't be changed (Cut). */
  fixed: boolean;
}

export interface FakeFilter {
  name: string;
  kind: string;
  enabled: boolean;
  settings?: Record<string, unknown>;
}

/** OBS's replay buffer (Settings › Output › Replay Buffer, and Start Replay Buffer under Controls). */
export interface FakeReplayBuffer {
  /** Running (GetReplayBufferStatus). */
  active: boolean;
  /** Where the next SaveReplayBuffer writes, as OBS reports it (ReplayBufferSaved, GetLastReplayBufferReplay). */
  nextPath: string;
  /** The last saved replay's path; null before the first save. */
  lastPath: string | null;
  /** false: SaveReplayBuffer succeeds but OBS sends no ReplayBufferSaved event (ShowSteward then asks GetLastReplayBufferReplay). */
  sendsSavedEvent: boolean;
}

export interface FakeObsStats {
  cpuUsage: number;
  memoryUsage: number;
  availableDiskSpace: number;
  activeFps: number;
  averageFrameRenderTime: number;
  renderSkippedFrames: number;
  renderTotalFrames: number;
  outputSkippedFrames: number;
  outputTotalFrames: number;
}

export interface FakeStream {
  outputActive: boolean;
  outputReconnecting: boolean;
  outputDuration: number;
  outputCongestion: number;
  outputBytes: number;
  outputSkippedFrames: number;
  outputTotalFrames: number;
  /**
   * What StartStream and StopStream lead to, as obs-websocket answers both before anything has happened.
   * "works": the stream starts or stops a moment later. "stops": it tries, and gives up (a wrong
   * stream key). "nothing": no more is heard (OBS asks something in a window of its own).
   */
  onRequest: "works" | "stops" | "nothing";
}

export interface FakeRecord {
  outputActive: boolean;
  outputPaused: boolean;
  outputDuration: number;
  /** Hybrid MP4 is the only format with chapters (OBS 30.2+). */
  format: "hybrid-mp4" | "mkv";
  /** CreateRecordChapter names received while recording. */
  chapters: string[];
  /** StartRecord fails with this comment (as when the recording folder can't be written to). */
  startFails: string | null;
}

export interface FakeObs {
  /** Plug into createObs as `socket`. */
  readonly socket: ObsSocketFactory;
  /** false: connections are refused, as when OBS is closed or its server is off. */
  running: boolean;
  /** The port OBS listens on. Connections to any other port are refused. */
  port: number;
  /** "other": a different program holds the port and answers with plain HTTP. */
  portHeldBy: "obs" | "other";
  /** null: no authentication. */
  password: string | null;
  obsVersion: string;
  webSocketVersion: string;
  /** Top of OBS's list first. */
  scenes: FakeScene[];
  /** Groups: shown in a scene by an item whose sourceUuid is the group's uuid. Not in GetSceneList, as in OBS. */
  groups: FakeScene[];
  programSceneUuid: string;
  inputs: FakeInput[];
  /** The names GetSpecialInputs answers with for mic1 to mic4 (Settings › Audio), in order. */
  micNames: string[];
  /** OBS's profile settings for GetProfileParameter, as "Category/Name" (such as "AdvOut/VodTrackIndex"). Empty: none set. */
  profileParameters: Record<string, string>;
  /** The profile open in OBS, and where it streams to: what GetStreamServiceSettings answers, its key included. */
  profile: string;
  streamService: { type: string; settings: Record<string, unknown> };
  stats: FakeObsStats;
  stream: FakeStream;
  record: FakeRecord;
  replayBuffer: FakeReplayBuffer;
  /** Input kinds this OBS has, versioned as GetInputKindList gives them. */
  inputKinds: string[];
  /** Each kind's lists in its Properties, by unversioned kind and then property name: the webcams, microphones, screens and windows on this PC. */
  deviceLists: Record<string, Record<string, FakeListItem[]>>;
  /** Default settings by input kind (GetInputDefaultSettings); a kind not here has none. */
  defaultSettings: Record<string, ObsData>;
  transitions: FakeTransition[];
  /** The transition in use, and its duration in ms. */
  transition: { name: string; durationMs: number };
  /** The base (canvas) size, for GetVideoSettings. */
  canvas: { width: number; height: number };
  /** The name of the scene collection open in it. */
  sceneCollection: string;
  /** Between startCollectionChange and endCollectionChange. Requests are refused ("not ready"); a real OBS may crash. */
  readonly changingCollection: boolean;
  /** Every text frame any client sent, in order. */
  readonly received: string[];
  /** Request types received, in order (batches expanded). */
  readonly requests: string[];
  /** Request types it gives no proper answer to. */
  readonly failing: Set<string>;
  /** Connection attempts so far (including refused ones). */
  connectionAttempts: number;
  /** True while a client is identified. */
  readonly connected: boolean;

  /** What the user does in OBS; each sends OBS's events to identified clients. */
  addScene(name: string): FakeScene;
  removeScene(name: string): void;
  renameScene(oldName: string, newName: string): void;
  switchScene(name: string): void;
  setMuted(inputName: string, muted: boolean): void;
  /** The streamer moves a source's slider in OBS's mixer (InputVolumeChanged). */
  setVolume(inputName: string, db: number): void;
  /** The streamer gives a source another sync offset in Advanced Audio Properties, in ms (InputAudioSyncOffsetChanged). */
  setSyncOffset(inputName: string, ms: number): void;
  /** The streamer picks "Monitor and Output" for a source in Advanced Audio Properties, or "Monitor Off" (InputAudioMonitorTypeChanged). */
  setMonitoring(inputName: string, on: boolean): void;
  /** The streamer ticks a source's tracks in Advanced Audio Properties (InputAudioTracksChanged), Track 1 first. */
  setAudioTracks(inputName: string, tracks: boolean[]): void;
  /** The streamer gives a source another name in OBS (InputNameChanged). */
  renameInput(oldName: string, newName: string): void;
  /**
   * One reading of OBS's meters (InputVolumeMeters): this input at this peak, 0 to 1, before its slider and its mute.
   * Only clients that asked for meters get it. With `pushToTalk` the key isn't held: nothing is sent on, as when it is muted.
   */
  sendMeters(inputName: string, peak: number): void;
  /** The streamer adds a browser source to the top of a scene, a new one or "Add Existing" (InputCreated, SceneItemCreated). */
  addBrowserSource(sceneName: string, inputName: string, url: string): void;
  /** The streamer adds a source to the top of a scene: one OBS has, another scene, or else a new one of this kind (InputCreated, SceneItemCreated). */
  addSource(sceneName: string, sourceName: string, kind?: string): void;
  /** The streamer deletes a source from one scene (SceneItemRemoved). The source stays in OBS. */
  removeSceneItem(sceneName: string, sourceName: string): void;
  /** The streamer clicks a source's eye in a scene or a group (SceneItemEnableStateChanged). */
  setItemShown(sceneName: string, sourceName: string, shown: boolean): void;
  /** The streamer presses Start or Stop Streaming in OBS (StreamStateChanged, started or stopped). */
  setStreaming(active: boolean): void;
  /** The streamer presses Start or Stop Recording in OBS (RecordStateChanged, started or stopped). */
  setRecording(active: boolean): void;
  /** The streamer picks another scene collection: CurrentSceneCollectionChanging, then this collection's scenes are taken down one by one. */
  startCollectionChange(): void;
  /** The other collection is there: its scenes, with the first on air, then CurrentSceneCollectionChanged (`silent`: OBS never says so). */
  endCollectionChange(name: string, scenes: FakeScene[], silent?: boolean): void;
  /** The streamer opens another profile (Profile menu), with its own settings: CurrentProfileChanged. */
  openProfile(name: string, parameters: Record<string, string>): void;
  /** OBS answers every request with "not ready" (207), with no event that says why. */
  refuseNotReady(on: boolean): void;
  /** OBS closes: ExitStarted, then the socket closes; later connections are refused. */
  quit(): void;
  /** Starts OBS again (connections accepted). */
  launch(): void;
  /** The connection drops with OBS still running (a network blip): no ExitStarted; it may connect again. */
  drop(): void;
  /** Kick the client (SessionInvalidated). */
  kick(): void;
}

const SALT = "fake-salt-value";
const CHALLENGE = "fake-challenge-value";
const sha256Base64 = (text: string): string => createHash("sha256").update(text, "utf8").digest("base64");
/** What OBS wants to hear, worked out here from obs-websocket's document and not with the app's own sum, so a mistake in that is refused. */
const rightAnswer = (password: string): string => sha256Base64(sha256Base64(password + SALT) + CHALLENGE);
/** OBS's global audio sources (Settings, Audio): no scene owns them. */
const GLOBAL_AUDIO: ReadonlySet<string> = new Set(["Mic/Aux", "Desktop Audio"]);

const EVENT_CATEGORY: Record<string, number> = {
  ExitStarted: EventSubscription.General,
  CurrentSceneCollectionChanging: EventSubscription.Config,
  CurrentSceneCollectionChanged: EventSubscription.Config,
  CurrentProfileChanged: EventSubscription.Config,
  CurrentProgramSceneChanged: EventSubscription.Scenes,
  SceneCreated: EventSubscription.Scenes,
  SceneRemoved: EventSubscription.Scenes,
  SceneNameChanged: EventSubscription.Scenes,
  SceneListChanged: EventSubscription.Scenes,
  InputMuteStateChanged: EventSubscription.Inputs,
  InputCreated: EventSubscription.Inputs,
  InputRemoved: EventSubscription.Inputs,
  InputNameChanged: EventSubscription.Inputs,
  InputSettingsChanged: EventSubscription.Inputs,
  InputVolumeMeters: EventSubscription.InputVolumeMeters,
  SceneItemCreated: EventSubscription.SceneItems,
  SceneItemRemoved: EventSubscription.SceneItems,
  SceneItemEnableStateChanged: EventSubscription.SceneItems,
  StreamStateChanged: EventSubscription.Outputs,
  RecordStateChanged: EventSubscription.Outputs,
  ReplayBufferSaved: EventSubscription.Outputs,
  ReplayBufferStateChanged: EventSubscription.Outputs,
  InputVolumeChanged: EventSubscription.Inputs,
  InputAudioMonitorTypeChanged: EventSubscription.Inputs,
  InputAudioTracksChanged: EventSubscription.Inputs,
  InputAudioSyncOffsetChanged: EventSubscription.Inputs,
  SourceFilterEnableStateChanged: EventSubscription.Filters,
  SourceFilterCreated: EventSubscription.Filters,
  SourceFilterRemoved: EventSubscription.Filters,
  SourceFilterNameChanged: EventSubscription.Filters,
};

/** Where OBS puts a new item: at the top left, in its own size, with no box round it. */
const NEW_ITEM: ObsData = {
  positionX: 0,
  positionY: 0,
  rotation: 0,
  scaleX: 1,
  scaleY: 1,
  alignment: 5,
  boundsType: "OBS_BOUNDS_NONE",
  boundsAlignment: 0,
  boundsWidth: 0,
  boundsHeight: 0,
  cropLeft: 0,
  cropRight: 0,
  cropTop: 0,
  cropBottom: 0,
};
type Answer = { ok: true; data?: ObsData } | { ok: false; code: number; comment: string };

interface Client {
  handlers: SocketHandlers;
  identified: boolean;
  subscriptions: number;
  closed: boolean;
}

let uuidCounter = 0;
const fakeUuid = (): string => `00000000-0000-4000-8000-${String(++uuidCounter).padStart(12, "0")}`;

export function makeScene(name: string, items: string[] = []): FakeScene {
  return { name, uuid: fakeUuid(), items: items.map((sourceName, i) => ({ sceneItemId: i + 1, sourceName, sourceUuid: fakeUuid(), enabled: true })) };
}

export function createFakeObs(): FakeObs {
  const clients = new Set<Client>();
  let changing = false;
  /** The last start or end of a change: a start that has been followed by an end is not still to come. */
  let turn = 0;
  const later = (fn: () => void): void => queueMicrotask(fn);

  const scenes = [makeScene("Starting Soon"), makeScene("Live Scene", ["Webcam", "Game Capture", "Chat Box"]), makeScene("BRB")];
  const fake: FakeObs = {
    socket: (url, handlers) => connect(url, handlers),
    running: true,
    port: 4455,
    portHeldBy: "obs",
    password: null,
    obsVersion: "33.0.3",
    webSocketVersion: "5.7.6",
    scenes,
    groups: [],
    programSceneUuid: scenes[1]!.uuid,
    inputs: [
      { name: "Mic/Aux", uuid: fakeUuid(), kind: "wasapi_input_capture", muted: false, active: true },
      { name: "Desktop Audio", uuid: fakeUuid(), kind: "wasapi_output_capture", muted: false, active: true },
      { name: "Webcam", uuid: fakeUuid(), kind: "dshow_input", muted: false, active: true },
    ],
    micNames: ["Mic/Aux"],
    profileParameters: {},
    profile: "Untitled",
    streamService: { type: "rtmp_common", settings: { service: "Twitch", server: "auto", key: "live_made_up_stream_key" } },
    stats: {
      cpuUsage: 5,
      memoryUsage: 1400,
      availableDiskSpace: 190_000,
      activeFps: 60,
      averageFrameRenderTime: 0.4,
      renderSkippedFrames: 0,
      renderTotalFrames: 1000,
      outputSkippedFrames: 0,
      outputTotalFrames: 1000,
    },
    stream: {
      outputActive: false,
      outputReconnecting: false,
      outputDuration: 0,
      outputCongestion: 0,
      outputBytes: 0,
      outputSkippedFrames: 0,
      outputTotalFrames: 0,
      onRequest: "works",
    },
    record: { outputActive: false, outputPaused: false, outputDuration: 0, format: "hybrid-mp4", chapters: [], startFails: null },
    replayBuffer: { active: false, nextPath: "C:\\Videos\\Replay 2026-12-18 20-15-00.mp4", lastPath: null, sendsSavedEvent: true },
    canvas: { width: 1920, height: 1080 },
    inputKinds: [
      "browser_source",
      "text_gdiplus_v3",
      "image_source",
      "ffmpeg_source",
      "color_source_v3",
      "dshow_input",
      "wasapi_input_capture",
      "wasapi_output_capture",
      "monitor_capture",
      "window_capture",
      "game_capture",
    ],
    deviceLists: {
      dshow_input: {
        video_device_id: [
          { itemName: "Logitech C920", itemValue: "Logitech C920:\\\\?\\usb#vid_046d&pid_082d", itemEnabled: true },
          { itemName: "Elgato Facecam", itemValue: "Elgato Facecam:\\\\?\\usb#vid_0fd9&pid_0078", itemEnabled: true },
        ],
      },
      wasapi_input_capture: {
        device_id: [
          { itemName: "Default", itemValue: "default", itemEnabled: true },
          { itemName: "Microphone (Shure MV7)", itemValue: "{0.0.1.00000000}.{shure-mv7}", itemEnabled: true },
        ],
      },
      monitor_capture: { monitor_id: [{ itemName: "Display 1: 2560x1440 @ 0,0 (Primary Monitor)", itemValue: "\\\\?\\DISPLAY#GSM5B7F", itemEnabled: true }] },
      window_capture: {
        window: [
          { itemName: "[Minecraft.exe]: Minecraft 1.21", itemValue: "Minecraft 1.21:GLFW30:Minecraft.exe", itemEnabled: true },
          { itemName: "[chrome.exe]: Twitch", itemValue: "Twitch:Chrome_WidgetWin_1:chrome.exe", itemEnabled: true },
        ],
      },
      game_capture: {
        window: [
          { itemName: "", itemValue: "", itemEnabled: true },
          { itemName: "[Minecraft.exe]: Minecraft 1.21", itemValue: "Minecraft 1.21:GLFW30:Minecraft.exe", itemEnabled: true },
        ],
      },
    },
    defaultSettings: { text_gdiplus_v3: { font: { face: "Arial", size: 256 } } },
    transitions: [
      { name: "Cut", kind: "cut_transition", fixed: true },
      { name: "Fade", kind: "fade_transition", fixed: false },
      { name: "Swipe", kind: "swipe_transition", fixed: false },
    ],
    transition: { name: "Fade", durationMs: 300 },
    sceneCollection: "Main",
    get changingCollection() {
      return changing;
    },
    received: [],
    requests: [],
    failing: new Set(),
    connectionAttempts: 0,
    get connected() {
      return [...clients].some((c) => c.identified && !c.closed);
    },

    addScene(name) {
      const scene = makeScene(name);
      fake.scenes.push(scene);
      broadcast("SceneCreated", { sceneName: scene.name, sceneUuid: scene.uuid, isGroup: false });
      return scene;
    },
    removeScene(name) {
      const scene = sceneBy({ sceneName: name })!;
      fake.scenes = fake.scenes.filter((s) => s !== scene);
      broadcast("SceneRemoved", { sceneName: scene.name, sceneUuid: scene.uuid, isGroup: false });
      // OBS puts another on air when the one there is deleted.
      if (scene.uuid === fake.programSceneUuid && fake.scenes[0]) fake.switchScene(fake.scenes[0].name);
    },
    renameScene(oldName, newName) {
      const scene = sceneBy({ sceneName: oldName })!;
      scene.name = newName;
      broadcast("SceneNameChanged", { sceneUuid: scene.uuid, oldSceneName: oldName, sceneName: newName });
    },
    switchScene(name) {
      const scene = sceneBy({ sceneName: name })!;
      fake.programSceneUuid = scene.uuid;
      // What was deleted meanwhile goes as it is drawn.
      scene.items = scene.items.filter((i) => !deleted.has(i.sourceUuid));
      broadcast("CurrentProgramSceneChanged", { sceneName: scene.name, sceneUuid: scene.uuid });
    },
    setMuted(inputName, muted) {
      const input = fake.inputs.find((i) => i.name === inputName)!;
      input.muted = muted;
      broadcast("InputMuteStateChanged", { inputName: input.name, inputUuid: input.uuid, inputMuted: muted });
    },
    setVolume(inputName, db) {
      const input = fake.inputs.find((i) => i.name === inputName)!;
      input.volumeMul = 10 ** (db / 20);
      broadcast("InputVolumeChanged", { inputName: input.name, inputUuid: input.uuid, inputVolumeMul: input.volumeMul, inputVolumeDb: db });
    },
    setSyncOffset(inputName, ms) {
      const input = fake.inputs.find((i) => i.name === inputName)!;
      input.syncOffsetMs = ms;
      broadcast("InputAudioSyncOffsetChanged", { inputName: input.name, inputUuid: input.uuid, inputAudioSyncOffset: ms });
    },
    setMonitoring(inputName, on) {
      const input = fake.inputs.find((i) => i.name === inputName)!;
      input.monitorType = on ? "OBS_MONITORING_TYPE_MONITOR_AND_OUTPUT" : "OBS_MONITORING_TYPE_NONE";
      broadcast("InputAudioMonitorTypeChanged", { inputName: input.name, inputUuid: input.uuid, monitorType: input.monitorType });
    },
    setAudioTracks(inputName, tracks) {
      const input = fake.inputs.find((i) => i.name === inputName)!;
      input.audioTracks = [...tracks];
      broadcast("InputAudioTracksChanged", {
        inputName: input.name,
        inputUuid: input.uuid,
        inputAudioTracks: Object.fromEntries(tracks.map((on, i) => [String(i + 1), on])),
      });
    },
    renameInput(oldName, newName) {
      const input = fake.inputs.find((i) => i.name === oldName)!;
      input.name = newName;
      fake.micNames = fake.micNames.map((name) => (name === oldName ? newName : name));
      for (const scene of [...fake.scenes, ...fake.groups]) for (const item of scene.items) if (item.sourceUuid === input.uuid) item.sourceName = newName;
      broadcast("InputNameChanged", { inputUuid: input.uuid, oldInputName: oldName, inputName: newName });
    },
    sendMeters(inputName, peak) {
      const input = fake.inputs.find((i) => i.name === inputName)!;
      // For each channel: average, peak, peak before the slider. A muted input has only the last.
      const heard = input.muted || input.pushToTalk ? 0 : peak * (input.volumeMul ?? 1);
      broadcast("InputVolumeMeters", {
        inputs: [
          {
            inputName,
            inputUuid: input.uuid,
            inputLevelsMul: [
              [heard / 2, heard, peak],
              [heard / 2, heard, peak],
            ],
          },
        ],
      });
    },
    addBrowserSource(sceneName, inputName, url) {
      const input =
        fake.inputs.find((i) => i.name === inputName) ?? createInput({ name: inputName, kind: "browser_source", settings: { url, width: 1920, height: 1080 } });
      addItem(sceneBy({ sceneName })!, input, true);
    },
    addSource(sceneName, sourceName, kind = "image_source") {
      const source = fake.inputs.find((i) => i.name === sourceName) ?? fake.scenes.find((s) => s.name === sourceName);
      addItem(sceneBy({ sceneName })!, source ?? createInput({ name: sourceName, kind, settings: {} }), true);
    },
    removeSceneItem(sceneName, sourceName) {
      const scene = sceneBy({ sceneName })!;
      const item = scene.items.find((i) => i.sourceName === sourceName)!;
      scene.items = scene.items.filter((i) => i !== item);
      broadcast("SceneItemRemoved", {
        sceneName: scene.name,
        sceneUuid: scene.uuid,
        sourceName: item.sourceName,
        sourceUuid: item.sourceUuid,
        sceneItemId: item.sceneItemId,
      });
      dropIfUnused(item.sourceUuid);
    },
    setItemShown(sceneName, sourceName, shown) {
      const scene = sceneBy({ sceneName }) ?? fake.groups.find((g) => g.name === sceneName)!;
      const item = scene.items.find((i) => i.sourceName === sourceName)!;
      item.enabled = shown;
      broadcast("SceneItemEnableStateChanged", {
        sceneName: scene.name,
        sceneUuid: scene.uuid,
        sceneItemId: item.sceneItemId,
        sceneItemEnabled: shown,
      });
    },
    setStreaming(active) {
      fake.stream.outputActive = active;
      broadcast("StreamStateChanged", { outputActive: active, outputState: active ? "OBS_WEBSOCKET_OUTPUT_STARTED" : "OBS_WEBSOCKET_OUTPUT_STOPPED" });
    },
    setRecording(active) {
      fake.record.outputActive = active;
      if (active) fake.record.chapters = [];
      broadcast("RecordStateChanged", {
        outputActive: active,
        outputState: active ? "OBS_WEBSOCKET_OUTPUT_STARTED" : "OBS_WEBSOCKET_OUTPUT_STOPPED",
        outputPath: active ? null : "C:\\Videos\\fake.mkv",
      });
    },
    startCollectionChange() {
      broadcast("CurrentSceneCollectionChanging", { sceneCollectionName: fake.sceneCollection });
      // What clients send once they have been told is refused; what was on its way is answered.
      const mine = ++turn;
      later(() => {
        if (mine === turn) changing = true;
      });
      for (const scene of fake.scenes) {
        for (const item of scene.items)
          broadcast("SceneItemRemoved", { sceneName: scene.name, sceneUuid: scene.uuid, sourceName: item.sourceName, sourceUuid: item.sourceUuid });
        broadcast("SceneRemoved", { sceneName: scene.name, sceneUuid: scene.uuid, isGroup: false });
      }
    },
    openProfile(name, parameters) {
      fake.profile = name;
      fake.profileParameters = parameters;
      broadcast("CurrentProfileChanged", { profileName: name });
    },
    refuseNotReady(on) {
      turn++;
      changing = on;
    },
    endCollectionChange(name, scenes, silent = false) {
      fake.scenes = scenes;
      fake.sceneCollection = name;
      fake.programSceneUuid = scenes[0]!.uuid;
      for (const scene of scenes) broadcast("SceneCreated", { sceneName: scene.name, sceneUuid: scene.uuid, isGroup: false });
      broadcast("CurrentProgramSceneChanged", { sceneName: scenes[0]!.name, sceneUuid: scenes[0]!.uuid });
      turn++;
      changing = false;
      if (!silent) broadcast("CurrentSceneCollectionChanged", { sceneCollectionName: name });
    },
    quit() {
      broadcast("ExitStarted", {});
      // The event goes out before the socket closes, as in OBS: closing at once would drop it unsent.
      fake.running = false;
      // Opened again, it is in the middle of nothing.
      turn++;
      changing = false;
      later(() => {
        for (const client of clients) closeClient(client, 1001, "");
      });
    },
    launch() {
      fake.running = true;
    },
    drop() {
      for (const client of clients) closeClient(client, 1001, "");
    },
    kick() {
      for (const client of clients) closeClient(client, CloseCode.SessionInvalidated, "kicked");
    },
  };

  function sceneBy(d: ObsData): FakeScene | undefined {
    return typeof d.sceneUuid === "string" ? fake.scenes.find((s) => s.uuid === d.sceneUuid) : fake.scenes.find((s) => s.name === d.sceneName);
  }
  /** For the requests obs-websocket says work on "Scenes and Groups". */
  function sceneOrGroupBy(d: ObsData): FakeScene | undefined {
    return sceneBy(d) ?? (typeof d.sceneUuid === "string" ? fake.groups.find((g) => g.uuid === d.sceneUuid) : fake.groups.find((g) => g.name === d.sceneName));
  }
  /** "Scenes only" requests given a group: obs-websocket refuses them (InvalidResourceType). */
  const groupRefused = (d: ObsData): Answer | null =>
    !sceneBy(d) && sceneOrGroupBy(d) ? { ok: false, code: 602, comment: "The specified source is a group, not a scene." } : null;
  function inputBy(d: ObsData): FakeInput | undefined {
    return typeof d.inputUuid === "string" ? fake.inputs.find((i) => i.uuid === d.inputUuid) : fake.inputs.find((i) => i.name === d.inputName);
  }

  /** OBS makes a source, and says so (InputCreated). */
  function createInput(of: { name: string; kind: string; settings: ObsData }): FakeInput {
    const input: FakeInput = { ...of, uuid: fakeUuid(), muted: false, active: false };
    fake.inputs.push(input);
    broadcast("InputCreated", {
      inputName: input.name,
      inputUuid: input.uuid,
      inputKind: input.kind,
      unversionedInputKind: input.kind.replace(/_v\d+$/, ""),
      inputSettings: input.settings ?? {},
    });
    return input;
  }

  /** OBS puts a new item on top of the scene, and says so (SceneItemCreated). */
  function addItem(scene: FakeScene, input: { name: string; uuid: string }, enabled: boolean): number {
    const sceneItemId = Math.max(0, ...scene.items.map((i) => i.sceneItemId)) + 1;
    scene.items.push({ sceneItemId, sourceName: input.name, sourceUuid: input.uuid, enabled });
    broadcast("SceneItemCreated", {
      sceneName: scene.name,
      sceneUuid: scene.uuid,
      sourceName: input.name,
      sourceUuid: input.uuid,
      sceneItemId,
      sceneItemIndex: scene.items.length - 1,
    });
    return sceneItemId;
  }

  function closeClient(client: Client, code: number, reason: string): void {
    if (client.closed) return;
    client.closed = true;
    clients.delete(client);
    later(() => client.handlers.close({ code, reason, failure: null }));
  }

  function send(client: Client, op: number, d: ObsData): void {
    if (client.closed) return;
    const text = JSON.stringify({ op, d });
    later(() => {
      if (!client.closed) client.handlers.message(text);
    });
  }

  /**
   * As OBS does: a source taken out of its last scene is deleted with it (seen in a real OBS on 2026-12-21,
   * where RemoveInput then said it could not find it). The global audio sources belong to OBS's audio
   * settings, not to a scene, and stay. A scene used as a source is a scene, not an input, and stays.
   */
  /** Sources deleted with RemoveInput, by UUID: scenes that weren't on air may still have them. */
  const deleted = new Set<string>();
  function dropIfUnused(sourceUuid: string): void {
    const input = fake.inputs.find((i) => i.uuid === sourceUuid);
    if (!input || GLOBAL_AUDIO.has(input.name)) return;
    if ([...fake.scenes, ...fake.groups].some((s) => s.items.some((i) => i.sourceUuid === sourceUuid))) return;
    fake.inputs = fake.inputs.filter((i) => i !== input);
    broadcast("InputRemoved", { inputName: input.name, inputUuid: input.uuid });
  }

  function broadcast(eventType: string, eventData: ObsData): void {
    const category = EVENT_CATEGORY[eventType] ?? EventSubscription.General;
    for (const client of clients) {
      if (client.identified && (client.subscriptions & category) !== 0) send(client, OpCode.Event, { eventType, eventIntent: category, eventData });
    }
  }

  /** obs-websocket 5.5 or later (CreateRecordChapter). */
  const atLeast55 = (): boolean => {
    const [major = 0, minor = 0] = fake.webSocketVersion.split(".").map(Number);
    return major > 5 || (major === 5 && minor >= 5);
  };

  const notFound = (what: string): Answer => ({ ok: false, code: 600, comment: `No ${what} was found.` });

  function handle(requestType: string, d: ObsData): Answer {
    fake.requests.push(requestType);
    if (changing) return { ok: false, code: 207, comment: "The server is not ready to handle the request." };
    if (fake.failing.has(requestType)) return { ok: false, code: 205, comment: "The request failed." };
    switch (requestType) {
      case "GetVersion":
        return {
          ok: true,
          data: {
            obsVersion: fake.obsVersion,
            obsWebSocketVersion: fake.webSocketVersion,
            rpcVersion: 1,
            availableRequests: [],
            platform: "windows",
            platformDescription: "Windows 11",
          },
        };
      case "GetSceneList": {
        const program = fake.scenes.find((s) => s.uuid === fake.programSceneUuid);
        // Bottom of OBS's list first, as obs-websocket returns it.
        const n = fake.scenes.length;
        const list = fake.scenes.map((s, i) => ({ sceneIndex: n - i - 1, sceneName: s.name, sceneUuid: s.uuid })).reverse();
        return {
          ok: true,
          data: {
            currentProgramSceneName: program?.name ?? null,
            currentProgramSceneUuid: program?.uuid ?? null,
            currentPreviewSceneName: null,
            currentPreviewSceneUuid: null,
            scenes: list,
          },
        };
      }
      case "SetCurrentProgramScene": {
        const scene = sceneBy(d);
        if (!scene) return notFound("scene");
        fake.switchScene(scene.name);
        return { ok: true };
      }
      case "GetSceneItemId": {
        const item = sceneBy(d)?.items.find((i) => i.sourceName === d.sourceName);
        return item ? { ok: true, data: { sceneItemId: item.sceneItemId } } : notFound("scene item");
      }
      case "GetSceneItemList":
      case "GetGroupSceneItemList": {
        const named = (g: FakeScene): boolean => (typeof d.sceneUuid === "string" ? g.uuid === d.sceneUuid : g.name === d.sceneName);
        const scene = requestType === "GetSceneItemList" ? sceneBy(d) : fake.groups.find(named);
        if (!scene) return notFound(requestType === "GetSceneItemList" ? "scene" : "group");
        return {
          ok: true,
          data: {
            sceneItems: scene.items.map(({ locked, transform, ...i }, n) => ({
              ...i,
              sceneItemEnabled: i.enabled,
              sceneItemLocked: locked === true,
              sceneItemTransform: { ...NEW_ITEM, ...transform },
              sceneItemIndex: n,
              isGroup: fake.groups.some((g) => g.uuid === i.sourceUuid),
            })),
          },
        };
      }
      // ---- Building (managed sources, ../obs-sources). Names of inputs and scenes share one namespace, as in OBS.
      case "GetSceneCollectionList":
        return { ok: true, data: { currentSceneCollectionName: fake.sceneCollection, sceneCollections: [fake.sceneCollection] } };
      case "GetVideoSettings":
        return {
          ok: true,
          data: {
            baseWidth: fake.canvas.width,
            baseHeight: fake.canvas.height,
            outputWidth: fake.canvas.width,
            outputHeight: fake.canvas.height,
            fpsNumerator: 60,
            fpsDenominator: 1,
          },
        };
      case "CreateInput": {
        const scene = sceneBy(d);
        if (!scene) return notFound("scene");
        const name = String(d.inputName);
        const held = fake.scenes.some((s) => s.name === name || s.items.some((i) => i.sourceName === name));
        if (fake.inputs.some((i) => i.name === name) || held) return { ok: false, code: 601, comment: "A source already exists by that input name." };
        const input = createInput({ name, kind: String(d.inputKind), settings: { ...((d.inputSettings as ObsData | undefined) ?? {}) } });
        return { ok: true, data: { inputUuid: input.uuid, sceneItemId: addItem(scene, input, d.sceneItemEnabled !== false) } };
      }
      case "CreateScene": {
        const name = String(d.sceneName);
        if (fake.inputs.some((i) => i.name === name) || fake.scenes.some((s) => s.name === name))
          return { ok: false, code: 601, comment: "A source already exists by that scene name." };
        // OBS puts a new scene at the bottom of its list.
        const scene = makeScene(name);
        fake.scenes.push(scene);
        broadcast("SceneCreated", { sceneName: scene.name, sceneUuid: scene.uuid, isGroup: false });
        return { ok: true, data: { sceneUuid: scene.uuid } };
      }
      case "RemoveScene": {
        const scene = sceneBy(d);
        if (!scene) return notFound("scene");
        fake.removeScene(scene.name);
        for (const item of scene.items) dropIfUnused(item.sourceUuid);
        return { ok: true };
      }
      case "GetInputKindList":
        return { ok: true, data: { inputKinds: d.unversioned === true ? fake.inputKinds.map((k) => k.replace(/_v\d+$/, "")) : [...fake.inputKinds] } };
      case "GetInputDefaultSettings":
        return { ok: true, data: { defaultInputSettings: { ...(fake.defaultSettings[String(d.inputKind)] ?? {}) } } };
      case "GetInputPropertiesListPropertyItems": {
        const input = inputBy(d);
        if (!input) return notFound("input");
        const items = fake.deviceLists[input.kind.replace(/_v\d+$/, "")]?.[String(d.propertyName)];
        if (!items) return { ok: false, code: 600, comment: "Unable to find a property by that name." };
        return { ok: true, data: { propertyItems: items.map((i) => ({ ...i })) } };
      }
      case "GetSceneTransitionList": {
        const current = fake.transitions.find((t) => t.name === fake.transition.name);
        return {
          ok: true,
          data: {
            currentSceneTransitionName: current?.name ?? null,
            currentSceneTransitionUuid: null,
            currentSceneTransitionKind: current?.kind ?? null,
            transitions: fake.transitions.map((t) => ({
              transitionName: t.name,
              transitionUuid: null,
              transitionKind: t.kind,
              transitionFixed: t.fixed,
              transitionConfigurable: !t.fixed,
            })),
          },
        };
      }
      case "GetCurrentSceneTransition": {
        const current = fake.transitions.find((t) => t.name === fake.transition.name);
        if (!current) return notFound("transition");
        return {
          ok: true,
          data: {
            transitionName: current.name,
            transitionUuid: null,
            transitionKind: current.kind,
            transitionFixed: current.fixed,
            transitionDuration: current.fixed ? null : fake.transition.durationMs,
            transitionConfigurable: !current.fixed,
            transitionSettings: null,
          },
        };
      }
      case "SetCurrentSceneTransition": {
        const found = fake.transitions.find((t) => t.name === d.transitionName);
        if (!found) return notFound("transition");
        fake.transition = { ...fake.transition, name: found.name };
        return { ok: true };
      }
      case "SetCurrentSceneTransitionDuration": {
        const ms = Number(d.transitionDuration);
        if (!Number.isFinite(ms) || ms < 50 || ms > 20_000) return { ok: false, code: 402, comment: "The duration is out of range." };
        fake.transition = { ...fake.transition, durationMs: ms };
        return { ok: true };
      }
      case "CreateSceneItem": {
        const refused = groupRefused(d);
        if (refused) return refused;
        const scene = sceneBy(d);
        const named = (x: { name: string; uuid: string }): boolean => (typeof d.sourceUuid === "string" ? x.uuid === d.sourceUuid : x.name === d.sourceName);
        // A scene can be a source in another scene (nested), as in OBS.
        const source = fake.inputs.find(named) ?? fake.scenes.find(named);
        if (!scene || !source) return notFound(scene ? "source" : "scene");
        return { ok: true, data: { sceneItemId: addItem(scene, source, d.sceneItemEnabled !== false) } };
      }
      case "GetInputSettings": {
        const input = inputBy(d);
        return input ? { ok: true, data: { inputKind: input.kind, inputSettings: { ...input.settings } } } : notFound("input");
      }
      case "SetInputSettings": {
        const input = inputBy(d);
        if (!input) return notFound("input");
        const next = (d.inputSettings as ObsData | undefined) ?? {};
        input.settings = d.overlay === false ? { ...next } : { ...input.settings, ...next };
        broadcast("InputSettingsChanged", { inputName: input.name, inputUuid: input.uuid, inputSettings: { ...input.settings } });
        return { ok: true };
      }
      case "SetInputName": {
        const input = inputBy(d);
        if (!input) return notFound("input");
        const name = String(d.newInputName);
        if (fake.inputs.some((i) => i !== input && i.name === name) || fake.scenes.some((s) => s.name === name))
          return { ok: false, code: 601, comment: "A source already exists by that new input name." };
        const old = input.name;
        input.name = name;
        for (const scene of [...fake.scenes, ...fake.groups]) for (const item of scene.items) if (item.sourceUuid === input.uuid) item.sourceName = name;
        broadcast("InputNameChanged", { inputUuid: input.uuid, oldInputName: old, inputName: name });
        return { ok: true };
      }
      case "PressInputPropertiesButton": {
        const input = inputBy(d);
        if (!input) return notFound("input");
        (input.pressed ??= []).push(String(d.propertyName));
        return { ok: true };
      }
      case "RemoveInput": {
        const input = inputBy(d);
        if (!input) return notFound("input");
        fake.inputs = fake.inputs.filter((i) => i !== input);
        deleted.add(input.uuid);
        // OBS takes its items out of a scene only as that scene is drawn, whatever protocol.md says (seen in OBS 33.0.3): the ones
        // that aren't on air keep theirs until they are, and its name stays taken. protocol.md does not say whether SceneItemRemoved is
        // sent, so only InputRemoved is.
        for (const scene of [...fake.scenes, ...fake.groups])
          if (scene.uuid === fake.programSceneUuid || fake.groups.includes(scene)) scene.items = scene.items.filter((i) => i.sourceUuid !== input.uuid);
        broadcast("InputRemoved", { inputName: input.name, inputUuid: input.uuid });
        return { ok: true };
      }
      case "SetSceneItemTransform":
      case "SetSceneItemIndex":
      case "SetSceneItemLocked": {
        const scene = sceneOrGroupBy(d);
        const item = scene?.items.find((i) => i.sceneItemId === d.sceneItemId);
        if (!scene || !item) return notFound("scene item");
        if (requestType === "SetSceneItemTransform")
          // OBS says no to these, though it gives them itself for an item that has no box (seen with OBS 33.0.3).
          for (const side of ["boundsWidth", "boundsHeight"]) {
            const size = (d.sceneItemTransform as ObsData)[side];
            if (typeof size === "number" && size < 1)
              return { ok: false, code: 402, comment: `The field value of \`${side}\` is below the minimum of \`1.000000\`` };
          }
        if (requestType === "SetSceneItemTransform") item.transform = { ...item.transform, ...(d.sceneItemTransform as ObsData) };
        if (requestType === "SetSceneItemLocked") item.locked = d.sceneItemLocked === true;
        if (requestType === "SetSceneItemIndex") {
          scene.items = scene.items.filter((i) => i !== item);
          scene.items.splice(Math.min(Number(d.sceneItemIndex), scene.items.length), 0, item);
        }
        return { ok: true };
      }
      case "SetSceneItemEnabled": {
        const scene = sceneOrGroupBy(d);
        const item = scene?.items.find((i) => i.sceneItemId === d.sceneItemId);
        if (!scene || !item) return notFound("scene item");
        item.enabled = d.sceneItemEnabled === true;
        broadcast("SceneItemEnableStateChanged", {
          sceneName: scene.name,
          sceneUuid: scene.uuid,
          sceneItemId: item.sceneItemId,
          sceneItemEnabled: item.enabled,
        });
        return { ok: true };
      }
      case "RemoveSceneItem": {
        const refused = groupRefused(d);
        if (refused) return refused;
        const scene = sceneBy(d);
        const at = scene ? scene.items.findIndex((i) => i.sceneItemId === d.sceneItemId) : -1;
        if (!scene || at < 0) return notFound("scene item");
        const [gone] = scene.items.splice(at, 1);
        broadcast("SceneItemRemoved", {
          sceneName: scene.name,
          sceneUuid: scene.uuid,
          sourceName: gone!.sourceName,
          sourceUuid: gone!.sourceUuid,
          sceneItemId: gone!.sceneItemId,
        });
        dropIfUnused(gone!.sourceUuid);
        return { ok: true };
      }
      case "GetInputList":
        return {
          ok: true,
          data: {
            inputs: fake.inputs.map((i) => ({ inputName: i.name, inputUuid: i.uuid, inputKind: i.kind, unversionedInputKind: i.kind.replace(/_v\d+$/, "") })),
          },
        };
      case "GetSpecialInputs":
        return {
          ok: true,
          data: {
            desktop1: fake.inputs.find((i) => i.kind === "wasapi_output_capture")?.name ?? null,
            desktop2: null,
            ...Object.fromEntries([0, 1, 2, 3].map((n) => [`mic${n + 1}`, fake.micNames[n] ?? null])),
          },
        };
      case "GetInputMute": {
        const input = inputBy(d);
        return input ? { ok: true, data: { inputMuted: input.muted } } : notFound("input");
      }
      case "SetInputMute":
      case "ToggleInputMute": {
        const input = inputBy(d);
        if (!input) return notFound("input");
        fake.setMuted(input.name, requestType === "ToggleInputMute" ? !input.muted : d.inputMuted === true);
        return { ok: true, data: requestType === "ToggleInputMute" ? { inputMuted: input.muted } : undefined };
      }
      case "GetSourceActive": {
        const input = fake.inputs.find((i) => i.uuid === d.sourceUuid || i.name === d.sourceName);
        return input ? { ok: true, data: { videoActive: input.active, videoShowing: input.active } } : notFound("source");
      }
      case "GetStats":
        return { ok: true, data: { ...fake.stats, webSocketSessionIncomingMessages: 1, webSocketSessionOutgoingMessages: 1 } };
      case "GetStreamStatus":
        return { ok: true, data: { ...fake.stream, outputTimecode: "00:00:00.000" } };
      case "StartStream":
      case "StopStream": {
        const start = requestType === "StartStream";
        if (fake.stream.outputActive === start)
          return { ok: false, code: start ? 500 : 501, comment: start ? "The output is already running." : "The output is not running." };
        if (fake.stream.onRequest === "nothing") return { ok: true };
        const works = fake.stream.onRequest === "works";
        later(() => {
          broadcast("StreamStateChanged", { outputActive: false, outputState: `OBS_WEBSOCKET_OUTPUT_${start ? "STARTING" : "STOPPING"}` });
          later(() =>
            works ? fake.setStreaming(start) : broadcast("StreamStateChanged", { outputActive: false, outputState: "OBS_WEBSOCKET_OUTPUT_STOPPED" }),
          );
        });
        return { ok: true };
      }
      case "GetRecordStatus":
        return {
          ok: true,
          data: {
            outputActive: fake.record.outputActive,
            outputPaused: fake.record.outputPaused,
            outputDuration: fake.record.outputDuration,
            outputTimecode: "00:00:00.000",
            outputBytes: 0,
          },
        };
      // ---- Recording, replay buffer, filters, volume and media (decision record 38).
      case "StartRecord":
        if (fake.record.outputActive) return { ok: false, code: 500, comment: "The output is already running." };
        if (fake.record.startFails) return { ok: false, code: 702, comment: fake.record.startFails };
        fake.setRecording(true);
        return { ok: true };
      case "StopRecord":
        if (!fake.record.outputActive) return { ok: false, code: 501, comment: "The output is not running." };
        fake.setRecording(false);
        return { ok: true, data: { outputPath: "C:\\Videos\\fake.mkv" } };
      case "CreateRecordChapter": {
        if (!atLeast55()) return { ok: false, code: 204, comment: "Your request type is not valid." };
        if (!fake.record.outputActive) return { ok: false, code: 501, comment: "The output is not running." };
        if (fake.record.format !== "hybrid-mp4") return { ok: false, code: 702, comment: "The current recording format does not support chapters." };
        fake.record.chapters.push(typeof d.chapterName === "string" ? d.chapterName : "");
        return { ok: true };
      }
      case "GetReplayBufferStatus":
        return { ok: true, data: { outputActive: fake.replayBuffer.active } };
      case "SaveReplayBuffer": {
        if (!fake.replayBuffer.active) return { ok: false, code: 501, comment: "The replay buffer is not active." };
        const saved = fake.replayBuffer.nextPath;
        fake.replayBuffer.lastPath = saved;
        // OBS answers first and says the file is written a moment later.
        if (fake.replayBuffer.sendsSavedEvent) later(() => later(() => broadcast("ReplayBufferSaved", { savedReplayPath: saved })));
        return { ok: true };
      }
      case "GetLastReplayBufferReplay":
        if (!fake.replayBuffer.active) return { ok: false, code: 501, comment: "The replay buffer is not active." };
        return { ok: true, data: { savedReplayPath: fake.replayBuffer.lastPath ?? "" } };
      case "GetGroupList":
        return { ok: true, data: { groups: fake.groups.map((g) => g.name) } };
      case "GetSourceFilterList": {
        const input = [...fake.inputs, ...fake.scenes, ...fake.groups].find((i) =>
          typeof d.sourceUuid === "string" ? i.uuid === d.sourceUuid : i.name === d.sourceName,
        );
        if (!input) return notFound("source");
        return {
          ok: true,
          data: {
            filters: (input.filters ?? []).map((f, n) => ({
              filterName: f.name,
              filterKind: f.kind,
              filterEnabled: f.enabled,
              filterIndex: n,
              filterSettings: { ...(f.settings ?? {}) },
            })),
          },
        };
      }
      case "CreateSourceFilter": {
        const input = fake.inputs.find((i) => (typeof d.sourceUuid === "string" ? i.uuid === d.sourceUuid : i.name === d.sourceName));
        if (!input) return notFound("source");
        const name = String(d.filterName);
        if ((input.filters ?? []).some((f) => f.name === name)) return { ok: false, code: 601, comment: "A filter already exists by that name." };
        (input.filters ??= []).push({ name, kind: String(d.filterKind), enabled: true, settings: { ...((d.filterSettings as ObsData | undefined) ?? {}) } });
        broadcast("SourceFilterCreated", { sourceName: input.name, filterName: name, filterKind: String(d.filterKind), filterIndex: input.filters.length - 1 });
        return { ok: true };
      }
      case "SetSourceFilterEnabled": {
        const input = [...fake.inputs, ...fake.scenes, ...fake.groups].find((i) =>
          typeof d.sourceUuid === "string" ? i.uuid === d.sourceUuid : i.name === d.sourceName,
        );
        const filter = input?.filters?.find((f) => f.name === d.filterName);
        if (!input || !filter) return notFound(input ? "filter" : "source");
        filter.enabled = d.filterEnabled === true;
        broadcast("SourceFilterEnableStateChanged", { sourceName: input.name, filterName: filter.name, filterEnabled: filter.enabled });
        return { ok: true };
      }
      case "GetInputVolume": {
        const input = inputBy(d);
        if (!input) return notFound("input");
        const mul = input.volumeMul ?? 1;
        return { ok: true, data: { inputVolumeMul: mul, inputVolumeDb: mul > 0 ? 20 * Math.log10(mul) : -100 } };
      }
      case "SetInputVolume": {
        const input = inputBy(d);
        if (!input) return notFound("input");
        const mul = typeof d.inputVolumeMul === "number" ? d.inputVolumeMul : typeof d.inputVolumeDb === "number" ? 10 ** (d.inputVolumeDb / 20) : NaN;
        if (!Number.isFinite(mul) || mul < 0 || mul > 20) return { ok: false, code: 402, comment: "The volume is out of range." };
        input.volumeMul = mul;
        broadcast("InputVolumeChanged", {
          inputName: input.name,
          inputUuid: input.uuid,
          inputVolumeMul: mul,
          inputVolumeDb: mul > 0 ? 20 * Math.log10(mul) : -100,
        });
        return { ok: true };
      }
      case "GetInputAudioTracks": {
        const input = inputBy(d);
        if (!input) return notFound("input");
        const tracks = input.audioTracks ?? [true, true, true, true, true, true];
        return { ok: true, data: { inputAudioTracks: Object.fromEntries(tracks.map((on, i) => [String(i + 1), on])) } };
      }
      case "SetInputAudioTracks": {
        // As obs-websocket: only the tracks named change; a value that is not true or false refuses the whole request.
        const input = inputBy(d);
        if (!input) return notFound("input");
        const asked = d.inputAudioTracks;
        if (typeof asked !== "object" || asked === null || Array.isArray(asked)) return { ok: false, code: 401, comment: "inputAudioTracks is not an object." };
        const tracks = [...(input.audioTracks ?? [true, true, true, true, true, true])];
        for (let i = 0; i < tracks.length; i++) {
          const value = (asked as ObsData)[String(i + 1)];
          if (value === undefined) continue;
          if (typeof value !== "boolean") return { ok: false, code: 401, comment: "The value of one of your tracks is not a boolean." };
          tracks[i] = value;
        }
        input.audioTracks = tracks;
        broadcast("InputAudioTracksChanged", {
          inputName: input.name,
          inputUuid: input.uuid,
          inputAudioTracks: Object.fromEntries(tracks.map((on, i) => [String(i + 1), on])),
        });
        return { ok: true };
      }
      case "GetInputAudioSyncOffset": {
        const input = inputBy(d);
        return input ? { ok: true, data: { inputAudioSyncOffset: input.syncOffsetMs ?? 0 } } : notFound("input");
      }
      case "SetInputAudioSyncOffset": {
        const input = inputBy(d);
        if (!input) return notFound("input");
        const ms = Number(d.inputAudioSyncOffset);
        if (!Number.isInteger(ms) || ms < -950 || ms > 20_000) return { ok: false, code: 402, comment: "The offset is out of range." };
        input.syncOffsetMs = ms;
        broadcast("InputAudioSyncOffsetChanged", { inputName: input.name, inputUuid: input.uuid, inputAudioSyncOffset: ms });
        return { ok: true };
      }
      case "GetProfileParameter": {
        // OBS's profile settings (basic.ini), as "Category/Name"; null when not set, as obs-websocket answers.
        const key = `${String(d.parameterCategory)}/${String(d.parameterName)}`;
        return { ok: true, data: { parameterValue: fake.profileParameters[key] ?? null, defaultParameterValue: null } };
      }
      case "SetProfileParameter": {
        // As obs-websocket: null takes the value out, and is refused when there is none; anything but text is refused.
        const key = `${String(d.parameterCategory)}/${String(d.parameterName)}`;
        if (d.parameterValue == null) {
          if (!(key in fake.profileParameters)) return { ok: false, code: 600, comment: "There are no existing instances of that profile parameter." };
          delete fake.profileParameters[key];
        } else if (typeof d.parameterValue !== "string") return { ok: false, code: 401, comment: "The field `parameterValue` must be a string." };
        else fake.profileParameters[key] = d.parameterValue;
        return { ok: true };
      }
      case "GetProfileList":
        return { ok: true, data: { currentProfileName: fake.profile, profiles: [fake.profile] } };
      case "GetStreamServiceSettings":
        return { ok: true, data: { streamServiceType: fake.streamService.type, streamServiceSettings: fake.streamService.settings } };
      case "GetInputAudioMonitorType": {
        const input = inputBy(d);
        return input ? { ok: true, data: { monitorType: input.monitorType ?? "OBS_MONITORING_TYPE_NONE" } } : notFound("input");
      }
      case "SetInputAudioMonitorType": {
        const input = inputBy(d);
        if (!input) return notFound("input");
        input.monitorType = String(d.monitorType);
        broadcast("InputAudioMonitorTypeChanged", { inputName: input.name, inputUuid: input.uuid, monitorType: input.monitorType });
        return { ok: true };
      }
      case "TriggerMediaInputAction": {
        const input = inputBy(d);
        if (!input) return notFound("input");
        if (input.kind !== "ffmpeg_source" && input.kind !== "vlc_source")
          return { ok: false, code: 605, comment: "The specified input does not support media." };
        (input.mediaActions ??= []).push(String(d.mediaAction));
        return { ok: true };
      }
      default:
        return { ok: false, code: 204, comment: "Your request type is not valid." };
    }
  }

  function onFrame(client: Client, text: string): void {
    fake.received.push(text);
    const { op, d } = JSON.parse(text) as { op: number; d: ObsData };
    if (op === OpCode.Identify) {
      if (client.identified) return closeClient(client, CloseCode.AlreadyIdentified, "");
      if (d.rpcVersion !== 1) return closeClient(client, CloseCode.UnsupportedRpcVersion, "");
      if (fake.password !== null && d.authentication !== rightAnswer(fake.password)) {
        return closeClient(client, CloseCode.AuthenticationFailed, "Authentication failed.");
      }
      client.identified = true;
      client.subscriptions = typeof d.eventSubscriptions === "number" ? d.eventSubscriptions : 2047;
      return send(client, OpCode.Identified, { negotiatedRpcVersion: 1 });
    }
    if (!client.identified) return closeClient(client, CloseCode.NotIdentified, "");
    if (op === OpCode.Reidentify) {
      if (typeof d.eventSubscriptions === "number") client.subscriptions = d.eventSubscriptions;
      return send(client, OpCode.Identified, { negotiatedRpcVersion: 1 });
    }
    if (op === OpCode.Request) {
      const answer = handle(String(d.requestType), (d.requestData as ObsData | undefined) ?? {});
      return send(client, OpCode.RequestResponse, {
        requestType: d.requestType,
        requestId: d.requestId,
        requestStatus: answer.ok ? { result: true, code: 100 } : { result: false, code: answer.code, comment: answer.comment },
        ...(answer.ok && answer.data ? { responseData: answer.data } : {}),
      });
    }
    if (op === OpCode.RequestBatch) {
      const results = ((d.requests as ObsData[] | undefined) ?? []).map((r) => {
        const answer = handle(String(r.requestType), (r.requestData as ObsData | undefined) ?? {});
        return {
          requestType: r.requestType,
          requestStatus: answer.ok ? { result: true, code: 100 } : { result: false, code: answer.code, comment: answer.comment },
          ...(answer.ok && answer.data ? { responseData: answer.data } : {}),
        };
      });
      return send(client, OpCode.RequestBatchResponse, { requestId: d.requestId, results });
    }
    closeClient(client, CloseCode.UnknownOpCode, "");
  }

  function connect(url: string, handlers: SocketHandlers): ReturnType<ObsSocketFactory> {
    fake.connectionAttempts++;
    const port = Number(new URL(url).port);
    const client: Client = { handlers, identified: false, subscriptions: 0, closed: false };
    if (fake.portHeldBy === "other" && port === fake.port) {
      client.closed = true;
      later(() => handlers.close({ code: 1006, reason: "", failure: "not-obs" }));
    } else if (!fake.running || port !== fake.port) {
      client.closed = true;
      later(() => handlers.close({ code: 1006, reason: "", failure: "refused" }));
    } else {
      clients.add(client);
      later(() => {
        if (client.closed) return;
        handlers.open();
        const hello: ObsData = { obsStudioVersion: fake.obsVersion, obsWebSocketVersion: fake.webSocketVersion, rpcVersion: 1 };
        if (fake.password !== null) hello.authentication = { challenge: CHALLENGE, salt: SALT };
        send(client, OpCode.Hello, hello);
      });
    }
    return {
      send(text) {
        if (!client.closed) later(() => onFrame(client, text));
      },
      close(code = 1000, reason = "") {
        closeClient(client, code, reason);
      },
    };
  }

  return fake;
}

// ------------------------------------------------------------ fake time

export interface FakeTime {
  clock: Clock;
  schedule: Schedule;
  /** Moves time forward, running each due timer in order and letting its async work settle. */
  advance(ms: number): Promise<void>;
  /** Lets pending promise work settle without moving time. */
  settle(): Promise<void>;
  /** The PC sleeps: time goes by and no timer runs until time is moved on. */
  sleep(ms: number): void;
}

export function createFakeTime(start = Date.UTC(2026, 11, 17, 12)): FakeTime {
  let now = start;
  let order = 0;
  const timers = new Set<{ at: number; order: number; run: () => void }>();
  const settle = async (): Promise<void> => {
    for (let i = 0; i < 20; i++) await new Promise<void>((resolve) => setImmediate(resolve));
  };
  return {
    clock: { now: () => new Date(now) },
    schedule(run, ms) {
      const timer = { at: now + ms, order: order++, run };
      timers.add(timer);
      return () => void timers.delete(timer);
    },
    async advance(ms) {
      const end = now + ms;
      await settle();
      for (;;) {
        const due = [...timers].filter((t) => t.at <= end).sort((a, b) => a.at - b.at || a.order - b.order)[0];
        if (!due) break;
        timers.delete(due);
        now = Math.max(now, due.at);
        due.run();
        await settle();
      }
      now = end;
      await settle();
    },
    settle,
    sleep: (ms) => void (now += ms),
  };
}
