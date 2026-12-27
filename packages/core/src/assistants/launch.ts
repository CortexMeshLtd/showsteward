/**
 * How an assistant starts ShowSteward's stdio bridge (../mcp-bridge/main.ts) on this computer: the
 * command and arguments S-26's setup line holds.
 *
 * - Installed app: the Core runs as ShowSteward's own program in plain-Node mode
 *   (ELECTRON_RUN_AS_NODE=1, decision record 1), so the bridge does too, from inside the app's
 *   archive: `ShowSteward.exe <app.asar>/node_modules/@showsteward/core/dist/mcp-bridge/main.js`.
 * - Development: Node runs the built bridge, packages/core/dist/mcp-bridge/main.js (`pnpm build`
 *   makes it). The bridge imports nothing but Node's own modules, so it needs no source loader.
 * The data folder is passed too, so the bridge finds the endpoint of this copy of ShowSteward.
 */
import path from "node:path";
import { fileURLToPath } from "node:url";
import type { AssistantLaunch } from "@showsteward/protocol";

/** The data folder override the Core reads (app/data-root.ts DATA_DIR_ENV). */
export const BRIDGE_DATA_DIR_ENV = "SHOWSTEWARD_DATA_DIR";

/** The built bridge: <package>/dist/mcp-bridge/main.js, whether this file runs from src/ or dist/. */
export function bridgeScript(here: string = fileURLToPath(import.meta.url)): string {
  return path.join(path.dirname(here), "..", "..", "dist", "mcp-bridge", "main.js");
}

export function assistantLaunch(
  dataRoot: string,
  execPath: string = process.execPath,
  electron: boolean = process.versions.electron !== undefined,
  script: string = bridgeScript(),
): AssistantLaunch {
  return {
    command: execPath,
    args: [script],
    env: { ...(electron ? { ELECTRON_RUN_AS_NODE: "1" } : {}), [BRIDGE_DATA_DIR_ENV]: dataRoot },
  };
}
