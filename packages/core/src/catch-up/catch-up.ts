/**
 * Hold alerts, then catch up (mock-ups D-28 and O-09; decision records 29 and 36; roadmap 6a.8).
 *
 * Holding is the scheduler's (raids are never held). Letting them play is decided here:
 * - "one-by-one" ("Play them one by one"): what was held plays in order with the usual gap.
 * - "catch-up" ("Catch up in one"): the scheduler marks the held follows, subs, gifts, cheers and
 *   donations "In the catch-up" (each still replayable), and one catch-up event is published with
 *   what they were. The Catch-up alert (S-09) plays on it, first; anything else that was held
 *   (rewards, commands, test alerts) plays on its own after it. Nothing held is lost.
 * - "queues-setting": S-18's choice: a catch-up when 3 or more are held, else one by one.
 *
 * A catch-up is only played when something held goes into one and an alert will show it; otherwise
 * the held alerts play one by one and the result says why. Two rule actions, for a rule (hold when
 * the BRB scene comes on), and later hotkeys and deck buttons: "alerts.hold" and "alerts.release".
 */
import { randomUUID } from "node:crypto";
import { CATCH_UP_EVENT, CATCH_UP_MAIN_FROM, catchUpSummary, type QueueReleaseResult, type Result, type StreamEvent } from "@showsteward/protocol";
import type { ActionDefinition, PublishInput } from "../engine/index.js";
import type { Logger } from "../ports/index.js";
import type { Scheduler } from "../scheduler/index.js";

/** The engine actions (S-17 rules now; hotkeys and deck buttons when they come, M11). */
export const CATCH_UP_ACTIONS = { hold: "alerts.hold", release: "alerts.release" } as const;

/** How held alerts come back: in one catch-up, one by one, or as S-18 says. */
export const RELEASE_HOWS = ["catch-up", "one-by-one", "queues-setting"] as const;
export type ReleaseHow = (typeof RELEASE_HOWS)[number];

export interface CatchUpDeps {
  scheduler: Pick<Scheduler, "state" | "release" | "hold" | "settings">;
  /** The event bus's publish: the catch-up event goes to every rule that wants it. */
  publish: (input: PublishInput) => Result<StreamEvent>;
  /** Whether an alert will show a catch-up: an enabled rule on the catch-up event that plays something on the overlay. */
  catchUpAlertOn: () => boolean;
  /** Decision 66: drops the held sounds, which can't be summed up, giving their points back. Called just before a catch-up gathers the alerts. */
  dropHeld?: () => number;
  logger: Logger;
  newId?: () => string;
}

export interface CatchUp {
  /** Holds alerts. False when they already were. */
  hold(): boolean;
  /** Lets held alerts play. Nothing happens (all zeros) when they were not held. */
  release(how: ReleaseHow): QueueReleaseResult;
  readonly holdAction: ActionDefinition<Record<string, never>>;
  readonly releaseAction: ActionDefinition<{ how: ReleaseHow }>;
}

const NOTES = {
  panic: "The panic button is holding them until you press Undo. Then you choose how they play.",
  off: "The Catch-up alert is turned off, so the held alerts play one by one. Turn it on in Alerts to catch up in one.",
  nothing: "Nothing held goes into a catch-up (raids, rewards and tests play on their own), so the held alerts play one by one.",
  failed: (why: string) => `The catch-up alert could not be played (${why}). Every held alert is in Activity, where you can replay it.`,
} as const;

function parseRelease(params: Record<string, unknown>): { how: ReleaseHow } {
  const { how = "catch-up" } = params;
  if (!(RELEASE_HOWS as readonly unknown[]).includes(how)) throw new Error("how must be catch-up, one-by-one or queues-setting");
  return { how: how as ReleaseHow };
}

const HOW_WORDS: Readonly<Record<ReleaseHow, string>> = {
  "catch-up": "catch up in one",
  "one-by-one": "play them one by one",
  "queues-setting": "let them play as set in Taking turns",
};

export function createCatchUp(deps: CatchUpDeps): CatchUp {
  const log = deps.logger.child("catch-up");
  const newId = deps.newId ?? randomUUID;
  const alerts = () => deps.scheduler.state().lanes.find((l) => l.id === "alerts");

  function hold(): boolean {
    if (alerts()?.held) return false;
    deps.scheduler.hold("alerts");
    return true;
  }

  function release(how: ReleaseHow): QueueReleaseResult {
    const lane = alerts();
    const result = (held: ReturnType<Scheduler["release"]>, note: string | null): QueueReleaseResult => ({
      lanes: held.lanes,
      total: held.total,
      byEventType: held.byEventType,
      test: held.test,
      caughtUp: held.caughtUp,
      summary: held.catchUp ? catchUpSummary(held.catchUp.kinds, "window") : null,
      note,
    });
    if (!lane?.held) return { lanes: [], total: 0, byEventType: {}, test: 0, caughtUp: 0, summary: null, note: null };
    // The scheduler keeps them too; asking ends only a hold from before the panic.
    if (lane.heldBy === "panic") return result(deps.scheduler.release("alerts", { mode: "play" }), NOTES.panic);
    const waiting = lane.heldCounts.total + lane.heldCounts.test;
    const wanted =
      how === "queues-setting" ? (deps.scheduler.settings().heldRelease === "catch-up" && waiting >= CATCH_UP_MAIN_FROM ? "catch-up" : "one-by-one") : how;
    if (wanted === "one-by-one") return result(deps.scheduler.release("alerts", { mode: "play" }), null);
    if (!lane.heldCatchUp) return result(deps.scheduler.release("alerts", { mode: "play" }), waiting > 0 ? NOTES.nothing : null);
    if (!deps.catchUpAlertOn()) return result(deps.scheduler.release("alerts", { mode: "play" }), NOTES.off);

    const eventId = newId();
    deps.dropHeld?.();
    const held = deps.scheduler.release("alerts", { mode: "summary", catchUpEventId: eventId });
    if (!held.catchUp) return result(held, null);
    const published = deps.publish({ id: eventId, type: CATCH_UP_EVENT, source: "showsteward", payload: held.catchUp });
    if (!published.ok) {
      log.warn("the catch-up could not be published", { reason: published.error });
      return result(held, NOTES.failed(published.error));
    }
    log.info("caught up in one", { events: held.catchUp.events, kinds: held.catchUp.kinds.map((k) => k.kind), caughtUp: held.caughtUp });
    return result(held, null);
  }

  return {
    hold,
    release,
    holdAction: {
      name: CATCH_UP_ACTIONS.hold,
      label: "Hold alerts",
      outsideEffects: false,
      parse: () => ({}),
      run(_params, ctx) {
        if (ctx.test) return ctx.note("Test run: would hold alerts. New ones would wait until they are let play.");
        ctx.note(hold() ? "Alerts are held. New ones wait until they are let play; raids still play." : "Alerts were already held.");
      },
    },
    releaseAction: {
      name: CATCH_UP_ACTIONS.release,
      label: "Let held alerts play",
      outsideEffects: false,
      parse: parseRelease,
      run({ how }, ctx) {
        if (ctx.test) return ctx.note(`Test run: would ${HOW_WORDS[how]}.`);
        const done = release(how);
        if (done.lanes.length === 0) return ctx.note("Alerts were not held, so there was nothing to let play.");
        const words = done.summary
          ? `Caught up in one: ${done.summary}.`
          : `${done.total + done.test} held ${done.total + done.test === 1 ? "alert plays" : "alerts play"} one by one.`;
        ctx.note(done.note ? `${words} ${done.note}` : words);
      },
    },
  };
}
