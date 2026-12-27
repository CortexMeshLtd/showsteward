/**
 * The Core's start and stop, one guarded step at a time. A part that fails to start is logged and
 * named in Diagnostics, and the rest of ShowSteward opens without it; a step that fails while
 * stopping is logged and the next one still runs. Errors nobody caught are counted here too
 * (app/main.ts), so the Core can carry on and say so.
 */
import type { WindowFault } from "@showsteward/protocol";
import type { HealthStatus } from "../diagnostics/index.js";
import type { Clock, Logger } from "../ports/index.js";

export interface Steps {
  /** Starts one part. False when it failed; never throws. `what` is named in Diagnostics: "Music". */
  start(what: string, fn: () => unknown): Promise<boolean>;
  /** One step of stopping. Never throws. */
  stop(what: string, fn: () => unknown): Promise<void>;
  /** An error nobody caught, which the Core carries on after. */
  strayError(err: unknown): void;
  /** The same, from the window process (app.windowFault): it caught the error, logged it and carried on. */
  windowFault(fault: WindowFault): void;
}

export interface StepsDeps {
  logger: Logger;
  clock: Clock;
  /** Adds the check the first time there is something to say, so a healthy ShowSteward shows no extra row. */
  registerHealth: (name: string, check: () => HealthStatus) => unknown;
  /** Tests only: told each step as it begins. */
  heard?: (kind: "start" | "stop", what: string) => void;
}

export function createSteps(deps: StepsDeps): Steps {
  const { logger, clock } = deps;
  const failed: string[] = [];
  let lastStray: Date | null = null;
  let registered = false;

  const health = (): HealthStatus => {
    const notes: string[] = [];
    if (failed.length > 0) notes.push(`These parts did not start: ${failed.join(", ")}. The rest of ShowSteward works.`);
    if (lastStray) {
      const at = lastStray.toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" });
      notes.push(`Something went wrong that ShowSteward did not expect, last at ${at}, and it carried on.`);
    }
    return { state: failed.length > 0 ? "failed" : "degraded", reason: `${notes.join(" ")} Restart ShowSteward when you can. The logs say what happened.` };
  };
  const show = (): void => {
    if (registered) return;
    registered = true;
    deps.registerHealth("ShowSteward itself", health);
  };

  return {
    async start(what, fn) {
      deps.heard?.("start", what);
      try {
        await fn();
        return true;
      } catch (err) {
        logger.error(`${what} did not start`, { error: err });
        if (!failed.includes(what)) failed.push(what);
        show();
        return false;
      }
    },
    async stop(what, fn) {
      deps.heard?.("stop", what);
      try {
        await fn();
      } catch (err) {
        logger.warn(`${what} did not stop cleanly; carrying on`, { error: err });
      }
    },
    strayError(err) {
      logger.error("Core unhandled promise rejection; carrying on", { error: err });
      lastStray = clock.now();
      show();
    },
    windowFault(fault) {
      // Rebuilt as an Error, so the log holds it as it holds the Core's own (name, message, stack).
      const error = Object.assign(new Error(fault.message), { name: fault.name, stack: fault.stack ?? undefined });
      const what = { exception: "uncaught exception", rejection: "unhandled promise rejection", page: "lost a window's page" }[fault.kind];
      logger.error(`Window process ${what}; it carried on`, { error });
      lastStray = clock.now();
      show();
    },
  };
}
