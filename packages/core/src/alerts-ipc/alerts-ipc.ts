/**
 * Alerts as windows see them (S-09 Alerts list, S-10 alert editor, S-11 variations): the `alerts.*`
 * methods. The alerts module (../alerts) checks every value and writes its errors as sentences a
 * streamer can read, so they cross IPC as they are:
 *
 * - invalid, not-found and not-editable: `bad_request` (the window shows the words by the form);
 * - write-failed: `internal`, with the module's words.
 *
 * `alerts.test` with `{ kind }` is the older per-event test (the dashboard's Test menu, D-21), which
 * plays every alert rule for that event.
 *
 * Changes need no topic of their own: the Core publishes `settings.changed` for the area "rules"
 * after every save.
 */
import type { AppMethodHandlers } from "@showsteward/protocol";
import { AlertsError, type Alerts } from "../alerts/index.js";
import { IpcMethodError } from "../ipc/index.js";
import type { StarterRules } from "../starter-rules/index.js";

export type AlertsMethod =
  | "alerts.list"
  | "alerts.catalogue"
  | "alerts.get"
  | "alerts.save"
  | "alerts.setEnabled"
  | "alerts.remove"
  | "alerts.saveVariations"
  | "alerts.reset"
  | "alerts.tryAmount"
  | "alerts.preview"
  | "alerts.test";

export interface AlertsHandlerDeps {
  alerts: Alerts;
  /** The older per-event test. */
  starterRules: Pick<StarterRules, "testAlert">;
  /** Why an alert could not be seen on stream now, in plain words (decision record 47): a test says so and plays nothing. */
  notOnStream?: () => string | null;
  /** An overlay page is open somewhere to show it. */
  pageOpen?: () => boolean;
}

/** AlertsError messages are plain words with no secrets in them, so they cross IPC as they are. */
export function alertsIpcError(err: unknown): unknown {
  if (!(err instanceof AlertsError)) return err;
  return new IpcMethodError(err.code === "write-failed" ? "internal" : "bad_request", err.message);
}

async function call<T>(run: () => T | Promise<T>): Promise<T> {
  try {
    return await run();
  } catch (err) {
    throw alertsIpcError(err);
  }
}

/** Leaves out keys a window did not send, so the module keeps the saved value for them. */
function defined<T extends object>(value: T): T {
  return Object.fromEntries(Object.entries(value).filter(([, v]) => v !== undefined)) as T;
}

export function createAlertsHandlers({ alerts, starterRules, notOnStream, pageOpen }: AlertsHandlerDeps): Pick<AppMethodHandlers, AlertsMethod> {
  return {
    "alerts.list": () => call(() => alerts.list()),
    "alerts.catalogue": () => call(() => alerts.catalogue()),
    "alerts.get": ({ id }) => call(() => alerts.get(id)),
    "alerts.save": ({ alert, readAt }) => call(() => alerts.save(defined(alert), readAt)),
    "alerts.setEnabled": ({ id, enabled }) => call(() => alerts.setEnabled(id, enabled)),
    "alerts.remove": ({ id }) => call(() => alerts.remove(id)).then(() => null),
    "alerts.saveVariations": ({ id, variations, readAt }) => call(() => alerts.saveVariations(id, variations, readAt)),
    "alerts.reset": ({ id }) => call(() => alerts.reset(id)),
    "alerts.tryAmount": ({ id, amount }) => call(() => alerts.tryAmount(id, amount)),
    "alerts.preview": ({ id, sample, words }) => call(() => alerts.preview(id, sample ? defined(sample) : undefined, words ? defined(words) : undefined)),
    "alerts.test": (params) =>
      call(() => {
        const problem = notOnStream?.();
        if (problem) return { played: [], skipped: [], message: `No test was played. ${problem}` };
        if ("kind" in params) {
          const result = starterRules.testAlert(params.kind);
          return { played: result.played, skipped: result.skipped, message: result.message };
        }
        if (params.onlyIfOpen && pageOpen?.() === false)
          return { played: [], skipped: [], message: "No test was played. The overlay isn't open in OBS.", noPage: true as const };
        return alerts.test(params.id, params.sample ? defined(params.sample) : undefined);
      }),
  };
}
