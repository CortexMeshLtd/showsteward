/**
 * The setup wizard's progress (decision record 53): `setup.*` for the windows, and whether this copy is
 * new. A copy that has been used before there was a wizard is never asked to set itself up.
 */
import { SETUP_STEPS, STEP_FEATURES, type AppMethodHandlers, type SetupState } from "@showsteward/protocol";
import type { Features } from "../features/index.js";
import type { Logger } from "../ports/index.js";
import type { Settings } from "../settings/index.js";
import { noSteps, setupArea, type SetupSettings } from "./area.js";

export interface SetupDeps {
  settings: Pick<Settings, "get" | "update" | "subscribe">;
  /** Decision 85: a step whose page isn't in the Studio's menu is left out. Absent: none is. */
  features?: Pick<Features, "state" | "subscribe">;
  logger: Logger;
  /** False in tests and other copies that must not open on the wizard: setup then counts as finished. Default: true. */
  enabled?: boolean;
}

export interface Setup {
  /**
   * Once the settings are read and before anything else writes to them. `usedBefore`: this copy's
   * starter rules were already offered, so somebody has been using it.
   */
  start(usedBefore: boolean): Promise<void>;
  state(): SetupState;
  subscribe(listener: (state: SetupState) => void): () => void;
  readonly handlers: Pick<AppMethodHandlers, "setup.get" | "setup.mark" | "setup.setStatus" | "setup.setMusic" | "setup.restart">;
}

export function createSetup(deps: SetupDeps): Setup {
  const log = deps.logger.child("setup");
  const enabled = deps.enabled ?? true;

  const stateOf = (s: SetupSettings): SetupState => {
    const shown = deps.features?.state().shown;
    const leftOut = SETUP_STEPS.filter((step) => {
      const feature = STEP_FEATURES[step];
      return shown && feature && !shown.includes(feature) && s.steps[step] !== "done";
    });
    return {
      status: enabled ? (s.status ?? "finished") : "finished",
      steps: { ...s.steps },
      doneBefore: [...s.doneBefore],
      leftOut,
      next: SETUP_STEPS.find((step) => s.steps[step] === "todo" && !leftOut.includes(step)) ?? null,
      music: [...s.music],
    };
  };
  const state = (): SetupState => stateOf(deps.settings.get(setupArea));
  const change = async (next: (s: SetupSettings) => SetupSettings): Promise<SetupState> => {
    await deps.settings.update(setupArea, next);
    return state();
  };

  return {
    async start(usedBefore) {
      if (!enabled || deps.settings.get(setupArea).status !== null) return;
      const status = usedBefore ? "finished" : "new";
      await change((s) => ({ ...s, status }));
      log.info("setup", { status });
    },
    state,
    subscribe(listener) {
      let last = JSON.stringify(state().leftOut);
      const tell = (): void => {
        const now = state();
        last = JSON.stringify(now.leftOut);
        listener(now);
      };
      const stops = [
        deps.settings.subscribe(setupArea, tell),
        deps.features?.subscribe(() => {
          if (JSON.stringify(state().leftOut) !== last) tell();
        }),
      ];
      return () => {
        for (const stop of stops) stop?.();
      };
    },
    handlers: {
      "setup.get": () => state(),
      "setup.mark": ({ step, as }) =>
        change((s) => ({
          ...s,
          status: step === "finish" && as === "done" ? "finished" : s.status,
          steps: as === "skipped" && s.steps[step] === "done" ? s.steps : { ...s.steps, [step]: as },
        })),
      "setup.setStatus": ({ status }) => change((s) => ({ ...s, status })),
      "setup.setMusic": ({ music }) => change((s) => ({ ...s, music })),
      "setup.restart": () =>
        change((s) => ({
          ...s,
          status: s.status === "finished" ? "finished" : "open",
          steps: noSteps(),
          doneBefore: SETUP_STEPS.filter((step) => s.steps[step] === "done" || s.doneBefore.includes(step)),
        })),
    },
  };
}
