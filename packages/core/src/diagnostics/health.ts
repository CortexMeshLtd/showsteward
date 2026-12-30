/**
 * "off": nothing wrong, and nothing working either: not set up, switched off, or waiting on something that is
 * (decision 62, UX-097). Shown grey, apart from "ok", and never raises the overall state.
 */
export type HealthState = "ok" | "off" | "degraded" | "failed";

/** Why a check is "off", so the windows can say it in one word: "Not set up", "Switched off", "Closed", "Not checked". */
export type HealthOff = "not-set-up" | "switched-off" | "closed" | "waiting";

/**
 * A problem the Core can put right itself, so Diagnostics (S-23) offers Fix for it.
 * "add-overlay": add ShowSteward's overlay to the scene on air in OBS (obs-sources ensure()).
 * "restart-obs": close OBS and open it again, once the streamer has said yes (obs-setup restart).
 */
export type HealthFixCode = "add-overlay" | "restart-obs";

/** A module's answer to "are you all right?", with a short plain-English reason when not ok. */
export interface HealthStatus {
  state: HealthState;
  reason?: string;
  /** Only while "off": why. Default "not-set-up". */
  off?: HealthOff;
  /** Only while not ok and the Core can fix it. */
  fix?: HealthFixCode;
}

export interface HealthReport {
  name: string;
  state: HealthState;
  reason: string;
  /** Set exactly when the state is "off". */
  off?: HealthOff;
  fix?: HealthFixCode;
}

/** Synchronous and cheap: report state the module already holds, do not probe the network. */
export type HealthCheck = () => HealthStatus;

export interface HealthRegistry {
  /** Register (or replace) a named check. Returns a function that removes it. */
  register(name: string, check: HealthCheck): () => void;
  /** Every check's current result, in registration order. A check that throws reports "failed". */
  list(): HealthReport[];
}

export function createHealthRegistry(redact: (text: string) => string): HealthRegistry {
  const checks = new Map<string, HealthCheck>();
  return {
    register(name, check) {
      checks.delete(name);
      checks.set(name, check);
      return () => {
        if (checks.get(name) === check) checks.delete(name);
      };
    },
    list() {
      return [...checks].map(([name, check]) => {
        try {
          const { state, reason, fix, off } = check();
          return {
            name,
            state,
            reason: redact(reason ?? (state === "ok" ? "Working" : state === "off" ? "Not set up" : "")),
            ...(state === "off" ? { off: off ?? "not-set-up" } : {}),
            ...(fix && state !== "ok" && state !== "off" ? { fix } : {}),
          };
        } catch (err) {
          return { name, state: "failed" as const, reason: redact(`The health check itself failed: ${err instanceof Error ? err.message : String(err)}`) };
        }
      });
    },
  };
}
