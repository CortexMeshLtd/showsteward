/**
 * What S-53 and S-54 and their cards on S-06 read besides their state topics: the rules and commands that use
 * each app, from `rules.list`, read once when the page opens (the Core has no topic for rules).
 */
import { useCallback, useEffect, useState } from "react";
import type { HA_ACTION, HUE_ACTION } from "@showsteward/protocol";
import { useToaster } from "@showsteward/ui";
import { useBridge } from "../bridge.js";
import { failureText } from "../commands/commands-format.js";
import { usesOf, type LightsUse } from "./lights-format.js";

/** The rules and commands with a step for this app; null until read, or when they couldn't be. */
export function useLightsUses(action: typeof HUE_ACTION | typeof HA_ACTION, when: boolean): LightsUse[] | null {
  const bridge = useBridge();
  const [uses, setUses] = useState<LightsUse[] | null>(null);
  useEffect(() => {
    if (!when) return;
    let live = true;
    bridge.request("rules.list", {}).then(
      (r) => {
        if (live) setUses(usesOf(r.rules, action));
      },
      () => undefined,
    );
    return () => {
      live = false;
    };
  }, [bridge, action, when]);
  return uses;
}

/** Calls the Core, and says so when it can't. Null when it failed. */
export function useCall(): <T>(run: () => Promise<T>, failed: string) => Promise<T | null> {
  const toaster = useToaster();
  return useCallback(
    async <T>(run: () => Promise<T>, failed: string): Promise<T | null> => {
      try {
        return await run();
      } catch (err) {
        toaster.show({ kind: "problem", title: failed, text: failureText(err, "change") });
        return null;
      }
    },
    [toaster],
  );
}
