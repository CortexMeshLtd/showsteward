/**
 * createObs: the OBS connection (task 3.1), health (3.5) and control (3.6).
 *
 * Finds OBS's WebSocket settings, connects with nothing typed on a default install, keeps
 * reconnecting with backoff while OBS is closed, checks the version (record 21), diagnoses each
 * failure in plain words with a fix, polls OBS's health, keeps the scene list and the scene on
 * air in step with OBS, and switches scenes, shows and hides sources, and mutes inputs.
 *
 * Seams for later tasks: `call` and `onEvent` let managed sources (3.3), the registry (3.4) and
 * OBS building (3.7) use the same connection. This module only reads OBS's files; switching OBS's
 * server on by file (3.2), when the streamer asks, is in ../obs-setup.
 */
import type { HealthStatus } from "../diagnostics/index.js";
import { systemSchedule, type Clock, type Logger, type Schedule, type SecretStore } from "../ports/index.js";
import type { Settings } from "../settings/index.js";
import { OBS_PASSWORD_SECRET, obsArea, type ObsSettings } from "./area.js";
import {
  connectObs,
  ObsClosedError,
  ObsConnectError,
  ObsPausedError,
  ObsRequestError,
  ObsTimeoutError,
  type BatchResult,
  type ObsData,
  type ObsSession,
} from "./client.js";
import { diagnose, judgeObsVersion, OBS_32_WARNING, tooOldProblem, type ObsProblem, type PasswordSource } from "./diagnosis.js";
import { discoverObsServer, type ObsConfigFiles, type ObsInstallKind, type ObsLocations } from "./discovery.js";
import { createHealthMonitor, type ObsMic, type ObsReadings, type ObsSample, type ObsWarning } from "./health-rules.js";
import type { ObsProcessProbe, ObsProgramFile } from "./process-probe.js";
import { CloseCode, DEFAULT_EVENT_SUBSCRIPTIONS, EventSubscription, majorVersion, RequestStatus } from "./protocol.js";
import { applySceneEvent, findScene, sceneViewFrom, type ObsScene, type SceneView } from "./scenes.js";
import type { ObsSocketFactory } from "./socket.js";

/** obs-websocket's default port. */
export const DEFAULT_OBS_PORT = 4455;
/** Waits between attempts while OBS cannot be reached; the last one repeats. */
export const RETRY_DELAYS_MS = [1_000, 2_000, 5_000, 10_000, 15_000] as const;
/** After "too old", check again this rarely (the streamer may update OBS meanwhile). */
export const TOO_OLD_RETRY_MS = 60_000;
/** How often OBS's health is read. V1 used 2 seconds. */
export const POLL_MS = 2_000;
/** How long a change of scene collection is waited for when OBS never says that it has ended. A large one takes many seconds. */
export const COLLECTION_CHANGE_LIMIT_MS = 60_000;
/** The process list is read at most this often. */
const PROBE_EVERY_MS = 60_000;
/** Inputs whose kind ends like this are microphones (wasapi_, coreaudio_, pulse_, alsa_). From V1. */
const MIC_KIND = /_input_capture$/;
const MAX_MICS = 8;
/** Events about scenes, what is in them and inputs: while a scene collection changes they are its taking down and building up. */
const PART_OF_A_COLLECTION = /^(CurrentProgramScene|CurrentPreviewScene|Scene|Input)/;

export type ObsStatus =
  /** Not started, or switched off in ShowSteward's settings. */
  | "off"
  /** Trying for the first time (or again after a manual retry). */
  | "connecting"
  | "connected"
  /** Not connected; `problem` says why and `nextAttemptAt` when it tries again. */
  | "waiting";

export interface ObsConnectionInfo {
  port: number;
  passwordSource: PasswordSource;
  /** True when OBS's own settings file was found. */
  settingsFound: boolean;
  install: ObsInstallKind | null;
}

export interface ObsVersionInfo {
  obs: string;
  webSocket: string;
  rpc: number;
}

/** Everything a surface shows. Never holds a password. */
export interface ObsState {
  status: ObsStatus;
  problem: ObsProblem | null;
  /** OBS 32: the warning from record 21. Null otherwise. */
  versionWarning: string | null;
  version: ObsVersionInfo | null;
  connection: ObsConnectionInfo | null;
  /** Milliseconds since the Unix epoch; null when no retry is planned. */
  nextAttemptAt: number | null;
  /** OBS's scenes, top of OBS's list first. Empty when not connected. */
  scenes: ObsScene[];
  currentScene: ObsScene | null;
  /** The scene collection open in OBS; null when not connected or not known. */
  sceneCollection: string | null;
  /** When this connection was made (milliseconds since 1970, the Core's clock); null when not connected. */
  connectedAt: number | null;
  readings: ObsReadings | null;
  mics: ObsMic[];
  warnings: ObsWarning[];
  /** An OBS has been found on this computer, now or before: since then, OBS being away is news. */
  foundBefore: boolean;
}

/** "busy": OBS is open but can't be asked anything for a moment. */
export type ObsErrorCode = "not-connected" | "not-found" | "failed" | "timeout" | "busy";
/** Why, for modules that put OBS's failures in their own words. */
export const OBS_BUSY_REASON = "OBS is changing its scene collection or still starting. Try again in a moment.";

/** The only error the control methods throw. The message is for the streamer. */
export class ObsError extends Error {
  readonly code: ObsErrorCode;
  constructor(code: ObsErrorCode, message: string) {
    super(message);
    this.name = "ObsError";
    this.code = code;
  }
}

/** Pick a scene by its UUID (preferred: survives renames) or its name. */
export type SceneTarget = { sceneUuid: string; sceneName?: undefined } | { sceneName: string; sceneUuid?: undefined };
/** Pick an input (a source with audio, for example a microphone) by UUID or name. */
export type InputTarget = { inputUuid: string; inputName?: undefined } | { inputName: string; inputUuid?: undefined };
/** Pick an item in a scene by its ID, or by the name of the source it shows. */
export type SceneItemTarget = SceneTarget & ({ sceneItemId: number; sourceName?: undefined } | { sourceName: string; sceneItemId?: undefined });

export interface ObsSceneItem {
  sceneItemId: number;
  sourceName: string;
  sourceUuid: string;
  enabled: boolean;
  isGroup: boolean;
}

export interface ObsInput {
  name: string;
  uuid: string;
  kind: string;
}

export interface Obs {
  /** Starts connecting (settings must be open; the `obs` area registered). */
  start(): Promise<void>;
  /** Disconnects and stops retrying. */
  stop(): void;
  state(): ObsState;
  /** Called after every change. Returns an unsubscribe function. */
  subscribe(listener: (state: ObsState) => void): () => void;
  /** For the health registry: never "failed". OBS being closed is "ok"; other problems and warnings are "degraded". */
  health(): HealthStatus;
  /** Tries again now (for a "Try again" button). */
  retryNow(): void;
  /** Changes ShowSteward's OBS settings. `password: null` forgets a typed password. Reconnects. */
  configure(change: { enabled?: boolean; port?: number | null; password?: string | null }): Promise<void>;

  // ---- Control (task 3.6). All throw ObsError with a plain message, including when OBS is closed.
  switchScene(target: SceneTarget): Promise<void>;
  setSourceVisible(target: SceneItemTarget, visible: boolean): Promise<void>;
  setInputMuted(target: InputTarget, muted: boolean): Promise<void>;
  /** Returns the new state: true when now muted. */
  toggleInputMute(target: InputTarget): Promise<boolean>;
  /** Whether viewers can't hear it. Never ask OBS itself ("GetInputMute"): it doesn't know of the mixer. */
  isInputMuted(target: InputTarget): Promise<boolean>;
  /** Something was muted or unmuted in the mixer, or it has taken or given back the sources: `state()` says so. */
  mixedChanged(): void;
  /** The items in a scene, for choosing a source to show or hide. */
  getSceneItems(target: SceneTarget): Promise<ObsSceneItem[]>;
  /** Every input, for choosing one to mute. */
  getInputs(): Promise<ObsInput[]>;

  // ---- For other Core modules (3.3, 3.4, 3.7), not for windows.
  /** A raw obs-websocket request over the current connection. Throws ObsError when not connected. */
  call<T extends ObsData = ObsData>(requestType: string, requestData?: ObsData): Promise<T>;
  /**
   * Every OBS event this connection receives. Returns an unsubscribe function. While OBS changes its
   * scene collection, the events about its scenes and sources are left out. The change ends with
   * CurrentSceneCollectionChanged (sent here by ShowSteward when OBS could not be asked things for a
   * while and never said why), then the last scene put on air meanwhile: what was read from OBS before
   * is read again.
   */
  onEvent(listener: (eventType: string, eventData: ObsData) => void): () => void;
  /**
   * How loud each input is right now, about 20 times a second, until the returned function is called.
   * OBS sends this only while someone listens, as it is a lot. A source that is not in the scene on air
   * sends nothing (spike 0.1).
   */
  watchMeters(listener: (levels: readonly ObsInputLevel[]) => void): () => void;
}

export interface ObsInputLevel {
  name: string;
  uuid: string;
  /** The loudest of its channels, as it goes to the stream (after its slider in OBS), 0 to 1. */
  peak: number;
  /** The same before its slider and its mute, so it says whether any sound comes in at all. */
  peakIn: number;
}

/**
 * The mixer (decision 81), for the OBS sources whose sound it has. They are muted in OBS, so muting or unmuting one here means the
 * same sound in the mixer: every button, rule, assistant and the panic button come through this module, and none of them has to know.
 */
export interface MixedInputs {
  /** By UUID or name. */
  has(input: string): boolean;
  muted(input: string): boolean;
  /** Whether the mixer keeps it out of this scene (by the scene's UUID). */
  silentIn(input: string, scene: string): boolean;
  mute(input: string, muted: boolean): Promise<void>;
}

export interface ObsDeps {
  /** Must be open before start(); the `obs` area (obsArea) must be registered. */
  settings: Settings;
  /** Holds a password typed into ShowSteward (OBS_PASSWORD_SECRET). */
  secrets: SecretStore;
  clock: Clock;
  logger: Logger;
  /** diagnostics.registerSecret: every OBS password is registered before anything else sees it. */
  registerSecret: (value: string) => void;
  /** The real one is createWsSocketFactory(). */
  socket: ObsSocketFactory;
  /** Read-only access to OBS's settings files; the real one is ObsComputer.files (../obs-setup). */
  configFiles: ObsConfigFiles;
  /** Where OBS keeps its settings on this computer; the real one is obsLocationsFromEnv(...). */
  locations: ObsLocations;
  /** Tells "OBS closed" from "server off". null: not available, the diagnosis says both. */
  processProbe: ObsProcessProbe | null;
  schedule?: Schedule;
  /** Default: the mixer has none of them. */
  mixed?: MixedInputs;
  /** Default 127.0.0.1. */
  host?: string;
  /** Per request and per handshake step. Default 5 seconds. */
  timeoutMs?: number;
}

const num = (value: unknown): number => (typeof value === "number" && Number.isFinite(value) ? value : 0);
const str = (value: unknown): string => (typeof value === "string" ? value : "");

export function createObs(deps: ObsDeps): Obs {
  const log = deps.logger.child("obs");
  const schedule = deps.schedule ?? systemSchedule;
  const host = deps.host ?? "127.0.0.1";
  const now = (): number => deps.clock.now().getTime();
  const listeners = new Set<(state: ObsState) => void>();
  const eventListeners = new Set<(eventType: string, eventData: ObsData) => void>();
  const meterListeners = new Set<(levels: readonly ObsInputLevel[]) => void>();
  const monitor = createHealthMonitor();
  /** The microphones as viewers have them: one the mixer has is muted only when it is muted there, and heard in every scene it isn't kept out of there. */
  const heard = (mics: readonly ObsMic[]): ObsMic[] =>
    mics.map((mic) => {
      if (!deps.mixed?.has(mic.uuid)) return mic;
      const scene = st.currentScene?.uuid;
      const notInScene = scene !== undefined && deps.mixed.silentIn(mic.uuid, scene);
      return { ...mic, muted: deps.mixed.muted(mic.uuid), live: !notInScene, ...(notInScene ? { notInScene } : {}) };
    });
  const mixed = (target: InputTarget): string | null => {
    const input = target.inputUuid ?? target.inputName ?? "";
    return deps.mixed?.has(input) ? input : null;
  };

  let started = false;
  let typedPassword: string | null = null;
  let session: ObsSession | null = null;
  /** Bumped by stop, retry and configure, so a late answer from an older attempt is dropped. */
  let gen = 0;
  let attempting = false;
  let attemptAgain = false;
  let failures = 0;
  let cancelRetry: (() => void) | null = null;
  let cancelPoll: (() => void) | null = null;
  let polling = false;
  let pollAgain = false;
  let micsRunning: Promise<void> | null = null;
  let micsAgain = false;
  let lastProbe: { at: number; running: boolean | null; programs: readonly ObsProgramFile[] } | null = null;
  let lastLoggedProblem: string | null = null;
  /** Set while OBS changes its scene collection. Requests then "can cause crashes" (obs-websocket's protocol.md), so none are sent. */
  let collectionChange: { cancelLimit: () => void; onAir: ObsData | null } | null = null;
  /** OBS answered something with "not ready": everything is read again once it answers the health poll. */
  let readAgain = false;
  let foundBefore = false;
  /** The microphones as `mixedChanged` last saw them: the mixer says a lot that is nothing to do with them. */
  let lastMixed = "";

  let st: ObsState = blank("off");

  function blank(status: ObsStatus): ObsState {
    return {
      status,
      problem: null,
      versionWarning: null,
      version: null,
      connection: null,
      nextAttemptAt: null,
      scenes: [],
      currentScene: null,
      sceneCollection: null,
      connectedAt: null,
      readings: null,
      mics: [],
      warnings: [],
      foundBefore,
    };
  }

  function emit(): void {
    if (listeners.size === 0) return;
    const current = state();
    for (const listener of [...listeners]) {
      try {
        listener(current);
      } catch (err) {
        log.error("an OBS state listener failed", { error: err });
      }
    }
  }

  function set(patch: Partial<ObsState>): void {
    st = { ...st, ...patch };
    emit();
  }

  const subscriptions = (): number => DEFAULT_EVENT_SUBSCRIPTIONS | (meterListeners.size > 0 ? EventSubscription.InputVolumeMeters : 0);

  /** InputVolumeMeters: for each input, each channel's [average, peak, peak before the slider], 0 to 1. */
  function onMeters(data: ObsData): void {
    const loudest = (input: ObsData, at: number): number =>
      Math.max(
        0,
        ...(Array.isArray(input.inputLevelsMul) ? input.inputLevelsMul : []).map((channel: unknown) => (Array.isArray(channel) ? num(channel[at]) : 0)),
      );
    const levels = (Array.isArray(data.inputs) ? data.inputs : [])
      .filter((i): i is ObsData => typeof i === "object" && i !== null)
      .map((i) => ({ name: str(i.inputName), uuid: str(i.inputUuid), peak: loudest(i, 1), peakIn: loudest(i, 2) }));
    for (const listener of [...meterListeners]) listener(levels);
  }

  const state = (): ObsState => structuredClone({ ...st, mics: heard(st.mics) });
  const obsSettings = (): ObsSettings => deps.settings.get(obsArea);

  // ------------------------------------------------------------ connecting

  function stopTimers(): void {
    endCollectionChange();
    cancelRetry?.();
    cancelRetry = null;
    cancelPoll?.();
    cancelPoll = null;
  }

  function scheduleAttempt(delay: number): void {
    cancelRetry?.();
    const myGen = gen;
    cancelRetry = schedule(() => {
      cancelRetry = null;
      if (myGen === gen) void attempt();
    }, delay);
    st = { ...st, nextAttemptAt: now() + delay };
  }

  async function probe(): Promise<{ running: boolean | null; programs: readonly ObsProgramFile[] }> {
    if (lastProbe && now() - lastProbe.at < PROBE_EVERY_MS) return lastProbe;
    const info = deps.processProbe ? await deps.processProbe().catch(() => null) : null;
    // While OBS is closed, where it was seen last is where to look: a portable one's settings are beside it, and are found the moment it opens.
    const programs = info && info.programs.length > 0 ? info.programs : (lastProbe?.programs ?? []);
    lastProbe = { at: now(), running: info ? info.running : null, programs };
    return lastProbe;
  }

  async function attempt(): Promise<void> {
    if (!started || session) return;
    if (attempting) {
      // An older attempt is still running; it is stale now, so go again when it ends.
      attemptAgain = true;
      return;
    }
    if (!obsSettings().enabled) {
      set({ ...blank("off") });
      return;
    }
    attempting = true;
    const myGen = gen;
    try {
      const server = await discoverObsServer(deps.locations, deps.configFiles, deps.registerSecret, lastProbe?.programs ?? []);
      const port = obsSettings().port ?? server.port ?? DEFAULT_OBS_PORT;
      const password = typedPassword ?? server.password;
      const passwordSource: PasswordSource = typedPassword !== null ? "typed" : server.password !== null ? "obs" : "none";
      const connection: ObsConnectionInfo = { port, passwordSource, settingsFound: server.found, install: server.install };
      if (myGen !== gen) return;
      st = { ...st, connection };

      let opened: ObsSession;
      try {
        opened = await connectObs({
          socket: deps.socket,
          url: `ws://${host}:${port}`,
          password,
          eventSubscriptions: subscriptions(),
          schedule,
          timeoutMs: deps.timeoutMs,
        });
      } catch (err) {
        if (myGen !== gen) return;
        const kind = err instanceof ObsConnectError ? err.kind : "other";
        // OBS answers but wants another password: it may be a portable OBS, whose settings are beside
        // its program. Found there, it is tried at once (a typed password is the streamer's own choice).
        if ((kind === "password-needed" || kind === "wrong-password") && typedPassword === null) {
          const looked = JSON.stringify(lastProbe?.programs ?? []);
          const found = JSON.stringify((await probe()).programs);
          if (myGen !== gen) return;
          if (found !== looked) {
            attemptAgain = true;
            return;
          }
        }
        const running = kind === "refused" && server.enabled !== false ? (await probe()).running : null;
        if (myGen !== gen) return;
        fail(diagnose(kind, { port, passwordSource, serverEnabledInFile: server.enabled, obsRunning: running }));
        return;
      }
      if (myGen !== gen || !started) {
        opened.close();
        return;
      }
      await connected(opened, myGen);
    } finally {
      attempting = false;
      if (attemptAgain) {
        attemptAgain = false;
        if (!cancelRetry) void attempt();
      }
    }
  }

  function logProblem(problem: ObsProblem | null): void {
    const code = problem?.code ?? null;
    if (code === lastLoggedProblem) return;
    lastLoggedProblem = code;
    if (problem)
      log.info("OBS not connected", {
        problem: problem.code,
        port: st.connection?.port,
        install: st.connection?.install,
        passwordSource: st.connection?.passwordSource,
      });
  }

  function fail(problem: ObsProblem, delay?: number, version: ObsVersionInfo | null = null): void {
    const wait = delay ?? RETRY_DELAYS_MS[Math.min(failures, RETRY_DELAYS_MS.length - 1)]!;
    failures++;
    logProblem(problem);
    st = { ...blank("waiting"), connection: st.connection, problem, version };
    scheduleAttempt(wait);
    emit();
  }

  async function connected(opened: ObsSession, myGen: number): Promise<void> {
    let version: ObsData;
    try {
      version = await opened.request("GetVersion");
    } catch {
      opened.close();
      if (myGen === gen) fail(diagnose("closed", { port: 0, passwordSource: "none", serverEnabledInFile: null, obsRunning: null }));
      return;
    }
    if (myGen !== gen) {
      opened.close();
      return;
    }
    const info: ObsVersionInfo = {
      obs: str(version.obsVersion),
      webSocket: str(version.obsWebSocketVersion) || opened.hello.obsWebSocketVersion,
      rpc: num(version.rpcVersion) || opened.hello.rpcVersion,
    };
    if (!foundBefore) {
      foundBefore = true;
      deps.settings
        .update(obsArea, (current) => ({ ...current, found: true }))
        .catch((err: unknown) => log.warn("could not save that OBS has been found", { error: err }));
    }
    const verdict = judgeObsVersion(majorVersion(info.obs));
    if (verdict === "too-old") {
      opened.close();
      fail(tooOldProblem(info.obs), TOO_OLD_RETRY_MS, info);
      return;
    }

    session = opened;
    readAgain = false;
    failures = 0;
    lastLoggedProblem = null;
    // From before it answered: OBS wasn't running then, and is now.
    if (lastProbe) lastProbe = { ...lastProbe, at: Number.NEGATIVE_INFINITY };
    monitor.reset();
    opened.onEvent(handleEvent);
    void opened.closed.then((close) => closedSession(opened, close.code));
    st = {
      ...blank("connected"),
      connection: st.connection,
      version: info,
      versionWarning: verdict === "warning" ? OBS_32_WARNING : null,
      connectedAt: now(),
    };
    log.info("OBS connected", {
      obs: info.obs,
      webSocket: info.webSocket,
      port: st.connection?.port,
      install: st.connection?.install,
      passwordSource: st.connection?.passwordSource,
    });

    await readEverything();
  }

  function closedSession(closed: ObsSession, code: number): void {
    if (session !== closed) return;
    session = null;
    endCollectionChange();
    cancelPoll?.();
    cancelPoll = null;
    monitor.reset();
    if (!started) return;
    log.info("OBS disconnected", { code });
    if (code === CloseCode.SessionInvalidated) {
      // The protocol says not to reconnect by ourselves: someone disconnected ShowSteward in OBS.
      const problem: ObsProblem = {
        code: "unexpected",
        message: "OBS disconnected ShowSteward on purpose (it was removed from OBS's list of connected programs).",
        fix: "Click Try again to reconnect.",
      };
      lastLoggedProblem = problem.code;
      st = { ...blank("waiting"), connection: st.connection, problem };
      emit();
      return;
    }
    failures = 0;
    st = { ...blank("connecting"), connection: st.connection };
    scheduleAttempt(RETRY_DELAYS_MS[0]);
    emit();
  }

  // ------------------------------------------------------------ scenes, mics, events

  async function readEverything(): Promise<void> {
    const current = session;
    await Promise.all([refreshScenes(), refreshMics(), readSceneCollection()]);
    if (!current || session !== current) return;
    emit();
    void poll();
  }

  /** One of ShowSteward's own reads failed: the last answer stands. */
  function unread(what: string, err: unknown): void {
    if (err instanceof ObsRequestError && err.code === RequestStatus.NotReady) readAgain = true;
    log.debug(`could not read ${what}`, { error: err });
  }

  function collectionChanging(): void {
    if (!session) return;
    endCollectionChange();
    session.pause();
    const cancelLimit = schedule(() => {
      log.warn("OBS did not say that it had finished changing its scene collection");
      collectionChanged({});
    }, COLLECTION_CHANGE_LIMIT_MS);
    collectionChange = { cancelLimit, onAir: null };
  }

  function collectionChanged(data: ObsData): void {
    const onAir = collectionChange?.onAir ?? null;
    endCollectionChange();
    session?.resume();
    tell("CurrentSceneCollectionChanged", data);
    if (onAir) sceneOnAir(onAir);
    void readEverything();
  }

  function endCollectionChange(): void {
    collectionChange?.cancelLimit();
    collectionChange = null;
  }

  async function readSceneCollection(): Promise<void> {
    const current = session;
    if (!current) return;
    try {
      const name = str((await current.request("GetSceneCollectionList")).currentSceneCollectionName);
      if (session === current) st = { ...st, sceneCollection: name || null };
    } catch (err) {
      unread("which OBS scene collection is open", err);
    }
  }

  async function refreshScenes(): Promise<void> {
    const current = session;
    if (!current) return;
    try {
      const data = await current.request("GetSceneList");
      if (session !== current) return;
      const view = sceneViewFrom(data);
      st = { ...st, scenes: view.scenes, currentScene: view.current };
    } catch (err) {
      unread("the OBS scene list", err);
    }
  }

  function refreshMics(): Promise<void> {
    if (micsRunning) {
      micsAgain = true;
      return micsRunning;
    }
    micsRunning = (async () => {
      do {
        micsAgain = false;
        await readMics();
      } while (micsAgain && session);
    })().finally(() => {
      micsRunning = null;
    });
    return micsRunning;
  }

  async function readMics(): Promise<void> {
    const current = session;
    if (!current) return;
    try {
      const list = await current.request("GetInputList");
      const inputs = (Array.isArray(list.inputs) ? list.inputs : [])
        .filter((i): i is ObsData => typeof i === "object" && i !== null)
        .filter((i) => MIC_KIND.test(str(i.inputKind) || str(i.unversionedInputKind)))
        .slice(0, MAX_MICS);
      const requests = inputs.flatMap((i) => [
        { requestType: "GetInputMute", requestData: { inputUuid: str(i.inputUuid) } },
        { requestType: "GetSourceActive", requestData: { sourceUuid: str(i.inputUuid) } },
      ]);
      const results: BatchResult[] = requests.length > 0 ? await current.batch(requests) : [];
      if (session !== current) return;
      const mics: ObsMic[] = [];
      inputs.forEach((input, n) => {
        const mute = results[n * 2];
        const active = results[n * 2 + 1];
        if (!mute?.ok) return; // removed meanwhile
        mics.push({
          name: str(input.inputName),
          uuid: str(input.inputUuid),
          muted: mute.data.inputMuted === true,
          live: active?.ok ? active.data.videoActive !== false : true,
        });
      });
      st = { ...st, mics, warnings: monitor.recheckMics(heard(mics)) };
    } catch (err) {
      unread("OBS's microphones", err);
    }
  }

  function tell(eventType: string, data: ObsData): void {
    for (const listener of [...eventListeners]) {
      try {
        listener(eventType, data);
      } catch (err) {
        log.error("an OBS event listener failed", { eventType, error: err });
      }
    }
  }

  /** The state has the scene before anyone is told: a rule that starts on the change may check which scene is on. */
  function sceneOnAir(data: ObsData): void {
    const event = "CurrentProgramSceneChanged";
    setView(applySceneEvent({ scenes: st.scenes, current: st.currentScene }, event, data)!.view);
    tell(event, data);
  }

  function handleEvent(eventType: string, data: ObsData): void {
    if (eventType === "InputVolumeMeters") return onMeters(data);
    if (eventType === "CurrentSceneCollectionChanging") return collectionChanging();
    if (eventType === "CurrentSceneCollectionChanged") return collectionChanged(data);
    if (collectionChange && PART_OF_A_COLLECTION.test(eventType)) {
      if (eventType === "CurrentProgramSceneChanged") collectionChange.onAir = data;
      return;
    }
    if (eventType === "CurrentProgramSceneChanged") sceneOnAir(data);
    else tell(eventType, data);
    const scenes = applySceneEvent({ scenes: st.scenes, current: st.currentScene }, eventType, data);
    if (scenes) {
      setView(scenes.view);
      if (scenes.refresh) void refreshScenes().then(emit);
    }
    switch (eventType) {
      case "CurrentProgramSceneChanged":
      case "InputCreated":
      case "InputRemoved":
      case "InputNameChanged":
      case "SceneItemCreated":
      case "SceneItemRemoved":
      case "SceneItemEnableStateChanged":
        void refreshMics().then(emit);
        return;
      case "InputMuteStateChanged": {
        const uuid = str(data.inputUuid);
        const name = str(data.inputName);
        // A reading that is on its way may have asked about it before this: it is read again, or it would undo what this says.
        if (micsRunning) micsAgain = true;
        if (!st.mics.some((m) => m.uuid === uuid || m.name === name)) return;
        const mics = st.mics.map((m) => (m.uuid === uuid || m.name === name ? { ...m, muted: data.inputMuted === true } : m));
        set({ mics, warnings: monitor.recheckMics(heard(mics)) });
        return;
      }
      case "StreamStateChanged":
      case "RecordStateChanged":
        void poll();
        return;
      case "ExitStarted":
        // OBS is closing: let go now rather than wait for the socket to drop.
        session?.close();
        return;
    }
  }

  function setView(view: SceneView): void {
    set({ scenes: view.scenes, currentScene: view.current });
  }

  // ------------------------------------------------------------ health polling

  async function poll(): Promise<void> {
    const current = session;
    if (!current) return;
    if (polling) {
      // What OBS has just told of may be newer than the answers on their way.
      pollAgain = true;
      return;
    }
    polling = true;
    cancelPoll?.();
    cancelPoll = null;
    try {
      const [stats, stream, record] = await current.batch([
        { requestType: "GetStats" },
        { requestType: "GetStreamStatus" },
        { requestType: "GetRecordStatus" },
      ]);
      if (session !== current) return;
      if (stats && !stats.ok && stats.code === RequestStatus.NotReady) {
        readAgain = true;
        return;
      }
      // No answer isn't "not streaming": what was known stays, and OBS says by itself when either starts or stops.
      if (!stream?.ok || !record?.ok) return;
      const s = stats?.ok ? stats.data : {};
      const out = stream.data;
      const rec = record.data;
      const sample: ObsSample = {
        at: now(),
        streaming: out.outputActive === true,
        reconnecting: out.outputReconnecting === true,
        streamDurationMs: num(out.outputDuration),
        streamBytes: num(out.outputBytes),
        streamDropped: num(out.outputSkippedFrames),
        streamTotal: num(out.outputTotalFrames),
        congestion: num(out.outputCongestion),
        recording: rec.outputActive === true,
        recordPaused: rec.outputPaused === true,
        recordDurationMs: num(rec.outputDuration),
        cpuPercent: num(s.cpuUsage),
        memoryMb: num(s.memoryUsage),
        diskFreeMb: typeof s.availableDiskSpace === "number" ? s.availableDiskSpace : null,
        fps: num(s.activeFps),
        frameRenderMs: num(s.averageFrameRenderTime),
        renderSkipped: num(s.renderSkippedFrames),
        renderTotal: num(s.renderTotalFrames),
        encoderSkipped: num(s.outputSkippedFrames),
        encoderTotal: num(s.outputTotalFrames),
      };
      const { readings, warnings } = monitor.add(sample, heard(st.mics));
      const before = st.warnings.map((w) => w.code).join(",");
      const after = warnings.map((w) => w.code).join(",");
      if (before !== after) log.info("OBS warnings changed", { warnings: after || "none" });
      set({ readings, warnings });
      if (readAgain && !collectionChange) {
        readAgain = false;
        collectionChanged({});
      }
    } catch (err) {
      // A timeout here usually means OBS is closing; the socket close handles that.
      log.debug("OBS health poll failed", { error: err });
    } finally {
      polling = false;
      if (pollAgain) {
        pollAgain = false;
        void poll();
      } else if (session === current && !cancelPoll)
        cancelPoll = schedule(() => {
          cancelPoll = null;
          void poll();
        }, POLL_MS);
    }
  }

  // ------------------------------------------------------------ control

  function needSession(action: string): ObsSession {
    if (session) return session;
    const why = st.problem?.message ?? (st.status === "off" ? "The OBS connection is switched off in ShowSteward." : "OBS is not connected yet.");
    throw new ObsError("not-connected", `ShowSteward could not ${action}. ${why}`);
  }

  async function run<T extends ObsData>(action: string, requestType: string, data: ObsData, notFound: string): Promise<T> {
    const current = needSession(action);
    try {
      return await current.request<T>(requestType, data);
    } catch (err) {
      const notReady = err instanceof ObsRequestError && err.code === RequestStatus.NotReady;
      if (notReady) readAgain = true;
      if (notReady || err instanceof ObsPausedError) throw new ObsError("busy", `ShowSteward could not ${action}. ${OBS_BUSY_REASON}`);
      if (err instanceof ObsRequestError) {
        if (err.code === RequestStatus.ResourceNotFound) throw new ObsError("not-found", `ShowSteward could not ${action}. ${notFound}`);
        log.warn("OBS refused a request", { requestType, code: err.code, comment: err.comment });
        throw new ObsError("failed", `ShowSteward could not ${action}. OBS said no${err.comment ? `: ${err.comment}` : "."}`);
      }
      if (err instanceof ObsTimeoutError) throw new ObsError("timeout", `ShowSteward could not ${action}. OBS did not answer in time; try again.`);
      if (err instanceof ObsClosedError) throw new ObsError("not-connected", `ShowSteward could not ${action}. The connection to OBS closed.`);
      throw err;
    }
  }

  const sceneData = (t: SceneTarget): ObsData => (t.sceneUuid ? { sceneUuid: t.sceneUuid } : { sceneName: t.sceneName });
  const inputData = (t: InputTarget): ObsData => (t.inputUuid ? { inputUuid: t.inputUuid } : { inputName: t.inputName });
  const sceneWords = (t: SceneTarget): string => `"${t.sceneName ?? findScene(st.scenes, { uuid: t.sceneUuid })?.name ?? "that scene"}"`;
  const inputWords = (t: InputTarget): string => (t.inputName !== undefined ? `"${t.inputName}"` : "that source");

  return {
    async start() {
      if (started) return;
      started = true;
      gen++;
      foundBefore = obsSettings().found;
      st = { ...st, foundBefore };
      try {
        typedPassword = await deps.secrets.get(OBS_PASSWORD_SECRET);
      } catch (err) {
        log.warn("could not read the typed OBS password", { error: err });
        typedPassword = null;
      }
      if (typedPassword) deps.registerSecret(typedPassword);
      else typedPassword = null;
      if (!obsSettings().enabled) {
        set(blank("off"));
        return;
      }
      st = { ...blank("connecting") };
      emit();
      await attempt();
    },

    stop() {
      if (!started) return;
      started = false;
      gen++;
      stopTimers();
      const current = session;
      session = null;
      current?.close();
      monitor.reset();
      lastLoggedProblem = null;
      set(blank("off"));
    },

    state,

    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },

    health() {
      if (st.status === "off")
        return started
          ? { state: "off", off: "switched-off", reason: "The OBS connection is switched off in ShowSteward." }
          : { state: "off", off: "not-set-up", reason: "Not connected to OBS." };
      if (st.status === "connected") {
        if (st.warnings.length > 0) return { state: "degraded", reason: st.warnings.map((w) => w.message).join(" ") };
        // OBS 32 is allowed (decision record 21), so it is said here but is not a fault: a fault would never clear.
        return { state: "ok", reason: [`Connected to OBS ${st.version?.obs ?? ""}.`.replace(" .", "."), st.versionWarning].filter(Boolean).join(" ") };
      }
      if (!st.problem) return { state: "ok", reason: "Connecting to OBS." };
      // OBS closed is no fault while offline (grey); the Core makes it a warning while live or rehearsing (decision 62, UX-006).
      // One that was never found on this computer isn't set up yet, as the dashboard's pill has it (D-25).
      if (st.problem.code === "not-running")
        return { state: "off", off: foundBefore ? "closed" : "not-set-up", reason: `${st.problem.message} ShowSteward connects when it starts.` };
      return { state: "degraded", reason: `${st.problem.message} ${st.problem.fix}` };
    },

    retryNow() {
      if (!started || session) return;
      gen++;
      failures = 0;
      lastProbe = null;
      cancelRetry?.();
      cancelRetry = null;
      set({ status: st.status === "waiting" ? "waiting" : "connecting", nextAttemptAt: null });
      void attempt();
    },

    async configure(change) {
      if (change.enabled !== undefined || change.port !== undefined) {
        await deps.settings.update(obsArea, (current) => ({
          ...current,
          enabled: change.enabled ?? current.enabled,
          port: change.port !== undefined ? change.port : current.port,
        }));
      }
      if (change.password !== undefined) {
        if (change.password === null || change.password === "") {
          await deps.secrets.delete(OBS_PASSWORD_SECRET);
          typedPassword = null;
        } else {
          deps.registerSecret(change.password);
          await deps.secrets.set(OBS_PASSWORD_SECRET, change.password);
          typedPassword = change.password;
        }
      }
      log.info("OBS connection settings changed", { enabled: obsSettings().enabled, port: obsSettings().port, typedPassword: typedPassword !== null });
      if (!started) return;
      // Reconnect with the new settings.
      gen++;
      stopTimers();
      const current = session;
      session = null;
      current?.close();
      monitor.reset();
      failures = 0;
      lastLoggedProblem = null;
      set(blank(obsSettings().enabled ? "connecting" : "off"));
      await attempt();
    },

    async switchScene(target) {
      const words = sceneWords(target);
      await run("switch the scene", "SetCurrentProgramScene", sceneData(target), `OBS has no scene called ${words}.`);
      // OBS also sends CurrentProgramSceneChanged; this makes the change show at once.
      const scene = findScene(st.scenes, { uuid: target.sceneUuid, name: target.sceneName });
      if (scene && session) set({ currentScene: scene });
    },

    async setSourceVisible(target, visible) {
      const action = visible ? "show the source" : "hide the source";
      let sceneItemId = target.sceneItemId;
      if (sceneItemId === undefined) {
        const found = await run<{ sceneItemId?: number }>(
          action,
          "GetSceneItemId",
          { ...sceneData(target), sourceName: target.sourceName },
          `There is no source called "${target.sourceName}" in the scene ${sceneWords(target)}.`,
        );
        sceneItemId = num(found.sceneItemId);
      }
      await run(
        action,
        "SetSceneItemEnabled",
        { ...sceneData(target), sceneItemId, sceneItemEnabled: visible },
        `OBS has no such source in the scene ${sceneWords(target)}.`,
      );
    },

    async setInputMuted(target, muted) {
      const input = mixed(target);
      if (input !== null) return deps.mixed!.mute(input, muted);
      await run(
        muted ? "mute the audio" : "unmute the audio",
        "SetInputMute",
        { ...inputData(target), inputMuted: muted },
        `OBS has no audio source called ${inputWords(target)}.`,
      );
    },

    async isInputMuted(target) {
      const input = mixed(target);
      if (input !== null) return deps.mixed!.muted(input);
      const answer = await run("read whether it is muted", "GetInputMute", inputData(target), `OBS has no audio source called ${inputWords(target)}.`);
      return answer.inputMuted === true;
    },
    mixedChanged() {
      const mics = heard(st.mics);
      const said = JSON.stringify(mics);
      if (said === lastMixed) return;
      lastMixed = said;
      set({ warnings: monitor.recheckMics(mics) });
    },

    async toggleInputMute(target) {
      const input = mixed(target);
      if (input !== null) {
        const muted = !deps.mixed!.muted(input);
        await deps.mixed!.mute(input, muted);
        return muted;
      }
      const result = await run<{ inputMuted?: boolean }>(
        "change the mute",
        "ToggleInputMute",
        inputData(target),
        `OBS has no audio source called ${inputWords(target)}.`,
      );
      return result.inputMuted === true;
    },

    async getSceneItems(target) {
      const data = await run("read the scene's sources", "GetSceneItemList", sceneData(target), `OBS has no scene called ${sceneWords(target)}.`);
      return (Array.isArray(data.sceneItems) ? data.sceneItems : [])
        .filter((i): i is ObsData => typeof i === "object" && i !== null)
        .map((i) => ({
          sceneItemId: num(i.sceneItemId),
          sourceName: str(i.sourceName),
          sourceUuid: str(i.sourceUuid),
          enabled: i.sceneItemEnabled === true,
          isGroup: i.isGroup === true,
        }));
    },

    async getInputs() {
      const data = await run("read OBS's sources", "GetInputList", {}, "OBS did not list its sources.");
      return (Array.isArray(data.inputs) ? data.inputs : [])
        .filter((i): i is ObsData => typeof i === "object" && i !== null)
        .map((i) => ({ name: str(i.inputName), uuid: str(i.inputUuid), kind: str(i.unversionedInputKind) || str(i.inputKind) }));
    },

    call(requestType, requestData) {
      return run(`complete the OBS request ${requestType}`, requestType, requestData ?? {}, "OBS could not find what the request named.");
    },

    onEvent(listener) {
      eventListeners.add(listener);
      return () => eventListeners.delete(listener);
    },

    watchMeters(listener) {
      const asked = subscriptions();
      meterListeners.add(listener);
      if (subscriptions() !== asked) session?.reidentify(subscriptions());
      return () => {
        if (meterListeners.delete(listener) && meterListeners.size === 0) session?.reidentify(subscriptions());
      };
    },
  };
}
