/** Asking the Core about the shows, and saying so when it doesn't work (D-41 to D-43, S-37, S-38). */
import { useCallback, useRef } from "react";
import type { AppContract, MethodParamsInput, ShowsResult } from "@showsteward/protocol";
import { useToaster } from "@showsteward/ui";
import type { BridgeMethod } from "../../bridge/api.js";
import { useBridge } from "../bridge.js";
import { failureText } from "../commands/commands-format.js";

type Refused = Extract<ShowsResult, { ok: false }>;
type ShowCall = Exclude<Extract<BridgeMethod, `shows.${string}`>, "shows.get" | "shows.try">;

export type AskShows = <M extends ShowCall>(
  method: M,
  params: MethodParamsInput<AppContract, M>,
  /** The toast's title: "The show didn't start". From what the Core refused (null: no answer came), null is no toast. */
  failed: string | ((refused: Refused | null) => string | null),
) => Promise<Extract<ShowsResult, { ok: true }> | null>;

/** The Core's answer, or null once it has been said why not. Never throws. */
export function useAskShows(): AskShows {
  const bridge = useBridge();
  const toaster = useToaster();
  const last = useRef<number | null>(null);
  return useCallback(
    async (method, params, failed) => {
      // Trying again takes the last problem away: it would stay over the panel's own buttons.
      if (last.current !== null) toaster.dismiss(last.current);
      last.current = null;
      const say = (refused: Refused | null, text: string): void => {
        const title = typeof failed === "string" ? failed : failed(refused);
        if (title !== null) last.current = toaster.show({ kind: "problem", title, text });
      };
      try {
        const result = (await bridge.request(method, params)) as ShowsResult;
        if (result.ok) return result;
        say(result, result.reason);
      } catch (err) {
        say(null, failureText(err, "change"));
      }
      return null;
    },
    [bridge, toaster],
  );
}
