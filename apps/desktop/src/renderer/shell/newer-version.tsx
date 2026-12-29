/**
 * An editor of a rule, an alert, a command, an overlay theme or an animation while the same thing is changed somewhere else: the
 * Automation list, another editor, an AI assistant. `useNewerVersion` reads it again after every
 * change to the rules; `nextStep` says what the editor does with what it got; `ChangedElsewhere` is
 * the line shown when both sides changed. The Core refuses a save made from an older version
 * (`readAt`), so nothing is written over even if the news comes late.
 */
import { useCallback, useEffect, useRef, type ReactElement } from "react";
import { Banner, Button } from "@showsteward/ui";
import type { ShowStewardBridge } from "../../bridge/api.js";

/**
 * - "nothing": the editor already has this version;
 * - "restamp": only its stamp (or its on switch) moved, so the editor carries on from it;
 * - "take": nothing is being changed here, so the editor shows the newer one;
 * - "clash": both changed. The person chooses.
 */
export function nextStep(o: {
  /** The stamp of the version the editor is working from, and of the one now saved. */
  from: number | undefined;
  saved: number | undefined;
  /** What the editor edits is the same in both. */
  same: boolean;
  /** The editor holds changes that are not saved. */
  dirty: boolean;
}): "nothing" | "restamp" | "take" | "clash" {
  if (o.from === o.saved) return "nothing";
  if (o.same) return "restamp";
  return o.dirty ? "clash" : "take";
}

/**
 * Reads the saved version after each change to the rules, one read at a time, and hands it to
 * `got`. While `busy` (a save is on its way) it waits. The editor calls the returned function when a
 * save is over: `true` to read again whatever happened (the save was refused), otherwise only if
 * something changed meanwhile.
 */
export function useNewerVersion<T>(
  bridge: ShowStewardBridge,
  options: { read: () => Promise<T | null>; busy: () => boolean; got: (saved: T) => void },
): (readNow?: boolean) => void {
  const latest = useRef(options);
  latest.current = options;
  const state = useRef({ shown: true, reading: false, again: false });
  const check = useCallback((readNow = false): void => {
    const s = state.current;
    if (readNow) s.again = true;
    if (s.reading) return;
    s.reading = true;
    void (async () => {
      while (s.again && s.shown && !latest.current.busy()) {
        s.again = false;
        // Gone, or no answer: the next save says so.
        const saved = await latest.current.read().catch(() => null);
        if (!s.shown) return;
        if (latest.current.busy()) s.again = true;
        else if (saved !== null && !s.again) latest.current.got(saved);
      }
    })().finally(() => {
      s.reading = false;
    });
  }, []);
  useEffect(() => {
    const s = state.current;
    s.shown = true;
    const stop = bridge.subscribe("settings.changed", ({ area }) => {
      if (area === "rules") check(true);
    });
    return () => {
      s.shown = false;
      stop();
    };
  }, [bridge, check]);
  return check;
}

type Edited = "rule" | "alert" | "command" | "theme" | "animation";

/** "This rule was changed somewhere else": the newer one, or yours. */
export function ChangedElsewhere({
  what,
  onShow,
  onKeep,
}: {
  what: Edited;
  onShow: () => void;
  /** Null when the form can't show the newer one, so there is nothing to save over. */
  onKeep: (() => void) | null;
}): ReactElement {
  return (
    <div role="alert">
      <Banner
        tone="warn"
        title={`This ${what} was changed somewhere else`}
        text={
          onKeep
            ? "Your changes here aren't saved yet. Show the newer version, or keep yours in its place."
            : `Your changes here can't be saved: the ${what} was changed in the rule editor in a way this form can't show.`
        }
        actions={
          <>
            <Button label="Show the newer one" size="sm" onClick={onShow} />
            {onKeep && <Button label="Keep mine" variant="ghost" size="sm" onClick={onKeep} />}
          </>
        }
        className="alerts-banner"
      />
    </div>
  );
}

/** Why a save waits while that line is shown. */
export const clashReason = (what: Edited): string => `This ${what} was changed somewhere else after you opened it. Choose which version to keep.`;
