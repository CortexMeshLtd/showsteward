/**
 * The OBS state as windows get it (`obs.getState` and the `obs.state` topic).
 *
 * The OBS module changes its state on every 2-second health poll while connected, mostly figures
 * (CPU, bitrate, durations) that the Status card does not show. So the topic is sent only when
 * something a window shows has changed (`shownKey`), and then at most once a second: the first
 * change goes out at once, and later changes inside that second are joined into one message at
 * its end. A window that wants fresh figures asks `obs.getState`.
 */
import type { ObsWindowState } from "@showsteward/protocol";
import type { Obs } from "../obs/index.js";
import { systemSchedule, type Clock, type Schedule } from "../ports/index.js";

/** Why nothing OBS-related works when the Core runs without OBS (SHOWSTEWARD_OBS=off, tests). */
export const OBS_OFF_REASON = "OBS control is switched off in this copy of ShowSteward.";
/** The shortest gap between two `obs.state` messages. */
export const OBS_TOPIC_MIN_GAP_MS = 1_000;
/** The contract's limit on scenes in one message. */
const MAX_SCENES = 1000;

const OFF_STATE: ObsWindowState = {
  status: "off",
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
  available: false,
  unavailableReason: OBS_OFF_REASON,
};

/** The window's view of the module's state, or the "switched off in this copy" state. */
export function obsWindowState(obs: Pick<Obs, "state"> | null): ObsWindowState {
  if (!obs) return structuredClone(OFF_STATE);
  const state = obs.state();
  return { ...state, scenes: state.scenes.slice(0, MAX_SCENES), available: true, unavailableReason: null };
}

/**
 * Everything a window shows, as one string: two states with the same key look the same on
 * screen. Left out: the health figures. When the next attempt is stays in: windows count down to it
 * (X-01, S-04), and X-16 knows from it that Check again has finished.
 */
export function shownKey(state: ObsWindowState): string {
  const r = state.readings;
  return JSON.stringify([
    state.available,
    state.status,
    state.problem,
    state.versionWarning,
    state.version,
    state.connection,
    state.nextAttemptAt,
    state.scenes,
    state.currentScene,
    state.sceneCollection,
    state.connectedAt,
    state.mics,
    state.warnings,
    r && [r.streaming, r.reconnecting, r.recording, r.recordPaused],
  ]);
}

export interface ObsStateFeedDeps {
  obs: Pick<Obs, "state" | "subscribe">;
  publish: (state: ObsWindowState) => void;
  clock: Clock;
  schedule?: Schedule;
  minGapMs?: number;
}

/** Follows the module and publishes what windows need to see. Returns a function that stops it. */
export function startObsStateFeed(deps: ObsStateFeedDeps): () => void {
  const schedule = deps.schedule ?? systemSchedule;
  const gap = deps.minGapMs ?? OBS_TOPIC_MIN_GAP_MS;
  const now = (): number => deps.clock.now().getTime();
  // Windows get the current state when they subscribe, so the feed starts from it.
  let lastKey = shownKey(obsWindowState(deps.obs));
  let lastAt = Number.NEGATIVE_INFINITY;
  let cancelPending: (() => void) | null = null;

  function send(): void {
    const state = obsWindowState(deps.obs);
    lastKey = shownKey(state);
    lastAt = now();
    deps.publish(state);
  }

  const unsubscribe = deps.obs.subscribe(() => {
    if (cancelPending) return; // the message at the end of this second carries it
    if (shownKey(obsWindowState(deps.obs)) === lastKey) return;
    // Never longer than the gap, even when Windows has put the clock back since the last one.
    const wait = Math.min(gap, lastAt + gap - now());
    if (wait <= 0) {
      send();
      return;
    }
    cancelPending = schedule(() => {
      cancelPending = null;
      // Even when it is back to what was sent last: a window opened meanwhile was given the state in between.
      send();
    }, wait);
  });

  return () => {
    unsubscribe();
    cancelPending?.();
    cancelPending = null;
  };
}
