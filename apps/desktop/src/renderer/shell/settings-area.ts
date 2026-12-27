/**
 * One settings area on a screen that saves as it goes: what the Core has, with this screen's changes shown at once.
 * Changes are sent one at a time, each made to what the Core has by then (change-queue.ts), so two quick ones can't undo
 * each other and one that is refused takes only itself back.
 */
import { useCallback, useEffect, useRef, useState } from "react";
import type { ConnectionState } from "../../bridge/api.js";
import { useBridge } from "../bridge.js";
import { createChangeQueue, type ChangeQueue } from "./change-queue.js";

/** Changes part of an area. Null once the Core has it, else why not. Never throws. */
export type ChangeArea<S> = (change: Partial<S> | ((state: S) => S)) => Promise<string | null>;

/** What `useSettingsArea` does, apart from React. */
export function areaChanger<S extends object>(queue: ChangeQueue<S>, send: (value: S) => Promise<unknown>): ChangeArea<S> {
  return async (change) => {
    // Never the usual settings in place of ones that were not read yet.
    if (queue.now() === null) return "The settings haven't been read yet. Try again in a moment.";
    const apply = (state: S): S => (typeof change === "function" ? change(state) : { ...state, ...change });
    return queue.change(apply, async (state) => {
      const next = apply(state);
      await send(next);
      return next;
    });
  };
}

/** The area's value (null until it is read) and how to change it. `onShow` gets each value as it is shown. */
export function useSettingsArea<S extends object>(
  area: string,
  parse: (value: unknown) => S,
  connection: ConnectionState | null,
  onShow?: (value: S) => void,
): [S | null, ChangeArea<S>] {
  const bridge = useBridge();
  const [value, setValue] = useState<S | null>(null);
  const latest = useRef({ parse, onShow });
  latest.current = { parse, onShow };
  const queue = useRef<ChangeQueue<S> | null>(null);
  queue.current ??= createChangeQueue<S>((next) => {
    setValue(next);
    latest.current.onShow?.(next);
  });
  const connected = connection === "connected";
  useEffect(() => {
    let heard = false;
    let here = true;
    const follow = (raw: unknown): void => queue.current!.follow(latest.current.parse(raw));
    const stop = bridge.subscribe("settings.changed", (change) => {
      if (change.area !== area) return;
      heard = true;
      follow(change.value);
    });
    if (connected)
      void bridge.request("settings.get", { area }).then(
        (doc) => void (here && !heard && follow(doc.value)),
        () => undefined,
      );
    return () => {
      here = false;
      stop();
    };
  }, [bridge, area, connected]);
  const change = useCallback<ChangeArea<S>>(
    (what) => areaChanger(queue.current!, (next) => bridge.request("settings.set", { area, value: next }))(what),
    [bridge, area],
  );
  return [value, change];
}
