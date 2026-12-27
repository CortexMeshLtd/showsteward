/**
 * How an action asks for its turn in a lane. One place for what every queued action must do: say
 * whose play it is, and wait with the action's own time limit standing still, so nothing held is
 * stopped because it waited (decision record 45).
 */
import type { ActionContext } from "../engine/index.js";
import type { PlayAnswer, PlayRequest, RequestPlay } from "./scheduler.js";

/** The parts of an action's context a turn needs. */
export type TurnContext = Pick<ActionContext, "rule" | "event" | "runId" | "test" | "replay" | "rehearsal" | "again" | "signal" | "whileQueued">;

/** Waits for the action's turn. `play.signal` defaults to the action's own. */
export function takeTurn(
  requestPlay: RequestPlay,
  ctx: TurnContext,
  play: Omit<PlayRequest, "rule" | "event" | "runId" | "test" | "replay" | "rehearsal" | "again">,
): Promise<PlayAnswer> {
  const turn = requestPlay({
    signal: ctx.signal,
    ...play,
    rule: ctx.rule,
    event: ctx.event,
    runId: ctx.runId,
    test: ctx.test,
    ...(ctx.replay ? { replay: true } : {}),
    ...(ctx.again ? { again: ctx.again } : {}),
    // A rehearsal's play is left out when the rehearsal ends, never played afterwards (D-47, lesson 138).
    ...(ctx.rehearsal === true ? { rehearsal: true } : {}),
  });
  return ctx.whileQueued ? ctx.whileQueued(turn) : turn;
}
