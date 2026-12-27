/** Rehearsal as windows see it (D-47): the `rehearsal.*` methods. The `rehearsal.state` topic is published by app/core.ts. */
import type { AppMethodHandlers, RehearsalResult } from "@showsteward/protocol";
import type { RehearsalPress, RehearsalRun } from "./run.js";

export type RehearsalMethod = Extract<keyof AppMethodHandlers, `rehearsal.${string}`>;

export function createRehearsalHandlers(run: RehearsalRun): Pick<AppMethodHandlers, RehearsalMethod> {
  const result = (did: RehearsalPress): RehearsalResult =>
    did.ok ? { ok: true, state: run.state() } : { ok: false, state: run.state(), reason: did.reason.slice(0, 300) };
  return {
    "rehearsal.get": () => run.state(),
    "rehearsal.start": async ({ show, busy }) => result(await run.begin({ show, busy })),
    "rehearsal.end": async () => result(await run.end()),
    "rehearsal.busy": ({ busy }) => result(run.setBusy(busy)),
    "rehearsal.make": ({ what }) => result(run.make(what)),
    "rehearsal.done": () => result(run.done()),
  };
}
