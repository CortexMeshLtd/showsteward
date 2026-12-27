/** "Open OBS" (X-01, D-41): only OBS's own program, and a toast says what came of it. Throws when the Core can't be asked. */
import type { ShowStewardBridge } from "../../bridge/api.js";
import type { Toaster } from "@showsteward/ui";

export async function openObs(bridge: ShowStewardBridge, toaster: Toaster): Promise<void> {
  const result = await bridge.request("obs.launch", {});
  toaster.show(
    result.ok
      ? {
          kind: result.outcome === "started" ? "done" : "info",
          title: result.outcome === "started" ? "Opening OBS" : (result.message ?? "OBS is already open"),
        }
      : { kind: "problem", title: "ShowSteward could not open OBS", text: result.message ?? undefined },
  );
}
