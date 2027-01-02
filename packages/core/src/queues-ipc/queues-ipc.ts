/**
 * The queues as windows see them (S-18 Queues, D-20 alert queue controls): the `queues.*` methods.
 * The state also goes out on the `queues.state` topic after every change (wired in app/core.ts).
 *
 * Settings live in the `scheduler` settings area. Saving writes the area; the Core applies the new
 * settings to the scheduler from the area's subscription, so a profile import is applied the same
 * way. A write that fails answers `internal`.
 */
import { defaultQueueSettings, type AppMethodHandlers, type QueueSettings, type QueueSettingsPatch } from "@showsteward/protocol";
import type { CatchUp } from "../catch-up/index.js";
import { IpcMethodError } from "../ipc/index.js";
import type { Engine } from "../engine/index.js";
import type { Logger } from "../ports/index.js";
import { schedulerArea, type Scheduler } from "../scheduler/index.js";
import { unsavedWords, type Settings } from "../settings/index.js";

export type QueuesMethod =
  | "queues.getState"
  | "queues.pause"
  | "queues.resume"
  | "queues.skip"
  | "queues.clear"
  | "queues.hold"
  | "queues.release"
  | "queues.approve"
  | "queues.reject"
  | "queues.replay"
  | "queues.getSettings"
  | "queues.saveSettings"
  | "queues.resetSettings";

export interface QueuesHandlerDeps {
  scheduler: Scheduler;
  settings: Pick<Settings, "get" | "set">;
  logger: Logger;
  /** D-28: letting held alerts play, in one catch-up alert or one by one. Without it a release only goes to the scheduler. */
  catchUp?: Pick<CatchUp, "release">;
  /** Clear also drops the rules, and the held chat commands, that wait behind the plays (decision record 70). */
  engine?: Pick<Engine, "clearWaiting">;
  /** Why this play could not be seen on stream now, in plain words (decision record 47): it is not replayed, and stays in the list. */
  cannotReplay?: (jobId: string) => string | null;
}

const defined = <T extends object>(value: T): Partial<T> => Object.fromEntries(Object.entries(value).filter(([, v]) => v !== undefined)) as Partial<T>;

/** The saved settings with the fields sent changed. */
export function mergeQueueSettings(current: QueueSettings, patch: QueueSettingsPatch): QueueSettings {
  const { modes, ...rest } = patch;
  return { ...current, ...defined(rest), modes: { ...current.modes, ...(modes ? defined(modes) : {}) } };
}

export function createQueuesHandlers({ scheduler, settings, logger, catchUp, engine, cannotReplay }: QueuesHandlerDeps): Pick<AppMethodHandlers, QueuesMethod> {
  const log = logger.child("queues-ipc");
  const save = async (value: QueueSettings): Promise<QueueSettings> => {
    try {
      await settings.set(schedulerArea, value);
    } catch (err) {
      log.warn("could not save the queue settings", { error: err });
      throw new IpcMethodError("internal", unsavedWords(err) ?? "The queue settings could not be saved. Try again.");
    }
    return settings.get(schedulerArea);
  };

  return {
    "queues.getState": () => scheduler.state(),
    "queues.pause": ({ lane }) => {
      scheduler.pause(lane);
      return null;
    },
    "queues.resume": ({ lane }) => {
      scheduler.resume(lane);
      return null;
    },
    "queues.skip": ({ lane, jobId }) => ({ skipped: scheduler.skip(lane, jobId) }),
    "queues.clear": ({ lane }) => {
      const plays = scheduler.clear(lane);
      // In the same turn: a rule whose play was just dropped would otherwise go on to its next step.
      const starts = engine?.clearWaiting(plays.runs, { everything: lane === undefined || lane === "alerts" });
      return { cleared: plays.cleared + (starts?.cleared ?? 0), kept: plays.kept + (starts?.kept ?? 0) };
    },
    "queues.hold": ({ lane }) => {
      scheduler.hold(lane);
      return null;
    },
    "queues.release": ({ lane, mode }) => {
      // The Alerts lane (D-28): "summary" is "Catch up in one", "play" is "Play them one by one".
      if (catchUp && lane === "alerts") return catchUp.release(mode === "summary" ? "catch-up" : "one-by-one");
      const held = scheduler.release(lane, mode ? { mode } : {});
      return { lanes: held.lanes, total: held.total, byEventType: held.byEventType, test: held.test, caughtUp: held.caughtUp, summary: null, note: null };
    },
    "queues.approve": ({ jobId }) => ({ ok: scheduler.approve(jobId) }),
    "queues.reject": ({ jobId }) => ({ ok: scheduler.reject(jobId) }),
    "queues.replay": ({ jobId, test }) => {
      const reason = cannotReplay?.(jobId) ?? null;
      return reason === null ? scheduler.replay(jobId, test === undefined ? {} : { test }) : { ok: false, reason };
    },
    "queues.getSettings": () => settings.get(schedulerArea),
    "queues.saveSettings": ({ settings: patch }) => save(mergeQueueSettings(settings.get(schedulerArea), patch)),
    "queues.resetSettings": () => save(defaultQueueSettings()),
  };
}
