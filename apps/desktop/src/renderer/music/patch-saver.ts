/**
 * Settings that save as they are changed, sliders included: one save at a time, each with everything
 * changed since the last one began, the newest value of each. What is being changed shows at once
 * (`waiting`) and stays until the Core has answered for it. A save that fails drops what it held, so the
 * screen goes back to what is true, unless that part has been changed again since.
 */
import { useEffect, useRef, useState } from "react";

export interface PatchSaver<P extends object> {
  change: (patch: Partial<P>) => void;
  /** What has been changed and not answered yet. */
  waiting(): Partial<P>;
}

export function createPatchSaver<P extends object>(deps: {
  send: (patch: Partial<P>) => Promise<unknown>;
  failed: (err: unknown) => unknown;
  changed: () => void;
}): PatchSaver<P> {
  let waiting: Partial<P> = {};
  let next: Partial<P> = {};
  let sending = false;

  const settle = (sent: Partial<P>): void => {
    const kept = { ...waiting };
    // A part changed again while this was on its way is still waiting, even if it is the same value.
    for (const key of Object.keys(sent) as (keyof P)[]) if (!(key in next)) delete kept[key];
    waiting = kept;
    deps.changed();
  };
  const run = async (): Promise<void> => {
    sending = true;
    while (Object.keys(next).length > 0) {
      const sent = next;
      next = {};
      try {
        await deps.send(sent);
      } catch (err) {
        deps.failed(err);
      }
      settle(sent);
    }
    sending = false;
  };

  return {
    change(patch) {
      waiting = { ...waiting, ...patch };
      next = { ...next, ...patch };
      deps.changed();
      if (!sending) void run();
    },
    waiting: () => waiting,
  };
}

/** The saver for a screen: `change` saves a part, `waiting` is what to draw over what the Core last said. */
export function usePatchSaver<P extends object>(
  send: (patch: Partial<P>) => Promise<unknown>,
  failed: (err: unknown) => unknown,
): { waiting: Partial<P>; change: (patch: Partial<P>) => void } {
  const latest = useRef({ send, failed });
  latest.current = { send, failed };
  const shown = useRef(true);
  const [, redraw] = useState(0);
  const [saver] = useState(() =>
    createPatchSaver<P>({
      send: (patch) => latest.current.send(patch),
      failed: (err) => latest.current.failed(err),
      changed: () => {
        if (shown.current) redraw((n) => n + 1);
      },
    }),
  );
  useEffect(() => {
    shown.current = true;
    return () => {
      shown.current = false;
    };
  }, []);
  return { waiting: saver.waiting(), change: saver.change };
}
