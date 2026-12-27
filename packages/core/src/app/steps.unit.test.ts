/** The Core's start and stop (CORE-8 to CORE-10): one part that fails never takes the others with it, and Diagnostics names it. */
import { expect, it } from "vitest";
import type { HealthStatus } from "../diagnostics/index.js";
import { silentLogger } from "../ports/index.js";
import { createSteps } from "./steps.js";

it("carries on past a part that fails to start or stop and past a stray error, and says so only when there is something to say", async () => {
  const checks = new Map<string, () => HealthStatus>();
  const steps = createSteps({
    logger: silentLogger,
    clock: { now: () => new Date(2026, 11, 18, 20, 43) },
    registerHealth: (name, check) => checks.set(name, check),
  });
  const ran: string[] = [];
  expect(await steps.start("Music", () => ran.push("music"))).toBe(true);
  await steps.stop("Chat", () => {
    throw new Error("no");
  });
  expect(checks.size).toBe(0);

  expect(await steps.start("Hotkeys", () => Promise.reject(new Error("bad saved state")))).toBe(false);
  expect(await steps.start("Chat", () => ran.push("chat"))).toBe(true);
  expect(ran).toEqual(["music", "chat"]);
  const health = [...checks.values()][0]!;
  expect(health()).toEqual({
    state: "failed",
    reason: "These parts did not start: Hotkeys. The rest of ShowSteward works. Restart ShowSteward when you can. The logs say what happened.",
  });
  steps.strayError(new Error("nobody caught this"));
  expect(checks.size).toBe(1);
  expect(health().reason).toContain("last at 20:43, and it carried on");
});

it("logs an error the window process caught, with its stack, and names it in Diagnostics the same way", () => {
  const checks = new Map<string, () => HealthStatus>();
  const logged: { message: string; fields?: Record<string, unknown> }[] = [];
  const logger = {
    ...silentLogger,
    error: (message: string, fields?: Record<string, unknown>) => void logged.push({ message, ...(fields ? { fields } : {}) }),
  };
  const steps = createSteps({ logger, clock: { now: () => new Date(2026, 11, 22, 21, 5) }, registerHealth: (name, check) => checks.set(name, check) });
  const stack = "TypeError: Cannot read properties of undefined (reading 'isDestroyed')\n    at BrowserWindow.<anonymous> (host.js:280:30)";
  steps.windowFault({ kind: "exception", name: "TypeError", message: "Cannot read properties of undefined (reading 'isDestroyed')", stack });
  expect(logged).toHaveLength(1);
  expect(logged[0]!.message).toBe("Window process uncaught exception; it carried on");
  const error = logged[0]!.fields!.error as Error;
  expect([error.name, error.message, error.stack]).toEqual(["TypeError", "Cannot read properties of undefined (reading 'isDestroyed')", stack]);
  expect(checks.get("ShowSteward itself")!()).toEqual({
    state: "degraded",
    reason:
      "Something went wrong that ShowSteward did not expect, last at 21:05, and it carried on. Restart ShowSteward when you can. The logs say what happened.",
  });
  steps.windowFault({ kind: "rejection", name: "string", message: "no", stack: null });
  expect(logged[1]!.message).toBe("Window process unhandled promise rejection; it carried on");
});
