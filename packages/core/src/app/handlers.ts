/**
 * The appContract handlers, one group per module. createCore spreads the groups into one table;
 * the compiler checks that every method in the contract has a handler. A later module adds its
 * methods to the contract in protocol and a group here (or in its own folder, exported from its
 * index.ts).
 */
import { isWindowWritableArea, NOT_WINDOW_WRITABLE, PROTOCOL_VERSION, withoutPageKey, type AppMethodHandlers, type WindowFault } from "@showsteward/protocol";
import type { EventSub } from "../eventsub/index.js";
import { IpcMethodError } from "../ipc/index.js";
import { DEFAULT_OBS_PORT, ObsError, type InputTarget, type Obs, type ObsLauncher, type SceneItemTarget, type SceneTarget } from "../obs/index.js";
import { webSocketServerGuide, type ObsSources, type SourceKeeper } from "../obs-sources/index.js";
import { OBS_OFF_REASON, obsWindowState, sourceFilters, type ObsRestores, type RecordingControl } from "../obs-actions/index.js";
import type { OverlayAddress } from "../overlay-server/index.js";
import type { Clock } from "../ports/index.js";
import { SettingsError, unsavedWords, type Settings } from "../settings/index.js";
import { TwitchAuthError, type TwitchAuth } from "../twitch-auth/index.js";

export interface WindowsOpen {
  dashboard: boolean;
  studio: boolean;
}

export interface StatusHandlerDeps {
  clock: Clock;
  appVersion: string;
  /** When the Core started; null before start() finished. */
  startedAt: () => Date | null;
  /** It has finished starting and is not stopping. */
  running: () => boolean;
  /** Supplied by the app shell (task 1.8). */
  windowsOpen: () => WindowsOpen;
  /** The overlay server's address, or null when it is not running. */
  overlay: () => OverlayAddress | null;
  /** Whether the overlay's page is open and ready now. */
  overlayPage?: () => boolean;
  /** Called after app.quit has been answered. */
  quit: () => void;
  /** The window process heard app.quitAsked. */
  quitHeard?: () => void;
  /** Records app.reportWindows from the window process. */
  reportWindows: (report: WindowsOpen & { pid: number; hotkeys?: boolean | undefined; music?: boolean | undefined }) => void;
  /** An error nobody caught in the window process (app.windowFault): logged and named in Diagnostics. */
  windowFault?: (fault: WindowFault) => void;
}

export function createStatusHandlers(
  deps: StatusHandlerDeps,
): Pick<AppMethodHandlers, "app.ping" | "app.getStatus" | "app.heartbeat" | "app.quit" | "app.quitHeard" | "app.reportWindows" | "app.windowFault"> {
  return {
    "app.ping": () => ({ time: deps.clock.now().getTime() }),
    "app.heartbeat": () => ({ pid: process.pid, started: deps.running() }),
    "app.getStatus": () => {
      const started = deps.startedAt();
      const overlay = deps.overlay();
      return {
        protocolVersion: PROTOCOL_VERSION,
        versions: { app: deps.appVersion, node: process.versions.node },
        uptimeSeconds: started ? Math.max(0, (deps.clock.now().getTime() - started.getTime()) / 1000) : 0,
        windowsOpen: deps.windowsOpen(),
        overlay: overlay && { host: overlay.host, port: overlay.port, requestedPort: overlay.requestedPort, moved: overlay.moved },
        overlayPage: deps.overlayPage?.() ?? false,
      };
    },
    "app.quit": () => {
      // After the answer is on its way: the response is sent from a promise callback, before this runs.
      setImmediate(deps.quit);
      return null;
    },
    "app.quitHeard": () => {
      deps.quitHeard?.();
      return null;
    },
    "app.reportWindows": (report) => {
      deps.reportWindows(report);
      return null;
    },
    "app.windowFault": (fault) => {
      deps.windowFault?.(fault);
      return null;
    },
  };
}

/** SettingsError messages are written for people and never hold values, so they can cross IPC. */
function toIpcError(err: unknown): unknown {
  if (!(err instanceof SettingsError)) return err;
  switch (err.code) {
    case "not-open":
      return new IpcMethodError("unavailable", "Settings are still loading; try again.");
    case "unknown-area":
    case "invalid-value":
    case "credential-in-settings":
    case "read-only":
    case "unreadable":
      return new IpcMethodError("bad_request", err.message);
    default:
      return new IpcMethodError("internal", unsavedWords(err) ?? err.message);
  }
}

/** Secrets are never settings: the credential guard refuses token-like values, so none reach a window. */
export function createSettingsHandlers(settings: Settings): Pick<AppMethodHandlers, "settings.get" | "settings.set"> {
  return {
    "settings.get": ({ area }) => {
      try {
        return { area, value: settings.get(area) };
      } catch (err) {
        throw toIpcError(err);
      }
    },
    "settings.set": async ({ area, value }) => {
      // Only the areas a window writes whole (IPC5-1): the rest have their own methods, which check what they are given.
      if (!isWindowWritableArea(area)) throw new IpcMethodError("bad_request", NOT_WINDOW_WRITABLE);
      try {
        // set() validates and updates memory before its first await, so this is the value it saves.
        const saving = settings.set(area, value);
        saving.catch(() => undefined); // handled by the await below, even if get() throws first
        const saved: unknown = settings.get(area);
        await saving;
        return { area, value: saved };
      } catch (err) {
        throw toIpcError(err);
      }
    },
  };
}

/** TwitchAuthError messages are plain words with no tokens in them, so they can cross IPC as they are. */
function twitchIpcError(err: unknown): unknown {
  if (!(err instanceof TwitchAuthError)) return err;
  switch (err.code) {
    case "unavailable":
    case "network":
      return new IpcMethodError("unavailable", err.message);
    case "signed-out":
    case "needs-sign-in":
      return new IpcMethodError("bad_request", err.message);
    default:
      return new IpcMethodError("internal", err.message);
  }
}

/** Sign-in for both Twitch account slots. Tokens never cross IPC; only state, codes and links do. */
export function createTwitchHandlers(auth: TwitchAuth): Pick<AppMethodHandlers, "twitch.getAuth" | "twitch.signIn" | "twitch.cancelSignIn" | "twitch.signOut"> {
  return {
    "twitch.getAuth": () => auth.state(),
    "twitch.signIn": async ({ slot, features, switchAccount }) => {
      try {
        // The outcome is published on twitch.auth; the window only needs the code and link now.
        const { done: _outcome, ...shown } = await auth.signIn(slot, features, switchAccount ? { switchAccount } : {});
        return shown;
      } catch (err) {
        throw twitchIpcError(err);
      }
    },
    "twitch.cancelSignIn": ({ slot }) => {
      auth.cancelSignIn(slot);
      return null;
    },
    "twitch.signOut": async ({ slot }) => {
      try {
        await auth.signOut(slot);
        return null;
      } catch (err) {
        throw twitchIpcError(err);
      }
    },
  };
}

/** The live event connection's state (task 2.2). Never any event's contents. */
export function createTwitchConnectionHandlers(
  eventSub: Pick<EventSub, "state" | "retryNow">,
): Pick<AppMethodHandlers, "twitch.getConnection" | "twitch.retry"> {
  return {
    "twitch.getConnection": () => eventSub.state(),
    "twitch.retry": () => {
      eventSub.retryNow();
      return null;
    },
  };
}

// ---- OBS (tasks 3.1, 3.5, 3.6) ----

/** ObsError messages are plain words for the streamer and never hold a password, so they cross IPC as they are. */
function obsIpcError(err: unknown): unknown {
  if (!(err instanceof ObsError)) return err;
  switch (err.code) {
    case "not-connected":
    case "timeout":
    case "busy":
      return new IpcMethodError("unavailable", err.message);
    case "not-found":
      return new IpcMethodError("bad_request", err.message);
    default:
      return new IpcMethodError("internal", err.message);
  }
}

/** How long obs.configure waits for the reconnect before answering; the outcome also arrives on `obs.state`. */
const CONFIGURE_ANSWER_MS = 3_000;

type SceneParams = { sceneUuid: string } | { sceneName: string };
type ItemParams = SceneParams & ({ sceneItemId: number } | { sourceName: string });
type InputParams = { inputUuid: string } | { inputName: string };

const sceneTarget = (p: SceneParams): SceneTarget => ("sceneUuid" in p ? { sceneUuid: p.sceneUuid } : { sceneName: p.sceneName });
const itemTarget = (p: ItemParams): SceneItemTarget => ({
  ...sceneTarget(p),
  ...("sceneItemId" in p ? { sceneItemId: p.sceneItemId } : { sourceName: p.sourceName }),
});
const inputTarget = (p: InputParams): InputTarget => ("inputUuid" in p ? { inputUuid: p.inputUuid } : { inputName: p.inputName });

type ObsMethod =
  | "obs.getState"
  | "obs.retry"
  | "obs.configure"
  | "obs.switchScene"
  | "obs.setSourceVisible"
  | "obs.setInputMuted"
  | "obs.toggleInputMute"
  | "obs.getSceneItems"
  | "obs.getInputs"
  | "obs.getInputMuted";

/**
 * OBS state and control. `obs` is null when the Core runs without OBS (SHOWSTEWARD_OBS=off,
 * tests): obs.getState then says so, and every other method fails with that plain reason. A
 * password sent to obs.configure goes to the module's secret store and is never sent back.
 */
export function createObsHandlers(obs: Obs | null, restores: ObsRestores | null = null): Pick<AppMethodHandlers, ObsMethod> {
  const live = (): Obs => {
    if (!obs) throw new IpcMethodError("unavailable", OBS_OFF_REASON);
    return obs;
  };
  /** Runs one control call, turning module errors into plain IPC errors. */
  const control = async <T>(run: (o: Obs) => Promise<T>): Promise<T> => {
    const o = live();
    try {
      return await run(o);
    } catch (err) {
      throw obsIpcError(err);
    }
  };

  return {
    "obs.getState": () => obsWindowState(obs),
    "obs.retry": () => {
      live().retryNow();
      return null;
    },
    "obs.configure": async (change) => {
      const o = live();
      const configuring = o.configure(change);
      // Saving happens first; the reconnect after it may take a few seconds, and its outcome is on `obs.state` too.
      const waited = await Promise.race([
        configuring.then(() => "done" as const),
        new Promise<"later">((resolve) => setTimeout(() => resolve("later"), CONFIGURE_ANSWER_MS).unref()),
      ]).catch((err: unknown) => {
        throw obsIpcError(err);
      });
      if (waited === "later") configuring.catch(() => undefined); // reported by the module's own log and state
      return obsWindowState(o);
    },
    "obs.switchScene": (p) => control((o) => o.switchScene(sceneTarget(p))).then(() => null),
    // A change made by hand stays: a rule's "show for 60 seconds" still waiting must not undo it.
    "obs.setSourceVisible": (p) =>
      control((o) => {
        const set = () => o.setSourceVisible(itemTarget(p), p.visible);
        return restores ? restores.keepItem(o, itemTarget(p), set) : set();
      }).then(() => null),
    "obs.setInputMuted": (p) => control((o) => o.setInputMuted(inputTarget(p), p.muted)).then(() => null),
    "obs.toggleInputMute": (p) => control((o) => o.toggleInputMute(inputTarget(p))).then((muted) => ({ muted })),
    "obs.getSceneItems": (p) => control((o) => o.getSceneItems(sceneTarget(p))).then((items) => ({ items })),
    "obs.getInputs": () => control((o) => o.getInputs()).then((inputs) => ({ inputs })),
    "obs.getInputMuted": (p) => control((o) => o.isInputMuted(inputTarget(p))).then((muted) => ({ muted })),
  };
}

/** ShowSteward's own source in OBS (task 3.3). plan, ensure and remove never throw: a failure is a plain message in the result. */
export function createObsSourceHandlers(
  sources: ObsSources | null,
  obs: Obs | null,
  keeper: SourceKeeper | null = null,
  launcher: ObsLauncher | null = null,
  pageLoaded: () => boolean = () => false,
): Pick<
  AppMethodHandlers,
  "obs.planSources" | "obs.ensureSources" | "obs.removeSources" | "obs.getServerGuide" | "obs.launch" | "obs.getSourceCheck" | "obs.checkSources"
> {
  const live = (): ObsSources => {
    if (!sources) throw new IpcMethodError("unavailable", OBS_OFF_REASON);
    return sources;
  };
  const offCheck = { checkedAt: null, connected: false, overlay: null, inScenes: [], missing: [], repaired: null, error: OBS_OFF_REASON };
  return {
    "obs.planSources": async () => {
      // The windows show these and have no use for the page key in them.
      const plan = await live().plan();
      const bare = (url: string | null): string | null => (url === null ? null : withoutPageKey(url));
      const seen = plan.source?.seen;
      return {
        ...plan,
        overlayUrl: bare(plan.overlayUrl),
        source: plan.source && { ...plan.source, seen: seen ? { ...seen, url: withoutPageKey(seen.url) } : null },
      };
    },
    "obs.ensureSources": async (p) => {
      const result = await live().ensure({ scenes: p.scenes.map(sceneTarget) });
      keeper?.recheck();
      return result;
    },
    "obs.removeSources": async () => {
      const result = await live().remove();
      // Removed on purpose: the scenes it was in are no longer "missing" it (X-05).
      if (result.ok) keeper?.forget();
      return result;
    },
    "obs.launch": () => (launcher && obs ? launcher.launch() : { ok: false, outcome: "off" as const, message: OBS_OFF_REASON }),
    "obs.getSourceCheck": () => (keeper ? { ...keeper.state(), pageLoaded: pageLoaded() } : offCheck),
    "obs.checkSources": async () => (keeper ? { ...(await keeper.checkNow()), pageLoaded: pageLoaded() } : offCheck),
    "obs.getServerGuide": () => {
      const st = obs?.state();
      return { guide: st ? webSocketServerGuide(st.problem, st.connection?.port ?? DEFAULT_OBS_PORT) : null };
    },
  };
}

/**
 * Decision record 38: an OBS source's filters for the rule editor, and recording (D-31): the
 * streamer's own press (never asks), and the answers to the questions rules ask.
 */
export function createObsControlHandlers(
  obs: Obs | null,
  recording: RecordingControl,
): Pick<AppMethodHandlers, "obs.getSourceFilters" | "obs.setRecording" | "obs.getRecording" | "obs.answerRecording"> {
  const live = (): Obs => {
    if (!obs) throw new IpcMethodError("unavailable", OBS_OFF_REASON);
    return obs;
  };
  return {
    "obs.getSourceFilters": async ({ sourceName }) => {
      try {
        return { filters: await sourceFilters(live(), sourceName) };
      } catch (err) {
        throw obsIpcError(err);
      }
    },
    "obs.setRecording": async ({ recording: on }) => {
      live();
      try {
        await recording.press(on);
      } catch (err) {
        if (err instanceof ObsError) throw obsIpcError(err);
        throw new IpcMethodError("bad_request", err instanceof Error ? err.message : "OBS did not change the recording.");
      }
      return null;
    },
    "obs.getRecording": () => recording.state(),
    "obs.answerRecording": ({ question, allow }) => recording.answer(question, allow),
  };
}
