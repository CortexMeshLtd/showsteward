/**
 * The dashboard's compact mode (mock-up D-03), for the rest of the dashboard: D-24's Layout choice
 * "Compact" calls `enterCompact()`, and the strip's "Back to full dashboard" calls `leaveCompact()`.
 * The window process makes the window the small always-on-top strip, or the full window again
 * where it was, and remembers which it is across restarts. `useCompactMode` says which the window
 * is now, so the page can draw the strip (compact-view.tsx) in place of the full dashboard.
 */
import { useEffect, useState } from "react";
import type { ShowStewardBridge } from "../../bridge/api.js";

/** Asks the window process for compact mode, on or off. A refusal (only the dashboard may ask) is logged, never thrown. */
function setCompact(on: boolean, bridge: ShowStewardBridge = window.showsteward): Promise<void> {
  return bridge.windows.setCompact(on).catch((err: unknown) => {
    // The preload rejects with a plain { message, code } object (see bridge.tsx asBridgeError).
    const message = (err as { message?: unknown } | null)?.message;
    console.error(`Compact mode was not ${on ? "turned on" : "turned off"}: ${typeof message === "string" ? message : String(err)}`);
  });
}

/** Turns the dashboard window into the compact strip. */
export function enterCompact(): void {
  void setCompact(true);
}

/** Turns the compact strip back into the full dashboard, where it was. */
export function leaveCompact(): void {
  void setCompact(false);
}

/** Whether this window is the compact strip now: false until the window process has said. */
export function useCompactMode(bridge: ShowStewardBridge): boolean {
  const [compact, setCompactState] = useState(false);
  useEffect(() => {
    let current = true;
    // A change heard before the first answer is newer than that answer.
    let heard = false;
    const stop = bridge.windows.onCompactChange((on) => {
      heard = true;
      setCompactState(on);
    });
    void bridge.windows.compact().then(
      (on) => {
        if (current && !heard) setCompactState(on);
      },
      () => undefined,
    );
    return () => {
      current = false;
      stop();
    };
  }, [bridge]);
  return compact;
}
