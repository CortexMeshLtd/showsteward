/** The alerts of one theme (`themeAlerts.list`), followed as they change, and picking an animation for one (S-O84, decision 92). */
import { useCallback, useEffect, useRef, useState } from "react";
import type { ThemeAlert } from "@showsteward/protocol";
import type { ConnectionState } from "../../bridge/api.js";
import { useBridge } from "../bridge.js";
import { failureText } from "../commands/commands-format.js";

export interface ThemeAlertsData {
  /** Null until they are read, and while there is no theme. */
  readonly alerts: readonly ThemeAlert[] | null;
  /** Why they couldn't be read, in plain words. */
  readonly problem: string | null;
  /** Plays this animation for it in this theme only; null: the theme's own. Resolves to why not, or null. */
  readonly pick: (key: string, animation: string | null) => Promise<string | null>;
  readonly reload: () => void;
}

export function useThemeAlerts(theme: string | null, connection: ConnectionState | null = "connected"): ThemeAlertsData {
  const bridge = useBridge();
  const [read, setRead] = useState<{ readonly theme: string; readonly alerts: readonly ThemeAlert[] } | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  /** Counted up with each question, so an answer that a newer one overtook is dropped. */
  const asked = useRef(0);

  const load = useCallback((): void => {
    if (theme === null) return;
    const mine = ++asked.current;
    bridge.request("themeAlerts.list", { theme }).then(
      ({ alerts }) => {
        if (mine !== asked.current) return;
        setRead({ theme, alerts });
        setProblem(null);
      },
      (err: unknown) => mine === asked.current && setProblem(failureText(err, "change")),
    );
  }, [bridge, theme]);
  useEffect(() => {
    if (connection !== "connected") return;
    load();
    const stop = bridge.subscribe("themeAlerts.changed", (changed) => {
      if (changed.theme === theme) load();
    });
    return () => {
      asked.current += 1;
      stop();
    };
  }, [bridge, connection, theme, load]);

  const pick = useCallback(
    async (key: string, animation: string | null): Promise<string | null> => {
      if (theme === null) return "The theme isn't there any more.";
      const mine = ++asked.current;
      try {
        const { alerts } = await bridge.request("themeAlerts.pick", { theme, key, animation });
        if (mine === asked.current) setRead({ theme, alerts });
        return null;
      } catch (err) {
        return failureText(err, "change");
      }
    },
    [bridge, theme],
  );
  return { alerts: read !== null && read.theme === theme ? read.alerts : null, problem, pick, reload: load };
}
