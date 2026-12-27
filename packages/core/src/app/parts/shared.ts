/**
 * What app/core.ts and its groups (this folder) have in common. A group is one plain function: it makes a few modules that
 * belong together from what it is given, and hands back what the rest needs of them, with their requests, their state topics
 * and their start. createCore calls each in order; app/core-order.int.test.ts holds that order.
 */
import type { createDiagnostics } from "../../diagnostics/index.js";
import type { createActionRegistry, createEventBus } from "../../engine/index.js";
import type { Clock, Logger, SecretStore } from "../../ports/index.js";
import type { createSettings } from "../../settings/index.js";
import type { CoreDeps } from "../core-deps.js";
import type { Publish } from "../state-topics.js";
import type { Steps } from "../steps.js";

export interface Shared {
  deps: CoreDeps;
  settings: ReturnType<typeof createSettings>;
  secrets: SecretStore;
  clock: Clock;
  logger: Logger;
  diagnostics: ReturnType<typeof createDiagnostics>;
  bus: ReturnType<typeof createEventBus>;
  actions: ReturnType<typeof createActionRegistry>;
  steps: Steps;
  /** Undone in this order as the Core stops. */
  cleanups: (() => unknown)[];
  /** To every window that listens. */
  publish: Publish;
}
