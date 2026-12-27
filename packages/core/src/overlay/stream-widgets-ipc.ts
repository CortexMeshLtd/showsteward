/**
 * The event list's and Top of the stream's state for their settings pages (S-O12, S-O15): the
 * events the list holds, who leads each top, and "Start again now" with its Undo.
 */
import type { AppMethodHandlers, StreamWidgetsState } from "@showsteward/protocol";
import { IpcMethodError } from "../ipc/index.js";
import type { OverlayEventsTracker } from "./event-list.js";
import type { StreamTopsTracker } from "./stream-tops.js";

export type StreamWidgetsMethod = "streamWidgets.state" | "streamWidgets.resetTops" | "streamWidgets.undoResetTops";

export interface StreamWidgetsHandlerDeps {
  events: Pick<OverlayEventsTracker, "values">;
  tops: Pick<StreamTopsTracker, "values" | "leaders" | "reset" | "undoReset" | "canUndo">;
}

export function createStreamWidgetsHandlers(deps: StreamWidgetsHandlerDeps): Pick<AppMethodHandlers, StreamWidgetsMethod> {
  const state = (): StreamWidgetsState => ({
    events: deps.events.values().items.map(({ id, kind, name, amount, at }) => ({ id, kind, name, amount, at })),
    tops: { leaders: deps.tops.leaders(), startedAt: deps.tops.values().startedAt, canUndo: deps.tops.canUndo() },
  });
  return {
    "streamWidgets.state": () => state(),
    "streamWidgets.resetTops": async () => {
      await deps.tops.reset();
      return state();
    },
    "streamWidgets.undoResetTops": async () => {
      if (!(await deps.tops.undoReset())) throw new IpcMethodError("bad_request", "It is too late to undo that: the tops have already started again.");
      return state();
    },
  };
}
