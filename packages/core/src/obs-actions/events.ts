/**
 * OBS happenings as events on the engine's bus, so rules can react to them (decision record 17):
 * the scene on air changed, streaming or recording started or stopped, and the connection to OBS
 * came or went. Types and payloads are in `@showsteward/protocol` (obs-events.ts).
 */
import type { ObsEventPayloads, ObsEventType } from "@showsteward/protocol";
import type { EventBus } from "../engine/index.js";
import type { Obs, ObsData } from "../obs/index.js";
import type { Logger } from "../ports/index.js";
import type { PretendObs } from "./pretend.js";

/** obs-websocket's `outputState` values for a finished start or stop. */
const STARTED = "OBS_WEBSOCKET_OUTPUT_STARTED";
const STOPPED = "OBS_WEBSOCKET_OUTPUT_STOPPED";

const str = (value: unknown): string => (typeof value === "string" ? value : "");

export interface ObsEventsDeps {
  obs: Pick<Obs, "state" | "subscribe" | "onEvent">;
  bus: Pick<EventBus, "publish">;
  /** What a rehearsal asked OBS for: its events carry the rehearsal's mark. */
  pretend?: Pick<PretendObs, "take">;
  /** The scenes the layout editor's demo asked for (decision 90): no rule, recap or running order hears of those. */
  demo?: Pick<PretendObs, "take">;
  logger: Logger;
}

/** Starts publishing OBS events on the bus. Returns a function that stops it. */
export function startObsEvents(deps: ObsEventsDeps): () => void {
  const log = deps.logger.child("obs-events");
  const initial = deps.obs.state();
  let connected = initial.status === "connected";
  /** The scene on air as this bridge last saw it, so `previousScene` is right whichever arrives first: OBS's event or ShowSteward's own update. */
  let onAir: string | null = initial.currentScene?.name ?? null;

  function publish<T extends ObsEventType>(type: T, payload: ObsEventPayloads[T]): void {
    const pretend = deps.pretend?.take(type, { ...payload }) === true;
    const result = deps.bus.publish({ type, source: "obs", payload }, pretend ? { rehearsal: true } : {});
    if (!result.ok) log.warn("an OBS event was refused", { type, reason: result.error });
  }

  const stopState = deps.obs.subscribe((state) => {
    const now = state.status === "connected";
    if (now === connected) return;
    connected = now;
    if (now) {
      onAir = state.currentScene?.name ?? null;
      publish("obs.connected", { obsVersion: state.version?.obs ?? "" });
    } else {
      onAir = null;
      publish("obs.disconnected", {});
    }
  });

  const stopEvents = deps.obs.onEvent((eventType: string, data: ObsData) => {
    switch (eventType) {
      case "CurrentProgramSceneChanged": {
        const scene = str(data.sceneName);
        if (!scene) return;
        const change = { scene, sceneUuid: str(data.sceneUuid), previousScene: onAir };
        onAir = scene;
        if (deps.demo?.take("obs.scene.changed", change) !== true) publish("obs.scene.changed", change);
        return;
      }
      case "StreamStateChanged":
        if (data.outputState === STARTED) publish("obs.stream.started", {});
        else if (data.outputState === STOPPED) publish("obs.stream.stopped", {});
        return;
      case "RecordStateChanged":
        // The recording's file path is in this event; it is deliberately not passed on.
        if (data.outputState === STARTED) publish("obs.recording.started", {});
        else if (data.outputState === STOPPED) publish("obs.recording.stopped", {});
        return;
      case "SceneNameChanged":
        // Keep `previousScene` in step with a rename of the scene on air.
        if (onAir !== null && str(data.oldSceneName) === onAir) onAir = str(data.sceneName) || onAir;
        return;
    }
  });

  return () => {
    stopState();
    stopEvents();
  };
}
