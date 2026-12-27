/**
 * The counters, as the Core last said (S-27, S-28, D-27). The `counters.state` topic sends the
 * whole list first on subscribe and again after any change, from any window, chat, a rule or the
 * overlay layout, so every screen that shows a count follows it by itself. `counters.list` is asked
 * once more whenever the connection comes back.
 */
import { useCallback, useEffect, useRef, useState } from "react";
import type { CounterChange, CountersList, CounterView } from "@showsteward/protocol";
import { useToaster } from "@showsteward/ui";
import type { ConnectionState, ShowStewardBridge } from "../../bridge/api.js";
import { useBridge } from "../bridge.js";
import { failureText } from "../commands/commands-format.js";
import { useConnection } from "../connections/use-connection.js";
import { useLayoutContents, useLayouts } from "../overlays/overlay-frame.js";
import { placeOf, whereInLayouts, type CounterInLayout } from "./counters-format.js";

export type CountersState = { kind: "loading" } | { kind: "error" } | { kind: "ready"; list: CountersList };

export interface CountersData {
  state: CountersState;
  /** The list as last known, or null. */
  list: CountersList | null;
  /** Takes a counter the Core has just answered with, before the topic brings it. */
  put: (counter: CounterView) => void;
  reload: () => Promise<void>;
}

export function useCountersData(bridge: ShowStewardBridge, connection: ConnectionState | null): CountersData {
  const [state, setState] = useState<CountersState>({ kind: "loading" });
  const last = useRef<CountersList | null>(null);
  const take = useCallback((list: CountersList): void => {
    last.current = list;
    setState({ kind: "ready", list });
  }, []);

  const reload = useCallback(async (): Promise<void> => {
    try {
      take(await bridge.request("counters.list", {}));
    } catch {
      if (!last.current) setState({ kind: "error" });
    }
  }, [bridge, take]);

  useEffect(() => bridge.subscribe("counters.state", take), [bridge, take]);

  const was = useRef<ConnectionState | null>(null);
  useEffect(() => {
    if (connection === null) return;
    const before = was.current;
    was.current = connection;
    if (connection === "connected" && before !== "connected") void reload();
  }, [connection, reload]);

  const put = useCallback(
    (counter: CounterView): void => {
      const list = last.current;
      if (!list) return;
      const at = list.counters.findIndex((c) => c.id === counter.id);
      take({ ...list, counters: at < 0 ? [...list.counters, counter] : list.counters.map((c) => (c.id === counter.id ? counter : c)) });
    },
    [take],
  );

  return { state, list: state.kind === "ready" ? state.list : last.current, put, reload };
}

/** −, +, a typed number and Reset, with the Core's words in a toast when it refuses. */
export function useCounterChange(bridge: ShowStewardBridge, put: (counter: CounterView) => void): (change: CounterChange) => Promise<boolean> {
  const toaster = useToaster();
  return useCallback(
    async (change: CounterChange): Promise<boolean> => {
      try {
        put(await bridge.request("counters.change", change));
        return true;
      } catch (err) {
        toaster.show({ kind: "problem", title: "The count did not change", text: failureText(err, "change") });
        return false;
      }
    },
    [bridge, put, toaster],
  );
}

/**
 * A switch or tick box that shows the new state at once and follows the Core once it answers (or
 * goes back if the Core refuses).
 */
export function useSwitch(
  server: boolean,
  send: (on: boolean) => Promise<unknown>,
): { checked: boolean; onChange: (event: { currentTarget: { checked: boolean } }) => void } {
  const [draft, setDraft] = useState<boolean | null>(null);
  return {
    checked: draft ?? server,
    onChange: (event) => {
      const on = event.currentTarget.checked;
      setDraft(on);
      void send(on).finally(() => setDraft(null));
    },
  };
}

/**
 * S-28 "Where" (decision 61): the layouts that show this counter, in the order of their tabs, and
 * where in each. Null until the layouts have been read, and while none shows it; the editor then
 * says it from the counter itself.
 */
export function useCounterWhere(counter: string | null): string | null {
  const bridge = useBridge();
  const connection = useConnection();
  const { state } = useLayouts(connection);
  const contents = useLayoutContents(connection, state, counter !== null);
  // Every layout has the one canvas (overlay-layout.ts), so the default one's is read.
  const [canvas, setCanvas] = useState<{ width: number; height: number } | null>(null);
  const first = state?.defaultLayout ?? null;
  useEffect(() => {
    if (connection !== "connected" || first === null) return;
    let live = true;
    bridge.request("overlayLayout.get", { layout: first }).then(
      (r) => live && setCanvas(r.layout.canvas),
      () => undefined,
    );
    return () => {
      live = false;
    };
  }, [bridge, connection, first]);
  if (counter === null || !state || !contents || !canvas) return null;
  const found: CounterInLayout[] = [];
  for (const layout of state.layouts) {
    const widget = contents.get(layout.id)?.find((w) => w.type === "counter" && w.props.counter === counter && w.visible);
    if (widget) found.push({ layout: layout.name, place: placeOf(widget, canvas) });
  }
  // None yet: the layouts are read a moment after a change, so the editor says it from the counter.
  return found.length > 0 ? whereInLayouts(found, state.layouts.length) : null;
}
