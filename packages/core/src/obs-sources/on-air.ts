/**
 * The "overlay in OBS" health check: is ShowSteward's overlay in the scene on air? Health checks
 * are synchronous and never read OBS themselves, so this keeps the last answer from
 * ObsSources.onAir() and reads OBS again when something that could change it happens: OBS
 * connects, the scene on air changes, a source or scene item is created, removed, renamed, shown
 * or hidden, or a scene is renamed. Reads are put off a moment so a burst of events (adding the overlay sends
 * several) costs one read. A plain scene switch, the commonest of them, says so to onAir(), which then needs no read
 * of every scene. A read that fails is tried again a little later.
 *
 * Words: while OBS is not connected the check passes and says it cannot look, as the other
 * connection checks do (chat: "Not connected to Twitch, so ..."). The OBS check says why.
 * When the overlay is missing it is a warning with the "add-overlay" fix, which Diagnostics shows
 * as Fix: the same action as the OBS panel's "Add the overlay to this scene". An overlay that is
 * in the scene but hidden (its eye is off) is the streamer's own doing, so it is only said. In the
 * scene and showing, it is still a warning while its page has not loaded (page-watch.ts). When OBS's own browser has
 * stopped, the fix is "restart-obs", where ShowSteward can do that.
 */
import type { HealthStatus } from "../diagnostics/index.js";
import type { Obs } from "../obs/index.js";
import { systemSchedule, type Logger, type Schedule } from "../ports/index.js";
import type { ObsSources, OverlayOnAir } from "./sources.js";

/** The check's name in the health list ("Overlay in OBS" in Diagnostics). */
export const OVERLAY_ON_AIR_CHECK = "overlay in OBS";

/** OBS events after which the answer may have changed (obs-websocket v5: Config, Scenes, Inputs and SceneItems events). */
const RECHECK_ON: ReadonlySet<string> = new Set([
  "CurrentSceneCollectionChanged",
  "CurrentProgramSceneChanged",
  "SceneNameChanged",
  "SceneItemCreated",
  "SceneItemRemoved",
  "SceneItemEnableStateChanged",
  "InputCreated",
  "InputRemoved",
  "InputNameChanged",
]);

export interface OverlayOnAirCheckDeps {
  obs: Pick<Obs, "state" | "subscribe" | "onEvent">;
  sources: Pick<ObsSources, "onAir">;
  /** False while the overlay server is not running: adding the overlay would fail, so no Fix is offered. */
  overlayReady?: () => boolean;
  /** True once the overlay's page has been away for a while with OBS connected (PageWatch.away). Default: never. */
  pageAway?: () => boolean;
  /** True when that is because OBS's own browser has stopped (PageWatch.stalled). Default: never. */
  pageStalled?: () => boolean;
  /** ShowSteward can close OBS and open it again on this computer (ObsSetup.canRestart). */
  canRestart?: () => boolean;
  /** Called after the answer changes, so the health topic can be published at once. */
  onChange?: () => void;
  logger: Logger;
  schedule?: Schedule;
  /** How long a burst of events is waited out before OBS is read. Default 250 ms. */
  settleMs?: number;
  /** When a read that failed is tried again. Default 15 s. */
  retryMs?: number;
}

export interface OverlayOnAirCheck {
  /** Starts following OBS, and reads it now if it is connected. */
  start(): void;
  stop(): void;
  /** Reads OBS again soon (for example once the overlay server has started). */
  recheck(): void;
  /** For diagnostics.registerHealth. */
  health(): HealthStatus;
  /** The last answer (Read aloud's X-19 card), or null while OBS is not connected or not read yet. */
  answer(): OverlayOnAir | null;
}

const quote = (name: string): string => `"${name}"`;

export function createOverlayOnAirCheck(deps: OverlayOnAirCheckDeps): OverlayOnAirCheck {
  const log = deps.logger.child("obs-sources");
  const schedule = deps.schedule ?? systemSchedule;
  const settleMs = deps.settleMs ?? 250;
  const retryMs = deps.retryMs ?? 15_000;
  let answer: OverlayOnAir | null = null;
  let running = false;
  /** Bumped by every read and by disconnecting, so an answer that arrives late is dropped. */
  let generation = 0;
  /** Only the scene on air has changed since the last answer. */
  let switched = false;
  let cancelTimer: (() => void) | null = null;
  const unsubscribe: (() => void)[] = [];
  let wasConnected = false;

  const connected = (): boolean => deps.obs.state().status === "connected";

  function set(next: OverlayOnAir | null): void {
    const changed = JSON.stringify(next) !== JSON.stringify(answer);
    answer = next;
    if (changed) deps.onChange?.();
  }

  function later(ms: number, onlySwitched = false): void {
    if (!running) return;
    if (!onlySwitched) switched = false;
    cancelTimer?.();
    cancelTimer = schedule(() => {
      cancelTimer = null;
      void read();
    }, ms);
  }

  async function read(): Promise<void> {
    if (!running || !connected()) return;
    const mine = ++generation;
    const options = { switched };
    switched = true;
    let next: OverlayOnAir;
    try {
      next = await deps.sources.onAir(options);
    } catch (err) {
      next = { status: "unknown", message: "ShowSteward could not check the scene on air for its overlay. The details are in ShowSteward's log." };
      log.warn("could not check the scene on air for the overlay", { error: err });
    }
    if (!running || mine !== generation) return;
    set(next);
    if (next.status === "unknown") later(retryMs);
  }

  return {
    start() {
      if (running) return;
      running = true;
      wasConnected = connected();
      unsubscribe.push(
        deps.obs.onEvent((eventType) => {
          if (RECHECK_ON.has(eventType)) later(settleMs, eventType === "CurrentProgramSceneChanged");
        }),
        deps.obs.subscribe(() => {
          const now = connected();
          if (now === wasConnected) return;
          wasConnected = now;
          if (now) later(settleMs);
          else {
            generation++;
            cancelTimer?.();
            cancelTimer = null;
            set(null);
          }
        }),
      );
      if (wasConnected) later(0);
    },
    stop() {
      running = false;
      generation++;
      cancelTimer?.();
      cancelTimer = null;
      for (const off of unsubscribe.splice(0)) off();
    },
    recheck() {
      if (connected()) later(settleMs);
    },
    answer: () => (connected() ? answer : null),
    health() {
      if (!connected()) return { state: "off", off: "waiting", reason: "Not connected to OBS, so ShowSteward cannot check the scene on air." };
      if (answer === null || answer.status === "not-connected") return { state: "ok", reason: "Checking the scene on air in OBS." };
      const fix = deps.overlayReady && !deps.overlayReady() ? {} : { fix: "add-overlay" as const };
      switch (answer.status) {
        case "on-air":
          if (deps.pageStalled?.())
            return {
              state: "degraded",
              reason: `The ShowSteward Overlay is in ${quote(answer.sceneName)}, the scene on air, but OBS has stopped loading web pages, so viewers will not see alerts. Refresh in OBS doesn't help with this: OBS has to be closed and opened again.`,
              ...(deps.canRestart?.() ? { fix: "restart-obs" as const } : {}),
            };
          if (deps.pageAway?.())
            return {
              state: "degraded",
              reason: `The ShowSteward Overlay is in ${quote(answer.sceneName)}, the scene on air, but its page has not loaded, so viewers will not see alerts. In OBS, select ${quote(answer.sourceName)} and press Refresh under the preview.`,
            };
          return { state: "ok", reason: `The ShowSteward Overlay is in ${quote(answer.sceneName)}, the scene on air.` };
        case "hidden":
          return {
            state: "degraded",
            reason: `The ShowSteward Overlay is in ${quote(answer.sceneName)}, the scene on air, but it is hidden there, so viewers will not see alerts. Click the eye beside ${quote(answer.sourceName)} in OBS to show it.`,
          };
        case "not-in-scene":
          return {
            state: "degraded",
            reason: answer.sourceExists
              ? `The ShowSteward Overlay is not in ${quote(answer.sceneName)}, the scene on air, so viewers will not see alerts there.`
              : `The ShowSteward Overlay is not in OBS yet, so viewers will not see alerts in ${quote(answer.sceneName)}, the scene on air.`,
            ...fix,
          };
        case "name-taken":
          return { state: "degraded", reason: answer.message };
        case "unknown":
          return { state: "degraded", reason: answer.message };
      }
    },
  };
}
